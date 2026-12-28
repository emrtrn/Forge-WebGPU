// PRE-13d: what the river scale tests run in the page: opening a stage, a stepped flight with the ring's queue by
// placement, layer groups hidden one at a time, an edit timed to its settled ring, and the resource snapshots.
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { expect, type Browser, type BrowserContext, type Page } from "@playwright/test";
import type { FoliageRingLayer } from "../../src/engine/foliage/foliageRingHost.ts";
import { equalClockCost, type ClockWatch } from "./gpuClock.ts";
import { gpuMemory, installGpuMemory, type GpuMemory } from "./gpuMemory.ts";
import { evaluate, frames, type Frame, type Pose } from "./lakeMeasurePage.ts";
import { RENDER_REFS, REPO_ROOT, SMOKE_QUALITY, SMOKE_VIEWPORT } from "./renderPaths.ts";
import { RIVER_CAMERA } from "./riverReference.ts";
import { SCALE_LEVELS, SCALE_PROFILES, SCALE_WORLD, type ScaleStage } from "./riverScaleScene.ts";
import { git, isOptionalHlodMiss, openSmokeLevel } from "./smokePage.ts";

export const round = (value: number, digits = 2): number => Math.round(value * 10 ** digits) / 10 ** digits;
export const at = (values: readonly number[], share: number): number =>
  values.length ? [...values].sort((a, b) => a - b)[Math.min(values.length - 1, Math.floor(values.length * share))]! : Number.NaN;
export const spread = (values: readonly number[]) => ({ median: round(at(values, 0.5)), min: round(Math.min(...values)), max: round(Math.max(...values)) });

interface Placement { actor: string; water: string | null; loading: boolean; layers: readonly FoliageRingLayer[] }
interface Batch { name: string; zoneMode: string; setZoneMode(mode: "visible" | "hidden"): void }
/** What this file uses of `window.__forgeDev` past lakeMeasurePage.ts. */
interface ScaleDev {
  cameraFov(fov: number): void;
  patchComponent(id: string, key: string, patch: Record<string, unknown>): void;
  spawn(raw: unknown[]): string[];
  destroy(ids: string[]): void;
  waterResult(id: string): Promise<string | undefined>;
  gpuDriven: { levelPlacements(): Promise<Placement[]> };
  host(): { proof: { backend: string; adapter?: Record<string, string> | null }; gpuDriven: { lastBatches: Batch[] } };
}

export async function record(name: string, value: object, test: { date: string; errors: readonly string[] }): Promise<void> {
  mkdirSync(join(RENDER_REFS, "runs"), { recursive: true });
  const file = join(RENDER_REFS, "runs", `${test.date.replace(/[:.]/g, "-")}-river-scale-${name}.json`);
  writeFileSync(file, `${JSON.stringify({ date: test.date, commit: git(["rev-parse", "HEAD"]), dirty: git(["--no-optional-locks", "status", "--porcelain"]) !== "",
    world: SCALE_WORLD, profiles: SCALE_PROFILES, viewport: SMOKE_VIEWPORT, quality: SMOKE_QUALITY, camera: RIVER_CAMERA, ...value, errors: test.errors }, null, 1)}\n`);
  console.log(`record: ${file}`);
}

export function watch(page: Page, label: string, errors: string[]): void {
  // Printed as they come: the list fails the test only at its end, and a broken run is stopped in its first minute.
  const report = (text: string) => { if (errors.push(`${label}: ${text}`) <= 10) console.log(`PAGE ERROR ${label}: ${text}`); };
  page.on("pageerror", (error) => report(error.message));
  page.on("console", (message) => {
    if (message.type() === "error" && !isOptionalHlodMiss(message) || /Device lost|Foliage worker failed|not drawn|not read|validation error/i.test(message.text())) report(message.text().slice(0, 300));
  });
}

/** `stage` in a context of its own (the camera and the settings live in localStorage), on the real GPU, its loop paused. */
export async function openStage(browser: Browser, baseURL: string, stage: ScaleStage, pose: Pose, errors: string[], quality: string = SMOKE_QUALITY) {
  const context: BrowserContext = await browser.newContext({ viewport: SMOKE_VIEWPORT, deviceScaleFactor: 1, baseURL });
  const page = await context.newPage();
  watch(page, stage, errors);
  await installGpuMemory(page);
  await page.bringToFront();
  await openSmokeLevel(page, SCALE_LEVELS[stage], pose, "", quality);
  await prove(page);
  return { context, page };
}

export async function prove(page: Page): Promise<void> {
  await expect(page.locator("canvas[data-forge-backend='webgpu']")).toBeVisible();
  const adapter = await evaluate(page, (dev, camera) => {
    const hooks = dev as unknown as ScaleDev;
    hooks.cameraFov(camera.fov);
    dev.setHour(camera.hour);
    dev.pause();
    return Object.values(hooks.host().proof.adapter ?? {}).join(" ");
  }, RIVER_CAMERA);
  expect(adapter).not.toMatch(/swiftshader|software|fallback|llvmpipe|warp|microsoft basic/i);
}

export const placements = (page: Page): Promise<Placement[]> => evaluate(page, (dev) => (dev as unknown as ScaleDev).gpuDriven.levelPlacements(), null);

/** A ring's sums, the ground its cells cover and how much of it holds something. */
export function ringOf(all: readonly Placement[], actors: readonly string[]) {
  const layers = all.filter(({ actor }) => actors.includes(actor)).flatMap((placement) => placement.layers);
  const sum = (pick: (layer: FoliageRingLayer) => number) => layers.reduce((total, layer) => total + pick(layer), 0);
  return { rules: layers.length, cells: sum((l) => l.cells), empty: sum((l) => l.empty), instances: sum((l) => l.instances), pending: sum((l) => l.pending), queued: sum((l) => l.queued),
    cellHectares: round(sum((l) => l.cells * l.cellSize ** 2) / 10_000), usedHectares: round(sum((l) => (l.cells - l.empty) * l.cellSize ** 2) / 10_000) };
}

export interface FlightSample {
  at: number; metres: number; wallMs: number; cpuMs: number; submitMs: number; gpuMs: number; capture: boolean; draws: number;
  cells: number; instances: number; pending: number; queued: number; otherPending: number; pipelines: number; shaderModules: number; liveMiB: number;
}
/** One stepped pass. Each step waits for its frame's GPU time; the counts are read after the clock stopped. */
export const fly = (page: Page, path: readonly (Pose & { metres: number })[], rivers: readonly string[]): Promise<FlightSample[]> =>
  evaluate(page, async (dev, { path, rivers, hz }) => {
    const hooks = dev as unknown as ScaleDev;
    const { __forgeGpuMemory: memory } = window as unknown as { __forgeGpuMemory: GpuMemory };
    const { renderer, gpuDriven } = dev.host();
    const { info } = renderer, { compute } = renderer;
    let { pipelines, shaderModules } = memory, calls = 0;
    renderer.compute = (...args) => { calls += 1; return compute.apply(renderer, args); };
    info.autoReset = false;
    const samples: FlightSample[] = [];
    try {
      for (const { metres, position, target } of path) {
        info.reset();
        calls = 0;
        dev.moveCamera(...position, target);
        const step = await dev.step(1000 / hz, true) as Awaited<ReturnType<typeof dev.step>> & { startedAt: number };
        const wallMs = performance.now() - step.startedAt;
        if (!step.ran || step.gpuMs === null || step.submitMs === null) throw new Error(`${metres} m: ${JSON.stringify(step)}`);
        const ring = { cells: 0, instances: 0, pending: 0, queued: 0, otherPending: 0 };
        for (const { actor, layers } of await hooks.gpuDriven.levelPlacements()) for (const layer of layers) {
          if (!rivers.includes(actor)) { ring.otherPending += layer.pending; continue; }
          ring.cells += layer.cells; ring.instances += layer.instances; ring.pending += layer.pending; ring.queued += layer.queued;
        }
        samples.push({ at: Date.now(), metres, wallMs, cpuMs: step.cpuMs, submitMs: step.submitMs, gpuMs: step.gpuMs + (calls ? step.computeMs ?? 0 : 0),
          capture: gpuDriven.lastViews.some(({ role }) => role === "camera"), draws: info.render.drawCalls + gpuDriven.lastDraws, ...ring,
          pipelines: memory.pipelines - pipelines, shaderModules: memory.shaderModules - shaderModules, liveMiB: memory.liveBytes / 1048576 });
        ({ pipelines, shaderModules } = memory);
      }
    } finally {
      renderer.compute = compute;
      info.autoReset = true;
    }
    return samples;
  }, { path, rivers, hz: RIVER_CAMERA.hz });

/** What a layer draws as, by its id's stem. Order matters: the first match names the group. */
const ROLES: readonly (readonly [string, RegExp])[] = [
  ["bank trees", /^bank-tree/], ["floating", /lily|duckweed/], ["submerged", /milfoil|pondweed|eelgrass|crowfoot|starwort|watercress/], ["reeds", /reed|cattail/],
  ["boulders", /boulder|bar-stone/], ["cobble and gravel", /stones|pebbles|cobble|gravel/], ["deadwood", /log|branch|drift/], ["roots", /roots/],
  ["shrubs", /shrub|hazel|dogwood|willow/], ["grass and sedge", /grass|sedge|tussock/], ["litter", /litter/], ["ferns and flowers", /./],
];
/** The profiles' foliage types by role; a type two roles share goes to the first layer that lists it. */
export function layerGroups(profiles: readonly string[]): { role: string; types: string[] }[] {
  const groups = new Map<string, string[]>(), seen = new Set<string>();
  for (const profile of profiles) {
    const { layers } = JSON.parse(readFileSync(join(REPO_ROOT, "content/packs/starter/ecosystems", `${profile}.riverecosystem.json`), "utf8")) as { layers: { id: string; foliageType: string }[] };
    for (const { id, foliageType } of layers) {
      if (seen.has(foliageType)) continue;
      seen.add(foliageType);
      const role = ROLES.find(([, test]) => test.test(id))![0];
      groups.set(role, [...groups.get(role) ?? [], foliageType]);
    }
  }
  return [...groups].map(([role, types]) => ({ role, types }));
}

const showOnly = (page: Page, hidden: readonly string[]) => evaluate(page, (dev, hidden) => {
  // Every batch ever drawn here: a hidden one is no longer among the last frame's.
  const hooks = dev as unknown as ScaleDev, held = window as unknown as { __scaleBatches?: Set<Batch> };
  held.__scaleBatches ??= new Set();
  for (const batch of hooks.host().gpuDriven.lastBatches) held.__scaleBatches.add(batch);
  let count = 0;
  for (const batch of held.__scaleBatches) {
    const type = /^foliage(?:-far)?\/(ast_[0-9a-f]+)/.exec(batch.name)?.[1];
    if (!type) continue;
    const hide = hidden.includes(type);
    if (hide) count += 1;
    if ((batch.zoneMode === "hidden") !== hide) batch.setZoneMode(hide ? "hidden" : "visible");
  }
  return count;
}, hidden);

export interface LayerCost { role: string; batches: number; gpuP50: ReturnType<typeof spread>; gpuP95: ReturnType<typeof spread>; submitP50: ReturnType<typeof spread>; draws: number; equalClock: ReturnType<typeof equalClockCost> }
/**
 * What each role costs in the frame the page holds: its batches hidden (no cull, no draw, nothing compiles) against
 * the blocks with everything before and after it. A type the land or a lake shares is hidden there too.
 */
export async function layerCosts(page: Page, groups: readonly { role: string; types: readonly string[] }[], laps: number, warm: number, count: number, clock: ClockWatch, kind: "plain" | "capture" = "plain"): Promise<LayerCost[]> {
  const plain = (block: Frame[]) => { const own = block.filter(({ capture }) => capture === (kind === "capture")); return own.length ? own : block; };
  const all = { role: "all river types", types: groups.flatMap(({ types }) => types) };
  const deltas = [...groups, all].map((group) => ({ group, batches: 0, p50: [] as number[], p95: [] as number[], submit: [] as number[], draws: [] as number[], held: [] as Frame[], hidden: [] as Frame[] }));
  await showOnly(page, []);
  await frames(page, warm, 1);
  let before = plain(await frames(page, warm, count));
  for (let lap = 0; lap < laps; lap += 1) for (const entry of lap % 2 ? [...deltas].reverse() : deltas) {
    entry.batches = await showOnly(page, entry.group.types);
    const without = plain(await frames(page, warm, count));
    await showOnly(page, []);
    const after = plain(await frames(page, warm, count));
    const cost = (key: "gpuMs" | "submitMs" | "draws", share: number) => {
      const of = (block: Frame[]) => at(block.map((frame) => frame[key]), share);
      return (of(before) + of(after)) / 2 - of(without);
    };
    entry.p50.push(cost("gpuMs", 0.5)); entry.p95.push(cost("gpuMs", 0.95)); entry.submit.push(cost("submitMs", 0.5)); entry.draws.push(cost("draws", 0.5));
    entry.held.push(...before, ...after);
    entry.hidden.push(...without);
    before = after;
  }
  await page.waitForTimeout(500);
  return deltas.map(({ group, batches, p50, p95, submit, draws, held, hidden }) => ({ role: group.role, batches, gpuP50: spread(p50), gpuP95: spread(p95), submitP50: spread(submit), draws: at(draws, 0.5), equalClock: equalClockCost(hidden, held, clock) }));
}

/** Edits a running actor as the editor's session does and waits, on the page's own frames, until every ring is whole again. */
export async function edit(page: Page, change: { patch: Record<string, unknown>; ids: readonly string[] } | { destroy: readonly string[] } | { spawn: readonly unknown[] }) {
  await page.bringToFront();
  return evaluate(page, async (dev, change) => {
    const hooks = dev as unknown as ScaleDev;
    dev.resume();
    const frame = () => new Promise<number>((resolve) => requestAnimationFrame(resolve));
    for (let i = 0; i < 20; i += 1) await frame();
    const began = performance.now();
    if ("patch" in change) for (const id of change.ids) hooks.patchComponent(id, "ecosystem", change.patch);
    else if ("destroy" in change) hooks.destroy([...change.destroy]);
    else hooks.spawn([...change.spawn]);
    const changeMs = performance.now() - began;
    let last = await frame(), longest = 0, over50 = 0, quiet = 0, settledMs = 0, peak = 0;
    // Whole: nothing pending or queued anywhere for thirty frames (a rule change is compiled and planned a few frames later).
    while (quiet < 30) {
      const now = await frame();
      longest = Math.max(longest, now - last);
      if (now - last > 50) over50 += 1;
      last = now;
      const all = await hooks.gpuDriven.levelPlacements();
      const open = all.reduce((sum, { loading, layers }) => sum + (loading ? 1 : 0) + layers.reduce((n, layer) => n + layer.pending + layer.queued, 0), 0);
      peak = Math.max(peak, open);
      quiet = open === 0 && (dev.streaming().cache?.pending ?? 0) === 0 ? quiet + 1 : 0;
      if (quiet === 0) settledMs = performance.now() - began;
      if (performance.now() - began > 120_000) throw new Error(`Not settled: ${JSON.stringify(all.map(({ actor, loading }) => ({ actor, loading })))}`);
    }
    dev.pause();
    return { changeMs, settledMs, longestMs: longest, over50, peakOpenCells: peak };
  }, change);
}

/** What the page holds once settled: the rings, the foliage's batches and transforms, three's and the GPU's objects. */
export async function resources(page: Page, rivers: readonly string[]) {
  await frames(page, 6, 1);
  const { bufferKinds, pipelineLabels: __, unknownFormats: ___, ...gpu } = await gpuMemory(page);
  const all = await placements(page);
  const held = await evaluate(page, async (dev) => ({ streaming: dev.streaming(), stats: dev.gpuDriven.stats(), instances: await dev.gpuDriven.levelInstances(), far: await dev.gpuDriven.levelFar() }), null);
  const filled = Object.fromEntries(Object.entries(held.instances).filter(([, { count }]) => count > 0));
  return {
    river: ringOf(all, rivers), placements: all.length, far: held.far, batches: held.stats?.batches ?? 0, groups: held.stats?.groups ?? 0, emptyBatches: Object.keys(held.instances).length - Object.keys(filled).length,
    instances: filled, cacheEntries: held.streaming.cache?.entries ?? 0, three: held.streaming.gpu, liveMiB: round(gpu.liveBytes / 1048576), buffers: gpu.buffers, bufferKinds, textures: gpu.textures, pipelines: gpu.pipelines,
  };
}
