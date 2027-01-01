// The `forge.render` subsystem (architecture §4.7, §4.9): the render host
// installs one into every world it draws. It owns the world's scene, runs the
// collected render bindings of the features the world installed (batched
// `actorsAdded` / `actorsRemoved`, `sync` each frame in `renderSync`) and
// counts the world's resources in the host's cache. Disposing the world
// releases those counts and nothing else: another world's resources stay.
// The host draws the world's precipitation cover and terrain surface cache
// before presenting the scene.
//
// An edit in the editor (`actorsChanged`) reaches each binding through its
// own hook, or as removed (the previous actors) + added without one.
//
// Each frame, before the bindings: the World Environment override is
// resolved (environment.ts), then the default sun is drawn with it and the
// output transform (tone mapping, exposure, the gated Post Process) is
// resolved (output.ts).
//
// A headless boot (Node, check:projects) installs no such subsystem, so the
// world runs without render.

import { Group, Scene, Vector3, type Camera, type Object3D, type WebGPURenderer } from "three/webgpu";
import type { WarmupWork } from "../host/cameraViewWarmup.ts";
import type { QualitySettings } from "../../engine/perf/qualityProfiles.ts";
import { defineFeature, defineSubsystem, LevelSettingsKey, type ActorId, type FeatureDef, type LevelSettings, type SubsystemContext } from "../../core/index.ts";
import { createLateLayer, type LateLayer } from "../pipeline/lateLayer.ts";
import type { ResourceCache } from "../resources/resourceCache.ts";
import type { SurfaceMaterials } from "../resources/surfaceMaterials.ts";
import type { TerrainSource } from "../resources/terrains.ts";
import type { TextureSource } from "../resources/textures.ts";
import { createWorldResources, type JsonAssetSource, type ModelSource, type WorldResources } from "../resources/worldResources.ts";
import type { CameraViews, CoverViewSource, GpuDrivenBatches } from "../gpu/gpuDriven.ts";
import { WorldEnvironmentKey } from "../../engine/environment/worldEnvironmentRuntime.ts";
import { createPrecipitationCover, type PrecipitationCover } from "./precipitationCover.ts";
import { createTerrainSurfaceCache, type TerrainSurfaceCache } from "./terrainSurfaceCache.ts";
import type { TerrainSurfaceShading } from "../materials/terrainSurfaceShading.ts";
import type { TerrainLayerTextures } from "../materials/terrainComposite.ts";
import { createSurfaceWeather, type SurfaceWeather } from "../materials/surfaceWeather.ts";
import { createSnowCaps, type SnowCaps } from "./snowCaps.ts";
import { resolveWorldWind } from "../../engine/environment/worldWind.ts";
import { livePrecipitation } from "../../engine/environment/precipitation.ts";
import type { StaticPath } from "../triangles/staticPath.ts";
import type { TriangleDrawing } from "../triangles/triangleDrawing.ts";
import { createDefaultLighting } from "./defaultLighting.ts";
import { createZoneDrawing, type ZoneDrawing } from "./zoneDrawing.ts";
import { createHlodProxies, type HlodProxies } from "./hlodProxies.ts";
import { HlodSourceKey } from "../../engine/world/hlod.ts";
import { PortalSidesKey } from "../../engine/world/zones.ts";
import { RenderReadinessKey } from "../../engine/world/renderReadiness.ts";
import { createEnvironmentOverride } from "./environment.ts";
import { createOutputState } from "./output.ts";
import { sceneShadowQuality, sceneShadowsEnabled } from "./sceneShadows.ts";
import type { EnvironmentCapture, RenderBindingDef, RenderBindingInstance, RenderOutput, RenderWorldView } from "./renderBinding.ts";
import type { ZoneBox } from "../../engine/world/zones.ts";
import { PuddleReflections } from "./puddleReflections.ts";
import { createUnderwaterView, type UnderwaterView } from "../water/underwaterView.ts";
import { createTerrainWaterEffects } from "../water/terrainWaterEffects.ts";

export const RENDER_FEATURE_ID = "forge.render";

/** A world as the host draws it. */
export interface RenderWorld {
  readonly name: string;
  readonly scene: Scene;
  readonly root: Group;
  readonly resources: WorldResources;
  deferFirstDraw?(): boolean;
  /** The output transform the frame is presented with, resolved each frame. */
  readonly output: RenderOutput;
  /** Absent in older host adapters means on. This world's authored scene gate. */
  readonly shadowsEnabled?: boolean;
  /** The level's settings now (view distance, load range); absent before a level is assembled. */
  readonly levelSettings?: () => LevelSettings | undefined;
  /** Its zones (plan 5c R9b): the host updates them once a frame, before the cull. */
  readonly zones?: ZoneDrawing;
  /** What is drawn over the scene after its anti-aliasing (plan phase W1). */
  readonly late?: LateLayer;
  /** Where rain and snow are blocked (plan phase W3); the host draws it after the cull. */
  readonly cover?: PrecipitationCover;
  readonly terrainSurface?: TerrainSurfaceCache;
  readonly terrainShading?: TerrainSurfaceShading | null;
  /** Wetness and snow on its static surfaces (plan phase W4). */
  readonly surfaceWeather?: SurfaceWeather;
  readonly snowCaps?: SnowCaps;
  readonly underwater?: UnderwaterView;
  readonly planarCaptureCount?: () => number;
}

export interface RenderFeatureOptions {
  readonly computeRenderer?: WebGPURenderer;
  readonly buildingStreaming?: boolean;
  /** The renderer keeps a reversed (float) depth buffer: the late layer reads the scene's depth. */
  readonly reversedDepth?: boolean;
  readonly modelBounds?: (guid: string) => ZoneBox | null;
  readonly prepare?: (objects: readonly Object3D[], scene: Scene, signal?: AbortSignal) => Promise<void>;
  /** The same queue's other passes (a planar reflection's first capture, a material's planar variant; cameraViewWarmup.ts). */
  readonly warm?: (work: WarmupWork) => Promise<void>;
  /** The GPU-driven automatic LOD drawing static batches may take (R9.4). */
  readonly triangles?: TriangleDrawing;
  readonly staticPath?: () => StaticPath;
  readonly terrainSurfaceShading?: TerrainSurfaceShading;
  readonly staticCellSize?: () => number;
  /** Cameras that draw the scene register their GPU-driven views here (R9a step 1). */
  readonly cameraViews?: CameraViews;
  /** The precipitation cover's cameras join the GPU-driven cull here (plan phase W3). */
  readonly coverViews?: { addCover(source: CoverViewSource): () => void };
  /** The renderer is WebGPU (texture rows run top-down); false or absent: WebGL2. */
  readonly webgpu?: boolean;
  /** GPU-driven batches (foliage, plan 5c F1); absent in tests that draw none. */
  readonly gpuDriven?: GpuDrivenBatches;
  readonly cache: ResourceCache;
  readonly models: ModelSource;
  /** `forge.material` assets; absent in tests that draw none. */
  readonly materials?: SurfaceMaterials;
  readonly snowTextures?: TerrainLayerTextures;
  /** `forge.terrain` data; absent in tests that draw none. */
  readonly terrains?: TerrainSource;
  readonly textures?: TextureSource;
  /** JSON asset documents (`forge.foliageType`); absent in tests that read none. */
  readonly jsonAssets?: JsonAssetSource;
  readonly bindings: readonly RenderBindingDef[];
  /** The world's features: a binding runs only when its feature is installed. */
  readonly features: readonly FeatureDef[];
  /** For messages and the cache owner. */
  readonly name: string;
  /** The camera frames are drawn with (follow shadows, cascades). */
  readonly camera: () => Camera | null;
  /** The camera they are culled with, when it can differ (`RenderFrame.cullCamera`); default `camera`. */
  readonly cullCamera?: () => Camera | null;
  /** The effective quality settings now. */
  readonly quality: () => QualitySettings;
  /** The quality profile's view distance multiplier now (HLOD layer switch, plan 5c R8.3); 1 when absent. */
  readonly viewDistanceMultiplier?: () => number;
  /** The Sky Light capture; absent where there is no GPU (tests). */
  readonly capture?: EnvironmentCapture;
  /** The world's scene exists (the host presents it). */
  readonly attach?: (world: RenderWorld) => void;
  /** The world is going away. */
  readonly detach?: (world: RenderWorld) => void;
}

export function createRenderFeature(options: RenderFeatureOptions): FeatureDef {
  const installed = new Set(options.features.map((feature) => feature.id));
  const bindings = options.bindings.filter((binding) => installed.has(binding.feature));
  const subsystem = defineSubsystem({
    id: RENDER_FEATURE_ID,
    tickGroups: ["renderSync"],
    // The editor's viewport draws with it too (plan phase 4).
    inEditor: true,
    create(ctx: SubsystemContext) {
      const scene = new Scene();
      const root = new Group();
      root.name = "actors";
      scene.add(root);
      const planarReflections = new PuddleReflections(root, undefined, options.cameraViews, options.warm);
      const underwater = installed.has("forge.water") ? createUnderwaterView() : undefined;
      const terrainWaterEffects = installed.has("forge.water") ? createTerrainWaterEffects(options.webgpu) : undefined;
      const checkWater = () => {
        if (terrainWaterEffects && !terrainWaterEffects.snowMask &&
          (ctx.componentsOf("forge.river").length || ctx.componentsOf("forge.lake").length)) terrainWaterEffects.enableSnowLines();
      };
      const late = createLateLayer(options.reversedDepth === true);
      // Plan phase W3: drawn only while rain or snow falls or the surface is wet or snowy.
      const cover = createPrecipitationCover({
        reversedDepth: options.reversedDepth === true,
        webgpu: options.webgpu === true,
        ...(options.coverViews ? { coverViews: options.coverViews } : {}),
        wanted: () => {
          const controller = ctx.services.get(WorldEnvironmentKey)?.controller;
          const state = controller?.current();
          if (!controller || !state) return false;
          const falling = controller.precipitation();
          return falling.rain > 0 || falling.snow > 0 || state.surface.wetness > 0 || state.surface.snowCoverage > 0;
        },
        possible: () => ctx.services.get(WorldEnvironmentKey)?.controller.current() != null,
      });
      const terrainSurface = options.webgpu && installed.has("forge.terrain")
        ? createTerrainSurfaceCache({ webgpu: true, resolution: options.quality().terrainSurfaceResolution })
        : undefined;
      // Plan phase W4: every static surface of the world takes the wetness and snow, sheltered by the cover.
      const surfaceWeather = createSurfaceWeather((position, sharp) => cover.coverAt(position, sharp), terrainSurface?.sample, options.snowTextures, terrainWaterEffects);
      const resources = createWorldResources(options.cache, options.name, options.models, options.materials ?? null, options.terrains ?? null, options.textures ?? null, options.jsonAssets ?? null);
      const view: RenderWorldView = {
        services: ctx.services,
        actor: (id) => ctx.actor(id),
        componentsOf: (type) => ctx.componentsOf(type),
      };
      const lighting = createDefaultLighting(scene, view);
      const environment = createEnvironmentOverride(view, lighting);
      const outputState = createOutputState(view);
      const output = outputState.output;
      const effectiveQuality = sceneShadowQuality(view, options.quality);
      const zones = createZoneDrawing(view, options.buildingStreaming ? options.viewDistanceMultiplier ?? (() => 1) : undefined);
      const cameraPosition = new Vector3();
      ctx.services.provide(PortalSidesKey, zones);
      let readinessRevision = 0;
      const invalidateReadiness = () => { readinessRevision += 1; };
      // LOD preprocessing can outlast every queued shader (notably road
      // chunks). Keep Play waiting until the batch can enqueue its draws.
      // A rejected LOD can still fall back to instancing, so it isn't an
      // asset failure.
      const drawing = options.triangles;
      const triangles: TriangleDrawing | undefined = drawing && {
        async prepare(...args) {
          const done = resources.busy();
          try { return await drawing.prepare(...args); }
          finally { done(); }
        },
        indirect: drawing.indirect,
        lodsOf: (geometry) => drawing.lodsOf(geometry),
        update: (...args) => drawing.update(...args),
        dispose: () => drawing.dispose(),
      };
      const prepare = options.prepare && ((objects: readonly Object3D[], signal?: AbortSignal) => resources.track(
        options.prepare!(objects, scene, signal).then(() => planarReflections.prepareBatches(objects, scene, signal)),
      ));
      const snowCaps = createSnowCaps({ weather: surfaceWeather, ...(prepare ? { prepare } : {}) });
      const instances: RenderBindingInstance[] = bindings.map((binding) =>
        binding.create({
          world: view, scene, root, late, resources, lighting, environment: environment.environment, output, planarReflections,
          ...(options.computeRenderer ? { computeRenderer: options.computeRenderer } : {}),
          ...(underwater ? { underwater } : {}),
          ...(terrainWaterEffects ? { terrainWaterEffects } : {}),
          ...(terrainSurface ? { terrainSurfaceCache: terrainSurface } : {}),
          ...(options.terrainSurfaceShading ? { terrainSurfaceShading: options.terrainSurfaceShading } : {}),
          capture: options.capture ?? null, quality: effectiveQuality, invalidateReadiness, precipitationCover: cover, surfaceWeather, snowCaps,
          ...(options.snowTextures ? { snowTextures: options.snowTextures } : {}),
          ...(prepare ? { prepare } : {}),
          ...(options.warm ? { warm: options.warm } : {}),
          ...(triangles ? { triangles } : {}),
          ...(options.staticPath ? { staticPath: options.staticPath } : {}),
          ...(options.cameraViews ? { cameraViews: options.cameraViews } : {}),
          ...(options.gpuDriven ? { gpuDriven: options.gpuDriven } : {}),
          ...(options.staticCellSize ? { staticCellSize: options.staticCellSize } : {}),
          ...(options.modelBounds ? { modelBounds: options.modelBounds } : {}),
          zones,
        }),
      );
      const readiness = instances.filter((instance) => instance.isActorReady !== undefined);
      const terrainBinding = instances.find((instance) => instance.terrainShading !== undefined);
      const isActorReady = (id: ActorId): boolean => readiness.every((instance) => instance.isActorReady!(id));
      ctx.services.provide(RenderReadinessKey, {
        get revision() { return readinessRevision; },
        isActorReady,
      });
      const world: RenderWorld = {
        name: options.name, scene, root, resources, output, late, cover, surfaceWeather, snowCaps,
        deferFirstDraw: () => instances.some((instance) => instance.deferFirstDraw?.()),
        ...(terrainSurface ? { terrainSurface } : {}),
        get terrainShading() { return terrainBinding?.terrainShading?.() ?? null; },
        planarCaptureCount: () => planarReflections.sourceCount,
        ...(underwater ? { underwater } : {}),
        get shadowsEnabled() { return sceneShadowsEnabled(view); },
        levelSettings: () => ctx.services.get(LevelSettingsKey)?.current,
        zones,
      };
      options.attach?.(world);
      // HLOD proxies (phase 5b): the level's source is provided once the world is assembled.
      let hlod: HlodProxies | null = null;
      let hlodRevision: number | undefined;
      /** Simulation seconds: the water's ripples (plan phase W6); pause stops it. */
      let seconds = 0;
      const hlodRoot = new Group();
      hlodRoot.name = "hlod";
      scene.add(hlodRoot);
      return {
        actorsAdded(actors) {
          checkWater();
          invalidateReadiness();
          cover.invalidate();
          lighting.refresh();
          zones.refresh(actors);
          for (const instance of instances) instance.actorsAdded?.(actors);
        },
        actorsRemoved(actors) {
          invalidateReadiness();
          cover.invalidate();
          lighting.refresh();
          zones.refresh(actors);
          for (const instance of instances) instance.actorsRemoved?.(actors);
        },
        actorsChanged(changes) {
          checkWater();
          cover.invalidate();
          lighting.refresh();
          const previous = changes.map((change) => change.previous);
          const actors = changes.map((change) => change.actor);
          zones.refresh([...previous, ...actors]);
          for (const instance of instances) {
            if (instance.actorsChanged) instance.actorsChanged(changes);
            else {
              instance.actorsRemoved?.(previous);
              instance.actorsAdded?.(actors);
            }
          }
          // A body that only moves (a driven vehicle, every frame) and is still drawn keeps what is known of its cell.
          if (changes.some(({ transformOnly, actor }) => !transformOnly || !isActorReady(actor.id))) invalidateReadiness();
        },
        tick(_group, dt) {
          const frame = { dt, camera: options.camera(), cullCamera: (options.cullCamera ?? options.camera)() };
          if (zones.residency && frame.cullCamera) {
            frame.cullCamera.getWorldPosition(cameraPosition);
            zones.residency.update([cameraPosition.x, cameraPosition.y, cameraPosition.z]);
          }
          environment.update();
          const weather = ctx.services.get(WorldEnvironmentKey);
          const live = weather?.controller.current();
          if (Number.isFinite(dt) && dt > 0) seconds += dt;
          // One input for every surface of the world: statics here, terrain and puddles read `surfaceWeather.input`.
          const wind = resolveWorldWind(view);
          surfaceWeather.wind(wind, seconds);
          surfaceWeather.update(live && weather?.environment
            ? { state: live.surface, settings: weather.environment.surface, wind, rain: livePrecipitation(live).rain, seconds }
            : null);
          lighting.sync(frame.camera, effectiveQuality(), environment.environment.override);
          outputState.update(environment.environment.override, options.quality());
          for (const instance of instances) instance.sync?.(frame);
          snowCaps.update(frame.cullCamera);
          terrainWaterEffects?.syncSnowLines();
          const waterQuality = effectiveQuality().terrainWaterQuality;
          planarReflections.setCeiling(waterQuality === "low" ? "off" : waterQuality);
          if (frame.camera) planarReflections.update(frame.camera);
          const source = ctx.services.get(HlodSourceKey);
          if (hlod !== null && source?.revision !== hlodRevision) { hlod.dispose(); hlod = null; cover.invalidate(); }
          if (hlod === null) {
            if (source) hlod = createHlodProxies(source, hlodRoot, (work) => resources.track(work), surfaceWeather);
            hlodRevision = source?.revision;
          }
          hlod?.sync(frame.cullCamera, ctx.services.get(LevelSettingsKey)?.current, options.viewDistanceMultiplier?.() ?? 1);
        },
        dispose() {
          hlod?.dispose();
          hlod = null;
          for (const instance of [...instances].reverse()) instance.dispose?.();
          planarReflections.dispose();
          instances.length = 0;
          snowCaps.dispose();
          readiness.length = 0;
          lighting.dispose();
          resources.releaseAll();
          options.detach?.(world);
          late.dispose();
          surfaceWeather.dispose();
          cover.dispose();
          terrainSurface?.dispose();
          terrainWaterEffects?.pool.dispose();
          terrainWaterEffects?.disposeSnowLines();
          root.clear();
          scene.clear();
        },
      };
    },
  });
  return defineFeature({ id: RENDER_FEATURE_ID, subsystems: [subsystem] });
}
