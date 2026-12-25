// PRE-13c: npm run measure:river-ecosystem -- -g route
// One paused page per stage. Station costs exclude count readbacks. Flights
// wait for each GPU sample and read its main view before moving the camera.
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { isDeepStrictEqual } from "node:util";
import { expect, test, type BrowserContext, type Page } from "@playwright/test";
import { MAX_INSTANCE_LODS } from "../../src/engine/world/instanceCulling.ts";
import { installGpuMemory, type GpuMemory } from "./gpuMemory.ts";
import { AWAY, evaluate, frames, settle, type Frame, type Pose } from "./lakeMeasurePage.ts";
import { RENDER_REFS, REPO_ROOT, SMOKE_QUALITY, SMOKE_VIEWPORT } from "./renderPaths.ts";
import { RIVER_PROFILES, riverLevel, type RiverProfile } from "./riverEcosystemScene.ts";
import { RIVER_CAMERA } from "./riverReference.ts";
import { LAST_FRAME, PASSAGE, ROUTE_METRES, ROUTE_POINTS, ROUTE_VERSION, routeFrame, SPEED, STATIONS } from "./riverRoute.ts";
import { git, isOptionalHlodMiss, openSmokeLevel } from "./smokePage.ts";

const SEED = 11, LAPS = 6, WARM = 10, FRAMES = 40;
const STAGES = ["off", "full"] as const;
type Stage = typeof STAGES[number];
type Pair<T> = Record<Stage, T>;
type Station = typeof STATIONS[number];
const track = Array.from({ length: LAST_FRAME + 1 }, (_, i) => routeFrame(i));
const round = (n: number) => Math.round(n * 1000) / 1000;
function at(values: number[], share: number) {
  return values.sort((a, b) => a - b)[Math.min(values.length - 1, Math.floor(values.length * share))]!;
}
function stats(values: number[]) {
  return { p50: round(at(values, 0.5)), p95: round(at(values, 0.95)), max: round(Math.max(...values)) };
}

function profileTypes(profile: RiverProfile) {
  const file = join(REPO_ROOT, "content", "packs", "starter", "ecosystems", `${profile}.riverecosystem.json`);
  const { layers } = JSON.parse(readFileSync(file, "utf8")) as { layers: { id: string; foliageType: string }[] };
  const types: Record<string, string[]> = {};
  for (const { id, foliageType } of layers) (types[foliageType] ??= []).push(id);
  return types;
}

// Exact batch names, as in countRiver. Landscape stands with their own reach
// have a separate @suffix. Ordinary landscape rules can share the same batch.
type Names = Record<string, { id: string; far: boolean }>;
function batchNames(types: string[]): Names {
  const names: Names = {};
  for (const id of types) {
    names[`foliage/${id}`] = names[`foliage/${id}#floating`] = { id, far: false };
    names[`foliage-far/${id}`] = { id, far: true };
  }
  return names;
}
interface Batch {
  name: string;
  viewLayers: number[];
  zoneMode: string;
  readCounts(renderer: unknown, view: number): Promise<number[]>;
}
interface RouteDev {
  cameraFov(fov: number): void;
  gpuDriven: { levelInstances(): Promise<Record<string, { count: number; digest: number }>> };
  host(): {
    renderer: unknown;
    gpuDriven: {
      lastViews: { role: string; layer: number }[];
      lastBatches: Batch[];
      readMainCount(batch: Batch): Promise<number>;
    };
  };
}

async function snapshot(page: Page, pose: Pose, names: Names) {
  await settle(page, pose);
  await frames(page, 12, 1);
  return evaluate(page, async (dev, { names, slots }) => {
    const hooks = dev as unknown as RouteDev;
    const { renderer, gpuDriven } = hooks.host();
    const main = gpuDriven.lastViews.find(view => view.role === "main");
    if (!main) throw new Error("Missing main view");
    const ring = await dev.gpuDriven.level(), far = await dev.gpuDriven.levelFar();
    if (!ring || ring.pending !== 0) throw new Error("Unsettled foliage ring");
    const instances = await hooks.gpuDriven.levelInstances();
    // Empty batches can be retained after visiting a different station.
    const levelInstances = Object.fromEntries(Object.entries(instances).filter(([, value]) => value.count > 0));
    const byType: Record<string, { lod: number[]; billboards: number }> = {};
    for (const { id } of Object.values(names)) byType[id] ??= { lod: Array<number>(slots).fill(0), billboards: 0 };
    const lod = Array<number>(slots).fill(0);
    let billboards = 0;
    const drawn: Record<string, number[]> = {};
    await Promise.all(gpuDriven.lastBatches.map(async batch => {
      if (!batch.name.startsWith("foliage/") && !batch.name.startsWith("foliage-far/")) return;
      const view = batch.viewLayers.indexOf(main.layer);
      if (view < 0 || batch.zoneMode !== "visible") return;
      const counts = await batch.readCounts(renderer, view);
      if (!counts.some(n => n > 0)) return;
      drawn[batch.name] = counts;
      const type = names[batch.name];
      if (!type) return;
      const row = byType[type.id]!;
      counts.forEach((count, i) => {
        if (type.far) { row.billboards += count; billboards += count; }
        else { row.lod[i] = (row.lod[i] ?? 0) + count; lod[i] = (lod[i] ?? 0) + count; }
      });
    }));
    return { ring, far, levelInstances, drawn, byType, lod, billboards };
  }, { names, slots: MAX_INSTANCE_LODS });
}
type Snapshot = Awaited<ReturnType<typeof snapshot>>;

function costs(blocks: Pair<Frame[][]>) {
  const totals = (stage: Stage) => {
    const all = blocks[stage].flat();
    return { gpuMs: stats(all.map(f => f.gpuMs)), submitMs: stats(all.map(f => f.submitMs)), draws: stats(all.map(f => f.draws)) };
  };
  const delta = (key: "gpuMs" | "submitMs" | "draws", share: number) => {
    const laps = blocks.full.map((block, i) => at(block.map(f => f[key]), share) - at(blocks.off[i]!.map(f => f[key]), share));
    return { median: round(at([...laps], 0.5)), min: round(Math.min(...laps)), max: round(Math.max(...laps)), laps: laps.map(round) };
  };
  return { off: totals("off"), full: totals("full"), delta: {
    gpuP50: delta("gpuMs", 0.5), gpuP95: delta("gpuMs", 0.95), submitP50: delta("submitMs", 0.5), submitP95: delta("submitMs", 0.95), draws: delta("draws", 0.5),
  } };
}

async function measureStation(pages: Pair<Page>, profile: RiverProfile, station: Station, names: Names) {
  const first = {} as Pair<Snapshot>;
  for (const stage of STAGES) {
    const page = pages[stage];
    first[stage] = await snapshot(page, station, names);
    const shot = `pre13c-route-${profile}-${station.id}${stage === "off" ? "-off" : ""}.png`;
    await page.getByTestId("forge-canvas").screenshot({ path: join(RENDER_REFS, "candidates", shot) });
  }
  const blocks: Pair<Frame[][]> = { off: [], full: [] };
  for (let lap = 0; lap < LAPS; lap++) {
    for (const stage of lap % 2 ? [...STAGES].reverse() : STAGES) {
      await pages[stage].bringToFront();
      blocks[stage].push(await frames(pages[stage], WARM, FRAMES));
    }
  }
  return { station, first, costs: costs(blocks), blocks };
}

// No Playwright round trip per step. dev.step waits for rAF and the frame's
// GPU timestamps. Stop wall timing before diagnostic readbacks (as for costs).
function flight(page: Page, names: Names, reverse: boolean) {
  return evaluate(page, async (dev, { names, path, hz }) => {
    const { __forgeGpuMemory: memory } = window as unknown as { __forgeGpuMemory: GpuMemory };
    const { gpuDriven } = (dev as unknown as RouteDev).host();
    let { pipelines, shaderModules } = memory;
    const samples = [];
    for (const { frame, metres, position, target } of path) {
      dev.moveCamera(...position, target);
      const step = await dev.step(1000 / hz, true);
      const wallMs = performance.now() - (step as typeof step & { startedAt: number }).startedAt;
      if (!step.ran || step.gpuMs === null || step.submitMs === null) throw new Error(`Frame ${frame}: ${JSON.stringify(step)}`);
      const ring = await dev.gpuDriven.level();
      if (!ring || ring.pending === undefined) throw new Error(`No ring at frame ${frame}`);
      const batches = gpuDriven.lastBatches.filter(batch => names[batch.name]);
      const counts = await Promise.all(batches.map(batch => gpuDriven.readMainCount(batch)));
      samples.push({
        frame, metres, wallMs, cpuMs: step.cpuMs, submitMs: step.submitMs, gpuMs: step.gpuMs + (step.computeMs ?? 0),
        pending: ring.pending, instances: ring.instances, drawn: counts.reduce((a, b) => a + b, 0),
        pipelines: memory.pipelines - pipelines, shaderModules: memory.shaderModules - shaderModules,
      });
      pipelines = memory.pipelines;
      shaderModules = memory.shaderModules;
    }
    return samples;
  }, { names, path: reverse ? [...track].reverse() : track, hz: RIVER_CAMERA.hz });
}
type Sample = Awaited<ReturnType<typeof flight>>[number];

function largestChange(samples: Sample[], baseline?: Sample[]) {
  const count = (i: number) => samples[i]!.drawn - (baseline?.[i]?.drawn ?? 0);
  let peak = 1;
  const delta = (i: number) => count(i) - count(i - 1);
  for (let i = 2; i < samples.length; i++) if (Math.abs(delta(i)) > Math.abs(delta(peak))) peak = i;
  const { frame, metres } = samples[peak]!;
  return { frame, metres, from: count(peak - 1), to: count(peak), change: delta(peak), absolute: Math.abs(delta(peak)) };
}

function summarize(samples: Sample[]) {
  const keys = ["wallMs", "gpuMs", "submitMs", "cpuMs", "pending", "instances", "drawn", "pipelines", "shaderModules"] as const;
  return {
    stats: Object.fromEntries(keys.map(key => [key, stats(samples.map(s => s[key]))])),
    over50ms: samples.filter(s => Math.max(s.wallMs, s.gpuMs, s.cpuMs, s.submitMs) > 50),
    pipelines: samples.reduce((sum, s) => sum + s.pipelines, 0),
    shaderModules: samples.reduce((sum, s) => sum + s.shaderModules, 0),
    pendingAtStations: Object.fromEntries(STATIONS.map(({ id, frame }) => [id, samples.find(s => s.frame === frame)!.pending])),
    largestChange: largestChange(samples),
  };
}

async function measureFlights(pages: Pair<Page>, names: Names) {
  const passes: Pair<Sample[][]> = { off: [], full: [] };
  // Alternate the stages lap by lap: GPU clocks drift over the minutes a stage's flights take.
  for (let lap = 0; lap <= 2; lap++) {
    for (const stage of lap % 2 ? [...STAGES].reverse() : STAGES) {
      await settle(pages[stage], STATIONS[0]!);
      for (const reverse of [false, true]) passes[stage].push(await flight(pages[stage], names, reverse));
    }
  }
  return passes.full.map((full, i) => {
    const off = passes.off[i]!;
    // Pair the two stages at the same frame and direction. Net counts remove the
    // background in shared batches, subject to worker delivery timing.
    return { lap: Math.floor(i / 2), warmup: i < 2, direction: i % 2 ? "toG0" : "toG1",
      largestNetChange: largestChange(full, off), off: summarize(off), full: summarize(full), samples: { off, full } };
  });
}

for (const profile of RIVER_PROFILES) test(`river route ${SEED} ${profile}`, async ({ browser }) => {
  test.setTimeout(1_800_000);
  const date = new Date().toISOString(), commit = git(["rev-parse", "HEAD"]);
  const dirty = git(["--no-optional-locks", "status", "--porcelain"]) !== "";
  const types = profileTypes(profile), names = batchNames(Object.keys(types));
  const errors: string[] = [], contexts: BrowserContext[] = [];
  const pages = {} as Pair<Page>;
  mkdirSync(join(RENDER_REFS, "candidates"), { recursive: true });
  mkdirSync(join(RENDER_REFS, "runs"), { recursive: true });
  try {
    for (const stage of STAGES) {
      const context = await browser.newContext({ viewport: SMOKE_VIEWPORT, deviceScaleFactor: 1, baseURL: test.info().project.use.baseURL! });
      contexts.push(context);
      const page = pages[stage] = await context.newPage();
      page.on("pageerror", error => errors.push(`${stage}: ${error.message}`));
      page.on("console", message => {
        if ((message.type() === "error" && !isOptionalHlodMiss(message)) ||
          /Device lost|Foliage worker failed|not drawn|not read|validation error/i.test(message.text())) {
          errors.push(`${stage}: ${message.text().slice(0, 300)}`);
        }
      });
      await installGpuMemory(page);
      await page.bringToFront();
      await openSmokeLevel(page, riverLevel(SEED, profile, stage), STATIONS[0]!);
      await expect(page.locator("canvas[data-forge-backend='webgpu']")).toBeVisible();
      await evaluate(page, (dev, camera) => {
        (dev as unknown as RouteDev).cameraFov(camera.fov);
        dev.setHour(camera.hour);
        dev.pause();
      }, RIVER_CAMERA);
    }

    // The ring retains cells out to 1.25 times its radius and has density
    // hysteresis. Start both sweeps with the same history, on the same pages.
    for (const stage of STAGES) await settle(pages[stage], AWAY);
    const stations = [];
    for (const station of STATIONS) stations.push(await measureStation(pages, profile, station, names));
    console.log(`${profile} main view, profile types including shared batches. Costs in ms, full minus off.`);
    console.table(stations.map(({ station, first: { full }, costs: { delta } }) => ({
      station: station.id, toPassage: round(station.passageMetres), routeLeft: round(ROUTE_METRES - station.metres),
      generated: full.ring.instances, LOD: full.lod.join("/") || "0", far: full.billboards,
      gpuP50: delta.gpuP50.median, gpuP95: delta.gpuP95.median, submitP50: delta.submitP50.median,
    })));

    const flights = await measureFlights(pages, names);
    for (const { lap, direction, full, off, largestNetChange } of flights) {
      console.log(`${profile} ${lap || "warm"} ${direction}: pipelines off/full ${off.pipelines}/${full.pipelines}, >50ms ${off.over50ms.length}/${full.over50ms.length}, largest net change ${largestNetChange.change} at ${largestNetChange.metres} m`);
    }
    // Keep both snapshots in the record even on a repeatability failure.
    for (const stage of STAGES) await settle(pages[stage], AWAY);
    const repeats = [];
    const differences: string[] = [];
    for (const { station, first } of stations) {
      const again = {} as Pair<Snapshot>;
      for (const stage of STAGES) {
        const next = again[stage] = await snapshot(pages[stage], station, names);
        for (const key of ["ring", "far", "levelInstances", "drawn", "byType"] as const) {
          if (!isDeepStrictEqual(first[stage][key], next[key])) differences.push(`${station.id} ${stage} ${key}`);
        }
      }
      repeats.push({ id: station.id, ...again });
    }

    const file = join(RENDER_REFS, "runs", `${date.replace(/[:.]/g, "-")}-river-route-${SEED}-${profile}.json`);
    const record = {
      date, commit, dirty, seed: SEED, profile, types, viewport: SMOKE_VIEWPORT, deviceScaleFactor: 1, quality: SMOKE_QUALITY,
      route: ROUTE_VERSION, points: ROUTE_POINTS, passageXZ: PASSAGE, metres: ROUTE_METRES, speedMps: SPEED, camera: RIVER_CAMERA,
      framesPerPass: track.length, beforeStationSweep: AWAY, stationLaps: LAPS, framesPerBlock: FRAMES, warmFramesPerBlock: WARM,
      counts: "Ring and far totals cover the level. Profile LOD and flight drawn include shared batches. Net change pairs full minus off by frame.",
      stations, flights, repeats, differences, errors,
    };
    writeFileSync(file, JSON.stringify(record, null, 1) + "\n");
    console.log(`record: ${file}`);
    expect(errors).toEqual([]);
    expect(differences, "settled station repeatability").toEqual([]);
  } finally {
    await Promise.all(contexts.map(context => context.close()));
  }
});
