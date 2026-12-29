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
//   so neither the drawing nor its GPU-driven culling is paid;
// - water wholly behind the ground or trees (an occlusion query per surface that shows a capture,
//   `sightProbe`) hardly redraws it: the box test above cannot tell, and a coast's lakes and ocean kept drawing
//   the scene again from inside a river valley (PRE-13e). It is redrawn at once when the water shows.
// Forge's fixed 256 / 512 px targets become a share of the drawing buffer
// (medium 1/4, high 1/2); its footprint keeps Forge's texel size.
// Each capture's virtual camera is a GPU-driven camera view (plan 5c R9a
// step 1, `render/gpu/gpuDriven.ts`): the GPU-driven batches it draws are
// culled for the reflection itself.

import * as THREE from "three/webgpu";
import * as TSLTyped from "three/tsl";
import { SCENE_SOURCE_KEY } from "../../engine/perf/sceneCost.ts";
import { GPU_VIEW_LAYER_BITS, type CameraViews, type CameraViewWarmup } from "../gpu/gpuDriven.ts";
import type { WarmupWork } from "../host/cameraViewWarmup.ts";
import type { PuddleMaterial, PuddleReflection } from "../materials/puddle.ts";
import { PLANAR_CAPTURE_DEPTH } from "../water/waterSceneDepth.ts";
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

/** A surface's material as the pool drives it; `variant` builds its planar variant apart (waterMaterial.ts). */
export interface ReflectionVariantSource {
  variant?(reflection: PuddleReflection | null): { readonly material: THREE.Material; dispose(): void };
}
type SurfaceMaterial = Pick<PuddleMaterial, "setReflection"> & ReflectionVariantSource;

interface Entry {
  readonly mesh: THREE.Mesh;
  material: SurfaceMaterial;
  settings: PuddleReflectionSettings;
  /** How far the weather lowered the water below `settings.level` (m); the capture plane follows. */
  drop: number;
  /** The capture its material draws now (null: environment light). */
  shown: PuddleReflection | null;
  /** Asks whether any of it is in sight, drawn while it shows a capture. */
  probe: SightProbe | null;
  /** When the probe was last drawn, and last drawn with a pixel in sight, ms. */
  drawnAt: number;
  seenAt: number;
}

interface Source {
  readonly reflection: PuddleReflection;
  readonly target: THREE.Object3D;
  /** The `clip` this capture was made with. */
  readonly clip?: boolean;
  exclude?(consumers: readonly THREE.Object3D[]): void;
  /** Least time between redraws, ms (0: every frame). */
  setCaptureInterval?(ms: number): void;
  /** Its water is out of sight (`CaptureThrottle.hidden`). */
  setHidden?(hidden: boolean): void;
  /** The held image is wrong now (plane moved, settings changed): redraw on the next frame. */
  refresh?(): void;
  /** A stand-in of its target, to compile the scene's capture off the frame before it is used. */
  readonly warmup?: CameraViewWarmup;
  /**
   * Held: the capture draws nothing. three runs a node's `updateBefore` while it compiles a material that
   * holds it, so compiling a surface's planar variant would draw the capture, compiling on screen.
   */
  hold?(held: boolean): void;
}

/** Forge's capture limit for puddles, and its selection interval. */
export const PUDDLE_REFLECTION_SOURCES = 2;
const SELECT_INTERVAL_MS = 100;
/** Occluded this long, ms, water is out of sight. A query answers a frame or two late: water just back in the frame counts as seen until then. */
const HIDDEN_AFTER_MS = 200;

/** These batches draw through the ordinary scene layer, including in reflected views.
 * GPU-driven batches have separate camera meshes and their own warmup in gpuDriven.ts. */
/** `userData` flag of a stand-in whose material a capture also draws: `prepareBatches` compiles it for the captures too. */
export const REFLECTED_STAND_IN = "forgeReflectedStandIn";

function reflectedBatch(mesh: THREE.Object3D): boolean {
  const source = mesh.userData[SCENE_SOURCE_KEY];
  // A terrain's road chunks on the ground are plain meshes (placedChunks.ts).
  if (source === "road" && (mesh as THREE.Mesh).isMesh) return true;
  if (!(mesh as THREE.InstancedMesh).isInstancedMesh) return false;
  return source === "staticMesh" || source === "structure" || source === "shape";
}
/**
 * A lake's capture sees this much more than the screen each way. Its waves look past the screen's edge, and between two
 * redraws the camera turns: without the rest the image ended in a dark frame. Its water reads it by `projection`.
 */
const LAKE_OVERSCAN = 1.15;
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

/**
 * Stand-ins of the reflector's targets (r187 ReflectorNode.getRenderTarget: half float, its samples, a
 * depth texture with `depth`) for compiling the GPU-driven batches' reflection views off the frame
 * (gpuDriven.ts `CameraViewWarmup`). Never drawn into; one per kind for the page.
 */
const warmTargets = new Map<string, CameraViewWarmup>();
/**
 * A capture with a depth texture keeps the format three gives one without, in the host's reversed depth. three r187's
 * render contexts do not tell depth formats apart (RenderContexts.get): two captures drawn in turn share every render
 * object, and with two formats each redraw dropped the other's pipelines and made them again (PRE-13d).
 */
const CAPTURE_DEPTH = THREE.FloatType;
function warmupOf(reflector: { readonly samples: number; readonly depth: boolean }): CameraViewWarmup {
  const key = `reflector/${reflector.samples}/${reflector.depth ? "depth" : "buffer"}`;
  let warmup = warmTargets.get(key);
  if (!warmup) {
    const target = new THREE.RenderTarget(1, 1, { type: THREE.HalfFloatType, samples: reflector.samples });
    if (reflector.depth) target.depthTexture = new THREE.DepthTexture(1, 1, CAPTURE_DEPTH);
    warmTargets.set(key, warmup = { key, target });
  }
  return warmup;
}

const eye = new THREE.Vector3();
const point = new THREE.Vector3();
const normal = new THREE.Vector3();
const rotation = new THREE.Matrix4();
const place = new THREE.Vector3();

export const createPuddleReflectionSource: PuddleSourceFactory = (level, quality, root, views, planeNormal = [0, 1, 0], lake = false, clip = false) => {
  const node = TSL.reflector({ resolutionScale: SCALE[quality], bounces: false, depth: lake });
  const target = node.target as THREE.Object3D;
  const targetOf = node.reflector.getRenderTarget.bind(node.reflector);
  node.reflector.getRenderTarget = (camera: THREE.Camera) => {
    const made = targetOf(camera) as THREE.RenderTarget;
    if (made.depthTexture) {
      made.depthTexture.type = CAPTURE_DEPTH;
      made.depthTexture.userData[PLANAR_CAPTURE_DEPTH] = true;
    }
    return made;
  };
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
  let held = false;
  node.reflector.updateBefore = (frame: THREE.NodeFrame) => {
    if (held) return;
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
          if (lake) for (const row of [0, 1]) for (const column of [0, 4, 8, 12]) e[column + row] = e[column + row]! / LAKE_OVERSCAN;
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
    // Like a shadow pass, this nested render uses the world transforms the
    // outer view just updated. The virtual camera still updates independently.
    const updateWorld = scene?.matrixWorldAutoUpdate;
    if (scene) scene.matrixWorldAutoUpdate = false;
    try { return capture(frame); }
    finally {
      if (scene && updateWorld !== undefined) scene.matrixWorldAutoUpdate = updateWorld;
      if (renderer && render && renderer.render !== render) renderer.render = render;
      for (const object of shown) object.visible = true;
    }
  };
  const warmup = warmupOf(node.reflector as { samples: number; depth: boolean });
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
      return { camera, mirror: [normal.x, normal.y, normal.z, -normal.dot(point)], active: facing && planned, lodScale: SCALE[quality], ...(lake ? { widen: LAKE_OVERSCAN } : {}) };
    },
    warmup,
  });
  const projection = TSL.uniform(new THREE.Matrix4()).onRenderUpdate(({ camera }: { camera: THREE.Camera }) => {
    const reflected = node.reflector.getVirtualCamera(camera) as THREE.Camera;
    return projection.value.multiplyMatrices(reflected.projectionMatrix, reflected.matrixWorldInverse);
  });
  const unprojection = TSL.uniform(new THREE.Matrix4()).onRenderUpdate(({ camera }: { camera: THREE.Camera }) => {
    const reflected = node.reflector.getVirtualCamera(camera) as THREE.Camera;
    return unprojection.value.multiplyMatrices(reflected.matrixWorld, reflected.projectionMatrixInverse);
  });
  return {
    reflection: { node, texel: TEXEL[quality], projection, unprojection, ...(lake ? { depth: node.getDepthNode() } : {}) },
    target,
    clip,
    warmup,
    hold(next) { held = next; },
    exclude(next) { consumers = next; },
    setCaptureInterval(ms) { throttle.intervalMs = ms; },
    setHidden(hidden) {
      if (throttle.hidden && !hidden) throttle.refresh();
      throttle.hidden = hidden;
    },
    refresh() { throttle.refresh(); },
    dispose() {
      unregister?.();
      target.removeFromParent();
      node.dispose?.();
    },
  };
};

type SightProbe = THREE.Mesh<THREE.BufferGeometry, THREE.MeshBasicNodeMaterial> & { occlusionTest: boolean };

/**
 * A surface's shape drawn after the opaque scene for its occlusion query alone: it writes nothing. The surface cannot
 * carry the query itself: three draws a double-sided transparent mesh twice and counts one query for it.
 */
function sightProbe(mesh: THREE.Mesh): SightProbe {
  const material = new THREE.MeshBasicNodeMaterial({ colorWrite: false, depthWrite: false, side: THREE.DoubleSide, fog: false });
  // The ocean's waves are in its vertex stage.
  material.positionNode = (mesh.material as THREE.NodeMaterial).positionNode ?? null;
  const probe = Object.assign(new THREE.Mesh(mesh.geometry, material), { occlusionTest: true });
  probe.name = `${mesh.name || "surface"} sight`;
  probe.renderOrder = 1e6;
  probe.frustumCulled = mesh.frustumCulled;
  probe.userData = { ...mesh.userData };
  probe.raycast = () => {};
  return probe;
}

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
  private readonly warm: ((work: WarmupWork) => Promise<void>) | undefined;
  /** Captures whose pipelines compiled (or that need none): only these are given to their surfaces. */
  private readonly ready = new WeakSet<Source>();
  /**
   * Each warmed capture's planar variants of its surfaces, held while it lives: three releases a pipeline
   * when the last render object using it goes, and the surfaces switch to their variant only after the warmup.
   */
  private readonly variants = new Map<Source, { readonly held: { dispose(): void }[]; readonly settled: Promise<void> }>();

  /**
   * `warm`: the host's warmup queue (renderHost.ts). With it a new capture is given to its surfaces only
   * once its pipelines compiled off the frame: the surfaces' planar variant (main pass) and the scene
   * in the capture's target (sky, terrain, beds...). Before (measure lakeHitch, 1 km world) a lake's
   * first capture compiled for 1.4 s and its water's planar variant for 0.5 s on screen.
   */
  constructor(root: THREE.Object3D, create: PuddleSourceFactory = createPuddleReflectionSource, views?: CameraViews, warm?: (work: WarmupWork) => Promise<void>) {
    this.root = root;
    this.create = create;
    this.views = views;
    this.warm = warm;
  }

  /** The captures held now (for tests and the debug readout). */
  get sourceCount(): number {
    return this.sources.size;
  }

  /** Roads and streamed cells may finish after the initial capture has projected the
   * scene. Compile the detached meshes for each distinct mirror format too, before
   * they join the scene. The host serialises jobs and batches adjacent equal views. */
  async prepareBatches(objects: readonly THREE.Object3D[], scene: THREE.Scene, signal?: AbortSignal): Promise<void> {
    if (!this.warm || !this.camera || !this.sources.size || signal?.aborted) return;
    const meshes = objects.filter((object) => reflectedBatch(object) || object.userData[REFLECTED_STAND_IN]);
    if (!meshes.length) return;
    const targets = new Set<THREE.RenderTarget>();
    for (const source of this.sources.values()) if (source.warmup) targets.add(source.warmup.target);
    const camera = this.camera;
    for (const target of targets) {
      if (signal?.aborted) return;
      // A single-target pass must use its own camera, separate from the main MRT pass.
      const eye = this.warmEyes.get(camera) ?? camera.clone();
      this.warmEyes.set(camera, eye);
      try {
        await this.warm({ objects: meshes, scene, view: { camera: eye, target } });
      } catch (error) {
        // A failed reflection must not block the main batch from attaching.
        if (!signal?.aborted) console.warn("forge render: reflected batch warmup failed", error);
      }
    }
  }

  private readonly warmEyes = new WeakMap<THREE.Camera, THREE.Camera>();

  set(mesh: THREE.Mesh, material: SurfaceMaterial, settings: PuddleReflectionSettings): void {
    const entry = this.entries.get(mesh);
    if (entry) {
      if (entry.material !== material) entry.material.setReflection(null);
      entry.material = material;
      entry.settings = settings;
    }
    else this.entries.set(mesh, { mesh, material, settings, drop: 0, shown: null, probe: null, drawnAt: -Infinity, seenAt: -Infinity });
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
    this.unwatch(entry);
    this.entries.delete(mesh);
    this.invalidate();
  }

  setCeiling(ceiling: PuddleReflectionCeiling): void {
    if (this.ceiling === ceiling) return;
    this.ceiling = ceiling;
    this.invalidate();
  }

  /** The surface's probe; each draw in the main view notes whether the last answered query saw any of it. */
  private watch(entry: Entry): SightProbe {
    if (entry.probe) return entry.probe;
    const probe = sightProbe(entry.mesh);
    probe.onBeforeRender = (renderer, _scene, camera) => {
      if (camera !== this.camera) return;
      const now = performance.now();
      const { isOccluded } = renderer as unknown as { isOccluded?(object: THREE.Object3D): boolean | undefined };
      if (now - entry.drawnAt > HIDDEN_AFTER_MS || !isOccluded?.call(renderer, probe)) entry.seenAt = now;
      entry.drawnAt = now;
    };
    return entry.probe = probe;
  }

  private unwatch(entry: Entry): void {
    entry.probe?.removeFromParent();
    entry.probe?.material.dispose();
    entry.probe = null;
  }

  /** A capture none of whose surfaces is in sight. */
  private hideUnseen(now: number): void {
    if (this.sources.size === 0) return;
    const seen = new Set<PuddleReflection>();
    for (const { mesh, probe, shown, seenAt } of this.entries.values()) {
      if (probe) probe.geometry = mesh.geometry;
      if (shown && now - seenAt <= HIDDEN_AFTER_MS) seen.add(shown);
    }
    for (const source of this.sources.values()) source.setHidden?.(this.ready.has(source) && !seen.has(source.reflection));
  }

  /** Chooses the captures for `camera` when something changed or every 0.1 s. */
  update(camera: THREE.Camera, now = performance.now()): void {
    this.hideUnseen(now);
    if (!this.dirty && this.camera === camera && now - this.lastSelection < SELECT_INTERVAL_MS) return;
    this.select(camera);
    this.dirty = false;
    this.camera = camera;
    this.lastSelection = now;
  }

  dispose(): void {
    for (const entry of this.entries.values()) {
      entry.material.setReflection(null);
      this.unwatch(entry);
    }
    this.entries.clear();
    for (const source of this.sources.values()) source.dispose();
    this.sources.clear();
    for (const source of [...this.variants.keys()]) this.release(source);
  }

  /** Drops a capture and what its warmup holds. */
  private drop(key: string, source: Source & { dispose(): void }): void {
    source.dispose();
    this.sources.delete(key);
    this.release(source);
  }

  /** Disposes a capture's variants once their compile settled (a material disposed while compiling can stall the queue). */
  private release(source: Source): void {
    const variants = this.variants.get(source);
    if (!variants) return;
    this.variants.delete(source);
    void variants.settled.then(() => { for (const variant of variants.held) variant.dispose(); });
  }

  /**
   * Compiles a new capture's pipelines in the host's queue, then lets the next selection give it to its
   * surfaces. Two items: each surface's planar variant (a material of its own from the surface's builder,
   * `ReflectionVariantSource`; the surface's material is not touched, since compileAsync reads materials
   * after it returns), and the scene where it is, seen from the main camera's place (the capture's own
   * camera is placed during its render) into a stand-in of the capture's target, without the GPU-driven
   * views' layers (their camera views warm themselves, gpuDriven.ts) and without the water surfaces,
   * which a capture hides (hidden only while compileAsync projects, which it does at once).
   */
  private startWarm(key: string, source: Source & { dispose(): void }, camera: THREE.Camera): void {
    let scene: THREE.Object3D | null = this.root;
    while (scene?.parent) scene = scene.parent;
    if (!this.warm || !source.warmup || !(scene as THREE.Scene | null)?.isScene) { this.ready.add(source); return; }
    source.hold?.(true);
    const world = scene as THREE.Scene;
    const consumers = [...this.entries.values()].filter((entry) => {
      const quality = this.effective(entry.settings);
      return quality !== null && this.key(entry.settings, quality) === key;
    });
    const held: { dispose(): void }[] = [];
    const probes = consumers.flatMap((entry) => {
      const { mesh } = entry, variant = entry.material.variant?.(source.reflection);
      if (!variant) return [];
      held.push(variant);
      mesh.updateWorldMatrix(true, false);
      return ([["planar variant", variant.material], ["sight", this.watch(entry).material]] as const).map(([part, material]) => {
        const probe = new THREE.Mesh(mesh.geometry, material);
        probe.name = `${mesh.name || "surface"} ${part}`;
        probe.matrixAutoUpdate = false;
        probe.matrix.copy(mesh.matrixWorld);
        probe.renderOrder = mesh.renderOrder;
        probe.receiveShadow = mesh.receiveShadow;
        probe.castShadow = false;
        return probe;
      });
    });
    const variants = probes.length > 0 ? this.warm({ objects: probes, scene: world }) : Promise.resolve();
    // The main camera's place in the world (it may sit under a rig), its projection and layers.
    const eye = camera.clone();
    camera.updateWorldMatrix(true, false);
    camera.matrixWorld.decompose(eye.position, eye.quaternion, eye.scale);
    const waters = [...this.entries.values()].map(({ mesh }) => mesh);
    const hidden: THREE.Object3D[] = [];
    const instances: { mesh: THREE.Object3D; visible: boolean; culled: boolean }[] = [];
    const captured = this.warm({
      objects: null, scene: world,
      view: { camera: eye, target: source.warmup.target, layers: camera.layers.mask & ~GPU_VIEW_LAYER_BITS },
      around: {
        before: () => {
          for (const mesh of waters) if (mesh.visible) { mesh.visible = false; hidden.push(mesh); }
          // The main camera's frustum and distance fade omit resident batches
          // the moving mirror will see. Include those only during projection.
          this.root.traverse(mesh => {
            if (!reflectedBatch(mesh)) return;
            instances.push({ mesh, visible: mesh.visible, culled: mesh.frustumCulled });
            mesh.visible = true;
            mesh.frustumCulled = false;
          });
        },
        after: () => {
          for (const { mesh, visible, culled } of instances.splice(0)) {
            mesh.visible = visible;
            mesh.frustumCulled = culled;
          }
          for (const mesh of hidden.splice(0)) mesh.visible = true;
        },
      },
    });
    const settled = Promise.all([variants, captured]).then(() => undefined, () => undefined);
    this.variants.set(source, { held, settled });
    void Promise.all([variants, captured])
      // A failed warmup gives the capture as before: it compiles on its first frame.
      .catch((error: unknown) => console.warn("forge render: planar reflection warmup failed", error))
      .then(() => {
        if (this.sources.get(key) !== source) return;
        source.hold?.(false);
        this.ready.add(source);
        this.dirty = true;
      });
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
      this.drop(key, source);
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
      this.drop(key, source);
    }
    for (const [key, group] of visible) {
      const source = this.sources.get(key);
      if (source && Boolean(source.reflection.depth) === group.lake && Boolean(source.clip) === group.clip) continue;
      if (source) this.drop(key, source);
      const created = this.create(group.settings.level, group.quality, this.root, this.views, group.settings.normal, group.lake, group.clip);
      this.sources.set(key, created);
      this.startWarm(key, created, camera);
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
    for (const entry of this.entries.values()) {
      const { mesh, material, settings } = entry;
      const quality = this.effective(settings);
      const key = quality ? this.key(settings, quality) : "";
      const source = wanted.has(key) ? this.sources.get(key) : undefined;
      // A capture still compiling is not given yet: the surface keeps its environment light.
      const reflection = source && this.ready.has(source) ? source.reflection : null;
      if (reflection && !entry.shown) entry.seenAt = performance.now();
      entry.shown = reflection;
      // A query costs a little: only for a surface that shows a capture.
      if (reflection) mesh.add(this.watch(entry));
      else entry.probe?.removeFromParent();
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
