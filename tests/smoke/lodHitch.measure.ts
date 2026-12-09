// `npm run measure:lod-hitch` (P0 LOD stutter, docs/planned/FORGE_WEBGPU_P0_LOD_STUTTER_ELIMINATION.md):
// the first use of each LOD of one generated tree. The smoke server and profile (`FORGE_LOD_HITCH_PROFILE`,
// default `high`; `low` has no shadows), L03, paused and stepped at 60 Hz, headed real WebGPU.
//
// - First every route once with no tree: the level's own first views are paid before any tree.
// - Then one `forge.plant` per family (Broadleaf, then Conifer: a second batch type), and one
//   generated rock (RockAngular_1 and its two LODs) as a foliage batch warmed through the host's
//   queue as the level's foliage is (`__forgeDev.gpuDriven.install`), each out of view; frames step
//   until its batch's warmup has settled (the host's warmup queue empty, no pipeline created for 30
//   frames).
// - Route: the camera comes from 420 m to 3 m at the subject, looking at it, in ROUTE_STEPS frames
//   (geometric distances, so every LOD band gets frames), three times in one session: the first
//   run is the cold one, the others warm.
// - Per frame: the scheduler step, then the wait until the GPU queue is done (so a pipeline the
//   GPU process compiles shows in the frame that asked for it; never done by the engine itself),
//   and the pipelines created at the WebGPU API boundary in that frame, sync and async.
//
// The evidence asked for: a pipeline created synchronously on a frame after the warmup reported
// ready is a first use the warmup did not cover. Record: render-refs/runs/<stamp>-lod-hitch.json.
// Not in the gate or CI.
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { expect, test, type Page } from "@playwright/test";
import { RENDER_REFS, SMOKE_SCENES, SMOKE_VIEWPORT } from "./renderScenes.ts";
import { installGpuApiLog } from "./gpuApiLog.ts";
import { git, isOptionalHlodMiss, openSmokeLevel } from "./smokePage.ts";

/** The starter pack's generated families (each its own batch type, plants.smoke.ts) and one generated rock with its LODs. */
type Subject =
  | { readonly name: string; readonly kind: "plant"; readonly family: string; readonly at: [number, number]; readonly look: number }
  | { readonly name: string; readonly kind: "rock"; readonly mesh: string; readonly lods: readonly { mesh: string; screenSize: number }[]; readonly at: [number, number]; readonly look: number };
const TREES: readonly Subject[] = [
  { name: "broadleaf", kind: "plant", family: "ast_e6beb70fb2c3ee3f49dc40b4d332462c", at: [300, 318], look: 4 },
  { name: "conifer", kind: "plant", family: "ast_07a452d81c19c7908b08569cde5297e9", at: [340, 318], look: 4 },
  // content/packs/starter/procgen/rocks/RockAngular/RockAngular_1.foliagetype.json
  { name: "rock", kind: "rock", mesh: "ast_d0cdcdeb363bbbca741677e961e5a698", lods: [
    { mesh: "ast_2935d0e845ef38465ca7d8e8ee205b47", screenSize: 0.3 }, { mesh: "ast_ebf5a1148af3e231cc9f41c0bda7dcb1", screenSize: 0.12 },
  ], at: [320, 340], look: 0.6 },
];
const ROUTE_STEPS = 240;
const FAR = 420, NEAR = 3;
const RUNS = 3;
const PROFILE = process.env.FORGE_LOD_HITCH_PROFILE ?? "high";

interface Dev {
  pause(): void;
  step(ms: number): Promise<{ ran: boolean; startedAt: number; cpuMs: number; gpuMs: number | null }>;
  spawn(raw: unknown[]): string[];
  gpuDriven: { install(types: unknown[], cullScale: number, castShadow: boolean, bundle: boolean, prepare: boolean): Promise<unknown> };
  moveCamera(x: number, y: number, z: number, look?: readonly [number, number, number]): void;
  terrainHeights(points: readonly (readonly [number, number])[]): Promise<(number | null)[]>;
  host(): { preparingObjects(): unknown[]; gpuDriven: { stats(): { batches: number } }; renderer: { backend: { device: { queue: { onSubmittedWorkDone(): Promise<void> } } } } } | null;
}
const forge = <T>(page: Page, run: string, arg?: unknown): Promise<T> =>
  page.evaluate(([source, value]) => (new Function("dev", "arg", `return (${source})(dev, arg);`) as (dev: Dev, arg: unknown) => unknown)(
    (window as unknown as { __forgeDev: Dev }).__forgeDev, value), [run, arg] as const) as Promise<T>;

interface Frame {
  distance: number; wallMs: number; cpuMs: number; gpuMs: number | null; sync: number; syncMs: number; syncCompute: number; async: number; modules: number;
  /** Resources made and bytes written in the frame. */
  textures: number; buffers: number; bufferBytes: number; bindGroups: number; uploadBytes: number;
  /** The render pipelines made in the frame, in short (see `describe`). */
  renders: string[];
}

/** One stepped frame: the step, the GPU queue drained, the pipelines created meanwhile. */
const frame = (page: Page, camera: { at: [number, number, number]; look: [number, number, number] } | null) =>
  forge<Omit<Frame, "distance">>(page, `async (d, a) => {
    // From where the last frame stopped: an async pipeline that settled between frames counts in the next one.
    const log = window.__pipelines; const from = window.__pipelinesSeen ?? 0;
    if (a) d.moveCamera(a.at[0], a.at[1], a.at[2], a.look);
    const step = await d.step(1000 / 60);
    const started = step.startedAt;
    await d.host()?.renderer.backend.device.queue.onSubmittedWorkDone();
    const wallMs = performance.now() - started;
    performance.measure("forge-lod-hitch-frame", { start: started, end: started + wallMs });
    const events = log.slice(from); window.__pipelinesSeen = log.length;
    const pipelines = events.filter((e) => e.name.includes("Pipeline"));
    return { wallMs, cpuMs: step.cpuMs, gpuMs: step.gpuMs, sync: pipelines.filter((e) => e.sync).length, syncMs: pipelines.filter((e) => e.sync).reduce((s, e) => s + e.ms, 0),
      syncCompute: pipelines.filter((e) => e.sync && e.name.includes("Compute")).length,
      async: pipelines.filter((e) => !e.sync).length, modules: events.filter((e) => e.name === "createShaderModule").length,
      textures: events.filter((e) => e.name === "createTexture").length, buffers: events.filter((e) => e.name === "createBuffer").length,
      bufferBytes: events.filter((e) => e.name === "createBuffer").reduce((s, e) => s + (e.bytes ?? 0), 0),
      bindGroups: events.filter((e) => e.name === "createBindGroup").length,
      renders: pipelines.filter((e) => e.name.startsWith("createRenderPipeline")).map((e) => (e.sync ? "sync " : "async ") + e.label),
      uploadBytes: events.filter((e) => e.name === "writeBuffer" || e.name === "writeTexture" || e.name === "copyExternalImageToTexture").reduce((s, e) => s + (e.bytes ?? 0), 0) };
  }`, camera);

function summary(frames: readonly Frame[]) {
  const walls = frames.map((f) => f.wallMs).sort((a, b) => a - b);
  const q = (p: number) => walls[Math.min(walls.length - 1, Math.ceil(p * walls.length) - 1)] ?? 0;
  const r = (v: number) => Math.round(v * 10) / 10;
  const over = (ms: number) => frames.filter((f) => f.wallMs > ms).length;
  return {
    frames: frames.length, median: r(q(0.5)), p95: r(q(0.95)), p99: r(q(0.99)), max: r(walls.at(-1) ?? 0),
    over: { 33: over(33.3), 50: over(50), 100: over(100), 250: over(250), 500: over(500) },
    syncPipelines: frames.reduce((s, f) => s + f.sync, 0), syncComputePipelines: frames.reduce((s, f) => s + f.syncCompute, 0), asyncPipelines: frames.reduce((s, f) => s + f.async, 0),
    shaderModules: frames.reduce((s, f) => s + f.modules, 0),
    /** The frames that created a pipeline synchronously: the distance tells the LOD band. */
    firstUse: frames.filter((f) => f.sync > 0).map((f) => ({ distance: r(f.distance), wallMs: r(f.wallMs), sync: f.sync, syncMs: r(f.syncMs), syncCompute: f.syncCompute, modules: f.modules, renders: f.renders })),
    /** Every render pipeline made, in short. */
    renders: frames.flatMap((f) => f.renders),
    /** The five longest frames, whatever made them. */
    slowest: [...frames].sort((a, b) => b.wallMs - a.wallMs).slice(0, 5).map((f) => ({ distance: r(f.distance), wallMs: r(f.wallMs), cpuMs: r(f.cpuMs), gpuMs: f.gpuMs === null ? null : r(f.gpuMs), sync: f.sync, async: f.async, modules: f.modules,
      textures: f.textures, buffers: f.buffers, bufferKiB: Math.round(f.bufferBytes / 1024), bindGroups: f.bindGroups, uploadKiB: Math.round(f.uploadBytes / 1024) })),
  };
}

test.use({ viewport: SMOKE_VIEWPORT });

test(`LOD hitch: generated trees and a rock, cold and warm routes (${PROFILE})`, async ({ page }) => {
  test.setTimeout(900_000);
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  page.on("console", (message) => { if (message.type() === "error" && !isOptionalHlodMiss(message)) errors.push(message.text()); });
  await page.addInitScript(installGpuApiLog);
  const scene = SMOKE_SCENES.find((entry) => entry.id === "l03")!;
  await openSmokeLevel(page, scene.level, scene.poses[0]!, "", PROFILE);
  await expect(page.locator("canvas[data-forge-backend='webgpu']")).toBeVisible();
  await page.waitForTimeout(800);
  await forge(page, "(d) => d.pause()");
  const grounds = await forge<(number | null)[]>(page, "(d, a) => d.terrainHeights(a)", TREES.map((tree) => tree.at));

  const away = (tree: [number, number, number]) => forge(page, "(d, a) => d.moveCamera(a[0], a[1], a[2], a[3])", [tree[0], tree[1] + 30, tree[2] - FAR, [tree[0], tree[1] + 30, tree[2] - FAR - 100]]);
  /** One route at `tree`: out of view first (not drawn on the way), then far to near. */
  const route = async (tree: [number, number, number], height: number): Promise<Frame[]> => {
    await away(tree);
    for (let i = 0; i < 10; i += 1) await frame(page, null);
    const look: [number, number, number] = [tree[0], tree[1] + height, tree[2]];
    const frames: Frame[] = [];
    for (let i = 0; i < ROUTE_STEPS; i += 1) {
      const distance = FAR * Math.pow(NEAR / FAR, i / (ROUTE_STEPS - 1));
      frames.push({ distance, ...(await frame(page, { at: [tree[0], tree[1] + 2 + distance * 0.08, tree[2] - distance], look })) });
    }
    return frames;
  };

  // The level's own first views along every route, before any tree: what is left is the trees'.
  const level = [];
  for (const [index, entry] of TREES.entries()) level.push({ family: entry.name, ...summary(await route([entry.at[0], grounds[index] ?? 0, entry.at[1]], entry.look)) });

  const trees = [];
  for (const [index, entry] of TREES.entries()) {
    const tree: [number, number, number] = [entry.at[0], grounds[index] ?? 0, entry.at[1]];
    await away(tree);
    for (let i = 0; i < 10; i += 1) await frame(page, null);
    const batchesBefore = await forge<number>(page, "(d) => d.host()?.gpuDriven.stats().batches ?? 0");
    if (entry.kind === "plant") {
      await forge(page, "(d, a) => d.spawn(a)", [{
        id: `act_${(0xd0000 + index).toString(16).padStart(32, "0")}`, name: `LOD hitch ${entry.name}`, class: null, parent: null, spatiallyLoaded: true,
        transform: { p: tree, r: [0, 0, 0, 1], s: [1, 1, 1] },
        components: { plant: { type: "forge.plant@1", family: entry.family, prototype: 0, seed: 7 } },
      }]);
    } else {
      // Not awaited: the batch warms through the host's queue, which the stepped frames below pump.
      const matrix = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, tree[0], tree[1], tree[2], 1];
      await forge(page, "(d, a) => { void d.gpuDriven.install([a], 1, true, false, true); }",
        { name: `lod-hitch-${entry.name}`, mesh: entry.mesh, lods: entry.lods, cullStart: 0, cullEnd: 0, matrices: matrix });
    }
    // The warmup: until the tree's batch exists, the host's queue is empty and no pipeline was made for 30 frames.
    const warmup: Frame[] = [];
    let quiet = 0;
    const startedWarmup = Date.now();
    while (quiet < 30 && Date.now() - startedWarmup < 120_000) {
      const one = { distance: FAR, ...(await frame(page, null)) };
      warmup.push(one);
      const state = await forge<{ preparing: number; batches: number }>(page, "(d) => ({ preparing: d.host()?.preparingObjects().length ?? 0, batches: d.host()?.gpuDriven.stats().batches ?? 0 })");
      quiet = state.batches > batchesBefore && state.preparing === 0 && one.sync === 0 && one.async === 0 ? quiet + 1 : 0;
      if (quiet === 0) await page.waitForTimeout(20);
    }
    expect(quiet, `the ${entry.name} batch is built and its warmup settles`).toBe(30);
    const runs = [];
    // FORGE_LOD_HITCH_TRACE=1: a Chrome trace of the first tree's cold route (GPU process, Dawn), to read a long frame's cause.
    const trace = process.env.FORGE_LOD_HITCH_TRACE === "1" && index === 0 ? page.context().browser() : null;
    if (trace) await trace.startTracing(page, { categories: ["blink.user_timing", "gpu", "gpu.service", "dawn", "disabled-by-default-gpu.dawn", "gpu.dawn", "disabled-by-default-gpu.dawn.validation", "disabled-by-default-gpu.dawn.recording", "disabled-by-default-gpu.dawn.gpu", "disabled-by-default-gpu.service", "toplevel", "viz", "v8.execute", "devtools.timeline"] });
    for (let run = 0; run < RUNS; run += 1) {
      runs.push({ run, cold: run === 0, ...summary(await route(tree, entry.look)) });
      if (trace && run === 0) {
        mkdirSync(join(RENDER_REFS, "runs"), { recursive: true });
        writeFileSync(join(RENDER_REFS, "runs", `lod-hitch-trace-${PROFILE}.json`), await trace.stopTracing());
      }
    }
    trees.push({ family: entry.name, at: tree, warmup: summary(warmup), runs });
  }
  const record = {
    schema: 2, date: new Date().toISOString(), commit: git(["rev-parse", "HEAD"]), dirty: git(["status", "--porcelain"]) !== "",
    level: scene.level, profile: PROFILE, viewport: SMOKE_VIEWPORT, route: { far: FAR, near: NEAR, steps: ROUTE_STEPS },
    level_first_views: level, trees,
  };
  console.log(JSON.stringify(record, null, 2));
  mkdirSync(join(RENDER_REFS, "runs"), { recursive: true });
  const stamp = new Date().toISOString().replace(/[:.]/g, "-");
  writeFileSync(join(RENDER_REFS, "runs", `${stamp}-lod-hitch-${PROFILE}.json`), `${JSON.stringify(record, null, 2)}
`);
  expect(errors).toEqual([]);
});
