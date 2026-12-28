// One GPU-driven batch (phase 5c step 5.1, decision 5; spike result: one
// GPU-driven path for statics and foliage). A template (its LODs, each a list
// of parts) drawn at every instance of a `GpuInstances` set:
//
// - Per view, normally three compute dispatches: reset the per-LOD counters; cull one
//   thread per instance (bounding sphere against the six planes, measured
//   distance against the cull end, LOD by distance; the same rules as the CPU
//   reference `engine/world/instanceCulling.ts`) and append its index to its
//   LOD's visible list with an atomic counter; write each draw's
//   `instanceCount` from its LOD's counter. A single placement can write its
//   counts and draw arguments in one dispatch. No CPU readback. A view whose
//   every draw the instance tiles rule out (instanceTiles.ts) dispatches
//   nothing (ALWR): a World Builder forest has ~100 batches, most of them
//   out of reach of any one view.
// - Every (LOD, part, material group) is one `drawIndexedIndirect`: a mesh
//   whose geometry shares the part's attributes and index, with its own
//   arguments (index count and first index of its group). The vertex stage
//   reads `visible[lod × capacity + instance_index]` and that instance's
//   matrix × the part's matrix replaces the model matrices through an
//   override context (the material's own position / normal nodes still run
//   in model space, as for an ordinary mesh).
// - The fade band dithers in the material (5b's screen-door threshold,
//   `detailFade.ts`), times the instance's own fade (extras.x).
// - Views (5.2): view 0 is the main camera; views 1.. are shadow views (each
//   cascade of a cascaded sun, each other directional shadow map; gpuDriven.ts
//   finds them). Every view has its own counters, visible list, arguments,
//   compute nodes and meshes. A shadow view's meshes live on layer k only
//   (`shadowViewLayer`); gpuDriven adds that layer to the shadow camera, so
//   only that shadow pass draws them and no other camera sees them. The
//   shadow pass draws with three's shared shadow material
//   (`scene.overrideMaterial`), which keeps a material's
//   `castShadowPositionNode` and `maskShadowNode` but not its context: the
//   instance transform is the position node there. A shadow view measures
//   distances from the main camera, so what the main view culls casts no
//   shadow and what it fades casts a fading one. The main view's meshes cast
//   none. Point and spot light shadows do not see GPU-driven batches.
// - Camera views (R9a step 1): a camera that draws the scene besides the
//   main one (a planar reflection's virtual camera) is a view of its own,
//   lit like the main view, with its own lists and layer
//   (`cameraViewLayer`). The main view's meshes live on `MAIN_VIEW_LAYER`,
//   not layer 0, so such a camera never draws the main camera's lists.
//   Views carry their role and layer (`GpuCullView`); a slot whose role
//   changes (a shadow view count change shifts the camera views) rebuilds.
//   A camera view's slot is readied off the frame first (`readyViews`,
//   gpuDriven.ts): a reflection has its own target formats, so its first
//   draw would otherwise compile every material's pipeline on screen.
// - Render bundle (5.3, `bundle: true`; off by default): every view's opaque
//   meshes sit in the batch's own `BundleGroup`; three records it once per
//   camera (the main camera and each shadow camera) and replays it every
//   frame. The instance counts live in the indirect arguments, so culling
//   never re-records. Measured (R3, `npm run measure:gpu-driven`): no gain
//   within noise, because three r187 refreshes every render object of a
//   material with node properties in full each frame, bundled or not
//   (`NodeMaterialObserver.needsRefresh`); the bundle saves only the
//   encoding, about a tenth of the per-draw cost. The bundle is recorded again
//   (`bundleUpdates`) only when its meshes change: a view built or rebuilt
//   (first use, instance buffers grown) or the number of views changed.
//   Transparent materials stay out of it: three executes bundles at the end
//   of the pass, after the transparent objects it draws directly, so bundled
//   transparency would draw out of order. Opaque bundled draws after a
//   non-bundled transparent surface in front of them are the known cost.
//   Nothing here records per-frame CPU state into the meshes: what changes
//   per frame is uniforms and GPU buffers.
// - The instance buffers growing keeps the compute nodes, materials and
//   meshes: their storage nodes are pointed at the new buffers (and the cull
//   pass dispatches the new capacity), so three only binds again. Building
//   them anew cost up to ~180 ms in one frame of a World Builder flight (P0).
//   A view is built only for a new role or layer.
// - Nothing batch-specific is a shader constant: the capacity and the draw
//   and LOD counts and a material's own LOD are uniforms, and the compute
//   nodes carry no name (three writes a node's name into the WGSL as a
//   comment). three keys programs by their WGSL text and Dawn its pipelines
//   by their descriptor, so batches of one source material, and its LODs,
//   share them (World Builder forests compiled ~600 pipelines on first view
//   before). The plant and surface materials keep their per-asset numbers
//   in uniforms for the same reason: a new variant met in flight compiles on
//   the GPU process and stalls frames even when three asks asynchronously.
// - WebGPU only: the WebGL2 test backend has no compute atomics or indirect
//   draws; there `gpuDriven.ts` builds the CPU twin (`cpuDrivenBatch.ts`).

import {
  BufferGeometry,
  BundleGroup,
  DoubleSide,
  IndirectStorageBufferAttribute,
  Matrix4,
  Mesh,
  StorageBufferAttribute,
  Uint32BufferAttribute,
  Vector2,
  Vector3,
  Vector4,
  type ComputeNode,
  type Material,
  type InstancedBufferAttribute,
  type Node,
  type NodeMaterial,
  type Object3D,
  type WebGPURenderer,
} from "three/webgpu";
import {
  Fn,
  If,
  Return,
  atomicAdd,
  atomicStore,
  bool,
  cameraViewMatrix,
  context,
  distance,
  dot,
  float,
  instanceIndex,
  length,
  mat3,
  max,
  modelNormalMatrix,
  modelPosition,
  modelViewPosition,
  modelWorldMatrix,
  modelWorldMatrixInverse,
  materialColor,
  overrideNodes,
  positionLocal,
  select,
  smoothstep,
  storage,
  uint,
  uniform,
  varying,
  vec4,
  vec3,
  velocity,
} from "three/tsl";
import type { Vec3 } from "../../core/schema/fields.ts";
import { SCENE_SOURCE_KEY } from "../../engine/perf/sceneCost.ts";
import {
  MAX_INSTANCE_LODS,
  NO_CULL_DISTANCE,
  type InstanceCullBatch,
  type InstanceCullView,
  type InstanceDistanceMode,
} from "../../engine/world/instanceCulling.ts";
import { CASTER_FADE_START } from "../../engine/world/shadowCasters.ts";
import { placementInstance, placesColor } from "../materials/placementColor.ts";
import { detailFadeDither } from "../materials/detailFade.ts";
import { createGpuInstances, ZONE_MASK_WORDS, type GpuInstances } from "./gpuInstances.ts";
import { occupiedLods } from "./instanceTiles.ts";
import { CullViewBuffers } from "./cullViewBuffers.ts";
import { applyGpuInstanceShading, type InstanceShading } from "./instanceShading.ts";

/** Most shadow views a batch draws into (cascades and other directional maps together). */
export const MAX_SHADOW_VIEWS = 8;
/** The layer of shadow view `view` (1-based; layer 0 stays every camera's default). */
export const shadowViewLayer = (view: number): number => view;
/**
 * The main view's layer (R9a step 1): off layer 0, so a camera that draws the
 * scene for another view (a reflection) does not draw the main camera's
 * visible lists. `gpuDriven.ts` enables it on the main camera.
 */
export const MAIN_VIEW_LAYER = MAX_SHADOW_VIEWS + 1;
/** Most camera views (cameras that draw the scene besides the main one, e.g. reflections). */
export const MAX_CAMERA_VIEWS = 4;
/** The layer of camera view `index` (0-based). */
export const cameraViewLayer = (index: number): number => MAIN_VIEW_LAYER + 1 + index;

/**
 * How a batch in a zone draws this frame (plan 5c R9b): `visible` as usual,
 * `shadow` into the shadow views only (a hidden zone that always casts),
 * `hidden` not at all (`gpuDriven.ts` skips its cull).
 */
export type ZoneMode = "visible" | "shadow" | "hidden";
/** Instanced meshes of a hidden zone that still casts: only shadow cameras have it (`gpuDriven.ts`). */
export const ZONE_SHADOW_LAYER = cameraViewLayer(MAX_CAMERA_VIEWS);
/** Instanced meshes of a hidden zone: no camera has it. */
export const ZONE_HIDDEN_LAYER = ZONE_SHADOW_LAYER + 1;
/** Precipitation cover views (plan phase W3): its top-down cameras, near and far. */
export const MAX_COVER_VIEWS = 2;
/** The layer of cover view `index` (0-based), past the shadow caster layers (16..25, shadowCasterLayers.ts). */
export const coverViewLayer = (index: number): number => 26 + index;
/**
 * Meshes drawn on the CPU that cover precipitation (static batches, shapes,
 * roads, HLOD proxies) carry this layer besides their own; only the cover
 * cameras have it.
 */
export const COVER_LAYER = 28;
/** `userData` key of a mesh that covers precipitation (keeps {@link COVER_LAYER} through layer changes). */
export const COVER_KEY = "forgePrecipitationCover";

/** Sets `object`'s one drawing layer, keeping its cover layer (plan phase W3). */
export function setDrawLayer(object: Object3D, layer: number): void {
  const mask = (1 << layer) | (object.userData[COVER_KEY] === true ? 1 << COVER_LAYER : 0);
  if (object.layers.mask !== mask) object.layers.mask = mask;
}

/** Marks a CPU-drawn mesh as covering precipitation (plan phase W3). */
export function markCover(object: Object3D): void {
  object.userData[COVER_KEY] = true;
  object.layers.enable(COVER_LAYER);
}

/**
 * Moves the slot already built for `source`'s role and layer to `index`
 * (swapping it with what is there), so a view list that changes frame to
 * frame does not rebuild its views. Both batch paths use it.
 */
export function reuseView<T extends { role: GpuCullView["role"]; layer: number }>(
  views: T[], index: number, source: Pick<GpuCullView, "role" | "layer">, create: (slot: number) => T,
): T {
  const here = views[index];
  if (!here) return views[index] = create(index);
  if (here.role === source.role && here.layer === source.layer) return here;
  const other = views.findIndex((view, at) => at > index && view.role === source.role && view.layer === source.layer);
  // A new layer must not evict a staggered cascade or a slot compiling off scene.
  // The finite set of view layers bounds this cache.
  if (other < 0) {
    const next = create(views.length);
    views.push(here);
    return views[index] = next;
  }
  views[index] = views[other]!;
  views[other] = here;
  return views[index]!;
}

/** Views drawn with three's shadow material: shadow maps and the precipitation cover. */
export const depthOnlyView = (role: GpuCullView["role"]): boolean => role === "shadow" || role === "cover";
/** The role an instance shading hook sees: the cover is a shadow to it. */
export const shadingRole = (role: GpuCullView["role"]): "main" | "shadow" | "camera" => (role === "cover" ? "shadow" : role);
export { MAX_ZONE_SLOTS, ZONE_MASK_WORDS } from "./gpuInstances.ts";

/**
 * A view as a batch draws it: `main` the main camera, `shadow` a shadow map
 * (three's shadow material, casts only), `camera` another camera that draws
 * the scene lit (a reflection), `cover` the precipitation cover's top-down
 * camera (drawn like a shadow view, only by batches that cover; plan phase
 * W3). Each view's meshes live on `layer` only.
 */
export interface GpuCullView extends InstanceCullView {
  readonly role: "main" | "shadow" | "camera" | "cover";
  readonly layer: number;
  readonly cascade?: number;
}

/** u32 arguments of one `drawIndexedIndirect`: index count, instance count, first index, base vertex, first instance. */
export const ARGS = 5;
export const WORKGROUP = 64;

/** These cull kernels already guard their own indices. Dispatch the live
 * range without three's additional count uniform and bounds check. */
export function guardedCullDispatch(node: Node, count: number): ComputeNode {
  const kernel = node.computeKernel([WORKGROUP]);
  kernel.dispatchSize = Math.max(1, count);
  return kernel;
}

export interface GpuBatchPart {
  readonly geometry: BufferGeometry;
  readonly material: Material | Material[];
  /** The part's matrix in the template. */
  readonly local: Matrix4;
  readonly name: string;
}

export interface GpuDrivenBatchOptions {
  readonly name: string;
  readonly parent: Object3D;
  /** LOD 0 first; each LOD the template's parts at that detail. */
  readonly lods: readonly (readonly GpuBatchPart[])[];
  /** The template's bounding sphere, template space (every LOD inside it). */
  readonly bounds: { readonly center: Readonly<Vec3>; readonly radius: number };
  readonly distanceMode: InstanceDistanceMode;
  /** The `?debug` scene-cost bucket (`SCENE_SOURCE_KEY`). */
  readonly source?: string;
  /** Draws into the shadow views (default true). */
  readonly castShadow?: boolean;
  /** Draws into other cameras' views (a planar reflection; default true). */
  readonly reflected?: boolean;
  /** Draws into the precipitation cover views (plan phase W3; statics, not foliage). Default false. */
  readonly precipitationCover?: boolean;
  /** Records the opaque draws in a render bundle (5.3; default false, see the header). */
  readonly bundle?: boolean;
  /** Batches with this key and parent can share draws when their shading and view settings agree. */
  readonly group?: string;
  /** Submit compatible opaque LODs of a grouped surface together, ordered by its nearest active level. */
  readonly combineOpaqueLods?: boolean;
  /** Vertex tint transition, in metres. A grouped surface can span several prototype heights. */
  readonly groundTintHeight?: number;
  readonly capacity?: number;
  /** One unfaded placement without shadow, instance shading or colour. Its draws share the source material, in the precipitation cover too. */
  readonly singlePlacement?: boolean;
  /** Optional source-slot RGB, compacted with the visible list (R7). */
  readonly instanceColors?: InstancedBufferAttribute;
  /** The host's zone masks (plan 5c R9b, `ZONE_MASK_WORDS` × 2 u32): each instance's zone slot (extras.z) is culled by them. */
  readonly zoneMasks?: StorageBufferAttribute;
  /** Per-instance shading (wind, plant response; `instanceShading.ts`), applied in every view on both paths. */
  readonly instanceShading?: InstanceShading;
  /** Enables stable per-instance distance fade offsets in this batch's shaders. */
  readonly staggeredFade?: boolean;
  /** `renderOrder` of each LOD's main draws (near LODs first: what they cover is not shaded again); default 0. */
  readonly lodOrder?: readonly number[];
}

/** The fade band and LOD starts, in measured distance (the owner applies the quality scales). */
export interface GpuBatchDistances {
  readonly fadeStart: number;
  /** Culled from here; {@link NO_CULL_DISTANCE} never. */
  readonly cullEnd: number;
  readonly fadeSpread?: number;
  readonly lodStarts: readonly number[];
  /** The shadow views' LOD starts (default the same): a coarser LOD casts. */
  readonly shadowLodStarts?: readonly number[];
}

export interface GpuDrivenBatch {
  readonly name: string;
  readonly fadeSpread: number;
  /** `gpu`: compute culling and indirect draws; `cpu`: the WebGL2 twin (CPU culling, instanced draws). */
  readonly path: "gpu" | "cpu";
  /** Draws of the last prepare (every view) that `renderer.info` does not count (all of the GPU path's, none of the CPU path's). */
  readonly uncountedDraws: number;
  readonly instances: GpuInstances;
  /** The main view's meshes under `parent`; a grouped mesh can issue several indirect draws. */
  readonly meshes: readonly Mesh[];
  /** Every view's meshes, the main view's first. */
  readonly allMeshes: readonly Mesh[];
  readonly lodCount: number;
  /** Draws one view issues: one per mesh and material pass (a transparent double-sided material draws twice). */
  readonly draws: number;
  /** Triangles one instance draws at each LOD (every pass counted, as three counts them). */
  readonly lodTriangles: readonly number[];
  /** Views the last prepare culled (the main view, its shadow views, camera views). */
  readonly views: number;
  /** Layers of the prepared views, in readCounts index order. */
  readonly viewLayers: readonly number[];
  /** Draws of the last prepare, every view (the CPU twin: only meshes with instances, as three skips empty ones). */
  readonly lastDraws: number;
  /** Times the render bundle was marked for recording again (each camera then records it once). */
  readonly bundleUpdates: number;
  setDistances(distances: GpuBatchDistances): void;
  /** Its zone's mode now (R9b; default `visible`). */
  readonly zoneMode: ZoneMode;
  setZoneMode(mode: ZoneMode): void;
  /** The CPU reference's view of this batch (bounds, distances) as the GPU culls it. */
  readonly cullBatch: InstanceCullBatch;
  /** The same for the shadow views (their LOD starts). */
  readonly shadowCullBatch: InstanceCullBatch;
  /**
   * Uploads instance changes and each view's uniforms; returns the dispatches (none for a view that draws nothing),
   * in order. `views[0]` is the main camera; shadow views are skipped without
   * `castShadow`, camera views without `reflected`; past the view limit they are ignored, and the meshes of
   * views not prepared do not draw. A slot whose role or layer changed rebuilds.
   */
  prepare(views: readonly GpuCullView[]): readonly ComputeNode[];
  /** A grouped member's main and shadow pipelines, readied without preparing its whole group. */
  prewarm?(castShadow: boolean, prepare: (objects: readonly Object3D[]) => Promise<void>): Promise<void>;
  /**
   * Compiles the prepared views' compute pipelines off the frame (P0 LOD stutter: three creates a
   * compute pipeline synchronously on its first dispatch, one per compute node). Until it settles
   * the batch dispatches nothing, so its draws keep their last (first: zero) instance counts.
   * Absent on the CPU twin.
   */
  compileCompute?(): Promise<void>;
  /**
   * Readies `views` for drawing without drawing them (a planar reflection's camera view met for the
   * first time; gpuDriven.ts): builds the slots it has none of and takes every listed slot's meshes
   * out of the scene until `attach` puts them back, so the caller compiles them off the frame. The
   * new slots' compute pipelines compile in `compute`. A slot being readied is not rebuilt for
   * another view meanwhile. Absent on the CPU twin.
   */
  readyViews?(views: readonly Pick<GpuCullView, "role" | "layer">[]): ReadiedViews;
  /** View `view`'s visible count per LOD in the last cull, read back (tests, measurements). */
  readCounts(renderer: WebGPURenderer, view?: number): Promise<number[]>;
  dispose(): void;
}

/** `GpuDrivenBatch.readyViews`' slots, out of the scene. */
export interface ReadiedViews {
  /** Each listed view's meshes, in the list's order. */
  readonly meshes: readonly (readonly Mesh[])[];
  /** Compiles the new slots' compute pipelines (after their draws: one batch at a time, not every batch at once). */
  compute(): Promise<void>;
  /** Puts the meshes back where they draw. */
  attach(): void;
}

export interface Draw {
  readonly lod: number;
  readonly part: GpuBatchPart;
  readonly material: Material;
  readonly start: number;
  readonly count: number;
}

/** Whether a batch draws into views of `role`. */
export function viewAccepted(role: GpuCullView["role"], options: Pick<GpuDrivenBatchOptions, "castShadow" | "precipitationCover" | "reflected">): boolean {
  if (role === "shadow") return options.castShadow !== false;
  if (role === "cover") return options.precipitationCover === true;
  return role !== "camera" || options.reflected !== false;
}

/** A batch's LOD starts as `view` measures them. */
export function viewLodStarts(starts: readonly number[], { lodScale = 1 }: Pick<GpuCullView, "lodScale">): readonly number[] {
  return lodScale === 1 ? starts : starts.map((start) => Math.min(NO_CULL_DISTANCE, start * lodScale));
}

/** Whether some distance draws LOD `lod` (a start at or under the one before it, or past the cull end, leaves none). */
export function lodHasRange(starts: readonly number[], lod: number, cullEnd: number): boolean {
  const from = lod === 0 ? 0 : starts[lod - 1]!;
  return from < cullEnd && (starts[lod] ?? Infinity) > from;
}

/** The part's draws: one per material group, or the whole index for a single material. */
export function partDraws(lod: number, part: GpuBatchPart): Draw[] {
  const index = part.geometry.getIndex();
  const total = index ? index.count : part.geometry.getAttribute("position").count;
  const materials = Array.isArray(part.material) ? part.material : [part.material];
  if (!Array.isArray(part.material) || part.geometry.groups.length === 0) return [{ lod, part, material: materials[0]!, start: 0, count: total }];
  return part.geometry.groups.flatMap((group) => {
    const material = materials[group.materialIndex ?? 0];
    const count = Math.min(group.count, total - group.start);
    return material && count > 0 ? [{ lod, part, material, start: group.start, count }] : [];
  });
}

/** The part's geometry for an indirect draw: its attributes and index, no groups (one material a draw). */
function indirectGeometry(source: BufferGeometry): BufferGeometry {
  const geometry = new BufferGeometry();
  for (const [name, attribute] of Object.entries(source.attributes)) geometry.setAttribute(name, attribute);
  let index = source.getIndex();
  if (!index) {
    const count = source.getAttribute("position").count;
    index = new Uint32BufferAttribute(Uint32Array.from({ length: count }, (_, i) => i), 1);
  }
  geometry.setIndex(index);
  // three sorts by it: computed once on the source, not in a frame for each view's draw.
  if (!source.boundingSphere) source.computeBoundingSphere();
  geometry.boundingSphere = source.boundingSphere;
  return geometry;
}

/** Passes three draws a material in: two for a transparent double-sided one (back faces, then front faces). */
export function drawPasses(material: Material): number {
  return material.transparent && material.side === DoubleSide && !material.forceSinglePass ? 2 : 1;
}

/** A node-material copy of `source` (a plain material through the renderer's node library). */
export function cloneNodeMaterial(renderer: WebGPURenderer, source: Material, batch: string): NodeMaterial {
  const node = (source as NodeMaterial).isNodeMaterial ? source : renderer.library.fromMaterial(source);
  if (!node) throw new Error(`gpu batch ${batch}: no node material for ${source.type}`);
  return node.clone() as NodeMaterial;
}

/** The dither mask of a fade: kept where the screen-door threshold is below `shown` (and the material's own mask). */
export function maskWithFade(material: NodeMaterial, shown: Node<"float">): void {
  const keeps = detailFadeDither.lessThan(shown);
  material.maskNode = material.maskNode ? bool(material.maskNode as Node<"bool">).and(keeps) : keeps;
  material.maskShadowNode = material.maskShadowNode ? bool(material.maskShadowNode as Node<"bool">).and(keeps) : keeps;
}

interface View {
  readonly index: number;
  role: GpuCullView["role"];
  layer: number;
  readonly counters: StorageBufferAttribute;
  readonly args: IndirectStorageBufferAttribute;
  readonly casterRadii: Vector4;
  readonly casterRadiiNode: Node<"vec4">;
  readonly casterEnds: Vector3;
  readonly casterEndsNode: Node<"vec3">;
  visible: StorageBufferAttribute | null;
  /** The storage nodes that read the instance buffers and the visible list, and the cull pass: what a growth points elsewhere. */
  bound: BoundBuffers | null;
  dispatches: ComputeNode[];
  meshes: Mesh[];
  materials: Material[];
  built: number;
  /** None of its draws show this frame: nothing reads its cull, so it is not dispatched. */
  empty: boolean;
  /**
   * Its cull was dispatched since its nodes and buffers were made. The first one always is, even while
   * the view is empty: the GPU resources it creates must not wait for the frame the view first shows in.
   */
  culled: boolean;
}

/** A storage node's buffer and element count, which three reads at bind time (neither is in the WGSL). */
interface Rebindable { value: unknown; bufferCount: number }

interface BoundBuffers {
  readonly matrix: Rebindable[];
  readonly extra: Rebindable[];
  readonly visible: Rebindable[];
  readonly cull: ComputeNode | null;
}

export function createGpuDrivenBatch(renderer: WebGPURenderer, options: GpuDrivenBatchOptions, sharedViews?: CullViewBuffers): GpuDrivenBatch {
  const cullViews = sharedViews ?? new CullViewBuffers();
  const lodCount = options.lods.length;
  if (lodCount < 1 || lodCount > MAX_INSTANCE_LODS) throw new Error(`gpu batch ${options.name}: 1 to ${MAX_INSTANCE_LODS} LODs`);
  const instances = createGpuInstances(options.capacity, options.staggeredFade);
  const draws = options.lods.flatMap((parts, lod) => parts.flatMap((part) => partDraws(lod, part)));
  const drawCount = draws.reduce((sum, draw) => sum + drawPasses(draw.material), 0);
  const lodTriangles = options.lods.map((_, lod) => draws.filter((draw) => draw.lod === lod)
    .reduce((sum, draw) => sum + Math.floor(draw.count / 3) * drawPasses(draw.material), 0));
  const drawLodBuffer = new StorageBufferAttribute(Uint32Array.from(draws.map((draw) => draw.lod)), 1);
  const maxViews = 1 + MAX_SHADOW_VIEWS + MAX_CAMERA_VIEWS + MAX_COVER_VIEWS;
  const colorBuffer = options.instanceColors ? new StorageBufferAttribute(new Float32Array(options.instanceColors.count * 4), 4) : null;
  let colorVersion = -1;

  // Uniforms every view shares (the compute passes and the materials).
  const count = uniform(0, "uint");
  const cullEnd = uniform(NO_CULL_DISTANCE);
  const lodStarts = uniform(new Vector4(NO_CULL_DISTANCE, NO_CULL_DISTANCE, NO_CULL_DISTANCE, NO_CULL_DISTANCE));
  const shadowLodStarts = uniform(new Vector4(NO_CULL_DISTANCE, NO_CULL_DISTANCE, NO_CULL_DISTANCE, NO_CULL_DISTANCE));
  const bounds = uniform(new Vector4(...options.bounds.center, options.bounds.radius));
  const fade = uniform(new Vector2(NO_CULL_DISTANCE * 0.5, NO_CULL_DISTANCE));
  const fadeSpread = uniform(0);
  const capacityNode = uniform(instances.capacity, "uint");
  const lodCountNode = uniform(lodCount, "uint");
  const drawsNode = uniform(draws.length, "uint");
  /** The draws carry the placement in their own matrix and keep the source material; a shadow view would need its caster fade. */
  const placed = options.singlePlacement === true && options.castShadow === false;
  // Grounded road chunks share the terrain origin. Their actual centres can
  // be kilometres from that origin, making the tile test alone very loose.
  const placement = new Matrix4(), centre = new Vector3();
  const inView = (planes: ArrayLike<number>, radius: number) => {
    for (let p = 0; p < 24; p += 4) {
      if (planes[p]! * centre.x + planes[p + 1]! * centre.y + planes[p + 2]! * centre.z + planes[p + 3]! < -radius) return false;
    }
    return true;
  };
  const scaled = options.distanceMode === "scaled";
  let distances: GpuBatchDistances = { fadeStart: NO_CULL_DISTANCE, cullEnd: NO_CULL_DISTANCE, lodStarts: [] };

  const views: View[] = [];
  let prepared = 0;
  let lastDraws = 0;
  let zoneMode: ZoneMode = "visible";
  let bundleUpdates = 0;
  let bundleDirty = false;
  /** Compute compilations under way (`compileCompute`): no dispatch meanwhile. */
  let computeCompiling = 0;
  const bundle = options.bundle === true ? new BundleGroup() : null;
  if (bundle) {
    bundle.name = `${options.name} bundle`;
    options.parent.add(bundle);
  }

  const createView = (index: number): View => {
    const argsArray = new Uint32Array(draws.length * ARGS);
    draws.forEach((draw, at) => { argsArray[at * ARGS] = draw.count; argsArray[at * ARGS + 2] = draw.start; });
    const casterRadii = new Vector4(), casterEnds = new Vector3();
    return {
      index, role: "main", layer: MAIN_VIEW_LAYER,
      counters: new StorageBufferAttribute(new Uint32Array(lodCount), 1),
      args: new IndirectStorageBufferAttribute(argsArray, 1),
      casterRadii, casterRadiiNode: uniform(casterRadii), casterEnds, casterEndsNode: uniform(casterEnds),
      visible: null, bound: null, dispatches: [], meshes: [], materials: [], built: -1, empty: false, culled: false,
    };
  };

  const releaseView = (view: View): void => {
    for (const mesh of view.meshes) { mesh.removeFromParent(); mesh.geometry.dispose(); }
    for (const material of view.materials) material.dispose();
    for (const node of view.dispatches) node.dispose();
    view.visible?.dispose();
    view.meshes = []; view.materials = []; view.dispatches = []; view.visible = null; view.bound = null; view.built = -1; view.culled = false;
    bundleDirty = true;
  };

  /** (Re)binds everything of one view that reads the instance buffers. */
  const buildView = (view: View): void => {
    releaseView(view);
    const shadow = depthOnlyView(view.role);
    const capacity = instances.capacity;
    const visibleBuffer = new StorageBufferAttribute(new Uint32Array(capacity * lodCount), 1);
    view.visible = visibleBuffer;
    const inputs = cullViews.read(view.layer);
    const origin = inputs.renderOrigin;
    const matrixRead = storage(instances.matrixBuffer, "mat4", capacity).toReadOnly();
    const extraRead = storage(instances.extraBuffer, "vec4", capacity).toReadOnly();
    const visibleRead = storage(visibleBuffer, "uint", capacity * lodCount).toReadOnly();
    const measure = (matrix: Node<"mat4">, eye: Node<"vec3"> = origin): { origin: Node<"vec3">; scale: Node<"float">; measured: Node<"float"> } => {
      const scale = max(max(length(matrix.mul(vec4(1, 0, 0, 0)).xyz), length(matrix.mul(vec4(0, 1, 0, 0)).xyz)), length(matrix.mul(vec4(0, 0, 1, 0)).xyz));
      const at = matrix.mul(vec4(0, 0, 0, 1)).xyz;
      const raw = distance(at, eye);
      return { origin: at, scale, measured: scaled ? raw.div(max(scale, 1e-6)) : raw };
    };
    const label = view.role === "main" ? options.name : `${options.name} ${view.role}${view.index}`;

    const visibleWrite = storage(visibleBuffer, "uint", capacity * lodCount);
    const matrixCull = storage(instances.matrixBuffer, "mat4", capacity).toReadOnly();
    const extraCull = storage(instances.extraBuffer, "vec4", capacity).toReadOnly();
    const zoneMasks = options.zoneMasks ? storage(options.zoneMasks, "uint", ZONE_MASK_WORDS * 2).toReadOnly() : null;
    const drawLod = storage(drawLodBuffer, "uint", draws.length).toReadOnly();
    const args = storage(view.args, "uint", draws.length * ARGS);
    const classify = (index: Node<"uint">) => {
      const matrix = matrixCull.element(index).toVar();
      const { scale, measured } = measure(matrix, inputs.origin);
      const radius = bounds.w.mul(scale).toVar();
      if (shadow) If(radius.lessThan(view.casterRadiiNode.x), () => { Return(); });
      const distanceVar = measured.toVar();
      const center = matrix.mul(vec4(bounds.xyz, 1)).xyz.toVar();
      const reach = radius.negate().toVar();
      let inside: Node<"bool"> = bool(true);
      for (let plane = 0; plane < 6; plane += 1) {
        const p = inputs.planes.element(plane);
        inside = inside.and(dot(p.xyz, center).add(p.w).greaterThanEqual(reach));
      }
      const end = options.staggeredFade ? cullEnd.sub(extraCull.element(index).w.mul(fadeSpread)) : cullEnd;
      let keep: Node<"bool"> = inside.and(distanceVar.lessThan(end));
      if (zoneMasks) {
        // R9b: the instance's zone draws in this view (shadow views read the casting mask).
        const zone = uint(extraCull.element(index).z).toVar();
        const word = zoneMasks.element(zone.shiftRight(uint(5)).add(uint(shadow ? ZONE_MASK_WORDS : 0)));
        keep = keep.and(word.shiftRight(zone.bitAnd(uint(31))).bitAnd(uint(1)).equal(uint(1)));
      }
      const pickLod = () => {
        let lod: Node<"uint"> = uint(0);
        const starts = shadow ? shadowLodStarts : lodStarts;
        const lodDistance = distanceVar.mul(inputs.lodDistance);
        for (let k = 0; k < lodCount - 1; k += 1) lod = lod.add(select(lodDistance.greaterThanEqual([starts.x, starts.y, starts.z][k]!), uint(1), uint(0)));
        return lod.toVar();
      };
      return { keep, pickLod };
    };

    let cull: ComputeNode | null = null;
    if (options.singlePlacement && !shadow) {
      // Every lane evaluates slot zero. Its material reads no visible list.
      // Each counter and draw has exactly one writer, even for a rejected slot.
      const counts = storage(view.counters, "uint", lodCount);
      const single = Fn(() => {
        const { keep, pickLod } = classify(uint(0));
        const selected = select(count.greaterThan(uint(0)).and(keep), pickLod(), lodCountNode).toVar();
        If(instanceIndex.lessThan(lodCountNode), () => {
          counts.element(instanceIndex).assign(select(instanceIndex.equal(selected), uint(1), uint(0)));
        });
        If(instanceIndex.lessThan(drawsNode), () => {
          const matches = drawLod.element(instanceIndex).equal(selected);
          args.element(instanceIndex.mul(uint(ARGS)).add(uint(1))).assign(select(matches, uint(1), uint(0)));
        });
      })().compute(Math.max(lodCount, draws.length), [WORKGROUP]);
      view.dispatches = [single];
    } else {
      const counters = storage(view.counters, "uint", lodCount).toAtomic();
      const reset = guardedCullDispatch(Fn(() => {
        If(instanceIndex.lessThan(lodCountNode), () => { atomicStore(counters.element(instanceIndex), uint(0)); });
      })(), lodCount);
      cull = guardedCullDispatch(Fn(() => {
        If(instanceIndex.greaterThanEqual(count), () => { Return(); });
        const { keep, pickLod } = classify(instanceIndex);
        If(keep, () => {
          const lodVar = pickLod();
          const slot = atomicAdd(counters.element(lodVar), uint(1)).toVar();
          visibleWrite.element(lodVar.mul(capacityNode).add(slot)).assign(instanceIndex);
        });
      })(), instances.count);
      const countersRead = storage(view.counters, "uint", lodCount).toReadOnly();
      const writeArgs = guardedCullDispatch(Fn(() => {
        If(instanceIndex.lessThan(drawsNode), () => {
          args.element(instanceIndex.mul(uint(ARGS)).add(uint(1))).assign(countersRead.element(drawLod.element(instanceIndex)));
        });
      })(), draws.length);
      view.dispatches = [reset, cull, writeArgs];
    }
    const bound: BoundBuffers = { matrix: [matrixRead, matrixCull], extra: [extraRead, extraCull], visible: [visibleRead, visibleWrite], cull };
    view.bound = bound;

    const sources = new Map<string, NodeMaterial>();
    draws.forEach((draw, index) => {
      const key = `${draw.lod}/${options.lods[draw.lod]!.indexOf(draw.part)}/${draw.material.uuid}`;
      // A grounded road chunk still uses indirect culling and LOD selection,
      // but the selected instance is always slot zero. Let three reuse one
      // material across chunks and LODs instead of building a graph per draw.
      // The source owns that material; only clones go into view.materials. The precipitation
      // cover's views too: a clone per chunk and LOD built 6-8 graphs in one frame, 20-50 ms (Yuzey.7).
      let material = sources.get(key);
      if (!material && !placed) {
        material = cloneNodeMaterial(renderer, draw.material, options.name);
        // The vertex's instance: its LOD's visible list at instance_index; the fragment reads it flat.
        // The LOD is a uniform: a part's LOD clones share one program and pipeline (P0, first use).
        const slot = varying(visibleRead.element(uniform(draw.lod, "uint").mul(capacityNode).add(instanceIndex)), "vForgeGpuInstance");
        const instanceMatrix = matrixRead.element(slot);
        const world = instanceMatrix.mul(uniform(draw.part.local.clone()));
        if (options.instanceShading) {
          applyGpuInstanceShading(options.instanceShading, material, shadingRole(view.role), {
            instance: instanceMatrix, world, scale: measure(instanceMatrix).scale, extraY: extraRead.element(slot).y, partLocal: draw.part.local,
          });
        }
        if (shadow) {
          // The shadow material keeps only the position: the instance's world position, back in the mesh's own space.
          const local = (material.castShadowPositionNode as Node<"vec3"> | null) ?? (material.positionNode as Node<"vec3"> | null) ?? positionLocal;
          material.castShadowPositionNode = modelWorldMatrixInverse.mul(world.mul(vec4(local, 1))).xyz;
        } else {
          const color = colorBuffer ? varying(storage(colorBuffer, "vec4", colorBuffer.count).toReadOnly().element(slot).xyz) : null;
          const worldPosition = world.mul(vec4(0, 0, 0, 1)).xyz;
          material.contextNode = context(overrideNodes([
            [modelWorldMatrix, world],
            [modelWorldMatrixInverse, world.inverse()],
            [modelNormalMatrix, mat3(world).inverse().transpose()],
            [modelPosition, worldPosition],
            [modelViewPosition, cameraViewMatrix.mul(vec4(worldPosition, 1)).xyz],
            [velocity.previousModelWorldMatrix, world],
            // A material that places the colour itself reads it from here (placementColor.ts).
            ...(color ? [[placementInstance, color] as [Node, Node]] : []),
          ]), (material.contextNode as unknown as { getFlowContextData(): Record<string, unknown> } | null)?.getFlowContextData() ?? {});
          if (color && !placesColor(draw.material)) material.colorNode = vec3((material.colorNode as Node<"vec3"> | null) ?? materialColor.rgb).mul(color);
        }
        const placement = measure(instanceMatrix);
        const fadeDistance = options.staggeredFade ? placement.measured.add(extraRead.element(slot).w.mul(fadeSpread)) : placement.measured;
        let opacity = float(1).sub(smoothstep(fade.x, fade.y, fadeDistance)).mul(extraRead.element(slot).x);
        if (shadow) {
          const radius = bounds.w.mul(placement.scale);
          const { y: second, z: third, w: fourth } = view.casterRadiiNode;
          const { x, y, z } = view.casterEndsNode;
          const end = select(radius.lessThan(second), x,
            select(radius.lessThan(third), y, select(radius.lessThan(fourth), z, float(NO_CULL_DISTANCE))));
          opacity = opacity.mul(float(1).sub(smoothstep(end.mul(CASTER_FADE_START), end, distance(placement.origin, origin))));
        }
        const shown = varying(opacity, "vForgeGpuFade");
        maskWithFade(material, shown);
        sources.set(key, material);
        view.materials.push(material);
      }
      // One geometry object per draw (the indirect offset is the geometry's), sharing the part's buffers.
      const geometry = indirectGeometry(draw.part.geometry);
      geometry.setIndirect(view.args, index * ARGS * 4);
      const mesh = new Mesh(geometry, material ?? draw.material);
      mesh.name = `${label}/lod${draw.lod}/${draw.part.name}`;
      mesh.frustumCulled = false;
      mesh.castShadow = shadow;
      mesh.receiveShadow = !shadow;
      mesh.matrixAutoUpdate = false;
      mesh.layers.set(view.layer);
      if (!shadow) mesh.renderOrder = options.lodOrder?.[draw.lod] ?? 0;
      if (options.source !== undefined) mesh.userData[SCENE_SOURCE_KEY] = options.source;
      (bundle && !mesh.material.transparent ? bundle : options.parent).add(mesh);
      view.meshes.push(mesh);
    });
    view.built = instances.generation;
  };

  /** The instance buffers grew: the view's nodes read the new ones, and a visible list of the new capacity. */
  const rebindView = (view: View, bound: BoundBuffers): void => {
    const capacity = instances.capacity;
    const visibleBuffer = new StorageBufferAttribute(new Uint32Array(capacity * lodCount), 1);
    const point = (nodes: Rebindable[], value: StorageBufferAttribute, count: number) => {
      for (const node of nodes) { node.value = value; node.bufferCount = count; }
    };
    point(bound.matrix, instances.matrixBuffer, capacity);
    point(bound.extra, instances.extraBuffer, capacity);
    point(bound.visible, visibleBuffer, capacity * lodCount);
    view.visible?.dispose();
    view.visible = visibleBuffer;
    view.built = instances.generation;
    view.culled = false;
    // A recorded bundle holds the old bind groups.
    bundleDirty = true;
  };

  const batch: GpuDrivenBatch = {
    name: options.name,
    path: "gpu",
    get uncountedDraws() { return lastDraws; },
    instances,
    get meshes() { return views[0]?.meshes ?? []; },
    get allMeshes() { return views.flatMap((view) => view.meshes); },
    lodCount,
    draws: drawCount,
    lodTriangles,
    get views() { return prepared; },
    get viewLayers() { return views.slice(0, prepared).map(view => view.layer); },
    get lastDraws() { return lastDraws; },
    get bundleUpdates() { return bundleUpdates; },
    get zoneMode() { return zoneMode; },
    setZoneMode(mode) {
      zoneMode = mode;
      // Hidden: no cull runs, so nothing else would hide the last frame's draws.
      if (mode === "hidden") for (const view of views) for (const mesh of view.meshes) mesh.visible = false;
    },
    setDistances(next) {
      if (next.lodStarts.length !== lodCount - 1 || (next.shadowLodStarts ?? next.lodStarts).length !== lodCount - 1) throw new Error(`gpu batch ${options.name}: ${lodCount - 1} LOD starts`);
      distances = next;
      const end = Math.min(next.cullEnd, NO_CULL_DISTANCE);
      cullEnd.value = end;
      fadeSpread.value = next.fadeSpread ?? 0;
      // A band without width is a hard cut at the end: the compute pass culls there already.
      fade.value.set(Math.min(next.fadeStart, end * 0.999999), end);
      const four = (starts: readonly number[]) => [0, 1, 2, 3].map((k) => starts[k] ?? NO_CULL_DISTANCE) as [number, number, number, number];
      lodStarts.value.set(...four(next.lodStarts));
      shadowLodStarts.value.set(...four(next.shadowLodStarts ?? next.lodStarts));
    },
    get cullBatch() {
      return { center: options.bounds.center, radius: options.bounds.radius, distanceMode: options.distanceMode, cullEnd: Math.min(distances.cullEnd, NO_CULL_DISTANCE), lodStarts: distances.lodStarts };
    },
    get shadowCullBatch() { return { ...batch.cullBatch, lodStarts: distances.shadowLodStarts ?? distances.lodStarts }; },
    get fadeSpread() { return options.staggeredFade ? distances.fadeSpread ?? 0 : 0; },
    prepare(list) {
      if (!sharedViews) cullViews.update(list);
      if (colorBuffer && options.instanceColors && colorVersion !== options.instanceColors.version) {
        for (let i = 0; i < options.instanceColors.count; i += 1) colorBuffer.setXYZW(i, options.instanceColors.getX(i), options.instanceColors.getY(i), options.instanceColors.getZ(i), 1);
        colorBuffer.needsUpdate = true; colorVersion = options.instanceColors.version;
      }
      instances.flush(renderer);
      count.value = instances.count;
      // Every view drawn this frame is built or bound below for this capacity; the others are hidden.
      capacityNode.value = instances.capacity;
      const accepted = list.filter((view) => viewAccepted(view.role, options)).slice(0, maxViews);
      const next = accepted.length;
      if (next !== prepared) bundleDirty = true;
      prepared = next;
      const dispatches: ComputeNode[] = [];
      lastDraws = 0;
      let radius = 0;
      if (placed) {
        placement.fromArray(instances.matrixBuffer.array);
        centre.fromArray(options.bounds.center).applyMatrix4(placement);
        const scale = placement.getMaxScaleOnAxis();
        // Leave edge cases to the GPU, including cancellation of large translations.
        const slack = 0.05 + 1e-5 * (scale * (options.bounds.radius + Math.hypot(...options.bounds.center)) + centre.length());
        radius = options.bounds.radius * scale + slack;
      }
      for (let index = 0; index < prepared; index += 1) {
        const source = accepted[index]!;
        const view = reuseView(views, index, source, createView);
        if (!view.bound || view.role !== source.role || view.layer !== source.layer) {
          view.role = source.role; view.layer = source.layer;
          buildView(view);
        } else if (view.built !== instances.generation) {
          rebindView(view, view.bound);
        }
        if (view.bound?.cull) view.bound.cull.dispatchSize = Math.max(1, instances.count);
        const profile = source.casterProfile;
        const threshold = (index: number) => (profile?.texels[index] ?? 0) * (profile?.minTexels ?? 0);
        view.casterRadii.set(source.minCasterRadius ?? 0, threshold(1), threshold(2), threshold(3));
        view.casterEnds.set(profile?.splits[0] ?? NO_CULL_DISTANCE, profile?.splits[1] ?? NO_CULL_DISTANCE, profile?.splits[2] ?? NO_CULL_DISTANCE);
        // A zone that only casts draws its shadow views (R9b).
        const shown = (zoneMode !== "shadow" || depthOnlyView(view.role)) && (!placed || inView(source.planes, radius));
        const starts = viewLodStarts(depthOnlyView(view.role) ? distances.shadowLodStarts ?? distances.lodStarts : distances.lodStarts, source);
        // The LODs this view can draw at all (instanceTiles.ts): the others' draws are empty, three skips them.
        const occupied = shown ? occupiedLods(instances.tiles(), source.planes, source.origin, options.bounds, scaled, starts, Math.min(distances.cullEnd, NO_CULL_DISTANCE), lodCount, source.minCasterRadius) : 0;
        view.empty = true;
        view.meshes.forEach((mesh, at) => {
          const { lod, material, part } = draws[at]!;
          if (placed) {
            mesh.matrix.multiplyMatrices(placement, part.local);
            mesh.matrixWorldNeedsUpdate = true;
          }
          const visible = shown && ((occupied >> lod) & 1) === 1 && lodHasRange(starts, lod, distances.cullEnd);
          // A recorded bundle does not see its meshes come and go (5.3).
          if (bundle && visible !== mesh.visible && mesh.parent === bundle) bundleDirty = true;
          mesh.visible = visible;
          if (mesh.visible) { lastDraws += drawPasses(material); view.empty = false; }
        });
        if (computeCompiling === 0 && (!view.empty || !view.culled)) {
          view.culled = true;
          dispatches.push(...view.dispatches);
        }
      }
      for (let index = prepared; index < views.length; index += 1) for (const mesh of views[index]!.meshes) mesh.visible = false;
      if (bundle && bundleDirty) { bundle.needsUpdate = true; bundleUpdates += 1; }
      bundleDirty = false;
      return dispatches;
    },
    async compileCompute() {
      const compiled = views.slice(0, prepared);
      const nodes = compiled.flatMap((view) => view.dispatches);
      if (nodes.length === 0) return;
      // The prepare this follows (prewarmBatch.ts) dispatched nothing.
      for (const view of compiled) view.culled = false;
      computeCompiling += 1;
      try {
        await renderer.compileComputeAsync(nodes);
      } finally {
        computeCompiling -= 1;
      }
    },
    readyViews(list) {
      const fresh: View[] = [];
      const slots = list.map((source) => {
        const known = views.find((view) => view.bound && view.role === source.role && view.layer === source.layer);
        if (known) return known;
        // Past every prepared slot: hidden until a prepare lists its view.
        const view = createView(views.length);
        view.role = source.role; view.layer = source.layer;
        views.push(view);
        buildView(view);
        fresh.push(view);
        return view;
      });
      const meshes = slots.map((view) => [...view.meshes]);
      for (const mesh of meshes.flat()) mesh.removeFromParent();
      const nodes = fresh.flatMap((view) => view.dispatches);
      return {
        meshes,
        compute: () => (nodes.length > 0 ? renderer.compileComputeAsync(nodes).then(() => undefined) : Promise.resolve()),
        attach() {
          // Where buildView put them; a mesh its slot released meanwhile stays out.
          const current = new Set(slots.flatMap((view) => view.meshes));
          for (const mesh of meshes.flat()) {
            if (!current.has(mesh) || mesh.parent) continue;
            (bundle && !(mesh.material as Material).transparent ? bundle : options.parent).add(mesh);
          }
          bundleDirty = true;
        },
      };
    },
    async readCounts(target, view = 0) {
      const source = views[view];
      if (!source || source.empty) return new Array<number>(lodCount).fill(0);
      const buffer = await target.getArrayBufferAsync(source.counters);
      return Array.from(new Uint32Array(buffer).slice(0, lodCount));
    },
    dispose() {
      for (const view of views) { releaseView(view); view.args.dispose(); view.counters.dispose(); }
      views.length = 0;
      bundle?.removeFromParent();
      instances.dispose();
      if (!sharedViews) cullViews.dispose();
      drawLodBuffer.dispose();
      colorBuffer?.dispose();
    },
  };
  return batch;
}
