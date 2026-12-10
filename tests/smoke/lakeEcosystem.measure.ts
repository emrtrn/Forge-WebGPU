// The lake ecosystem's cost on the two reference lakes (PLE-09): `npm run measure:lake-ecosystem`. Headed
// Chrome on the real GPU, the smoke server and profile, 1080p `high`, DPR 1, the loop paused and stepped at
// 60 Hz. The config builds the world (lakeEcosystemScene.ts): one level with the lakes' ecosystems, one
// without, each in a page of its own; the blocks alternate between the pages.
//
// - Poses: each lake's overview (PLE-00's), and lake-1's reed bank from 12 m (where every small plant draws).
// - A lake's planar reflection redraws the scene at most every Reflection Interval (50 ms of wall time), so
//   a frame that captures one and a frame that does not are summarised apart: how many of a block's frames
//   capture depends on how long its frames take, and one median over both compares different frames. `play`
//   is the mean cost at 60 fps, one capture in three frames.
// - `draws`: each foliage type's draws in a capturing frame and in a plain one (the difference is what it
//   draws into the reflections).
// - `cycles`: five times 6 km away and back; GPU objects and bytes, three's counts and the rings must come
//   back where they were.
// Record: render-refs/runs/<stamp>-lake-ecosystem.json, shots render-refs/candidates/ple09-*.png. It fails
// on a non-WebGPU run, a page error, an unsettled ring or a leak, never on the costs.

import { mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { basename, join } from "node:path";
import { expect, test, type Page } from "@playwright/test";
import { gpuMemory, installGpuMemory } from "./gpuMemory.ts";
import { LAKE_LEVELS } from "./lakeEcosystemScene.ts";
import { RENDER_REFS, REPO_ROOT, SMOKE_QUALITY, SMOKE_VIEWPORT } from "./renderPaths.ts";
import { git, isOptionalHlodMiss, openSmokeLevel } from "./smokePage.ts";

const MODES = ["off", "on"] as const;
type Mode = (typeof MODES)[number];
type Vec = [number, number, number];
interface Pose { id: string; position: Vec; target: Vec }
const POSES: readonly Pose[] = [
  { id: "lake-1", position: [154.9, 44.54, 60.9], target: [109, 6.29, 15] },
  { id: "lake-2", position: [142.2, 51.52, -115.8], target: [90, 8.02, -168] },
  { id: "lake-1-bank", position: [133.37, 10.69, 28.55], target: [135.39, 6.69, 39.68] },
];
const HOME = POSES[0]!;
const AWAY: Pose = { id: "away", position: [HOME.position[0] + 6000, HOME.position[1], HOME.position[2]], target: [HOME.position[0] + 6050, HOME.position[1] - 5, HOME.position[2]] };
const ROUNDS = 6, WARM = 10, FRAMES = 40, CYCLES = 5;

interface Frame { capture: boolean; cpuMs: number; submitMs: number; cullMs: number; computeMs: number; renderMs: number; gpuMs: number; gpuComputeMs: number; draws: number; dispatches: number }
interface Counted { instances: number; pending?: number; cells?: number; blocks?: number; rings?: number }
interface Dev {
  pause(): void; resume(): void;
  moveCamera(x: number, y: number, z: number, target: Vec): void;
  setWeather(id: string): void; setSeason(season: string): void; setHour(hour: number): void;
  streaming(): { cache?: { pending: number; entries: number }; gpu?: unknown };
  step(ms: number, compute: boolean): Promise<{ ran: boolean; cpuMs: number; gpuMs: number | null; computeMs: number | null; submitMs: number | null }>;
  gpuDriven: { level(): Promise<Counted | null>; levelFar(): Promise<Counted | null>; stats(): { batches: number; groups: number; instances: number } | null };
  host(): {
    renderer: { compute(...args: unknown[]): unknown; info: { autoReset: boolean; reset(): void; render: { drawCalls: number } } };
    gpuDriven: { cull(...args: unknown[]): unknown; lastDraws: number; lastViews: { role: string }[]; lastBatches: { name: string; lastDraws: number }[] };
  };
}

const evaluate = <A, T>(page: Page, run: (dev: Dev, arg: A) => T | Promise<T>, arg: A): Promise<T> =>
  page.evaluate(([source, value]) => (new Function("dev", "arg", `return (${source})(dev, arg);`) as (dev: unknown, arg: unknown) => T)(
    (window as unknown as { __forgeDev: unknown }).__forgeDev, value), [run.toString(), arg] as const) as Promise<T>;

const round = (value: number) => Math.round(value * 100) / 100;
const mib = (bytes: number) => round(bytes / 1048576);
const at = (values: readonly number[], share: number) => round([...values].sort((a, b) => a - b)[Math.min(values.length - 1, Math.floor(values.length * share))]!);
const KEYS = ["cpuMs", "submitMs", "cullMs", "computeMs", "renderMs", "gpuMs", "gpuComputeMs", "draws", "dispatches"] as const;
const summary = (frames: readonly Frame[]) => ({ frames: frames.length, ...Object.fromEntries(KEYS.map((key) => {
  const values = frames.map((frame) => frame[key]);
  return [key, { median: at(values, 0.5), p95: at(values, 0.95) }];
})) }) as { frames: number } & Record<(typeof KEYS)[number], { median: number; p95: number }>;

const state = (page: Page) => evaluate(page, async (dev) => {
  const { cache, gpu } = dev.streaming(), batches = dev.gpuDriven.stats();
  return { pending: cache?.pending ?? 0, entries: cache?.entries ?? 0, three: gpu, ring: await dev.gpuDriven.level(), far: await dev.gpuDriven.levelFar(), batches: batches && { batches: batches.batches, groups: batches.groups, instances: batches.instances } };
}, null);

/** The camera at `pose`, running until nothing is pending and the counts hold over four polls; then paused. */
async function settle(page: Page, pose: Pose) {
  await page.bringToFront();
  await evaluate(page, (dev, { position: [x, y, z], target }) => { dev.moveCamera(x, y, z, target); dev.resume(); }, pose);
  let last = "", same = 0;
  for (let i = 0; i < 200 && same < 4; i += 1) {
    await page.waitForTimeout(600);
    const next = await state(page), key = JSON.stringify(next);
    same = next.pending === 0 && next.ring !== null && next.ring.pending === 0 && key === last ? same + 1 : 0;
    last = key;
  }
  if (same < 4) throw new Error(`${pose.id} did not settle: ${last}`);
  await evaluate(page, (dev) => dev.pause(), null);
  return JSON.parse(last) as Awaited<ReturnType<typeof state>>;
}

/** `count` stepped frames after `warm`; the parts of the submission as frameParts.ts splits it. */
const frames = (page: Page, warm: number, count: number): Promise<Frame[]> => evaluate(page, async (dev, { warm, count }) => {
  const { renderer, gpuDriven } = dev.host();
  const { compute, info } = renderer;
  const { cull } = gpuDriven;
  let culling = false, calls = 0, dispatches = 0, cullMs = 0, computeMs = 0;
  renderer.compute = (...args) => {
    const began = performance.now();
    const result = compute.apply(renderer, args);
    calls += 1;
    if (culling) { computeMs += performance.now() - began; dispatches += Array.isArray(args[0]) ? args[0].length : 1; }
    return result;
  };
  gpuDriven.cull = (...args) => {
    const began = performance.now();
    culling = true;
    try { return cull.apply(gpuDriven, args); } finally { culling = false; cullMs += performance.now() - began; }
  };
  info.autoReset = false;
  try {
    const out: Frame[] = [];
    for (let i = -warm; i < count; i += 1) {
      info.reset();
      calls = dispatches = cullMs = computeMs = 0;
      const step = await dev.step(1000 / 60, true);
      if (i < 0) continue;
      if (!step.ran || step.gpuMs === null || step.submitMs === null) throw new Error(`frame ${i}: ${JSON.stringify(step)}`);
      const gpuComputeMs = calls > 0 ? step.computeMs ?? 0 : 0;
      out.push({ capture: gpuDriven.lastViews.some(({ role }) => role === "camera"), cpuMs: step.cpuMs, submitMs: step.submitMs,
        cullMs: cullMs - computeMs, computeMs, renderMs: step.submitMs - cullMs, gpuMs: step.gpuMs + gpuComputeMs, gpuComputeMs,
        draws: info.render.drawCalls + gpuDriven.lastDraws, dispatches });
    }
    return out;
  } finally {
    renderer.compute = compute;
    gpuDriven.cull = cull;
    info.autoReset = true;
  }
}, { warm, count });

/** The foliage types' file names by GUID (the starter pack's). */
const typeNames = new Map<string, string>();
const PACK = join(REPO_ROOT, "content", "packs", "starter");
for (const file of readdirSync(PACK, { recursive: true }) as string[]) {
  if (file.endsWith(".foliagetype.json")) typeNames.set((JSON.parse(readFileSync(join(PACK, file), "utf8")) as { id: string }).id, basename(file, ".foliagetype.json"));
}

/** Each foliage type's draws in one capturing frame and one plain frame. */
async function drawsByType(page: Page) {
  const sample = (capture: boolean) => evaluate(page, async (dev, capture) => {
    for (let i = 0; i < 60; i += 1) {
      await dev.step(1000 / 60, false);
      const { gpuDriven } = dev.host();
      if (gpuDriven.lastViews.some(({ role }) => role === "camera") === capture) return gpuDriven.lastBatches.map(({ name, lastDraws }) => [name, lastDraws] as const);
    }
    return [];
  }, capture);
  const name = (batch: string) => batch.replace(/ast_[0-9a-f]+/, (guid) => typeNames.get(guid) ?? guid);
  const out: Record<string, { plain: number; reflected: number }> = {};
  for (const [batch, draws] of await sample(false)) (out[name(batch)] ??= { plain: 0, reflected: 0 }).plain += draws;
  for (const [batch, draws] of await sample(true)) (out[name(batch)] ??= { plain: 0, reflected: 0 }).reflected += draws;
  for (const entry of Object.values(out)) entry.reflected -= entry.plain;
  return Object.fromEntries(Object.entries(out).filter(([, { plain, reflected }]) => plain > 0 || reflected > 0)
    .sort(([, a], [, b]) => b.reflected - a.reflected || b.plain - a.plain));
}

async function memory(page: Page) {
  const { pipelineLabels: _, ...gpu } = await gpuMemory(page);
  return { ...gpu, liveMiB: mib(gpu.liveBytes) };
}

test("lake ecosystem: frame cost with and without it, and no leak over cell cycles", async ({ browser }) => {
  test.setTimeout(900_000);
  const errors: string[] = [];
  const pages = {} as Record<Mode, Page>;
  for (const mode of MODES) {
    // Its own context: the page's camera pose and settings live in localStorage.
    const context = await browser.newContext({ viewport: SMOKE_VIEWPORT, deviceScaleFactor: 1, baseURL: test.info().project.use.baseURL! });
    const page = pages[mode] = await context.newPage();
    page.on("pageerror", (error) => errors.push(`${mode}: ${error.message}`));
    page.on("console", (message) => {
      if (message.type() === "error" && !isOptionalHlodMiss(message) || /Device lost|Foliage worker failed|not drawn|lake ecosystem .*not read/.test(message.text())) errors.push(`${mode}: ${message.text()}`);
    });
    await installGpuMemory(page);
    await page.bringToFront();
    await openSmokeLevel(page, LAKE_LEVELS[mode], HOME);
    await expect(page.locator("canvas[data-forge-backend='webgpu']")).toBeVisible();
    await evaluate(page, (dev) => { dev.setWeather("clear"); dev.setSeason("summer"); dev.setHour(12); }, null);
    await settle(page, HOME);
  }

  const record: Record<string, unknown> = { date: new Date().toISOString(), commit: git(["rev-parse", "HEAD"]), dirty: git(["status", "--porcelain"]) !== "",
    viewport: SMOKE_VIEWPORT, quality: SMOKE_QUALITY, rounds: ROUNDS, framesPerBlock: FRAMES, errors };
  const poses: Record<string, unknown> = record.poses = {};
  const cycles: Record<string, unknown> = record.cycles = {};
  mkdirSync(join(RENDER_REFS, "candidates"), { recursive: true });
  mkdirSync(join(RENDER_REFS, "runs"), { recursive: true });
  const file = join(RENDER_REFS, "runs", `${new Date().toISOString().replace(/[:.]/g, "-")}-lake-ecosystem.json`);
  const save = () => writeFileSync(file, `${JSON.stringify(record, null, 2)}\n`);

  for (const pose of POSES) {
    const states = {} as Record<Mode, Awaited<ReturnType<typeof settle>>>;
    const samples: Record<Mode, Frame[]> = { off: [], on: [] };
    for (const mode of MODES) {
      states[mode] = await settle(pages[mode], pose);
      await pages[mode].getByTestId("forge-canvas").screenshot({ path: join(RENDER_REFS, "candidates", `ple09-${pose.id}-${mode}.png`) });
    }
    expect(states.on.batches!.batches).toBeGreaterThan(states.off.batches!.batches);
    for (let lap = 0; lap < ROUNDS; lap += 1) for (const mode of lap % 2 === 0 ? MODES : [...MODES].reverse()) {
      await pages[mode].bringToFront();
      samples[mode].push(...await frames(pages[mode], WARM, FRAMES));
    }
    const result: Record<string, unknown> = poses[pose.id] = { pose };
    for (const mode of MODES) {
      const plain = samples[mode].filter(({ capture }) => !capture), capturing = samples[mode].filter(({ capture }) => capture);
      const mean = (key: "cpuMs" | "submitMs" | "gpuMs", of: Frame[]) => of.reduce((sum, frame) => sum + frame[key], 0) / Math.max(1, of.length);
      const play = Object.fromEntries((["cpuMs", "submitMs", "gpuMs"] as const).map((key) => [key, round((2 * mean(key, plain) + mean(key, capturing)) / 3)]));
      const entry = { state: states[mode], memory: await memory(pages[mode]), plain: plain.length ? summary(plain) : null, capture: capturing.length ? summary(capturing) : null, play,
        draws: await drawsByType(pages[mode]), samples: samples[mode] };
      result[mode] = entry;
      const brief = (of: ReturnType<typeof summary> | null) => of && Object.fromEntries(Object.entries(of).map(([key, value]) => [key, typeof value === "number" ? value : `${value.median}/${value.p95}`]));
      console.log(`${pose.id} ${mode}: ${JSON.stringify({ plain: brief(entry.plain), capture: brief(entry.capture), play, batches: states[mode].batches, MiB: entry.memory.liveMiB })}`);
    }
    save();
  }

  for (const mode of MODES) {
    const page = pages[mode];
    const snapshot = async (pose: Pose) => ({ state: await settle(page, pose), gpu: await memory(page) });
    const first = await snapshot(HOME);
    const laps: { away: typeof first; back: typeof first }[] = [];
    cycles[mode] = { first, laps };
    for (let lap = 0; lap < CYCLES; lap += 1) {
      const away = await snapshot(AWAY), back = await snapshot(HOME);
      laps.push({ away, back });
      save();
      const brief = ({ state, gpu }: typeof first) => ({ cells: state.ring?.cells, instances: state.ring?.instances, far: state.far?.instances, entries: state.entries, buffers: gpu.buffers, textures: gpu.textures, MiB: gpu.liveMiB, pipelines: gpu.pipelines, three: state.three });
      console.log(`${mode} cycle ${lap + 1}: ${JSON.stringify({ away: brief(away), back: brief(back) })}`);
    }
    // Measured from the first return: the ring the poses left (cells behind the camera stay a while) and
    // models the first view never drew are no leak.
    const settled = laps[0]!.back, last = laps.at(-1)!.back;
    expect(last.state, `${mode}: rings, batches and three's counts come back`).toEqual(settled.state);
    expect(last.gpu.textures, `${mode}: textures`).toBe(settled.gpu.textures);
    // three's per-pass scratch buffers come and go with the frame the snapshot falls on.
    expect(Math.abs(last.gpu.buffers - settled.gpu.buffers), `${mode}: buffers`).toBeLessThanOrEqual(2);
    expect(laps.at(-1)!.away.gpu.buffers, `${mode}: buffers away`).toBeLessThanOrEqual(laps[0]!.away.gpu.buffers + 2);
  }
  save();
  expect(errors).toEqual([]);
  console.log(`record: ${file}`);
});
