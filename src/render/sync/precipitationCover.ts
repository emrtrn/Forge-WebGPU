// The precipitation cover (plan phase W3, architecture §4.9): one source,
// shared by falling precipitation, surface wetness, static materials and puddles.
// Two top-down depth maps of what blocks the sky around the
// camera (engine/environment/precipitationCover.ts has the layout, the
// decoding and the CPU reference; the shader below repeats them).
//
// - What draws into it: static batches, shapes, roads and HLOD proxies (CPU
//   meshes marked with `markCover`, `COVER_LAYER`) and the GPU-driven batches
//   that cover (`precipitationCover`, a `cover` view culled like a shadow view,
//   gpuDriven.ts). Terrain, plants and moving objects do not.
// - How: the world's scene from an orthographic camera looking straight down,
//   with a shadow-pass override material (three keeps each material's
//   instance position, as for a shadow map), both faces, into a depth texture.
//   An opaque material brings its mask alone, never its colour (`coverColor`).
// - When: only while something falls or the surface is wet or snowy, and
//   then only when a square must follow the camera or what it shows changed
//   (an edit, a streamed cell, a batch that finished preparing; at most four
//   times a second). A still frame draws nothing. Where the level has a World
//   Environment and nothing falls, changed content is drawn ahead (at most
//   once a second; nothing reads it), so the first drop compiles nothing. A
//   draw, not compileAsync: three's precompile leaves some objects' shadow-
//   material pipelines to the first draw.
// - Outside both squares nothing is covered; near a square's edge the near
//   map hands over to the far one, and the far one fades out.

import {
  DepthTexture, DoubleSide, FloatType, MeshBasicNodeMaterial, OrthographicCamera, RenderTarget, UnsignedIntType, Vector2,
  type Camera, type Material, type Node, type Scene, type WebGPURenderer,
} from "three/webgpu";
import * as TSLTyped from "three/tsl";
import {
  COVER_CASCADES, COVER_EDGE_FADE, COVER_SOFTNESS,
  coverNeedsRecentre, coverTexel, placeCover,
  type CoverCascadeSpec, type CoverPlacement,
} from "../../engine/environment/precipitationCover.ts";
import type { CoverViewSource } from "../gpu/gpuDriven.ts";
import { COVER_LAYER } from "../gpu/gpuDrivenBatch.ts";

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type AnyNode = any;
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const TSL = TSLTyped as unknown as Record<string, any>;
const { abs, clamp, float, floor, fract, Fn, If, ivec2, max, select, smoothstep, textureLoad, uniform, vec4 } = TSL;

/** Least seconds between two redraws for changed content (camera moves redraw at once). */
const CONTENT_REDRAW_SECONDS = 0.25;
/** Least seconds between two draws ahead (nothing falls; the content changed). */
const COMPILE_SECONDS = 1;

export interface PrecipitationCoverOptions {
  /** The renderer keeps a reversed (float) depth buffer. */
  readonly reversedDepth: boolean;
  /** WebGPU writes texture row 0 at the top of the view, WebGL at the bottom. */
  readonly webgpu: boolean;
  /** Where the cover cameras join the GPU-driven cull; absent where nothing is GPU-driven. */
  readonly coverViews?: { addCover(source: CoverViewSource): () => void };
  /** Whether anything reads the cover now (something falls, the surface is wet or snowy). */
  readonly wanted: () => boolean;
  /** Whether it may be wanted (the level has a World Environment): it is drawn once ahead, so the first drop compiles nothing. */
  readonly possible: () => boolean;
}

export interface PrecipitationCoverStats {
  /** Cascade draws so far. */
  readonly redraws: number;
  /** Cascades drawn in the last rendered frame. */
  readonly lastFrameRedraws: number;
}

export interface PrecipitationCover {
  /**
   * TSL: how covered a world point is, 0..1 (vertex or fragment stage). Blended over the nine texels around it, so a
   * roof's edge falls on a surface as a line. `sharp`: the point's own texel alone, for what shows no edge.
   */
  coverAt(position: Node<"vec3">, sharp?: boolean): Node<"float">;
  /** Something drawn into the cover changed. */
  invalidate(): void;
  /** Decides this frame's draws (the GPU-driven cull asks it too). */
  plan(camera: Camera): void;
  /** Draws the cascades the plan asked for; after the GPU-driven cull, before the frame. */
  render(renderer: WebGPURenderer, scene: Scene, camera: Camera): void;
  readonly stats: PrecipitationCoverStats;
  dispose(): void;
}

interface Cascade {
  readonly spec: CoverCascadeSpec;
  readonly camera: OrthographicCamera;
  readonly target: RenderTarget;
  placement: CoverPlacement | null;
  pending: boolean;
  /** `compile`: the pending pass is drawn ahead only to prepare its pipelines (nothing falls yet). */
  mode: "draw" | "compile";
  readonly u: { center: AnyNode; top: AnyNode; bottom: AnyNode; valid: AnyNode };
}

/** Both faces whatever the material (a single-sided roof seen from above still covers); three sets `side` per object. */
function bothFaces(material: MeshBasicNodeMaterial): void {
  Object.defineProperty(material, "side", { get: () => DoubleSide, set: () => {}, configurable: true });
}

const maskedColors = new WeakMap<Material, { readonly mask: AnyNode; readonly color: AnyNode }>();

/**
 * What `material` puts in the cover's colour node: undefined where its alpha cuts holes (three's own
 * shadow colour), else nothing but its mask. three multiplies the alpha of the whole colour graph in,
 * for an opaque material too: a road's lines, slabs, wear and wetness compiled for 60-100 ms in the
 * GPU process to write a depth (Yuzey.7).
 */
function coverColor(material: Material): AnyNode | null | undefined {
  if (material.alphaTest > 0) return undefined;
  const { maskShadowNode, maskNode } = material as Material & { maskShadowNode?: AnyNode; maskNode?: AnyNode };
  const mask = maskShadowNode ?? maskNode;
  if (!mask) return null;
  let known = maskedColors.get(material);
  if (known?.mask !== mask) {
    known = { mask, color: Fn(() => { mask.not().discard(); return vec4(0, 0, 0, 1); })() };
    maskedColors.set(material, known);
  }
  return known!.color;
}

export function createPrecipitationCover(options: PrecipitationCoverOptions): PrecipitationCover {
  const depthMaterial = new MeshBasicNodeMaterial();
  depthMaterial.name = "precipitation-cover";
  depthMaterial.fog = false;
  depthMaterial.colorWrite = false;
  (depthMaterial as unknown as { isShadowPassMaterial: boolean }).isShadowPassMaterial = true;
  bothFaces(depthMaterial);
  // three sets the colour node per object and puts it back; the object being drawn may have its own (`coverColor`).
  let own: AnyNode | null | undefined;
  let given: AnyNode | null = null;
  Object.defineProperty(depthMaterial, "colorNode", {
    get: () => (own === undefined ? given : own), set: (node: AnyNode | null) => { if (own === undefined) given = node; }, configurable: true, enumerable: true,
  });

  const cascades: Cascade[] = COVER_CASCADES.map((spec, index) => {
    const half = spec.size / 2;
    const camera = new OrthographicCamera(-half, half, half, -half, 0, 1);
    camera.name = `precipitation-cover-${index}`;
    camera.up.set(0, 0, -1);
    camera.layers.set(COVER_LAYER);
    // three turns this on at a camera's first render with a reversed buffer; the GPU-driven cull reads the projection before that.
    (camera as unknown as { _reversedDepth: boolean })._reversedDepth = options.reversedDepth;
    const target = new RenderTarget(spec.resolution, spec.resolution, { depthBuffer: true });
    target.texture.name = `precipitation-cover-${index}`;
    const depth = new DepthTexture(spec.resolution, spec.resolution);
    depth.type = options.reversedDepth ? FloatType : UnsignedIntType;
    target.depthTexture = depth;
    return {
      spec, camera, target, placement: null, pending: false, mode: "draw" as const,
      u: { center: uniform(new Vector2()), top: uniform(0), bottom: uniform(0), valid: uniform(0) },
    };
  });

  let contentDirty = true;
  let contentDrawnAt = Number.NEGATIVE_INFINITY;
  let plannedFor: Camera | null = null;
  let planned = false;
  let redraws = 0;
  let lastFrameRedraws = 0;
  let compileDirty = true;
  let compiledAt = Number.NEGATIVE_INFINITY;
  const eye = { x: 0, y: 0, z: 0 };

  const unregister: Array<() => void> = [];

  const place = (cascade: Cascade, placement: CoverPlacement): void => {
    cascade.placement = placement;
    const { camera } = cascade;
    camera.near = 0;
    camera.far = placement.top - placement.bottom;
    camera.position.set(placement.centerX, placement.top, placement.centerZ);
    camera.lookAt(placement.centerX, placement.bottom, placement.centerZ);
    camera.updateProjectionMatrix();
    camera.updateMatrixWorld(true);
  };

  /** One cascade's share and amount at `p` (the CPU reference's `coverAt` step). */
  const weightAt = (cascade: Cascade, p: AnyNode): AnyNode => {
    const rel = p.xz.sub(cascade.u.center);
    const r = max(abs(rel.x), abs(rel.y)).div(cascade.spec.size / 2);
    return float(1).sub(smoothstep(1 - COVER_EDGE_FADE, 1, r)).mul(cascade.u.valid);
  };
  const sample = (cascade: Cascade, p: AnyNode, sharp: boolean): AnyNode => {
    const { spec, u } = cascade;
    const half = spec.size / 2;
    const rel = p.xz.sub(u.center);
    const grid = rel.add(half).div(coverTexel(spec));
    const cell = floor(grid);
    const last = spec.resolution - 1;
    const amount = (dx: number, dz: number): AnyNode => {
      const column = clamp(cell.x.add(dx), 0, last), z = clamp(cell.y.add(dz), 0, last);
      const depth = textureLoad(cascade.target.depthTexture, ivec2(column, options.webgpu ? z : float(last).sub(z))).x;
      const t = options.reversedDepth ? float(1).sub(depth) : depth;
      const height = u.top.sub(t.mul(u.top.sub(u.bottom)));
      return select(t.lessThan(1 - 1e-6), smoothstep(0, COVER_SOFTNESS, height.sub(p.y)), float(0));
    };
    let covered = sharp ? amount(0, 0) : float(0);
    if (!sharp) {
      const off = fract(grid).sub(0.5);
      // Twin of `coverBlend`.
      const shares = (f: AnyNode): AnyNode[] => {
        const before = float(0.5).sub(f), after = f.add(0.5);
        return [before.mul(before).mul(0.5), float(0.75).sub(f.mul(f)), after.mul(after).mul(0.5)];
      };
      const across = shares(off.x), along = shares(off.y);
      for (let r = 0; r < 3; r += 1) {
        let line = float(0);
        for (let c = 0; c < 3; c += 1) line = line.add(across[c]!.mul(amount(c - 1, r - 1)));
        covered = covered.add(along[r]!.mul(line));
      }
    }
    return select(max(abs(rel.x), abs(rel.y)).lessThan(half), covered, float(0));
  };

  /** This frame's draws, once per frame (the GPU-driven cull asks first, the render after it). */
  const plan = (camera: Camera): void => {
    if (planned && plannedFor === camera) return;
    planned = true;
    plannedFor = camera;
    const wanted = options.wanted();
    camera.updateMatrixWorld();
    eye.x = camera.matrixWorld.elements[12]!; eye.y = camera.matrixWorld.elements[13]!; eye.z = camera.matrixWorld.elements[14]!;
    const at: [number, number, number] = [eye.x, eye.y, eye.z];
    const now = performance.now() / 1000;
    const content = contentDirty && now - contentDrawnAt >= CONTENT_REDRAW_SECONDS;
    const compile = !wanted && compileDirty && now - compiledAt >= COMPILE_SECONDS && options.possible();
    for (const cascade of cascades) {
      cascade.pending = false;
      if (!at.every(Number.isFinite)) continue;
      if (compile) {
        // Compiled around the camera; nothing is drawn, so the square must be placed again before it is.
        place(cascade, placeCover(cascade.spec, at));
        cascade.placement = null;
        cascade.pending = true;
        cascade.mode = "compile";
        continue;
      }
      if (!wanted) continue;
      cascade.mode = "draw";
      const recentre = coverNeedsRecentre(cascade.spec, cascade.placement, at);
      if (!recentre && !content) continue;
      if (recentre) place(cascade, placeCover(cascade.spec, at));
      cascade.pending = true;
    }
  };

  for (const cascade of cascades) {
    const remove = options.coverViews?.addCover({ view: (main) => { plan(main); return { camera: cascade.camera, active: cascade.pending }; } });
    if (remove) unregister.push(remove);
  }

  return {
    coverAt(position, sharp = false) {
      const [near, far] = cascades as [Cascade, Cascade];
      return Fn(() => {
        const p = (position as AnyNode).toVar(), covered = float(0).toVar();
        const nearWeight = weightAt(near, p).toVar();
        // Nearly every point lies in one of the squares alone.
        If(nearWeight.greaterThan(0), () => { covered.addAssign(nearWeight.mul(sample(near, p, sharp))); });
        If(nearWeight.lessThan(1), () => { covered.addAssign(float(1).sub(nearWeight).mul(weightAt(far, p)).mul(sample(far, p, sharp))); });
        return covered;
      })() as Node<"float">;
    },
    invalidate() {
      contentDirty = true;
      compileDirty = true;
    },
    plan,
    render(renderer, scene, camera) {
      plan(camera);
      planned = false;
      lastFrameRedraws = 0;
      const drawing = cascades.filter((cascade) => cascade.pending);
      if (drawing.length === 0) return;
      const target = renderer.getRenderTarget();
      const mrt = renderer.getMRT();
      const override = scene.overrideMaterial;
      const autoClear = renderer.autoClear;
      const renderObject = renderer.getRenderObjectFunction();
      try {
        scene.overrideMaterial = depthMaterial;
        renderer.setMRT(null);
        renderer.autoClear = true;
        renderer.setRenderObjectFunction((...args) => {
          own = coverColor(args[4]);
          renderer.renderObject(...args);
          own = undefined;
        });
        for (const cascade of drawing) {
          renderer.setRenderTarget(cascade.target);
          renderer.render(scene, cascade.camera);
          if (cascade.mode === "compile") {
            // Drawn only to prepare its pipelines and textures: nothing reads it until it is drawn for a placement.
            cascade.u.valid.value = 0;
            cascade.pending = false;
            redraws += 1;
            lastFrameRedraws += 1;
            continue;
          }
          const placement = cascade.placement!;
          cascade.u.center.value.set(placement.centerX, placement.centerZ);
          cascade.u.top.value = placement.top;
          cascade.u.bottom.value = placement.bottom;
          cascade.u.valid.value = 1;
          cascade.pending = false;
          redraws += 1;
          lastFrameRedraws += 1;
        }
      } finally {
        own = undefined;
        renderer.setRenderObjectFunction(renderObject);
        scene.overrideMaterial = override;
        renderer.autoClear = autoClear;
        renderer.setRenderTarget(target);
        renderer.setMRT(mrt);
      }
      if (drawing.some((cascade) => cascade.mode === "compile")) {
        compileDirty = false;
        compiledAt = performance.now() / 1000;
        return;
      }
      // Every square drawn now shows the current content.
      if (contentDirty && drawing.length === cascades.length) {
        contentDirty = false;
        contentDrawnAt = performance.now() / 1000;
      } else if (contentDirty) {
        // A recentre alone: the other square still shows the old content; draw it on the next content turn.
        contentDrawnAt = performance.now() / 1000 - CONTENT_REDRAW_SECONDS;
      }
    },
    get stats() {
      return { redraws, lastFrameRedraws };
    },
    dispose() {
      for (const remove of unregister) remove?.();
      for (const cascade of cascades) {
        cascade.target.depthTexture?.dispose();
        cascade.target.dispose();
      }
      depthMaterial.dispose();
    },
  };
}
