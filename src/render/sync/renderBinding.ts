// Render bindings (architecture §4.3, §4.9; phase 3 decision 2).
//
// A feature draws through its own `features/<name>/render.ts`, which
// default-exports `defineRenderBinding({ feature, create })`. The binding is
// its own registration unit, like the editor part: `feature.ts` never names
// it (a layer rule), so Node tools and a headless boot load features without
// three. The application entry collects `features/*/render.ts` and hands
// them to the render host, which runs them inside each world's `forge.render`
// subsystem.
//
// Gameplay code never touches three objects: a binding watches components.
// Components that come in numbers (static mesh, shape) are built on
// `actorsAdded` / `actorsRemoved`, in batches (F11); singletons (fog) are
// compared every frame in `sync`. Edits in the editor arrive through
// `actorsChanged` (phase 4). What a binding adds under the root carries its
// actor (pickTags.ts: an object's actor, an instanced batch's table, a pick
// surface), so the editor can pick it and outline it.

import type { Camera, Group, Object3D, Scene, Texture, Vector3, WebGPURenderer } from "three/webgpu";
import type { ResolvedEnvironment } from "../../engine/environment/environmentResolve.ts";
import type { QualitySettings } from "../../engine/perf/qualityProfiles.ts";
import { COMPONENT_NAME_PATTERN, SchemaDefinitionError, type ActorId, type ComponentEntry, type Services, type WorldActor, type WorldActorChange } from "../../core/index.ts";
import type { LateLayer } from "../pipeline/lateLayer.ts";
import type { PrecipitationCover } from "./precipitationCover.ts";
import type { WarmupWork } from "../host/cameraViewWarmup.ts";
import type { TerrainSurfaceCache } from "./terrainSurfaceCache.ts";
import type { TerrainSurfaceShading } from "../materials/terrainSurfaceShading.ts";
import type { SurfaceWeather } from "../materials/surfaceWeather.ts";
import type { TerrainLayerTextures } from "../materials/terrainComposite.ts";
import type { SnowCaps } from "./snowCaps.ts";
import type { FrameOutput } from "../pipeline/output.ts";
import type { WorldResources } from "../resources/worldResources.ts";
import type { CameraViews, GpuDrivenBatches } from "../gpu/gpuDriven.ts";
import type { StaticPath } from "../triangles/staticPath.ts";
import type { TriangleDrawing } from "../triangles/triangleDrawing.ts";
import type { ZoneDrawing } from "./zoneDrawing.ts";
import type { ZoneBox } from "../../engine/world/zones.ts";
import type { PuddleReflections } from "./puddleReflections.ts";
import type { UnderwaterView } from "../water/underwaterView.ts";
import type { TerrainWaterEffects } from "../water/terrainWaterEffects.ts";

/** What a binding sees of its world: read only. */
export interface RenderWorldView {
  readonly services: Services;
  actor(id: ActorId): WorldActor | undefined;
  /** Every component of a type (by name, e.g. `forge.shape`), in actor order. */
  componentsOf(type: string): ComponentEntry[];
}

/** The lights other bindings read (fog's sun tint, the sky, the Sky Light capture). */
export interface RenderLighting {
  /**
   * Ground -> sun, unit length. One shared vector: the default sun writes it
   * while it shows, the light binding writes its `atmosphereSun` light's; while
   * a World Environment is active, its true sun (below the horizon at night).
   */
  readonly sunDirection: Vector3;
}

/**
 * The World Environment's reading of the authored look this frame (Forge's
 * WES override, engine/environment/environmentResolve.ts): the sun light,
 * sky haze, moon, stars, fog, clouds, ambient and exposure it changes. Worked
 * out once per frame before any binding syncs; null renders what is authored.
 * The components are never written.
 */
export interface RenderEnvironment {
  readonly override: ResolvedEnvironment | null;
}

/**
 * The world's output transform this frame (render/sync/output.ts): tone
 * mapping, exposure, the sky dome's radiance and the quality-gated Post
 * Process, resolved before the bindings sync. Read only.
 */
export type RenderOutput = FrameOutput;

/** A prefiltered environment map (PMREM) the caller owns. */
export interface CapturedEnvironment {
  readonly texture: Texture;
  /**
   * Renders a scene into the same map again. The texture object stays, so
   * the materials that sample it keep their environment node: a new texture
   * on every capture rebuilt them (plan phase 3 step 7 measurement).
   */
  recapture(scene: Scene): void;
  dispose(): void;
}

/** Renders a scene seen from its origin into a PMREM (the Sky Light capture). */
export interface EnvironmentCapture {
  capture(scene: Scene, size: number): CapturedEnvironment;
}

export interface RenderBindingContext {
  /** Native WebGPU renderer for feature compute. Absent in forceWebGL and headless hosts. */
  readonly computeRenderer?: WebGPURenderer;
  /** The world's bounded planar capture pool. */
  readonly planarReflections?: PuddleReflections;
  readonly underwater?: UnderwaterView;
  readonly terrainWaterEffects?: TerrainWaterEffects;
  readonly modelBounds?: (guid: string) => ZoneBox | null;
  /** Prepares detached batch parts against this world's actual scene / pass. */
  readonly prepare?: (objects: readonly Object3D[], signal?: AbortSignal) => Promise<void>;
  /** The host's serial warmup queue itself, for a pass that is neither the main one nor a reflection. */
  readonly warm?: (work: WarmupWork) => Promise<void>;
  /** Bindings call this when existing actors can become unready outside actor-change hooks. */
  readonly invalidateReadiness?: () => void;
  /** The host's GPU-driven automatic LOD drawing (R9.4); absent where batches stay instanced. */
  readonly triangles?: TriangleDrawing;
  /** Which static batches take it (`render/triangles/staticPath.ts`). */
  readonly staticPath?: () => StaticPath;
  /** Static batches split by world cell of this size (m; 0 off; plan 5c R9a, `batchCells.ts`). Read when a placement is added. */
  readonly staticCellSize?: () => number;
  /** Where a camera that draws the scene (a reflection) registers its GPU-driven view (R9a step 1). */
  readonly cameraViews?: CameraViews;
  /** The host's GPU-driven batches (foliage, plan 5c F1; the CPU twin on WebGL2); absent where nothing draws (tests). */
  readonly gpuDriven?: GpuDrivenBatches;
  /** The world's zones (plan 5c R9b): static batches split by zone and register here; refreshed before any binding sees an edit. */
  readonly zones?: ZoneDrawing;
  readonly world: RenderWorldView;
  /** This world's scene: singletons set fog, background and environment here. */
  readonly scene: Scene;
  /** Parent of the objects a binding adds for actors. */
  readonly root: Group;
  /** Drawn after the scene's anti-aliasing (rain and snow, plan phase W1); absent in tests that draw none. */
  readonly late?: LateLayer;
  /** Where rain and snow are blocked (plan phase W3): `coverAt` for shaders, `invalidate` when covering content changes. */
  readonly precipitationCover?: PrecipitationCover;
  /** The WebGPU terrain surface cache (TGE.2) for terrain and its visual consumers. */
  readonly terrainSurfaceCache?: TerrainSurfaceCache;
  readonly terrainSurfaceShading?: TerrainSurfaceShading;
  /** The world's wetness and snow on static surfaces (plan phase W4): batches draw `material(source)`. Absent in tests. */
  readonly surfaceWeather?: SurfaceWeather;
  readonly snowTextures?: TerrainLayerTextures;
  /** The snow that piles up on static batches (KAR-04). Absent in tests. */
  readonly snowCaps?: SnowCaps;
  /** The host's resource cache, counted for this world. */
  readonly resources: WorldResources;
  readonly lighting: RenderLighting;
  readonly environment: RenderEnvironment;
  /** The output transform this frame; the sky reads its dome radiance here. */
  readonly output: RenderOutput;
  /** Null where there is no GPU (tests). */
  readonly capture: EnvironmentCapture | null;
  /** The effective quality settings now (profile and adaptive reductions). */
  quality(): QualitySettings;
}

export interface RenderFrame {
  /** Seconds since the last frame, as the world ticked it. */
  readonly dt: number;
  /** The camera the frame is drawn with; null before one is set. */
  readonly camera: Camera | null;
  /** The camera to cull, stream and pick LODs with: `camera`, unless culling is frozen at an earlier one (host/frozenCull.ts). */
  readonly cullCamera: Camera | null;
}

export interface RenderBindingInstance {
  /** CPU work that changes the initial shader graph. Must not wait for a draw or GPU warmup. */
  deferFirstDraw?(): boolean;
  /** The first drawn terrain's effective shading (dev measurement). */
  terrainShading?(): TerrainSurfaceShading | null;
  isActorReady?(id: ActorId): boolean;
  actorsAdded?(actors: readonly WorldActor[]): void;
  actorsRemoved?(actors: readonly WorldActor[]): void;
  /** Edited actors (the editor); without this hook the binding gets `actorsRemoved(previous)` then `actorsAdded(actor)`. */
  actorsChanged?(changes: readonly WorldActorChange[]): void;
  /** Once per frame, in the world's `renderSync` group. */
  sync?(frame: RenderFrame): void;
  dispose?(): void;
}

export interface RenderBindingDef {
  readonly kind: "renderBinding";
  /** The feature this binding draws; it runs only in worlds that install that feature. */
  readonly feature: string;
  readonly create: (ctx: RenderBindingContext) => RenderBindingInstance;
}

export function defineRenderBinding(definition: {
  readonly feature: string;
  readonly create: (ctx: RenderBindingContext) => RenderBindingInstance;
}): RenderBindingDef {
  if (!COMPONENT_NAME_PATTERN.test(definition.feature)) {
    throw new SchemaDefinitionError(`defineRenderBinding: "${definition.feature}" must be a feature id such as "forge.heightFog".`);
  }
  return Object.freeze({ kind: "renderBinding", feature: definition.feature, create: definition.create });
}
