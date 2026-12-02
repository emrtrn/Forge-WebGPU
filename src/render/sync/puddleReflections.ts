// The shared planar pool (phase 7), extended from Forge's puddle reflections
// (phase 5a step 6). The surface chooses between planar and environment light.
// - a surface asks for one when its mode is planar, its quality is not low and
//   its planar strength is above 0; the quality profile's terrain water tier
//   is the ceiling (low: off; high only where both are high);
// - surfaces on the same oriented plane and at the same quality share a capture; the visible
//   groups covering at least 1 % of the screen (0.75 % for one already held)
//   get a capture, at most 2 (Forge's puddle allowance), those already held
//   first; chosen again every 0.1 s and on any change;
// - a capture renders once a frame (`bounces: false`), hiding all the pool's
//   visible reflection consumers while that render target is being written;
//   water bodies may ask for less (`captureIntervalMs`, `captureThrottle.ts`):
//   between redraws the held image stays and is reprojected by its own camera
//   (`materials/planarUv.ts`); the camera view is inactive on a skipped frame,
//   so neither the drawing nor its GPU-driven culling is paid.
// Forge's fixed 256 / 512 px targets become a share of the drawing buffer
// (medium 1/4, high 1/2); its footprint keeps Forge's texel size.
// Each capture's virtual camera is a GPU-driven camera view (plan 5c R9a
// step 1, `render/gpu/gpuDriven.ts`): the GPU-driven batches it draws are
// culled for the reflection itself.

import * as THREE from "three/webgpu";
import * as TSLTyped from "three/tsl";
import type { CameraViews } from "../gpu/gpuDriven.ts";
import type { PuddleMaterial, PuddleReflection } from "../materials/puddle.ts";
import { CaptureThrottle } from "./captureThrottle.ts";

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const TSL = TSLTyped as unknown as Record<string, any>;

export type PuddleReflectionQuality = "medium" | "high";
export type PuddleReflectionCeiling = "off" | PuddleReflectionQuality;

export interface PuddleReflectionSettings {
  /** Signed plane coordinate along its unit normal (+Y when omitted). */
  readonly level: number;
  readonly normal?: readonly [number, number, number];
  readonly mode: "environment" | "planar";
  readonly quality: "low" | "medium" | "high";
  readonly planarStrength: number;
  readonly lake?: boolean;
  /**
   * Clip the capture at the water plane in a reversed depth buffer (r187's reflector clips at the ordinary
   * near plane there, so geometry under the water, such as a terrain skirt, leaks into the image). A lake
   * always clips; the ocean asks for this alone, without the depth texture a lake takes.
   */
  readonly clip?: boolean;
  readonly screenRefraction?: boolean;
  /**
   * Least time between redraws of this surface's capture, ms; 0 or none: every frame. A capture
   * shared by surfaces redraws as often as its most demanding one asks. Only surfaces that read
   * the capture by `planarReflectionUv` (water bodies) may set it: the others sample it in screen space.
   */
  readonly captureIntervalMs?: number;
}

interface Entry {
  readonly mesh: THREE.Mesh;
  material: Pick<PuddleMaterial, "setReflection">;
  settings: PuddleReflectionSettings;
  /** How far the weather lowered the water below `settings.level` (m); the capture plane follows. */
  drop: number;
}

interface Source {
  readonly reflection: PuddleReflection;
  readonly target: THREE.Object3D;
  /** The `clip` this capture was made with. */
  readonly clip?: boolean;
  exclude?(consumers: readonly THREE.Object3D[]): void;
  /** Least time between redraws, ms (0: every frame). */
  setCaptureInterval?(ms: number): void;
  /** The held image is wrong now (plane moved, settings changed): redraw on the next frame. */
  refresh?(): void;
}

/** Forge's capture limit for puddles, and its selection interval. */
export const PUDDLE_REFLECTION_SOURCES = 2;
const SELECT_INTERVAL_MS = 100;
const SCALE: Record<PuddleReflectionQuality, number> = { medium: 0.25, high: 0.5 };
const TEXEL: Record<PuddleReflectionQuality, number> = { medium: 1 / 256, high: 1 / 512 };

/** Forge's planarReflectionScreenCoverage: the share of the screen the box can reach; null when a corner is behind the eye (render, never skip). */
export function puddleScreenCoverage(bounds: THREE.Box3, viewProjection: THREE.Matrix4): number | null {
  if (bounds.isEmpty()) return 0;
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  const corner = new THREE.Vector4();
  for (let index = 0; index < 8; index += 1) {
    corner.set(index & 1 ? bounds.max.x : bounds.min.x, index & 2 ? bounds.max.y : bounds.min.y, index & 4 ? bounds.max.z : bounds.min.z, 1);
    corner.applyMatrix4(viewProjection);
    if (corner.w <= 0) return null;
    const x = corner.x / corner.w;
    const y = corner.y / corner.w;
    minX = Math.min(minX, x);
    maxX = Math.max(maxX, x);
    minY = Math.min(minY, y);
    maxY = Math.max(maxY, y);
  }
  const width = Math.min(maxX, 1) - Math.max(minX, -1);
  const height = Math.min(maxY, 1) - Math.max(minY, -1);
  if (width <= 0 || height <= 0) return 0;
  return (width * height) / 4;
}

/**
 * A capture of the plane y = `level`: the reflector node and its target, added under `root`. With
 * `views` its virtual camera is a GPU-driven camera view (R9a step 1): it culls the GPU-driven
 * batches as the main view mirrored through the water and never draws the main camera's lists.
 */
export type PuddleSourceFactory = (level: number, quality: PuddleReflectionQuality, root: THREE.Object3D, views?: CameraViews,
  planeNormal?: readonly [number, number, number], lake?: boolean, clip?: boolean) => Source & { dispose(): void };

const eye = new THREE.Vector3();
const point = new THREE.Vector3();
const normal = new THREE.Vector3();
const rotation = new THREE.Matrix4();
const place = new THREE.Vector3();

export const createPuddleReflectionSource: PuddleSourceFactory = (level, quality, root, views, planeNormal = [0, 1, 0], lake = false, clip = false) => {
  const node = TSL.reflector({ resolutionScale: SCALE[quality], bounces: false, depth: lake });
  const target = node.target as THREE.Object3D;
  const direction = new THREE.Vector3(...planeNormal);
  target.position.copy(direction).multiplyScalar(level);
  // The reflector's plane faces its target's +Z: turned to +Y.
  target.quaternion.setFromUnitVectors(new THREE.Vector3(0, 0, 1), direction);
  root.add(target);
  let consumers: readonly THREE.Object3D[] = [];
  // Capture interval: the camera view decides first (it must not cull for a frame that will not draw),
  // the render hook follows that decision; without a view it decides alone.
  const throttle = new CaptureThrottle();
  let planned: boolean | null = null;
  let heldFor: THREE.Camera | null = null;
  const drawing = new THREE.Vector2();
  let drawnWidth = 0;
  let drawnHeight = 0;
  const waterPlane = new THREE.Plane();
  const clipPlane = new THREE.Vector4();
  const farCorner = new THREE.Vector4();
  const inverseProjection = new THREE.Matrix4();
  // r187 hides only the initiating material. With a shared target, every
  // receiver must be hidden while writing that texture, including its peers.
  const capture = node.reflector.updateBefore.bind(node.reflector);
  node.reflector.updateBefore = (frame: THREE.NodeFrame) => {
    const { renderer, camera, scene } = frame;
    const now = performance.now();
    if (camera && camera !== heldFor && planned === null) { heldFor = camera; throttle.refresh(); }
    const draw = planned ?? throttle.due(now);
    planned = null;
    if (!draw) {
      // The held image stays; a new drawing-buffer size is the one thing that makes it wrong at once.
      renderer?.getDrawingBufferSize(drawing);
      if (drawing.x !== drawnWidth || drawing.y !== drawnHeight) throttle.refresh();
      return;
    }
    throttle.captured(now);
    renderer?.getDrawingBufferSize(drawing);
    drawnWidth = drawing.x;
    drawnHeight = drawing.y;
    const shown = consumers.filter((object) => object.visible);
    for (const object of shown) object.visible = false;
    const render = renderer?.render;
    if ((lake || clip) && renderer?.reversedDepthBuffer && camera && render) {
      const reflected = node.reflector.getVirtualCamera(camera) as THREE.Camera;
      renderer.render = (drawn, view) => {
        if (drawn === scene && view === reflected) {
          // r187's reflector clips at the ordinary near plane. In reversed
          // depth the water plane must map to z=w, and the far corner to z=0.
          const projection = view.projectionMatrix.copy(camera.projectionMatrix);
          const e = projection.elements;
          e[8] = -e[8]!;
          e[12] = -e[12]!;
          waterPlane.setFromNormalAndCoplanarPoint(direction, target.position).applyMatrix4(view.matrixWorldInverse);
          clipPlane.set(waterPlane.normal.x, waterPlane.normal.y, waterPlane.normal.z, waterPlane.constant);
          farCorner.set(Math.sign(clipPlane.x), Math.sign(clipPlane.y), 0, 1).applyMatrix4(inverseProjection.copy(projection).invert());
          const denominator = clipPlane.dot(farCorner);
          if (denominator > 1e-6) {
            e[2] = e[3]! - clipPlane.x / denominator;
            e[6] = e[7]! - clipPlane.y / denominator;
            e[10] = e[11]! - clipPlane.z / denominator;
            e[14] = e[15]! - clipPlane.w / denominator;
          }
          (view as THREE.Camera & { _reversedDepth: boolean })._reversedDepth = true;
          view.projectionMatrixInverse.copy(projection).invert();
        }
        return render.call(renderer, drawn, view);
      };
    }
    try { return capture(frame); }
    finally {
      if (renderer && render && renderer.render !== render) renderer.render = render;
      for (const object of shown) object.visible = true;
    }
  };
  const unregister = views?.add({
    view(main) {
      const camera = node.reflector.getVirtualCamera(main) as THREE.Camera;
      target.updateMatrixWorld();
      point.setFromMatrixPosition(target.matrixWorld);
      normal.set(0, 0, 1).applyMatrix4(rotation.extractRotation(target.matrixWorld)).normalize();
      main.getWorldPosition(eye);
      // three's reflector skips the render when the plane faces away from the eye.
      const facing = point.clone().sub(eye).dot(normal) <= 0;
      // A held image belongs to one camera (editor and Play views have their own targets).
      if (main !== heldFor) { heldFor = main; throttle.refresh(); }
      planned = throttle.due(performance.now());
      return { camera, mirror: [normal.x, normal.y, normal.z, -normal.dot(point)], active: facing && planned };
    },
  });
  const projection = TSL.uniform(new THREE.Matrix4()).onRenderUpdate(({ camera }: { camera: THREE.Camera }) => {
    const reflected = node.reflector.getVirtualCamera(camera) as THREE.Camera;
    return projection.value.multiplyMatrices(reflected.projectionMatrix, reflected.matrixWorldInverse);
  });
  return {
    reflection: { node, texel: TEXEL[quality], projection, ...(lake ? { depth: node.getDepthNode() } : {}) },
    target,
    clip,
    exclude(next) { consumers = next; },
    setCaptureInterval(ms) { throttle.intervalMs = ms; },
    refresh() { throttle.refresh(); },
    dispose() {
      unregister?.();
      target.removeFromParent();
      node.dispose?.();
    },
  };
};

export class PuddleReflections {
  private readonly entries = new Map<THREE.Mesh, Entry>();
  private readonly sources = new Map<string, Source & { dispose(): void }>();
  private ceiling: PuddleReflectionCeiling = "high";
  private dirty = true;
  private lastSelection = -Infinity;
  private camera: THREE.Camera | null = null;
  private readonly frustum = new THREE.Frustum();
  private readonly viewProjection = new THREE.Matrix4();
  private readonly root: THREE.Object3D;
  private readonly create: PuddleSourceFactory;
  private readonly views: CameraViews | undefined;

  constructor(root: THREE.Object3D, create: PuddleSourceFactory = createPuddleReflectionSource, views?: CameraViews) {
    this.root = root;
    this.create = create;
    this.views = views;
  }

  /** The captures held now (for tests and the debug readout). */
  get sourceCount(): number {
    return this.sources.size;
  }

  set(mesh: THREE.Mesh, material: Pick<PuddleMaterial, "setReflection">, settings: PuddleReflectionSettings): void {
    const entry = this.entries.get(mesh);
    if (entry) {
      if (entry.material !== material) entry.material.setReflection(null);
      entry.material = material;
      entry.settings = settings;
    }
    else this.entries.set(mesh, { mesh, material, settings, drop: 0 });
    // An edited or rebuilt surface: what a held capture shows may no longer match it.
    for (const source of this.sources.values()) source.refresh?.();
    this.invalidate();
  }

  /**
   * Lowers a puddle's water `drop` metres below its level (the weather's fill): its capture's
   * plane follows, keyed still by the level, so nothing is recreated or recompiled.
   */
  setDrop(mesh: THREE.Mesh, drop: number): void {
    const entry = this.entries.get(mesh);
    if (!entry || entry.drop === drop) return;
    entry.drop = drop;
    this.placeSources();
  }

  remove(mesh: THREE.Mesh): void {
    const entry = this.entries.get(mesh);
    if (!entry) return;
    entry.material.setReflection(null);
    this.entries.delete(mesh);
    this.invalidate();
  }

  setCeiling(ceiling: PuddleReflectionCeiling): void {
    if (this.ceiling === ceiling) return;
    this.ceiling = ceiling;
    this.invalidate();
  }

  /** Chooses the captures for `camera` when something changed or every 0.1 s. */
  update(camera: THREE.Camera, now = performance.now()): void {
    if (!this.dirty && this.camera === camera && now - this.lastSelection < SELECT_INTERVAL_MS) return;
    this.select(camera);
    this.dirty = false;
    this.camera = camera;
    this.lastSelection = now;
  }

  dispose(): void {
    for (const entry of this.entries.values()) entry.material.setReflection(null);
    this.entries.clear();
    for (const source of this.sources.values()) source.dispose();
    this.sources.clear();
  }

  private effective(settings: PuddleReflectionSettings): PuddleReflectionQuality | null {
    if (settings.mode !== "planar" || settings.quality === "low" || settings.planarStrength <= 0 || this.ceiling === "off") return null;
    return settings.quality === "high" && this.ceiling === "high" ? "high" : "medium";
  }

  private key(settings: PuddleReflectionSettings, quality: PuddleReflectionQuality): string {
    const normal = settings.normal ?? [0, 1, 0];
    const components = normal.map((value) => Number(value.toFixed(6)));
    return `${Number(settings.level.toFixed(6))}:${quality}:${components.join(",")}`;
  }

  /** Drops captures nobody can use at once (delete, mode or quality edits), even without a frame. */
  private invalidate(): void {
    this.dirty = true;
    const live = new Set<string>();
    for (const { settings } of this.entries.values()) {
      const quality = this.effective(settings);
      if (quality) live.add(this.key(settings, quality));
    }
    for (const [key, source] of this.sources) {
      if (live.has(key)) continue;
      source.dispose();
      this.sources.delete(key);
    }
    this.assign(new Set(this.sources.keys()));
  }

  private select(camera: THREE.Camera): void {
    camera.updateMatrixWorld();
    this.viewProjection.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
    this.frustum.setFromProjectionMatrix(this.viewProjection, camera.coordinateSystem, camera.reversedDepth);
    const groups = new Map<string, { settings: PuddleReflectionSettings; quality: PuddleReflectionQuality; bounds: THREE.Box3; lake: boolean; clip: boolean }>();
    for (const { mesh, settings } of this.entries.values()) {
      const quality = this.effective(settings);
      if (!quality || !mesh.parent) continue;
      let shown = true;
      for (let node: THREE.Object3D | null = mesh; node; node = node.parent) shown &&= node.visible;
      if (!shown) continue;
      const bounds = new THREE.Box3().setFromObject(mesh);
      if (bounds.isEmpty() || !this.frustum.intersectsBox(bounds)) continue;
      const key = this.key(settings, quality);
      const group = groups.get(key) ?? { settings, quality, bounds: new THREE.Box3(), lake: false, clip: false };
      group.bounds.union(bounds);
      group.lake ||= settings.lake === true;
      group.clip ||= settings.clip === true;
      groups.set(key, group);
    }
    const visible = [...groups]
      .filter(([key, group]) => {
        const coverage = puddleScreenCoverage(group.bounds, this.viewProjection);
        // Hysteresis keeps a held capture around the 1 % gate.
        return coverage === null || coverage >= (this.sources.has(key) ? 0.0075 : 0.01);
      })
      .sort(([a], [b]) => Number(this.sources.has(b)) - Number(this.sources.has(a)) || a.localeCompare(b))
      .slice(0, PUDDLE_REFLECTION_SOURCES);
    const wanted = new Set(visible.map(([key]) => key));
    for (const [key, source] of this.sources) {
      if (wanted.has(key)) continue;
      source.dispose();
      this.sources.delete(key);
    }
    for (const [key, group] of visible) {
      const source = this.sources.get(key);
      if (source && Boolean(source.reflection.depth) === group.lake && Boolean(source.clip) === group.clip) continue;
      source?.dispose();
      this.sources.set(key, this.create(group.settings.level, group.quality, this.root, this.views, group.settings.normal, group.lake, group.clip));
    }
    this.placeSources();
    this.assign(wanted);
  }

  /** Each capture's plane at its puddles' mean water level (their level less the weather's drop). */
  private placeSources(): void {
    for (const [key, source] of this.sources) {
      let sum = 0;
      let count = 0;
      // The group redraws as often as its most demanding surface asks; one that asks nothing means every frame.
      let interval = Infinity;
      let direction: PuddleReflectionSettings["normal"];
      for (const { settings, drop } of this.entries.values()) {
        const quality = this.effective(settings);
        if (!quality || this.key(settings, quality) !== key) continue;
        sum += settings.level - drop;
        count += 1;
        interval = Math.min(interval, Math.max(0, settings.captureIntervalMs ?? 0));
        direction = settings.normal;
      }
      if (count === 0) continue;
      source.setCaptureInterval?.(interval);
      const moved = place.set(...(direction ?? [0, 1, 0])).multiplyScalar(sum / count);
      if (!moved.equals(source.target.position)) {
        source.target.position.copy(moved);
        source.refresh?.();
      }
    }
  }

  private assign(wanted: ReadonlySet<string>): void {
    const consumers: THREE.Object3D[] = [];
    const refractors: THREE.Object3D[] = [];
    for (const { mesh, material, settings } of this.entries.values()) {
      const quality = this.effective(settings);
      const key = quality ? this.key(settings, quality) : "";
      const reflection = wanted.has(key) ? (this.sources.get(key)?.reflection ?? null) : null;
      material.setReflection(reflection);
      if (reflection) consumers.push(mesh);
      else if (settings.screenRefraction) refractors.push(mesh);
    }
    for (const source of this.sources.values()) {
      // A lake or ocean capture records opaque scenery. Other waters could resize the
      // shared viewport snapshot inside this nested, lower-resolution pass (a river
      // drawn in the ocean's capture destroyed the main pass's snapshot).
      source.exclude?.(source.reflection.depth || source.clip ? [...consumers, ...refractors] : consumers);
    }
  }
}
