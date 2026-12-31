// The renderer host (architecture Â§4.7, Â§4.9): one WebGPURenderer per page,
// the GPU device's resource cache, and the worlds it draws.
//
// - `WebGPURenderer` with timestamp tracking, a reversed depth buffer and
//   MSAA on the canvas (`antialias`: a level drawn without a post-process
//   pass gets it, as every Forge WebGL level did; user decision 2026-11-13;
//   the pipeline's scene pass has none, its anti-aliasing is TRAA / SMAA),
//   awaited `init()`, then the backend proof written on the canvas
//   (`data-forge-backend`, the full proof in `data-forge-backend-proof`), the
//   MRT budget probed on the device (`data-forge-mrt-probe`) and the badge.
// - Frames go through the frame pipeline (render/pipeline): rebuilt when the
//   plan (quality profile, Post Process switches), the world or the camera
//   changes, never per frame. The world's offscreen caches draw before it.
// - Size follows the container (ResizeObserver); the pixel ratio is asked
//   every frame, so a move to another monitor is picked up: the device ratio
//   capped and scaled by the quality settings (`effectiveDevicePixelRatio`).
// - Quality is handed in (`setQuality`, the runtime's quality driver); until
//   then the renderer runs at `DEFAULT_QUALITY_LEVEL`.
// - The camera is handed in (viewer, editor, game camera).
// - An overlay (the editor's drawing layer, plan phase 4 step 3) draws after
//   the frame, before the perf witness reads it: it gets the frame's scene,
//   camera and, when the frame went through the pipeline, its scene depth.
// - Device loss, v1 (phase 3 decision 10): drawing stops for good and the
//   listeners hear it; the page shows the renderer-free screen with "reload".
//   Rebuilding on a new device is a later decision.
// - Sky Light captures are counted with their CPU time (`captures`, the perf
//   witness's `skyCaptures`); `gpuTime()` resolves the last frame's GPU time,
//   so a stepped measurement can pair the two (plan phase 3 step 7).

import { Group, PerspectiveCamera, PMREMGenerator, TimestampQuery, WebGPURenderer, type Camera, type Object3D, type Scene, type Texture } from "three/webgpu";
import type { FeatureDef, JsonAssetTypeDef } from "../../core/index.ts";
import { effectiveDevicePixelRatio, resolveQualitySettings, type QualityExtensions, type QualitySettings } from "../../engine/perf/qualityProfiles.ts";
import { createFrameCommands, type CommandDevice, type FrameCommandsOptions } from "../gpu/frameCommands.ts";
import { prepareUniformSlices } from "./uniformSlices.ts";
import { probeMrtBudget, type MrtProbeResult, type ProbeDevice } from "../pipeline/mrtProbe.ts";
import { createFramePipeline } from "../pipeline/renderPipeline.ts";
import { FrozenCullPipeline, snapshotCamera } from "./frozenCull.ts";
import { createShadowWarmup } from "./shadowWarmup.ts";
import { compileCameraView, type WarmupWork } from "./cameraViewWarmup.ts";
import { primeIndirectDraws } from "../gpu/indirectPrimer.ts";
import { stageLargeUploads, type UploadDevice } from "../gpu/stagedUploads.ts";
import type { AssetUrls } from "../resources/assetUrls.ts";
import { createGltfModelSource, type GltfModelSource } from "../resources/gltfModels.ts";
import { createResourceCache, type ResourceCache } from "../resources/resourceCache.ts";
import { disposeResource } from "../resources/disposeResource.ts";
import { createSurfaceMaterials } from "../resources/surfaceMaterials.ts";
import { createTerrainSource, terrainLayerAppearance, TERRAIN_LAYER_DEFAULT_REPEAT, TERRAIN_SNOW_MATERIAL } from "../resources/terrains.ts";
import { createTerrainLayerTextures } from "../materials/terrain.ts";
import { createTextureSource } from "../resources/textures.ts";
import { createWorldResources, type JsonAssetSource, type ModelSource, type WorldResources } from "../resources/worldResources.ts";
import type { EnvironmentCapture, RenderBindingDef } from "../sync/renderBinding.ts";
import { createRenderFeature, type RenderWorld } from "../sync/renderWorld.ts";
import { mountBadge } from "./badge.ts";
import { readBackendProof, type BackendProof } from "./backendProof.ts";
import { BatchedLighting } from "./batchedLights.ts";
import { endQueriesBeforeCopies } from "./occlusionQueries.ts";
import { shareShadowSamplers } from "./sharedShadowSampler.ts";
import { createPerfSampler, type PerfQuality, type PerfSampler } from "./perfSampler.ts";
import { createGpuDriven, type GpuDrivenDrawing } from "../gpu/gpuDriven.ts";
import { createTriangleDrawing, type TriangleDrawing } from "../triangles/triangleDrawing.ts";
import { createTriangleSource } from "../triangles/triangleSource.ts";
import type { StaticPath } from "../triangles/staticPath.ts";
import type { TerrainSurfaceShading } from "../materials/terrainSurfaceShading.ts";

/** The effective quality the renderer draws with. */
export interface RenderQuality extends PerfQuality {
  /** A game's opt-in scales (Forge's fork-owned quality extensions); the view distance multiplier scales the camera's far plane. */
  readonly extensions?: QualityExtensions;
  readonly settings: QualitySettings;
}

/** Far plane of the Sky Light capture's cube camera (Forge's CAPTURE_FAR). */
const ENVIRONMENT_CAPTURE_FAR = 1000;

/**
 * A last resort: a warmup still compiling after this long lets the queue go on, ms. Under WebGL2
 * three polls a program's link status until it reports done; a program deleted meanwhile (its
 * material disposed while it compiled) never does, and compileAsync never settles: the queue, and
 * the readiness that waits on it, stopped for good (render smoke, WebGL2 boots of Derekavak). The
 * batches wait for their warmup before they dispose (foliageBatches.ts); this catches any other
 * owner. Long on purpose: the queue must not go on while a compile still runs, since two
 * compileAsync calls at once mix their targets and MRT (pipelines for the wrong outputs).
 */
const WARMUP_STALL_MS = 60_000;
// The loading screen covers Play. Keep offscreen passes progressing without
// making every compileAsync yield compete with a full scene draw.
const LOADING_DRAW_INTERVAL_MS = 250;
const LOADING_BATCH_LIMIT = 24;
const LOADING_OBJECT_LIMIT = 96;

/** Sky Light captures so far and the CPU time they took. */
export interface CaptureStats {
  readonly count: number;
  readonly cpuMs: number;
}

/** Forge's renderer booted at Ultra's ratio (min(dpr, 2)) before any profile applied. */
export const DEFAULT_QUALITY_LEVEL = "ultra";

/** What an overlay draws a frame with. */
export interface OverlayFrame {
  readonly renderer: WebGPURenderer;
  /** The presented world's scene. */
  readonly scene: Scene;
  /** The frame's camera, unjittered again (TRAA clears its view offset after the pipeline). */
  readonly camera: Camera;
  /** The scene pass's depth; null when the frame was drawn straight to the canvas. */
  readonly sceneDepth: Texture | null;
}

/** Draws over the presented frame (the editor's drawing layer). */
export interface RenderOverlay {
  render(frame: OverlayFrame): void;
}

export interface RenderHostOptions {
  readonly document: Document;
  /** The element the canvas fills; its size is the drawing size. */
  readonly container: HTMLElement;
  /** Development: the badge always shows. */
  readonly dev: boolean;
  /** The labelled WebGL2 test mode (Â§4.10); never counts as a WebGPU run. */
  readonly forceWebGL?: boolean;
  /** Which static batches take the GPU-driven automatic LOD path (R9.4; `?staticPath=` measures); default `auto` (R9b S1). */
  readonly staticPath?: StaticPath;
  readonly terrainSurfaceShading?: TerrainSurfaceShading;
  /** Static batches split by world cell of this size in metres (plan 5c R9a); default 0, off. */
  readonly staticCellSize?: number;
  /** How a frame's commands reach the GPU process (`?gpuCommands=` measures); default merged, uniforms in slices. */
  readonly frameCommands?: FrameCommandsOptions;
  readonly bindings: readonly RenderBindingDef[];
  readonly assetUrls: AssetUrls;
  /** The `forge.material` asset type, to read material assets (render cannot import the feature). */
  readonly materialType?: JsonAssetTypeDef | null;
  /** The device's pixels per CSS pixel; default the window's. */
  readonly devicePixelRatio?: () => number;
}

export interface RenderHost {
  /** Temporarily presents an editor preview on the same canvas/device. Release restores the level. */
  preview(container: HTMLElement, draw: (renderer: WebGPURenderer, width: number, height: number) => void): () => void;
  readonly canvas: HTMLCanvasElement;
  readonly renderer: WebGPURenderer;
  readonly proof: BackendProof;
  /** The MRT budget on this device; null on the WebGL2 backend. */
  readonly mrtProbe: MrtProbeResult | null;
  readonly cache: ResourceCache;
  /**
   * A typed view of the cache for a user that is no world (the editor's
   * thumbnails, plan phase 4 step 6b): the same model, material, terrain and
   * texture sources the worlds draw with.
   */
  resources(name: string): WorldResources;
  /** The world being drawn, once one attached. */
  readonly world: RenderWorld | null;
  /** The `forge.render` feature for a world that installs `features`. */
  feature(features: readonly FeatureDef[], name: string, options?: { readonly prepare?: boolean; readonly buildingStreaming?: boolean }): FeatureDef;
  /** CPU geometry queries may inspect batches while their GPU pipelines prepare. */
  preparingObjects(): readonly Object3D[];
  /** Shared serial warmup queue with the target scene's lights and MRT formats. */
  prepare(objects: readonly Object3D[], scene: Scene, signal?: AbortSignal): Promise<void>;
  warmupProgress(): { completed: number; total: number; partial: number };
  setCamera(camera: Camera): void;
  readonly camera: Camera;
  /** Debug (frozenCull.ts): from now on frames are culled, and LODs and streaming picked, with the camera as it is now, whatever draws; false: with the camera again. */
  freezeCulling(frozen: boolean): void;
  /** The camera culling is frozen at; null: it follows `camera`. */
  readonly frozenCamera: Camera | null;
  /** Draws after every frame; null removes it. */
  setOverlay(overlay: RenderOverlay | null): void;
  /** The effective quality (profile, adaptive reductions); applies the pixel ratio next frame. */
  setQuality(quality: RenderQuality): void;
  readonly quality: RenderQuality;
  /** Draws the presented world; `now` in ms. Does nothing once the device is lost. */
  frame(now: number, loading?: boolean): void;
  readonly perf: PerfSampler;
  /** GPU-driven batches (phase 5c step 5): culled for the camera before each frame renders. */
  readonly gpuDriven: GpuDrivenDrawing;
  /** R7 selectable infrastructure; existing static bindings opt in at R9. */
  readonly triangles: TriangleDrawing;
  /** Automatic LOD loads served from the derived cache / produced by the worker so far (R9.0). */
  triangleCache(): { readonly hits: number; readonly generated: number };
  /** CPU wall time of the last frame's cull, render and overlay submission, ms (never GPU time). */
  readonly renderSubmitMs: number;
  /** Sky Light (PMREM) captures since the host started. */
  readonly captures: CaptureStats;
  /** The host's PMREM capture (the bindings get it as `ctx.capture`). */
  readonly capture: EnvironmentCapture;
  /**
   * GPU time (ms) of the renders since the last resolve, the last frame's
   * when several frames are pending; null without timestamp queries. Shares
   * three's pending resolve with the perf witness.
   */
  gpuTime(type?: "render" | "compute"): Promise<number | null>;
  /** Called once if the GPU device is lost. */
  onDeviceLost(listener: (message: string) => void): void;
  readonly lost: boolean;
  dispose(): void;
}

/**
 * WebGPU's default of 16 sampled textures per shader stage is too few for a terrain beside a lake, a river and the
 * ocean (its layers, four shadow cascades, the environment and each water body's data: 18): without more, its
 * pipeline fails and the terrain is not drawn. Ask for what the adapter offers (three requests the same default
 * adapter); a device with only 16 keeps the default.
 */
async function sampledTextureLimit(navigator: Navigator | undefined): Promise<Record<string, number>> {
  const gpu = (navigator as { gpu?: { requestAdapter(): Promise<{ limits: Record<string, number> } | null> } } | undefined)?.gpu;
  const adapter = await gpu?.requestAdapter().catch(() => null);
  const limit = adapter?.limits.maxSampledTexturesPerShaderStage;
  return typeof limit === "number" && limit > 16 ? { maxSampledTexturesPerShaderStage: limit } : {};
}

export async function createRenderHost(options: RenderHostOptions): Promise<RenderHost> {
  const { document, container } = options;
  const canvas = document.createElement("canvas");
  canvas.style.cssText = "display: block; width: 100%; height: 100%;";
  canvas.setAttribute("data-testid", "forge-canvas");
  container.append(canvas);

  const renderer = new WebGPURenderer({
    canvas,
    antialias: true,
    trackTimestamp: true,
    reversedDepthBuffer: true,
    forceWebGL: options.forceWebGL === true,
    requiredLimits: options.forceWebGL ? {} : await sampledTextureLimit(document.defaultView?.navigator),
  });
  // Three r187 installs its own fallback callback in the constructor.
  // K4 allows WebGL2 only when selected explicitly at construction.
  (renderer as WebGPURenderer & { _getFallback: unknown })._getFallback = null;
  shareShadowSamplers(renderer);
  endQueriesBeforeCopies(renderer);
  renderer.lighting = new BatchedLighting();
  try {
    await renderer.init();
  } catch (error) {
    canvas.remove();
    if (options.forceWebGL) throw error;
    const reason = error instanceof Error ? error.message : String(error);
    throw new Error(`WebGPU is required. Use desktop Chrome or Microsoft Edge with hardware acceleration enabled. (${reason})`, { cause: error });
  }
  const proof = readBackendProof(renderer, document.defaultView?.navigator.userAgent ?? "");
  canvas.dataset.forgeBackend = proof.backend;
  canvas.dataset.forgeBackendProof = JSON.stringify(proof);
  const device = (renderer.backend as unknown as { device?: ProbeDevice }).device;
  const { merge = true, slices = true } = options.frameCommands ?? {};
  // Under the staged uploads: their copies are the frame's commands too.
  const commands = proof.isWebGPUBackend && device && (merge || slices)
    ? createFrameCommands(device as unknown as CommandDevice, { merge, slices }) : null;
  if (commands && slices) prepareUniformSlices(renderer);
  if (proof.isWebGPUBackend && device) stageLargeUploads(device as unknown as UploadDevice);
  const mrtProbe = proof.isWebGPUBackend && device ? await probeMrtBudget(device) : null;
  if (mrtProbe) {
    canvas.dataset.forgeMrtProbe = JSON.stringify(mrtProbe);
    if (!mrtProbe.ok) console.error(`forge render: the full MRT set (${mrtProbe.bytes} bytes per sample) does not fit this device: ${mrtProbe.error}`);
  }
  // Dawn's indirect draw validation compiles on first use: pay it while the host opens (indirectPrimer.ts).
  if (proof.isWebGPUBackend) {
    await primeIndirectDraws(renderer).catch((error: unknown) => console.warn("forge render: indirect draw primer failed", error));
  }
  const badge = mountBadge(document, container, proof, options.dev);

  // Evicted entries free their GPU objects; a material gives back its textures first (phase 5b step 5).
  let releaseMaterialTextures: (material: unknown) => void = () => {};
  const cache = createResourceCache({
    now: () => performance.now(),
    dispose: (key, value) => {
      if (key.startsWith("material:")) releaseMaterialTextures(value);
      disposeResource(key, value);
    },
  });
  const gltf: GltfModelSource = createGltfModelSource(renderer, options.assetUrls);
  const textures = createTextureSource(options.assetUrls, gltf.ktx2, () => renderer.getMaxAnisotropy());
  const materials = createSurfaceMaterials({
    urls: options.assetUrls,
    type: options.materialType ?? null,
    textures,
    textureOwner: cache.owner("material textures"),
    strict: options.dev,
  });
  releaseMaterialTextures = (material) => materials.releaseTextures(material);
  // Pack LT_Snow once for static surfaces before their weather programs warm up.
  const snowMaterial = options.materialType && options.assetUrls.type(TERRAIN_SNOW_MATERIAL) === "forge.material"
    ? await materials.terrainLayer(TERRAIN_SNOW_MATERIAL).catch((error: unknown) => {
      console.warn("forge render: could not load LT_Snow", error);
      return null;
    }) : null;
  const terrains = createTerrainSource({ urls: options.assetUrls, materials, ...(snowMaterial ? { snowMaterial } : {}) });
  const snowTextures = snowMaterial?.baseColorTexture
    ? createTerrainLayerTextures([], terrainLayerAppearance(TERRAIN_LAYER_DEFAULT_REPEAT, snowMaterial)) : undefined;
  const jsonAssets: JsonAssetSource = {
    async load(guid) {
      const url = options.assetUrls.url(guid);
      if (url === null) throw new Error(`forge render: asset ${guid} is not in the asset index`);
      const response = await fetch(url, { headers: { ...options.assetUrls.headers } });
      if (!response.ok) throw new Error(`${url}: ${response.status}`);
      return response.json() as Promise<unknown>;
    },
  };
  const models: ModelSource = {
    importSettings: guid => options.assetUrls.importSettings(guid),
    load: (guid) =>
      gltf.load(guid).catch((error: unknown) => {
        console.warn(`forge render: model ${guid} could not be loaded`, error);
        throw error;
      }),
  };

  const deviceRatio = options.devicePixelRatio ?? (() => document.defaultView?.devicePixelRatio ?? 1);
  let quality: RenderQuality = { settings: resolveQualitySettings(DEFAULT_QUALITY_LEVEL), level: DEFAULT_QUALITY_LEVEL, adaptive: false, reductionDepth: 0 };
  const pixelRatio = (): number => effectiveDevicePixelRatio(deviceRatio(), quality.settings);
  // The profile's master shadow switch. Lit materials are rebuilt when it flips
  // (Forge's invalidateMaterialsForShadowToggle: a program compiled for the
  // other state would sample a missing shadow map).
  const applyShadowSwitch = (): void => {
    const enabled = quality.settings.shadowsEnabled && world?.shadowsEnabled !== false;
    if (renderer.shadowMap.enabled === enabled) return;
    renderer.shadowMap.enabled = enabled;
    world?.scene.traverse((object) => {
      const material = (object as { material?: { needsUpdate: boolean } | { needsUpdate: boolean }[] }).material;
      if (!material) return;
      for (const one of Array.isArray(material) ? material : [material]) one.needsUpdate = true;
    });
  };
  let camera: Camera = new PerspectiveCamera();
  let frozenCamera: Camera | null = null;
  const standardDrawing = renderer.drawingPipeline;
  let world: RenderWorld | null = null;
  let overlay: RenderOverlay | null = null;
  let previewSurface: HTMLElement | null = null;
  let previewDraw: ((renderer: WebGPURenderer, width: number, height: number) => void) | null = null;
  applyShadowSwitch();
  let width = 0;
  let height = 0;
  let lost = false;
  type Warmup = WarmupWork & { signal?: AbortSignal; isolated?: boolean; jobs?: number; resolve(): void; reject(error: unknown): void };
  const warmups: Warmup[] = [];
  let totalWarmups = 0, completedWarmups = 0, partialWarmups = 0;
  let disposed = false;
  let lastDraw = -Infinity;
  let compiling = false;
  /** The frame that takes a new quality resizes its targets and builds its variants: the first compile starts in the next one. */
  let qualityTaken = false;
  const preparing = new Map<Object3D, { scene: Scene; signal?: AbortSignal }>();
  const enqueue = (work: WarmupWork, signal?: AbortSignal): Promise<void> => new Promise((resolve, reject) => {
    const objects = work.objects ?? [];
    const entry = { scene: work.scene, ...(signal ? { signal } : {}) };
    for (const object of objects) preparing.set(object, entry);
    totalWarmups += 1;
    const clear = (): void => {
      completedWarmups += 1;
      for (const object of objects) preparing.delete(object);
    };
    warmups.push({ ...work, ...(signal ? { signal } : {}), resolve: () => { clear(); resolve(); }, reject: (error) => { clear(); reject(error); } });
  });
  const prepare = (objects: readonly Object3D[], scene: Scene, signal?: AbortSignal): Promise<void> => enqueue({ objects, scene }, signal);
  // One serial compile can project batches for the same pass. Cancellable
  // owners retain their objects until compile settles, including on abort.
  const canBatch = (job: Warmup) => job.objects !== null && !job.signal?.aborted && !job.around && !job.isolated;
  const combine = (first: Warmup): Warmup => {
    const group = [first];
    let count = first.objects!.length;
    while (group.length < LOADING_BATCH_LIMIT) {
      const next = warmups[0];
      if (!next || !canBatch(next) || next.scene !== first.scene || next.view?.camera !== first.view?.camera
        || next.view?.target !== first.view?.target || next.view?.layers !== first.view?.layers || next.view?.mrt !== first.view?.mrt) break;
      count += next.objects!.length;
      if (count > LOADING_OBJECT_LIMIT) break;
      group.push(warmups.shift()!);
    }
    if (group.length === 1) return first;
    return {
      // Cancellation stays per owner. A single abort must not skip its neighbours.
      scene: first.scene, ...(first.view ? { view: first.view } : {}),
      objects: group.flatMap((job) => job.objects!), jobs: group.length,
      resolve: () => group.forEach((job) => job.resolve()),
      // A broken material must not reject the other owners' work.
      reject(error) {
        if (disposed || lost) group.forEach((job) => job.signal?.aborted ? job.resolve() : job.reject(error));
        else warmups.unshift(...group.map((job) => ({ ...job, isolated: true })));
      },
    };
  };
  const pumpWarmups = (batch = false): void => {
    if (compiling || lost || pipeline.preparing) return;
    if (qualityTaken) { qualityTaken = false; return; }
    let work = warmups.shift();
    while (work?.signal?.aborted) { work.resolve(); work = warmups.shift(); }
    if (!work) return;
    if (batch && canBatch(work)) work = combine(work);
    const current = work;
    compiling = true;
    // `objects: null` compiles the scene where it is (a reflection's first capture); objects are staged.
    const objects = work.objects ?? [];
    // Report actual compileAsync completions inside a combined job. Reserve
    // part of its weight for shadow draws only when there are casters.
    let settled = false;
    const casters = batch && renderer.shadowMap.enabled ? objects.filter((object) => object.castShadow).length : 0;
    const mainShare = casters ? objects.length / (objects.length + casters) : 1;
    const report = (start: number, share: number) => batch ? ({ loaded, total }: ProgressEvent) => {
      if (!settled && total > 0) partialWarmups = (current.jobs ?? 1) * (start + share * loaded / total);
    } : undefined;
    const staging = new Group(); if (objects.length > 0) staging.add(...objects); staging.updateMatrixWorld(true);
    const culling = objects.map((object) => object.frustumCulled);
    // Every object handed in compiles, whatever this frame's culling left
    // visible: a GPU-driven batch hides the LODs its cull cannot reach from the
    // current camera, and those are the ones its first transition would
    // otherwise compile on screen (P0 LOD stutter, measure:lod-hitch).
    const shown = objects.map((object) => object.visible);
    for (const object of objects) { object.frustumCulled = false; object.visible = true; }
    const group = work.objects ? staging : work.scene;
    // The batch is detached from the visible scene; the target scene supplies
    // its lights/environment and the frame pipeline supplies the pass formats.
    // compileAsync projects before its first await: both are put back at once,
    // and so is what `around` changed for it.
    let compiled: Promise<void>;
    work.around?.before();
    try {
      compiled = work.view ? compileCameraView(renderer, group, work.scene, work.view.camera, work.view.target, work.view.layers, work.view.mrt)
        : previewDraw ? renderer.compileAsync(group, camera, work.scene).then(() => {}) : pipeline.compile(group, work.scene, camera, report(0, mainShare));
    } finally {
      work.around?.after();
      objects.forEach((object, index) => { object.frustumCulled = culling[index]!; object.visible = shown[index]!; });
    }
    // Then the casters' shadow pass, which compileAsync leaves out (shadowWarmup.ts).
    const preview = previewDraw !== null;
    const settle = (end: () => void): void => {
      if (settled) return;
      settled = true;
      clearTimeout(stall);
      staging.clear();
      partialWarmups = 0;
      compiling = false;
      end();
    };
    const stall = setTimeout(() => {
      console.warn(`forge render: a warmup of ${current.objects?.length ?? "the scene's"} objects (${current.objects?.[0]?.name ?? current.scene.name}) did not finish in ${WARMUP_STALL_MS / 1000} s; the queue goes on`);
      settle(() => current.resolve());
    }, WARMUP_STALL_MS);
    // A camera view draws no shadow pass; nor does a probe of a material's other variant (`castShadow` off).
    void compiled.then(() => {
      if (settled || preview || current.view || !current.objects || current.signal?.aborted) return;
      const active = batch ? current.objects.filter((object) => !preparing.get(object)?.signal?.aborted) : current.objects;
      if (active.length) return shadowWarmup.compile(active, current.scene, staging, report(mainShare, 1 - mainShare));
    }).then(
      () => settle(() => current.resolve()),
      (error: unknown) => settle(() => (current.signal?.aborted ? current.resolve() : current.reject(error))),
    );
  };
  const lostListeners: ((message: string) => void)[] = [];

  const applySize = (): void => {
    const ratio = pixelRatio();
    if (ratio !== renderer.getPixelRatio()) renderer.setPixelRatio(ratio);
    const rect = (previewSurface ?? container).getBoundingClientRect();
    const w = Math.max(1, Math.round(rect.width));
    const h = Math.max(1, Math.round(rect.height));
    if (w === width && h === height) return;
    width = w;
    height = h;
    renderer.setSize(w, h, false);
    if (camera instanceof PerspectiveCamera) {
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
    }
  };
  const observer = new ResizeObserver(() => applySize());
  observer.observe(container);

  renderer.onDeviceLost = (info) => {
    if (lost) return;
    lost = true;
    world?.terrainSurface?.setResolution(0);
    const message = `${info.api} device lost: ${info.message}${info.reason ? ` (${info.reason})` : ""}`;
    console.error(`forge render: ${message}`);
    canvas.style.visibility = "hidden";
    for (const listener of lostListeners) listener(message);
  };

  const pipeline = createFramePipeline(renderer, () => compiling);
  const shadowWarmup = createShadowWarmup(renderer);
  const gpuDriven = createGpuDriven(renderer, {
    // Reflections' views of the GPU-driven batches compile in the same queue (gpuDriven.ts).
    compileCameraView: (objects, scene, view, target) => enqueue({ objects, scene, view: { camera: view, target } }),
  });
  const triangleSource = createTriangleSource(options.dev);
  const triangles = createTriangleDrawing(renderer, gpuDriven, triangleSource);
  // R9b S1: heavy parts draw GPU-driven with automatic LOD, light ones instanced (`staticPath.ts`).
  const staticPath: StaticPath = options.staticPath ?? "auto";
  // Plan 5c R9a step a: off by default (`?staticCell=` measures); R9b Z3 splits by zone instead.
  const staticCellSize = options.staticCellSize ?? 0;
  // The Sky Light capture (Forge's captureSkyEnvironment): the scene seen from
  // its origin, prefiltered into a PMREM. A render target never gets the
  // output's tone mapping, so the map stays linear.
  const pmrem = new PMREMGenerator(renderer);
  const captures = { count: 0, cpuMs: 0 };
  const counted = <T>(run: () => T): T => {
    const started = performance.now();
    // Captured in the world's tick, before `drawFrame`: a compile between frames can have left its pass's outputs
    // set, and the sky's shader built for them has none (WebGPU rejects it, and three keeps it).
    const mrt = renderer.getMRT();
    renderer.setMRT(null);
    try {
      return run();
    } finally {
      renderer.setMRT(mrt);
      captures.count += 1;
      captures.cpuMs += performance.now() - started;
    }
  };
  const capture: EnvironmentCapture = {
    capture(scene, size) {
      const target = counted(() => pmrem.fromScene(scene, 0, 0.1, ENVIRONMENT_CAPTURE_FAR, { size }));
      return {
        texture: target.texture,
        recapture: (next) => void counted(() => pmrem.fromScene(next, 0, 0.1, ENVIRONMENT_CAPTURE_FAR, { size, renderTarget: target })),
        dispose: () => target.dispose(),
      };
    },
  };
  let renderSubmitMs = 0;
  const perf = createPerfSampler(renderer, proof, () => quality, (json) => {
    canvas.dataset.forgePerf = json;
  }, () => ({
    pipeline: pipeline.plan.direct ? "direct" : pipeline.plan.passes.join(","),
    mrt: pipeline.plan.mrt.map((target) => target.name).join(","),
    mrtBytes: pipeline.plan.mrtBytes,
    pipelineBuilds: pipeline.builds,
    toneMapping: world?.output.toneMapping ?? null,
    exposure: world ? Math.round(world.output.exposure * 1e4) / 1e4 : null,
    mrtProbeBytes: mrtProbe?.bytes ?? null,
    mrtProbeLimit: mrtProbe?.limit ?? null,
    mrtProbeOk: mrtProbe?.ok ?? null,
    skyCaptures: captures.count,
    renderSubmitMs,
  }), () => gpuDriven.lastDraws, () => gpuDriven.uncountedTriangles());

  const drawFrame = (now: number, loading: boolean): void => {
    if (lost) return;
    // compileAsync resumes between frames with its captured pass state.
    // The presented frame always starts at the canvas, outside an MRT pass.
    renderer.setRenderTarget(null); renderer.setMRT(null);
    if (previewDraw) { applySize(); previewDraw(renderer, width, height); pumpWarmups(); return; }
    if (world === null) return;
    const booting = loading && proof.isWebGPUBackend;
    if (booting && lastDraw === -Infinity && world.deferFirstDraw?.()) return;
    if (booting && (compiling || pipeline.preparing || warmups.length > 0) && now - lastDraw < LOADING_DRAW_INTERVAL_MS) {
      pumpWarmups(true);
      return;
    }
    lastDraw = now;
    applySize();
    cache.update();
    applyShadowSwitch();
    if (options.dev) canvas.dataset.forgeShadows = String(renderer.shadowMap.enabled);
    const submitted = performance.now();
    // Plan 5c R9b: each zoned batch's mode and the GPU-driven zone masks for this camera, before the LOD update and the cull read them.
    const viewpoint = frozenCamera ?? camera;
    world.zones?.update(viewpoint);
    gpuDriven.setZoneMasks(world.zones?.masks ?? null);
    triangles.update(viewpoint, quality.settings.foliageCullDistanceScale, world.zones ?? null);
    gpuDriven.cull(world.scene, camera, quality.settings.shadowCasterMinTexels, viewpoint);
    // One update of the world matrices serves the whole frame: three would walk the scene again for every shadow map.
    const { scene } = world, updatesMatrices = scene.matrixWorldAutoUpdate;
    if (updatesMatrices) scene.updateMatrixWorld();
    scene.matrixWorldAutoUpdate = false;
    try {
      // Plan phase W3: the precipitation cover's squares that must follow the camera or the content, culled above.
      world.cover?.render(renderer, scene, camera);
      world.terrainSurface?.setResolution(quality.settings.terrainSurfaceResolution);
      world.terrainSurface?.render(renderer, camera);
      pipeline.render(scene, camera, world.output, quality.settings, world.late ?? null, world.underwater ?? null);
    } finally {
      scene.matrixWorldAutoUpdate = updatesMatrices;
    }
    overlay?.render({ renderer, scene: world.scene, camera, sceneDepth: pipeline.sceneDepth });
    commands?.end();
    // CPU wall time for render traversal / encoding / submission; never GPU execution time.
    renderSubmitMs = performance.now() - submitted;
    perf.frame(now, loading);
    pumpWarmups(booting);
  };

  return {
    preview(surface, draw) {
      if (previewSurface) throw new Error("Only one asset preview can own the renderer.");
      const previousWorld = world;
      const previousCamera = camera;
      const parent = canvas.parentNode!, next = canvas.nextSibling;
      previewSurface = surface; previewDraw = draw;
      surface.append(canvas);
      observer.observe(surface);
      width = height = 0;
      applySize();
      let released = false;
      return () => {
        if (released) return;
        released = true;
        observer.unobserve(surface);
        previewSurface = null; previewDraw = null; world = previousWorld; camera = previousCamera;
        parent.insertBefore(canvas, next?.parentNode === parent ? next : null);
        width = height = 0;
        applySize();
        canvas.dataset.assetPreviewMemory = JSON.stringify(renderer.info.memory);
      };
    },
    canvas,
    renderer,
    proof,
    mrtProbe,
    cache,
    get world() {
      return world;
    },
    prepare,
    warmupProgress: () => ({ completed: completedWarmups, total: totalWarmups, partial: partialWarmups }),
    preparingObjects: () => [...preparing].filter(([, entry]) => entry.scene === world?.scene && !entry.signal?.aborted).map(([object]) => object),
    feature: (features, name, featureOptions) =>
      createRenderFeature({
        cache,
        models,
        materials,
        ...(snowTextures ? { snowTextures } : {}),
        terrains,
        textures,
        jsonAssets,
        bindings: options.bindings,
        cameraViews: gpuDriven,
        coverViews: gpuDriven,
        webgpu: (renderer.backend as { isWebGPUBackend?: boolean }).isWebGPUBackend === true,
        ...((renderer.backend as { isWebGPUBackend?: boolean }).isWebGPUBackend === true ? { computeRenderer: renderer } : {}),
        gpuDriven,
        staticCellSize: () => staticCellSize,
        buildingStreaming: featureOptions?.buildingStreaming === true,
        reversedDepth: (renderer as { reversedDepthBuffer?: boolean }).reversedDepthBuffer === true,
        modelBounds: (guid) => options.assetUrls.modelBounds?.(guid) ?? null,
        features,
        name,
        camera: () => camera,
        cullCamera: () => frozenCamera ?? camera,
        // The LOD path's readiness waits on compileAsync: only worlds that prepare take it.
        ...(featureOptions?.prepare === false ? {} : { prepare, warm: (work: WarmupWork) => enqueue(work), triangles, staticPath: () => staticPath }),
        ...(options.terrainSurfaceShading ? { terrainSurfaceShading: options.terrainSurfaceShading } : {}),
        quality: () => quality.settings,
        viewDistanceMultiplier: () => quality.extensions?.viewDistanceMultiplier ?? 1,
        capture,
        attach: (attached) => {
          world = attached;
        },
        detach: (detached) => {
          if (world === detached) world = null;
        },
      }),
    setCamera(next) {
      camera = next;
      width = 0;
      height = 0;
      applySize();
    },
    get camera() {
      return camera;
    },
    freezeCulling(frozen) {
      if (frozen === (frozenCamera !== null)) return;
      frozenCamera = frozen ? snapshotCamera(camera) : null;
      renderer.drawingPipeline = frozenCamera ? new FrozenCullPipeline(() => camera, frozenCamera) : standardDrawing;
    },
    get frozenCamera() {
      return frozenCamera;
    },
    resources: (name) => createWorldResources(cache, name, models, materials, terrains, textures, jsonAssets),
    setOverlay(next) {
      overlay = next;
    },
    setQuality(next) {
      quality = next;
      qualityTaken = true;
      applyShadowSwitch();
    },
    get quality() {
      return quality;
    },
    frame(now, loading = false) {
      commands?.begin();
      try { drawFrame(now, loading); } finally { commands?.end(); }
    },
    perf,
    gpuDriven,
    triangles,
    triangleCache: () => triangleSource.stats(),
    get renderSubmitMs() { return renderSubmitMs; },
    captures,
    capture,
    async gpuTime(type = TimestampQuery.RENDER) {
      if (!proof.timestampQuery || lost) return null;
      // The sampler's resolve of this frame: asking three again while it maps answers with the frame before.
      const pending = type === TimestampQuery.RENDER ? perf.pendingGpu : null;
      const ms = await (pending ?? renderer.resolveTimestampsAsync(type));
      return typeof ms === "number" && Number.isFinite(ms) ? ms : null;
    },
    onDeviceLost(listener) {
      lostListeners.push(listener);
    },
    get lost() {
      return lost;
    },
    dispose() {
      disposed = true;
      for (const work of warmups.splice(0)) work.reject(new Error("Render host disposed during warmup"));
      observer.disconnect();
      badge?.remove();
      gltf.dispose();
      pmrem.dispose();
      pipeline.dispose();
      shadowWarmup.dispose();
      triangles.dispose();
      triangleSource.dispose();
      gpuDriven.dispose();
      snowTextures?.dispose();
      renderer.dispose();
      canvas.remove();
    },
  };
}
