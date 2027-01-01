// Application entry: boot the served project (architecture §4.7, §4.8).
// Engine features are collected from their folders, so a new feature changes
// no file here; the game module comes from the project (virtual module).
// Render bindings are collected the same way, from `features/*/render.ts`
// (phase 3 decision 2: `feature.ts` never names them), and handed to the
// render host through the level viewer.
//
// Quality: the player's stored graphics preferences (`forge.userSettings`)
// pick the profile; the runtime quality driver (hardware hint, one-time
// measurement, adaptive steps) feeds the renderer through the viewer.
//
// `?level=<project-relative folder>` opens another level than the project's
// start level (the render smoke and reference scenes use it); `?forceWebGL`
// is the labelled WebGL2 test mode (architecture §4.10), never a WebGPU run.
// `?debug` mounts the diagnostics panel (render/viewer/debug), loaded only
// then, through a dynamic import.
//
// Development only: `?play=<id>` is the editor's Play (plan phase 4 step 8):
// the level and camera of that play session, read through its layer (the
// editor's unsaved files over the project's). A session the dev server no
// longer holds (it restarted) shows an information screen.
//
// Development only: `window.__forgeDev` pauses the frame loop and steps it at
// a fixed rate, pairing each frame with its GPU time and Sky Light captures,
// and starts World Environment transitions (the capture measurement, plan
// phase 3 step 7: `npm run measure:sky-capture`), and installs GPU-driven
// foliage batches for the render smoke (phase 5c step 5.1).

import { CheckpointKey } from "./engine/persistence/checkpointService.ts";
import { TerrainDeformationKey } from "./engine/terrain/terrainDeformation.ts";
import { DamageDebrisKey, DamageInspectKey, DamageServiceKey, formatDamage } from "./engine/physics/damageService.ts";
import type { CameraPose } from "./render/viewer/cameraPose.ts";
import type { DevGpuDriven } from "./render/gpu/gpuDrivenDev.ts";
import type { DevRiverPieces, RiverPiecesInput } from "./render/foliage/riverVisibilityDev.ts";
import type { FeatureDef } from "./core/index.ts";
import { createSaveClient, createStaticContentClient, isJsonAssetType, LevelSettingsKey, normalizeJsonAsset, STATIC_CONTENT_DIR, staticContentFile, type ContentClient, type LevelSettings } from "./core/index.ts";
import { loadDevAssetUrls, assetUrlsFromIndex, type AssetUrls } from "./render/resources/assetUrls.ts";
import { renderCollisionGeometry } from "./render/resources/collisionGeometry.ts";
import { renderDamageGeometry } from "./render/resources/damageGeometry.ts";
import type { RenderBindingContext, RenderBindingDef } from "./render/sync/renderBinding.ts";
import { benchmarkSkyCapture } from "./render/host/captureBench.ts";
import { createLevelViewer, setDevCameraFov } from "./render/viewer/levelViewer.ts";
import { widgetProjection } from "./render/viewer/widgetProjection.ts";
import { parseFrameCommands } from "./render/gpu/frameCommands.ts";
import { parseStaticPath } from "./render/triangles/staticPath.ts";
import { parseTerrainSurfaceShading } from "./render/materials/terrainSurfaceShading.ts";
import { UserSettingsStore } from "./engine/persistence/userSettingsStore.ts";
import { SaveGameStore } from "./engine/persistence/saveGameStore.ts";
import type { SaveGameDoc } from "./core/index.ts";
import type { HardwareHintInputs } from "./engine/perf/hardwareHints.ts";
import { WorldEnvironmentKey } from "./engine/environment/worldEnvironmentRuntime.ts";
import { TimeControlKey } from "./engine/time/timeControl.ts";
import { AudioServiceKey } from "./engine/audio/worldAudio.ts";
import { CameraServiceKey } from "./engine/camera/worldCamera.ts";
import { TerrainResidencyKey } from "./engine/terrain/terrainResidency.ts";
import { CellStreamingKey } from "./runtime/streaming/cellStreaming.ts";
import { bootErrorView, bootGame, type BootRender } from "./runtime/boot.ts";
import { createBootScreen } from "./runtime/bootScreen.ts";
import { supportsForgeBrowser } from "./runtime/browserSupport.ts";
import { createBrowserInput } from "./runtime/input/browserInput.ts";
import { createLocalStorageAdapter } from "./runtime/persistence/localStorageAdapter.ts";
import { loadProjectLevel } from "./runtime/projectLevel.ts";
import { createCpuFrameWindow } from "./runtime/quality/cpuFrameWindow.ts";
import { createRuntimeQuality } from "./runtime/quality/runtimeQuality.ts";
import { createPlayQuality } from "./runtime/quality/playQuality.ts";
import { createSteppableScheduler } from "./runtime/steppableScheduler.ts";
import { createImageUrls } from "./runtime/ui/imageUrls.ts";
import { BrowserUiFrameKey } from "./runtime/ui/uiHost.ts";
import gameModule from "virtual:forge/game-module";
import type { GameModeDef } from "./runtime/gameModule.ts";

const featureModules = import.meta.glob<{ default: FeatureDef }>("./features/*/feature.ts", { eager: true });
const features = Object.keys(featureModules)
  .sort()
  .map((path) => featureModules[path]!.default);
// The renderer reads material assets with their type (render cannot import a feature).
const materialType = features.flatMap((feature) => feature.assetTypes).find((type) => type.name === "forge.material" && isJsonAssetType(type)) ?? null;
const bindingModules = import.meta.glob<{ default: RenderBindingDef }>("./features/*/render.ts", { eager: true });
const bindings = Object.keys(bindingModules)
  .sort()
  .map((path) => bindingModules[path]!.default);

const root = document.querySelector<HTMLElement>("#app") ?? document.body;
const viewport = document.querySelector<HTMLElement>("#viewport") ?? document.body;
const screen = createBootScreen(document, root);
const pageFetch = (input: string, init?: { method?: string; headers?: Record<string, string>; body?: string | Uint8Array }) =>
  fetch(input, init as RequestInit | undefined);
// Development reads (and the editor writes) through the dev server; a production build reads the
// static content tools/build-content.ts wrote under the page's base URL (plan phase 4 step 2b). The
// condition is a build-time constant, so the save client is not in a game build.
const pageClient: ContentClient = import.meta.env.DEV
  ? createSaveClient({ fetch: pageFetch })
  : createStaticContentClient({ fetch: pageFetch, baseUrl: import.meta.env.BASE_URL });
const strict = import.meta.env.DEV;
const params = new URLSearchParams(location.search);
const forceWebGL = params.has("forceWebGL");

async function assetUrls(): Promise<AssetUrls> {
  const fetchJson = async (url: string, headers: Record<string, string> = {}): Promise<unknown> => {
    const response = await fetch(url, { headers });
    if (!response.ok) throw new Error(`${url}: ${response.status}`);
    return response.json();
  };
  if (import.meta.env.DEV) return loadDevAssetUrls(fetchJson);
  const base = `${import.meta.env.BASE_URL.replace(/\/+$/, "")}/${STATIC_CONTENT_DIR}`;
  const body = (await fetchJson(`${base}/asset-files.json`)) as { assets?: Parameters<typeof assetUrlsFromIndex>[0] };
  return assetUrlsFromIndex(body.assets ?? {}, (file) => `${base}/${staticContentFile(file).split("/").map(encodeURIComponent).join("/")}`);
}

function storage(): Storage | null {
  try {
    return window.localStorage;
  } catch {
    return null;
  }
}

/** Coarse browser hints for the starting profile (Forge's collectHardwareHints); the GPU from the WebGPU adapter. */
function hardwareHints(gpu: string | null): HardwareHintInputs {
  const touch = navigator.maxTouchPoints > 0 || "ontouchstart" in window || window.matchMedia("(pointer: coarse)").matches;
  const memory = (navigator as { deviceMemory?: number }).deviceMemory;
  return {
    hardwareConcurrency: navigator.hardwareConcurrency ?? null,
    deviceMemoryGb: typeof memory === "number" ? memory : null,
    screenWidth: window.screen.width,
    screenHeight: window.screen.height,
    devicePixelRatio: window.devicePixelRatio,
    isTouch: touch,
    webglRenderer: gpu,
  };
}

async function start(): Promise<void> {
  screen.progress?.("Opening project", 0);
  let startLevel = "";
  let projectId: string | null = null;
  let client = pageClient;
  let cameraPose: CameraPose | null = null;
  try {
    const identity = await client.identity();
    projectId = identity.project.id;
    document.title = identity.project.name ?? "Forge WebGPU";
    if (identity.project.problems.length > 0) {
      screen.error({ ...bootErrorView("project", new Error(identity.project.root)), details: identity.project.problems });
      return;
    }
    startLevel = params.get("level") ?? identity.project.startLevel;
    // A build-time constant: a game build has no play sessions and no save client.
    const play = params.get("play");
    if (import.meta.env.DEV && play !== null) {
      const playing = createSaveClient({ fetch: pageFetch, play });
      const session = await playing.playSession(play);
      if (!session) {
        screen.info("Play session ended", "The dev server no longer holds this play session (it restarted). Press Play in the editor again.");
        return;
      }
      client = playing;
      startLevel = session.level;
      cameraPose = session.camera;
      document.title = `${identity.project.name ?? "Forge WebGPU"} · Play`;
    }
  } catch (error) {
    screen.error(bootErrorView("project", error));
    return;
  }
  let urls: AssetUrls;
  try {
    urls = await assetUrls();
  } catch (error) {
    screen.error(bootErrorView("project", error));
    return;
  }
  const pageStorage = storage();
  const checkpointSlot = params.get("checkpoint");
  const checkpoint = pageStorage && projectId ? {
    store: new SaveGameStore<SaveGameDoc>({ gameId: projectId, schema: 1, storage: createLocalStorageAdapter(pageStorage) }),
    levelPath: startLevel,
    ...(checkpointSlot !== null ? { initialSlot: checkpointSlot } : {}),
    reopen(slot: string) {
      const url = new URL(window.location.href);
      url.searchParams.set("checkpoint", slot);
      window.location.assign(url);
    },
  } : null;
  let riverContext: RenderBindingContext | undefined;
  let riverPieces: DevRiverPieces | undefined;
  const viewer = createLevelViewer({
    document,
    container: viewport,
    dev: import.meta.env.DEV,
    ...(import.meta.env.DEV && params.get("buildingStreaming") === "off" ? { buildingStreaming: false } : {}),
    forceWebGL,
    // Development measurement (plan 5c R9.0): force the static batches' path.
    ...(import.meta.env.DEV && params.has("staticPath") ? { staticPath: parseStaticPath(params.get("staticPath")) } : {}),
    ...(import.meta.env.DEV && params.has("gpuCommands") ? { frameCommands: parseFrameCommands(params.get("gpuCommands")) } : {}),
    ...(import.meta.env.DEV && params.has("terrainSurface") ? { terrainSurfaceShading: parseTerrainSurfaceShading(params.get("terrainSurface")) } : {}),
    ...(import.meta.env.DEV && params.has("staticCell") ? { staticCellSize: Math.max(0, Number(params.get("staticCell")) || 0) } : {}),
    // Keep the exact view used by plantWorld, and sync the trial after the water binding ticks.
    bindings: import.meta.env.DEV ? [...bindings, {
      kind: "renderBinding", feature: "forge.water",
      create(ctx) {
        riverContext = ctx;
        return {
          sync: () => riverPieces?.sync(),
          dispose() { riverPieces?.remove(); riverPieces = undefined; riverContext = undefined; },
        };
      },
    }] : bindings,
    assetUrls: urls,
    materialType: materialType && isJsonAssetType(materialType) ? materialType : null,
    storage: pageStorage,
    cameraPose,
  });
  let settingsStore: UserSettingsStore | null = null;
  try {
    settingsStore = pageStorage ? new UserSettingsStore({ storage: createLocalStorageAdapter(pageStorage) }) : null;
  } catch {
    settingsStore = null;
  }
  const playQuality = import.meta.env.DEV && params.has("play")
    ? createPlayQuality({ store: settingsStore, apply: (state) => viewer.setQuality(state) }, params.get("playQuality"))
    : null;
  const cpuFrames = createCpuFrameWindow();
  const quality = playQuality ? null : createRuntimeQuality({
    store: settingsStore,
    apply: (state) => viewer.setQuality(state),
    signals: () => ({
      ...(viewer.signals() ?? {
        metrics: { frameTimeMs: 0, averageFrameTimeMs: 0, p95FrameTimeMs: 0, spikeCount: 0, sampleWindowSeconds: 0, sampleCount: 0, estimatedRefreshIntervalMs: 0 },
        drawCalls: 0, triangles: 0, textures: 0,
      }),
      cpuFrameMs: cpuFrames.averageMs(),
    }),
    log: (message) => console.info(`forge quality: ${message}`),
  });
  window.addEventListener("storage", (event) => {
    if (event.key === null || event.key === settingsStore?.storageKey()) {
      if (playQuality?.storageChanged()) {
        const url = new URL(location.href);
        url.searchParams.set("playQuality", playQuality.editor);
        history.replaceState(history.state, "", url);
      }
      quality?.storageChanged();
    }
  });
  let holdDevCamera = false;
  let lastFrame: number | null = null;
  const projectWidget = widgetProjection(viewer.camera, viewport);
  const ready = () => viewer.host?.canvas.dataset.forgeReady === "1";
  const render: BootRender = {
    init: async () => {
      await viewer.init();
      if (playQuality) playQuality.start();
      else quality?.start(hardwareHints(viewer.gpuName()));
    },
    feature: (installed) => viewer.feature(installed),
    frame: (time, world) => {
      const camera = world.services.get(CameraServiceKey);
      viewer.frame(time, holdDevCamera ? undefined : camera?.current(), holdDevCamera ? undefined : camera?.currentViewModel());
      world.services.get(BrowserUiFrameKey)?.draw(projectWidget);
      // Calibrate on gameplay, outside the loading screen's reduced draw rate.
      if (lastFrame === null && !ready()) return;
      if (lastFrame !== null) quality?.tick((time - lastFrame) / 1000);
      lastFrame = time;
    },
    ready,
    sceneProgress: () => {
      const host = viewer.host!;
      return { ...host.cache.loadProgress(), warmups: host.warmupProgress() };
    },
    onLost: (listener) => viewer.onLost(listener),
    dispose: () => viewer.dispose(),
    streamingSources: () => {
      const { position } = viewer.host?.frozenCamera ?? viewer.camera;
      return [{ position: [position.x, position.z] }];
    },
    busy: () => viewer.host?.cache.busy() ?? (() => {}),
  };
  const scheduler = createSteppableScheduler(
    { request: (frame) => requestAnimationFrame(frame), cancel: (handle) => cancelAnimationFrame(handle) },
    () => performance.now(),
  );
  const overlay = document.createElement("div");
  Object.assign(overlay.style, { position: "absolute", inset: "0", zIndex: "4", pointerEvents: "none" });
  viewport.append(overlay);
  const loadJsonAsset = async (asset: string): Promise<unknown> => {
    const url = urls.url(asset);
    if (url === null) throw new Error(`Unknown data asset: ${asset}`);
    const response = await fetch(url, { headers: urls.headers });
    if (!response.ok) throw new Error(`Data asset ${asset}: HTTP ${response.status}`);
    return response.json();
  };
  const debug = params.has("debug");
  // `?frameProfile`: the frame profiler alone, for measurements (measure:drive); `?debug` also draws its panel.
  const profiled = debug || (import.meta.env.DEV && params.has("frameProfile"));
  let menu: { open(): void; readonly active: boolean } | undefined;
  let resetInput = () => {};
  const booted = await bootGame({
    ...(quality ? { onFrameCpu: cpuFrames.push } : {}),
    features,
    ...(gameModule ? { gameModule } : {}),
    render,
    input: createBrowserInput(viewport, window, playQuality ? {
      onReset: (reset) => { resetInput = reset; },
      onUnlock: () => menu?.open(),
    } : undefined),
    suspended: () => menu?.active ?? false,
    view: { aspect: () => viewport.clientWidth / viewport.clientHeight },
    ui: { overlay, load: loadJsonAsset, image: createImageUrls(urls) },
    loadJsonAsset,
    dataAssetDirectory: urls,
    audio: {
      clipUrl: (id) => urls.type(id) === "forge.audio" ? urls.url(id) : null,
      headers: urls.headers,
      listener: () => ({ position: viewer.camera.position.toArray(), rotation: viewer.camera.quaternion.toArray() }),
      onGesture(callback) {
        const scope = new AbortController();
        const resume = () => { if (!menu?.active) callback(); };
        window.addEventListener("pointerdown", resume, { signal: scope.signal });
        window.addEventListener("keydown", resume, { signal: scope.signal });
        return () => scope.abort();
      },
    },
    ...(checkpoint ? { checkpoint } : {}),
    modelCollision: (asset) => {
      if (urls.type(asset) !== "forge.model") return null;
      const settings = urls.importSettings(asset);
      return {
        bounds: urls.modelBounds?.(asset) ?? null, settings: settings?.collision,
        building: Array.isArray(settings?.entrances) && settings.entrances.length > 0,
      };
    },
    modelGeometry: renderCollisionGeometry(() => viewer.host!.resources("physics collision")),
    damageGeometry: renderDamageGeometry(() => viewer.host!.resources("damage geometry")),
    fractureBakeBytes: async (id) => {
      const url = urls.type(id) === "forge.fractureBake" ? urls.url(id) : null;
      if (!url) return null;
      const response = await fetch(url, { headers: { ...urls.headers } });
      return response.ok ? new Uint8Array(await response.arrayBuffer()) : null;
    },
    strict,
    loadLevel: async (registry) => (startLevel === "" ? null : loadProjectLevel(client, startLevel, registry, strict)),
    screen,
    scheduler,
    ...(profiled ? { frameProfileClock: () => performance.now() } : {}),
    warn: (issues) => console.warn("Level data report", issues),
  });
  if (import.meta.env.DEV && booted && playQuality) {
    const { attachPauseMenu } = await import("./runtime/ui/pauseMenu.ts");
    menu = attachPauseMenu({
      viewport, ready, quality: playQuality, level: startLevel.split("/").at(-1) ?? startLevel,
      audio: booted.world.services.get(AudioServiceKey),
      time: booted.world.services.get(TimeControlKey),
      resetInput: () => { resetInput(); viewer.releaseInput(); },
      resumed: () => viewer.host?.perf.breakInterval(),
    });
  }
  // Development and `?debug`: F8 freezes culling and flies the camera free (render/viewer/debug/cullingView.ts).
  const cullingView = booted && (import.meta.env.DEV || debug)
    ? (await import("./render/viewer/debug/cullingView.ts")).attachCullingView(document, viewer, booted.world.services.get(TimeControlKey) ?? undefined) : null;
  if (booted && debug) {
    const { attachDebugPanel } = await import("./render/viewer/debug/debugPanel.ts");
    const timeControl = booted.world.services.get(TimeControlKey);
    const panel = attachDebugPanel(document, {
      host: () => viewer.host,
      environment: () => booted.world.services.get(WorldEnvironmentKey)?.controller.current() ?? null,
      deformation: () => booted.world.services.get(TerrainDeformationKey)?.snapshot() ?? null,
      damage: () => {
        const damage = booted.world.services.get(DamageServiceKey)?.snapshot();
        return damage ? formatDamage(damage) : null;
      },
      ...(booted.armFrameCapture ? { armFrameCapture: booted.armFrameCapture } : {}),
      ...(timeControl ? { timeControl } : {}),
    });
    panel.addAction({
      id: "freeze-culling",
      label: "Freeze culling",
      hint: "Culling stays with the camera as it is now and the view flies free, to see what the frame leaves out (F8).",
      section: "rendering",
      run: () => cullingView?.toggle(),
    });
  }
  if (import.meta.env.DEV && booted) {
    const environment = () => booted.world.services.get(WorldEnvironmentKey)?.controller ?? null;
    let devGpu: Promise<DevGpuDriven> | null = null;
    let devHeavy: import("./render/gpu/heavyPropsDev.ts").DevHeavyProps | null = null;
    const devGpuDriven = () => (devGpu ??= import("./render/gpu/gpuDrivenDev.ts").then(({ createDevGpuDriven }) => createDevGpuDriven(() => viewer.host)));
    const trial = () => {
      if (!riverPieces) throw new Error("No river pieces installed");
      return riverPieces;
    };
    const transitions: { reached: boolean | null }[] = [];
    (window as unknown as { __forgeDev?: unknown }).__forgeDev = {
      /** Read-only dev access for selectable render-path probes (R7). */
      host: () => viewer.host,
      /** F8: culling frozen, the camera free (`moveCamera` moves it). */
      cullingView,
      /** With `?frameProfile`: hands the next frame's CPU regions to a listener (measure:drive). */
      armFrameCapture: booted.armFrameCapture ?? null,
      pause: () => scheduler.pause(),
      resume: () => scheduler.resume(),
      /** Phase 5b: cell streaming, HLOD proxies, the resource cache and the GPU's live objects in one snapshot (measure:streaming). */
      streaming() {
        const scene = viewer.host?.world?.scene;
        const proxies = scene?.getObjectByName("hlod")?.children ?? [];
        const memory = viewer.host?.renderer.info.memory;
        return {
          cells: booted.world.services.get(CellStreamingKey)?.snapshot() ?? null,
          hlod: { loaded: proxies.length, visible: proxies.filter((proxy) => proxy.visible).length },
          cache: viewer.host?.cache.stats() ?? null,
          gpu: memory ? { geometries: memory.geometries, textures: memory.textures } : null,
          camera: viewer.camera.position.toArray(),
        };
      },
      /** This frame's cell streaming work (ms) and active cells: cheap enough to read every frame. */
      streamingFrame() {
        const cells = booted.world.services.get(CellStreamingKey)?.snapshot();
        return cells ? { ms: cells.lastFrameMs, active: cells.active, actors: cells.actors, pending: viewer.host?.cache.stats().pending ?? 0 } : null;
      },
      /** Plan phase W3: the precipitation cover's draws so far and in the last frame; null without a world. */
      precipitationCover: () => viewer.host?.world?.cover?.stats ?? null,
      /** TGE.2 terrain surface atlas and single-texel readback. */
      terrainSurface: {
        stats: () => {
          const world = viewer.host?.world;
          return world ? { ...world.terrainSurface?.stats, terrainShading: world.terrainShading ?? null } : null;
        },
        setEnabled: (enabled: boolean) => viewer.host?.world?.terrainSurface?.setEnabled(enabled),
        read: async (x: number, z: number) => (await viewer.host?.world?.terrainSurface?.read(x, z)) ?? null,
        async setEdges(enabled: boolean) {
          const { setDevTerrainEdges } = await import("./render/materials/terrain.ts");
          setDevTerrainEdges(enabled);
        },
        async paintDab(x: number, z: number, layer: string) {
          const [{ taggedTerrainViews }, { paintSurfaceDab }, { TerrainEditingKey }] = await Promise.all([
            import("./render/sync/debugTags.ts"), import("./render/sync/terrainSurfaceDev.ts"), import("./engine/terrain/terrainEditing.ts"),
          ]);
          const scene = viewer.host?.world?.scene;
          const tagged = scene ? taggedTerrainViews(scene)[0] : undefined;
          if (!tagged) throw new Error("No live terrain for the surface paint dab");
          const edit = booted.world.services.get(TerrainEditingKey)?.find(tagged.actor, tagged.component);
          return paintSurfaceDab(tagged, edit, x, z, layer);
        },
      },
      /** Moves the game camera (measure:streaming's route), looking at a point when given. */
      moveCamera(x: number, y: number, z: number, look?: readonly [number, number, number], hold = false) {
        holdDevCamera = hold;
        viewer.camera.position.set(x, y, z);
        if (look) viewer.camera.lookAt(look[0], look[1], look[2]);
        viewer.camera.updateMatrixWorld();
      },
      /** PG3b crown clumps: the game camera's field of view (deg) from the next frame on; null: the usual. */
      cameraFov(fov: number | null) {
        setDevCameraFov(fov);
      },
      /** Plan phase W4: world points as page pixels (CSS) through the game camera; null behind it or off the canvas. */
      project(points: readonly (readonly [number, number, number])[]) {
        const canvas = viewer.host?.canvas;
        if (!canvas) return points.map(() => null);
        const rect = canvas.getBoundingClientRect();
        viewer.camera.updateMatrixWorld();
        return points.map(([x, y, z]) => {
          const v = viewer.camera.position.clone().set(x, y, z).project(viewer.camera);
          if (v.z < -1 || v.z > 1 || Math.abs(v.x) > 1 || Math.abs(v.y) > 1) return null;
          return [rect.left + ((v.x + 1) / 2) * rect.width, rect.top + ((1 - v.y) / 2) * rect.height] as [number, number];
        });
      },
      /**
       * One frame `ms` after the last: its CPU time, GPU time, Sky Light captures and hour. It waits for the
       * next animation frame: three draws the scene and shadow passes once per animation frame of its own,
       * so a second step inside one would draw only the output (ALWR-0). `startedAt` is after that wait.
       */
      async step(ms: number, sampleCompute = false) {
        const before = viewer.host?.captures ?? { count: 0, cpuMs: 0 };
        const counted = { count: before.count, cpuMs: before.cpuMs };
        const { ran, startedAt, cpuMs } = await new Promise<{ ran: boolean; startedAt: number; cpuMs: number }>((resolve, reject) => {
          requestAnimationFrame(() => {
            const startedAt = performance.now();
            try {
              resolve({ ran: scheduler.step(ms), startedAt, cpuMs: performance.now() - startedAt });
            } catch (error) {
              reject(error instanceof Error ? error : new Error(String(error)));
            }
          });
        });
        const gpuMs = ran ? ((await viewer.host?.gpuTime()) ?? null) : null;
        const computeMs = ran && sampleCompute ? ((await viewer.host?.gpuTime("compute")) ?? null) : null;
        const after = viewer.host?.captures ?? counted;
        return {
          ran,
          startedAt,
          cpuMs,
          gpuMs,
          computeMs,
          submitMs: viewer.host?.renderSubmitMs ?? null,
          captures: after.count - counted.count,
          captureCpuMs: after.cpuMs - counted.cpuMs,
          hour: environment()?.current()?.hour ?? null,
          transitioning: environment()?.transitioning ?? false,
        };
      },
      /** Starts a transition; its outcome lands in `transitions[index]`. */
      transitionTo(request: { hour: number; seconds: number }) {
        const entry: { reached: boolean | null } = { reached: null };
        transitions.push(entry);
        void (environment()?.transitionTo(request) ?? Promise.resolve(false)).then((reached) => {
          entry.reached = reached;
        });
        return transitions.length - 1;
      },
      transitions,
      /** An actor of the running world (its id, name and transform); null when it is not there. The editor smoke reads Play with it. */
      actor: (id: string) => {
        const actor = booted.world.context.actor(id as Parameters<typeof booted.world.context.actor>[0]);
        return actor ? { id: actor.id, name: actor.name, transform: structuredClone(actor.transform) } : null;
      },
      setHour: (hour: number) => environment()?.setHour(hour),
      setSurface: (surface: Partial<import("./engine/environment/surfaceCondition.ts").SurfaceCondition>) => environment()?.setSurface(surface),
      /** W5 refinement: the resolved surface settings (`wetSpread`, `snowSpread`, `patchSize`…) for this run; the level is not written. */
      setSurfaceSettings: (settings: Record<string, number>) => {
        const resolved = booted.world.services.get(WorldEnvironmentKey)?.environment;
        if (resolved) resolved.surface = { ...resolved.surface, ...settings };
      },
      /** Plan phase W5: the weather link on or off for this run (the level's own setting is read on load). */
      setWeatherDrivesSurface: (on: boolean) => environment()?.setWeatherDrivesSurface(on),
      /** Plan phase W5: runs the World Environment ahead by simulation seconds without drawing (minutes of rain in one call). */
      advanceEnvironment: (seconds: number) => environment()?.advance(seconds),
      /** Plan phase W: the late layer (rain, snow) drawn or not, to compare in one session. */
      setLateVisible: (visible: boolean) => {
        const root = viewer.host?.world?.late?.root;
        if (root) root.visible = visible;
      },
      /** Plan phase W: the weather at once. */
      setWeather: (preset: "clear" | "cloudy" | "rain" | "snow" | "fog", intensity?: number) => environment()?.setWeather(preset, intensity),
      /** Plan phase W2: a timed weather change; its outcome lands in `transitions[index]`. */
      transitionWeather(request: { preset: "clear" | "cloudy" | "rain" | "snow" | "fog"; intensity?: number; seconds: number }) {
        const entry: { reached: boolean | null } = { reached: null };
        transitions.push(entry);
        void (environment()?.transitionWeather(request) ?? Promise.resolve(false)).then((reached) => {
          entry.reached = reached;
        });
        return transitions.length - 1;
      },
      /** Vegetation plan PG2: the season at once, or a timed change in simulation seconds. */
      setSeason: (season: "spring" | "summer" | "autumn" | "winter") => environment()?.setSeason(season),
      transitionSeason: (request: { season: "spring" | "summer" | "autumn" | "winter"; seconds: number }) => {
        void environment()?.transitionSeason(request);
      },
      environmentState: () => environment()?.current() ?? null,
      /** The Sky Light capture alone, `count` times back to back (pause first). */
      captureBench: (count: number) => (viewer.host ? benchmarkSkyCapture(viewer.host, count) : Promise.resolve(null)),
      /** Spawns actors from raw documents (normalised as an edit's); their ids. */
      spawn: (raw: unknown[]) => booted.world.context.spawnActors(raw).map((actor) => actor.id),
      /** Fields laid over a component of a running actor, as an edit replaces it (PRE-13d). */
      patchComponent(id: string, key: string, patch: Record<string, unknown>) {
        const actor = booted.world.context.actor(id as Parameters<typeof booted.world.context.actor>[0]);
        const component = actor?.components[key];
        if (!actor || !component) throw new Error(`No component ${key} on ${id}`);
        const { name, parent, transform, components } = actor;
        booted.world.updateActors([{ id: actor.id, name, parent, transform, class: null, spatiallyLoaded: false,
          components: { ...components, [key]: { ...component, ...patch } } }]);
      },
      /** Removes actors of the running world (plan phase W2: a level measured without its World Environment). */
      destroy: (ids: string[]) => booted.world.context.destroyActors(ids as Parameters<typeof booted.world.context.destroyActors>[0]),
      /** The ids of the actors that carry a World Environment. */
      worldEnvironmentActors: () => booted.world.context.componentsOf("forge.worldEnvironment").map((entry) => entry.actor.id),
      /** Plan 5c R9a: overrides level settings for this session (e.g. a test interior's). */
      levelSettings: (patch: Partial<LevelSettings>) => {
        const holder = booted.world.services.get(LevelSettingsKey);
        if (holder) holder.current = { ...holder.current, ...patch };
        return holder?.current ?? null;
      },
      /** World heights of the first drawn terrain at X / Z points (its live tiles); null off it or where no tile is loaded. */
      async terrainHeights(points: readonly (readonly [number, number])[]) {
        const scene = viewer.host?.world?.scene;
        const [{ taggedTerrainViews }, { terrainHeightAt }] = await Promise.all([import("./render/sync/debugTags.ts"), import("./engine/terrain/terrainHeightQuery.ts")]);
        const tagged = scene ? taggedTerrainViews(scene)[0] : undefined;
        return points.map(([x, z]) => (tagged ? terrainHeightAt(tagged.def, tagged.view.source, x, z) : null));
      },
      /** A puddle's fill outcome (plan phase 5a step 6); undefined before it has one. */
      async puddleResult(actor: string, key = "puddle") {
        const { PuddleStatusKey } = await import("./features/puddle/schema.ts");
        return booted.world.services.get(PuddleStatusKey)?.result(actor as Parameters<typeof booted.world.context.actor>[0], key);
      },
      async waterResult(actor: string, key = "water") {
        const { WaterStatusKey } = await import("./features/water/schema.ts");
        return booted.world.services.get(WaterStatusKey)?.get(actor as Parameters<typeof booted.world.context.actor>[0], key);
      },
      async waterPreview(enabled: boolean) {
        const { WaterStatusKey } = await import("./features/water/schema.ts");
        booted.world.services.get(WaterStatusKey)?.preview?.(enabled);
      },
      planarCaptures: () => viewer.host?.world?.planarCaptureCount?.() ?? 0,
      /** PLE-03: the world's physics as gameplay reads it (foliage collision checks). */
      async physics() {
        const { PhysicsServiceKey, MovementPhysicsKey } = await import("./engine/physics/physicsService.ts");
        const physics = booted.world.services.get(PhysicsServiceKey);
        const movement = booted.world.services.get(MovementPhysicsKey);
        const hit = (found: ReturnType<NonNullable<typeof physics>["castRay"]>) => found ? { actor: found.actor, component: found.component, point: [...found.point], distance: found.distance } : null;
        return {
          ray: (origin: [number, number, number], direction: [number, number, number], distance: number) => hit(physics?.castRay({ origin, direction, distance }) ?? null),
          capsule: (origin: [number, number, number], direction: [number, number, number], distance: number, radius: number, halfHeight: number) =>
            hit(physics?.castShape({ origin, direction, distance, shape: { kind: "capsule", radius, halfHeight } }) ?? null),
          blockersNear: (x: number, z: number, radius: number) => movement?.staticBlockerAabbsNear("" as never, x, z, radius).length ?? null,
        };
      },
      /** G8 (plan phase 5a step 5): the drawn terrain read back from the GPU against its collider and its CPU twin; null without a terrain. */
      async terrainColliderMatch(options?: { size?: number }) {
        const host = viewer.host;
        const residency = booted.world.services.get(TerrainResidencyKey);
        if (!host || !residency) return null;
        const { measureTerrainColliderMatch } = await import("./render/viewer/debug/terrainColliderMatch.ts");
        return measureTerrainColliderMatch(host, residency, options);
      },
      /** W7 terrain displacement from the GPU height probe, in metres above the base. */
      async terrainSnow(options: { centre: readonly [number, number]; size?: number; spots?: readonly (readonly [number, number])[] }) {
        const host = viewer.host;
        if (!host) return null;
        const { measureTerrainSnow } = await import("./render/viewer/debug/terrainColliderMatch.ts");
        return measureTerrainSnow(host, options);
      },
      /** KAR-01b: wheel contact versus the GPU terrain under the same pixel. */
      async snowSurfaces(options: import("./render/viewer/debug/snowSurfaceMatch.ts").SnowSurfaceOptions) {
        const host = viewer.host;
        if (!host) return null;
        const { measureSnowSurfaces } = await import("./render/viewer/debug/snowSurfaceMatch.ts");
        return measureSnowSurfaces(host, booted.world.services, options);
      },
      /** KAR-04: heights of the snow shells drawn on static models, seen from above. */
      async snowCaps(points: readonly (readonly [number, number, number])[]) {
        const host = viewer.host;
        if (!host) return null;
        const { readSnowCaps } = await import("./render/viewer/debug/snowCapProbe.ts");
        return { heights: await readSnowCaps(host, points), stats: host.world?.snowCaps?.stats ?? null };
      },
      /** IZ-02: false while wheel tracks near the camera are still being baked. */
      async snowTracksReady() {
        const host = viewer.host;
        return !!host && (await import("./render/viewer/debug/snowSurfaceMatch.ts")).snowTracksReady(host);
      },
      /** Phase 8d: the game's checkpoint (save / restore checks); null without page storage. */
      checkpoint: () => booted.world.services.get(CheckpointKey) ?? null,
      /** Phase 8d: the runtime track field (snapshot, sample); null without vehicles. */
      deformation: () => booted.world.services.get(TerrainDeformationKey) ?? null,
      /** Phase 8f: dents and fracture — counts, one actor's state, the debris list, and the service (break, damage, dent). */
      damage: {
        snapshot: () => booted.world.services.get(DamageServiceKey)?.snapshot() ?? null,
        inspect: () => booted.world.services.get(DamageInspectKey) ?? null,
        debris: () => booted.world.services.get(DamageDebrisKey)?.list() ?? [],
        service: () => booted.world.services.get(DamageServiceKey) ?? null,
      },
      /** Phase 8b runtime tracks from the GPU height probe against the CPU twin (dent, berm, metres off the undented surface). */
      async terrainTracks(options: { centre: readonly [number, number]; size?: number; pixelsPerMetre?: number }) {
        const host = viewer.host;
        if (!host) return null;
        const { measureTerrainTracks } = await import("./render/viewer/debug/terrainColliderMatch.ts");
        return measureTerrainTracks(host, options);
      },
      /** PRE-07a / PRE-09b: hand-set trial pieces and contact measurements. */
      riverPieces: {
        async install(input: RiverPiecesInput) {
          const [{ createDevRiverPieces }, { River }, { FoliageTypeAssetType }, { PlantFamilyAssetType }] =
            await Promise.all([import("./render/foliage/riverVisibilityDev.ts"), import("./features/water/schema.ts"),
              import("./features/foliage/schema.ts"), import("./features/plant/schema.ts")]);
          if (!riverContext || !viewer.host) throw new Error("No water world is drawn");
          const component = booted.world.context.componentsOf(River.name).find(e => e.actor.id === input.river)?.component;
          if (!component) throw new Error(`No river component on ${input.river}`);
          const { flowSpeed, waveHeight } = component as unknown as import("./features/water/schema.ts").RiverData;
          riverPieces ??= createDevRiverPieces(riverContext, viewer.host,
            raw => normalizeJsonAsset(FoliageTypeAssetType, raw, { strict: false }).value,
            raw => normalizeJsonAsset(PlantFamilyAssetType, raw, { strict: false }).value);
          return riverPieces.install(input, { flowSpeed, waveHeight });
        },
        mode: (mode: "ride" | "crest") => trial().mode(mode),
        show: (id: string, visible: boolean) => trial().show(id, visible),
        probe: (request: Parameters<DevRiverPieces["probe"]>[0]) => trial().probe(request),
        remove: () => riverPieces?.remove(),
      },
      /** Phase 5c step 5.1: GPU-driven foliage batches from given instances, their GPU counts against the CPU reference. */
      gpuDriven: {
        install: async (types: Parameters<DevGpuDriven["install"]>[0], cullScale: number, castShadow?: boolean, bundle?: boolean, prepare?: boolean) => (await devGpuDriven()).install(types, cullScale, castShadow, bundle, prepare),
        check: async () => (await devGpuDriven()).check(),
        grow: async () => (await devGpuDriven()).grow(),
        level: async () => (await devGpuDriven()).level(),
        levelPlacements: async () => (await devGpuDriven()).levelPlacements(),
        levelFar: async () => (await devGpuDriven()).levelFar(),
        levelInstances: async () => (await devGpuDriven()).levelInstances(),
        levelVisible: async (visible: boolean) => (await devGpuDriven()).levelVisible(visible),
        levelActive: async (active: boolean) => (await devGpuDriven()).levelActive(active),
        stats: () => viewer.host?.gpuDriven.stats() ?? null,
        bundleRecords: async () => (await devGpuDriven()).bundleRecords(),
        remove: async () => (await devGpuDriven()).remove(),
        mirror: async (plane: Parameters<DevGpuDriven["mirror"]>[0]) => (await devGpuDriven()).mirror(plane),
      },
      /** PG3b.3: impostors on their tight card (default) or the full PG3 card, for this page (A/B; nothing compiles). */
      async impostorTightCard(on: boolean) {
        const { setImpostorTightCard } = await import("./render/plant/impostorMaterial.ts");
        setImpostorTightCard(on);
      },
      /** PG3b.4: every impostor's wood / leaf cut times these, for this page (A/B; nothing compiles); returns the scales in force. */
      async impostorCoverage(coverage: { woodScale?: number; leafScale?: number }) {
        const { setImpostorCoverage } = await import("./render/plant/impostorMaterial.ts");
        return setImpostorCoverage(coverage);
      },
      /** PG3b crown clumps: added to every impostor's leaf mip bias, for this page (A/B; nothing compiles); returns the offset. */
      async impostorMipBias(offset: number) {
        const { setImpostorMipBias } = await import("./render/plant/impostorMaterial.ts");
        return setImpostorMipBias(offset);
      },
      /** PG3b crown clumps: switch a crown's shading terms (shade, normal map, light through, direct light on leaves, normals, albedo) on meshes and impostors (A/B; nothing compiles). */
      async crownTerms(terms: Partial<import("./render/plant/crownShading.ts").CrownTerms>) {
        const { setCrownTerms } = await import("./render/plant/crownShading.ts");
        return setCrownTerms(terms);
      },
      /** Plan 5c R9b: the drawn world's zones after the last frame (zones, camera zone, visible, batches hidden / shadow only). */
      zones: () => viewer.host?.world?.zones?.stats() ?? null,
      /** Plan 5c R9a O5: high-poly props through the engine's static batch (`render/gpu/heavyPropsDev.ts`). */
      heavyProps: {
        install: async (matrices: number[], segments: number, path: "instanced" | "gpu" | "auto") => {
          const { createDevHeavyProps } = await import("./render/gpu/heavyPropsDev.ts");
          devHeavy ??= createDevHeavyProps(() => viewer.host);
          return devHeavy.install(matrices, segments, path);
        },
        remove: () => devHeavy?.remove(),
      },
      /** Vegetation plan PG1: path A of a stone material (every pixel in the shader) for the A / C measurement. */
      async proceduralStone(guid: string, metersPerRepeat?: number) {
        const scene = viewer.host?.world?.scene;
        if (!scene) return 0;
        const { applyProceduralStone } = await import("./render/materials/proceduralStoneDev.ts");
        return applyProceduralStone(scene, guid, metersPerRepeat);
      },
      /** Vegetation plan PG3: every foliage / plant batch draws this LOD at any distance (the impostor is the last); null: by screen size. */
      async foliageLod(lod: number | null) {
        const { setFoliageLodOverride } = await import("./render/foliage/foliageBatches.ts");
        setFoliageLodOverride(lod);
      },
      /** Plan 5c F3: fields laid over a Foliage Type as it is read (e.g. `far`, `family`); null removes them. The level's foliage grows again. */
      async foliageType(guid: string, patch: Record<string, unknown> | null) {
        const { setFoliageTypeOverride } = await import("./features/foliage/render.ts");
        setFoliageTypeOverride(guid, patch);
      },
    };
  }
}

// Development only: the editor UI kit's page, every component's generated form (plan phase 4 step 1).
// The condition is a build-time constant, so a production build drops the import and its chunk.
if (import.meta.env.DEV && params.has("editor-kit")) {
  void import("./editor/ui/gallery.ts").then(({ showKitGallery }) => showKitGallery(document, features));
} else if (!forceWebGL && !supportsForgeBrowser(navigator)) {
  screen.error({
    title: "Browser not supported",
    message: "Open Forge in desktop Chrome or Microsoft Edge with WebGPU support.",
    details: [],
  });
} else if (import.meta.env.DEV && params.has("editor")) {
  void openEditor();
} else {
  void start();
}

/** Development only: the editor (plan phase 4), the project's start level or `?level=`. */
async function openEditor(): Promise<void> {
  try {
    const identity = await pageClient.identity();
    if (identity.project.problems.length > 0) {
      screen.error({ ...bootErrorView("project", new Error(identity.project.root)), details: identity.project.problems });
      return;
    }
    const level = params.get("level") ?? identity.project.startLevel;
    if (level === "") {
      screen.info("Nothing to open", "The project has no start level; open one with ?editor&level=<folder>.");
      return;
    }
    const urls = await assetUrls();
    const { startEditor } = await import("./editor/main.ts");
    await startEditor({
      document,
      features: [...features, ...(gameModule?.features ?? [])],
      gameModes: gameModule?.gameModes?.map(({ id, label }: GameModeDef) => ({ id, label })) ?? [],
      ...(gameModule?.validateData ? { validateData: gameModule.validateData } : {}),
      bindings,
      client: createSaveClient({ fetch: pageFetch }),
      assetUrls: urls,
      materialType: materialType && isJsonAssetType(materialType) ? materialType : null,
      forceWebGL,
      projectName: identity.project.name ?? identity.project.id ?? "Project",
      level,
      readOnly: identity.project.readOnly,
    });
  } catch (error) {
    screen.error(bootErrorView("project", error));
  }
}
