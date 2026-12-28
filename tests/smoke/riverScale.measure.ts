// PRE-13d: the river ecosystem at scale, `npm run measure:river-scale`. Headed Chrome on the real GPU, 1080p `high`,
// DPR 1, noon, the loop paused and stepped at 60 Hz (but `cold` and `edit`, which run on the page's own frames).
//
// - cold: an empty HTTP cache, the river's ecosystem on and off in turn: first frame, first planted cell, the
//   river whole, everything ready; bytes, peak memory, the longest frame, and the layers that came last. The
//   driver's own shader cache stays, so a first run on a machine compiles longer.
// - views: fixed views (both rivers, a mouth with a lake and the ocean, the thick bank) in alternating blocks:
//   neither ecosystem, the first river's, both, both twice as thick. Frames that capture a planar reflection apart.
// - layers: each layer's share of those views' frames, the ones that capture a reflection where the view has them.
// - hidden: the same views with captures of water nobody sees redrawn (the rule before PRE-13e) and not, in turn.
// - flight: up to 1 km along the longer river and back, cold then twice warm; then each layer's cost at its peaks.
// - peak: the layers' cost at one place of that flight (`FORGE_RIVER_SCALE_PEAK`, its metres), one page, no flight.
// - approach: a walk up to the thickest reeds and one across a bridge, both ways.
// - quality: the thick bank at low, medium and high.
// - edit: one bank erased and restored, the profile changed, five times away, off and on, deleted and undone, then
//   a reload: how long until the rings are whole, what changed, and what is left behind.
// Each part is short unless `FORGE_MEASURE_FULL=1` (measureLength.ts): fewer laps, stages and metres, one way there and back.
// Record: render-refs/runs/<stamp>-river-scale-<part>.json, shots render-refs/candidates/pre13d-*.png. It fails on a
// non-WebGPU run, a page error, plants that do not come back or a leak, never on the costs.
import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { expect, test, type Page } from "@playwright/test";
import { lakeBrushDab } from "../../src/engine/water/ecosystem/lakeBrushMask.ts";
import { equalClockCost, watchGpuClock, type ClockWatch } from "./gpuClock.ts";
import { gpuMemory, installGpuMemory } from "./gpuMemory.ts";
import { evaluate, frames, settle, type Frame, type Pose } from "./lakeMeasurePage.ts";
import { FULL, pick } from "./measureLength.ts";
import { RENDER_REFS } from "./renderPaths.ts";
import { RIVER_CAMERA } from "./riverReference.ts";
import { at, edit, fly, layerCosts, layerGroups, openStage, placements, prove, record, resources, ringOf, round, spread, watch, type FlightSample } from "./riverScalePage.ts";
import { bridgeWalk, flightPose, riverActors, riverCourse, SCALE_LEVELS, SCALE_PROFILES, scaleGround, scaleLevel, scaleProfileId, scaleViews, type ScaleStage } from "./riverScaleScene.ts";
import { openSmokeLevel } from "./smokePage.ts";

const LAPS = pick(3, 6), WARM = pick(8, 20), FRAMES = pick(15, 40), CYCLES = pick(3, 5);
const FLIGHT = { metres: pick(300, 1000), height: 30, ahead: 60, speed: 20 } as const;
const rivers = riverActors(scaleLevel("full")), riverIds = rivers.map(({ id }) => id);
const courses = rivers.map(riverCourse);
const bed = scaleGround();
const base = () => test.info().project.use.baseURL!;
const shot = async (page: Page, name: string) => {
  mkdirSync(join(RENDER_REFS, "candidates"), { recursive: true });
  await page.getByTestId("forge-canvas").screenshot({ path: join(RENDER_REFS, "candidates", `pre13d-${name}.png`) });
};
let clock: ClockWatch;
test.beforeAll(() => { clock = watchGpuClock(); });
test.afterAll(() => clock.stop());
type Part = { date: string; errors: string[] };
const part = (): Part => ({ date: new Date().toISOString(), errors: [] });

const KEYS = ["gpuMs", "submitMs", "cpuMs", "draws"] as const;
/** Each stage less the first, block by block of the same lap; the median over the laps and their range. */
function compare<S extends string>(blocks: Record<S, Frame[][]>, stages: readonly S[]) {
  const pick = (block: Frame[], capture: boolean) => block.filter((frame) => frame.capture === capture);
  return Object.fromEntries(stages.map((stage) => [stage, Object.fromEntries(([["plain", false], ["capture", true]] as const).map(([kind, capture]) => {
    const own = blocks[stage].flatMap((block) => pick(block, capture));
    if (!own.length) return [kind, null];
    const total = Object.fromEntries(KEYS.map((key) => [key, { p50: round(at(own.map((f) => f[key]), 0.5)), p95: round(at(own.map((f) => f[key]), 0.95)), max: round(Math.max(...own.map((f) => f[key]))) }]));
    const delta = (key: typeof KEYS[number], share: number) => {
      const laps = blocks[stage].flatMap((block, lap) => {
        const a = pick(block, capture), b = pick(blocks[stages[0]!][lap]!, capture);
        return a.length && b.length ? [at(a.map((f) => f[key]), share) - at(b.map((f) => f[key]), share)] : [];
      });
      return laps.length ? spread(laps) : null;
    };
    return [kind, { frames: own.length, total, delta: { gpuP50: delta("gpuMs", 0.5), gpuP95: delta("gpuMs", 0.95), submitP50: delta("submitMs", 0.5), draws: delta("draws", 0.5) },
      equalClock: equalClockCost(blocks[stages[0]!].flatMap((block) => pick(block, capture)), own, clock) }];
  }))]));
}

async function alternate<S extends string>(pages: Record<S, Page>, stages: readonly S[], laps = LAPS) {
  const blocks = Object.fromEntries(stages.map((stage) => [stage, [] as Frame[][]])) as Record<S, Frame[][]>;
  for (let lap = 0; lap < laps; lap += 1) for (const stage of lap % 2 ? [...stages].reverse() : stages) {
    await pages[stage].bringToFront();
    blocks[stage].push(await frames(pages[stage], WARM, FRAMES));
  }
  // The last frame's clock is bracketed by the next reading.
  await pages[stages[0]!].waitForTimeout(500);
  return blocks;
}
const clocks = (rows: ReturnType<typeof equalClockCost> | undefined) => rows?.map(({ mhz, frames, p50, p95 }) => `${mhz} MHz ${p50} / ${p95} (${frames})`).join(", ") || "-";
const show = (delta: { median: number; min: number; max: number } | null) => delta ? `${delta.median} (${delta.min}..${delta.max})` : "-";

test("river scale cold", async ({ browser }) => {
  const own = part(), runs: object[] = [];
  const pose = flightPose(courses[0]!, bed, 200, 12, 40);
  for (const stage of pick<readonly ("off" | "full")[]>(["off", "full"], ["off", "full", "full", "off", "off", "full"])) {
    const context = await browser.newContext({ viewport: { width: 1920, height: 1080 }, deviceScaleFactor: 1, baseURL: base() });
    const page = await context.newPage();
    watch(page, stage, own.errors);
    await installGpuMemory(page);
    const cdp = await context.newCDPSession(page);
    await cdp.send("Network.enable");
    await cdp.send("Network.clearBrowserCache");
    let bytes = 0;
    cdp.on("Network.loadingFinished", ({ encodedDataLength }) => { bytes += encodedDataLength; });
    await page.addInitScript((rivers) => {
      interface Layer { id: string; cells: number; instances: number; pending: number; queued: number }
      const marks: Record<string, number> = {}, layers: Record<string, number> = {};
      const state = { marks, layers, longestMs: 0, over50: 0, peakOpen: 0 };
      Object.assign(window, { __scaleCold: state });
      const mark = (name: string) => { marks[name] ??= performance.now(); };
      let last = 0, busy = false;
      const tick = (now: number) => {
        const canvas = document.querySelector("canvas[data-forge-backend]");
        if (last) { state.longestMs = Math.max(state.longestMs, now - last); if (now - last > 50) state.over50 += 1; }
        last = now;
        const { __forgeDev: dev, __forgeGpuMemory: gpu } = window as unknown as {
          __forgeDev?: { host(): { renderer: { info: { render: { calls: number } } } } | null; gpuDriven: { levelPlacements(): Promise<{ actor: string; loading: boolean; layers: Layer[] }[]> } };
          __forgeGpuMemory?: { pipelines: number };
        };
        if (canvas) mark("canvas");
        if ((gpu?.pipelines ?? 0) > 0) mark("firstPipeline");
        if (dev?.host()?.renderer.info.render.calls) mark("firstFrame");
        if (document.querySelector("canvas[data-forge-ready='1']")) mark("ready");
        if (dev?.host() && !busy) {
          busy = true;
          void dev.gpuDriven.levelPlacements().then((all) => {
            const own = all.filter(({ actor }) => rivers.includes(actor)), open = (layer: Layer) => layer.pending + layer.queued;
            const list = own.flatMap((entry) => entry.layers);
            if (list.some(({ instances }) => instances > 0)) mark("firstPlants");
            for (const layer of list) if (open(layer) > 0) layers[layer.id] = performance.now();
            state.peakOpen = Math.max(state.peakOpen, list.reduce((sum, layer) => sum + open(layer), 0));
            if (own.length && own.every(({ loading }) => !loading) && list.every((layer) => open(layer) === 0)) mark("riverWhole");
            else delete marks.riverWhole;
          }, () => {}).finally(() => { busy = false; });
        }
        requestAnimationFrame(tick);
      };
      requestAnimationFrame(tick);
    }, riverIds);
    await page.bringToFront();
    await openSmokeLevel(page, SCALE_LEVELS[stage], pose);
    await expect.poll(async () => (await placements(page)).every(({ loading, layers }) => !loading && layers.every(({ pending, queued }) => pending + queued === 0)), { timeout: 60_000 }).toBe(true);
    await page.waitForTimeout(1500);
    const { peakBytes, liveBytes, pipelines, shaderModules } = await gpuMemory(page);
    const cold = await page.evaluate(() => (window as unknown as { __scaleCold: { marks: Record<string, number>; layers: Record<string, number>; longestMs: number; over50: number; peakOpen: number } }).__scaleCold);
    const last = Object.entries(cold.layers).sort((a, b) => b[1] - a[1]).slice(0, 6).map(([id, ms]) => ({ id: id.split("/").slice(1).join("/"), ms: Math.round(ms) }));
    const run = { stage, marks: Object.fromEntries(Object.entries(cold.marks).map(([key, ms]) => [key, Math.round(ms)])), longestMs: Math.round(cold.longestMs), over50: cold.over50, peakOpenCells: cold.peakOpen, lastLayers: last,
      MiBRead: round(bytes / 1048576), peakMiB: round(peakBytes / 1048576), liveMiB: round(liveBytes / 1048576), pipelines, shaderModules, ring: ringOf(await placements(page), riverIds) };
    console.log(`cold ${JSON.stringify(run)}`);
    runs.push(run);
    await context.close();
  }
  await record("cold", { pose, runs }, own);
  expect(own.errors).toEqual([]);
});

test("river scale views", async ({ browser }) => {
  const own = part(), stages = pick<readonly ScaleStage[]>(["off", "full"], ["off", "one", "full", "dense", "bare"]);
  const views = scaleViews(courses, bed), pages = {} as Record<typeof stages[number], Page>, results: Record<string, unknown> = {};
  for (const stage of stages) pages[stage] = (await openStage(browser, base(), stage, views[0]!, own.errors)).page;
  for (const view of views) {
    const held: Record<string, unknown> = {};
    for (const stage of stages) {
      await settle(pages[stage], view);
      held[stage] = await resources(pages[stage], riverIds);
      await shot(pages[stage], `${view.id}-${stage}`);
    }
    const blocks = await alternate(pages, stages), costs = compare(blocks, stages);
    results[view.id] = { view, held, costs, blocks };
    for (const stage of stages) {
      const { plain, capture } = costs[stage] as Record<string, { total: Record<string, { p50: number; p95: number }>; delta: Record<string, ReturnType<typeof spread> | null>; equalClock: ReturnType<typeof equalClockCost> } | null>;
      const { river, liveMiB } = held[stage] as Awaited<ReturnType<typeof resources>>;
      console.log(`${view.id} ${stage}: gpu ${plain?.total.gpuMs!.p50}/${plain?.total.gpuMs!.p95} submit ${plain?.total.submitMs!.p50} draws ${plain?.total.draws!.p50} river ${river.instances} ${liveMiB} MiB`
        + ` | + gpu p95 ${show(plain?.delta.gpuP95 ?? null)} p50 ${show(plain?.delta.gpuP50 ?? null)} submit ${show(plain?.delta.submitP50 ?? null)} | equal clock ${clocks(plain?.equalClock)} | capture + gpu p95 ${show(capture?.delta.gpuP95 ?? null)} submit ${show(capture?.delta.submitP50 ?? null)}`);
    }
  }
  await record("views", { stages, results }, own);
  for (const page of Object.values(pages)) await page.context().close();
  expect(own.errors).toEqual([]);
});

test("river scale layers", async ({ browser }) => {
  const own = part(), views = scaleViews(courses, bed).filter(({ id }) => id !== "mouth"), results: Record<string, unknown> = {};
  const { page } = await openStage(browser, base(), "full", views[0]!, own.errors);
  for (const view of views) {
    await settle(page, view);
    const kind = (await frames(page, WARM, FRAMES)).some(({ capture }) => capture) ? "capture" : "plain";
    const roles = await layerCosts(page, layerGroups(SCALE_PROFILES), pick(2, LAPS), WARM, pick(12, 30), clock, kind);
    results[view.id] = { view, kind, roles };
    console.log(`${view.id}, ${kind} frames, ms with the layer less without it`);
    console.table(roles.map(({ role, batches, gpuP50, submitP50, draws, equalClock }) => ({ role, batches, equalClock: clocks(equalClock), gpuP50: show(gpuP50), submitP50: show(submitP50), draws })));
  }
  await record("layers", { results }, own);
  await page.context().close();
  expect(own.errors).toEqual([]);
});

/** The old rule on this page: every query answers "in sight", so a capture is redrawn wherever its water stands. */
const drawHidden = (page: Page, on: boolean) => evaluate(page, (dev, on) => {
  const renderer = dev.host().renderer as unknown as { isOccluded?: unknown };
  if (on) renderer.isOccluded = () => false;
  else delete renderer.isOccluded;
}, on);

test("river scale hidden", async ({ browser }) => {
  const own = part(), views = scaleViews(courses, bed), results: Record<string, unknown> = {};
  const modes = ["old off", "old full", "new off", "new full"] as const, pages = {} as Record<"off" | "full", Page>;
  for (const stage of ["off", "full"] as const) pages[stage] = (await openStage(browser, base(), stage, views[0]!, own.errors)).page;
  for (const view of views) {
    for (const stage of ["off", "full"] as const) await settle(pages[stage], view);
    const blocks = Object.fromEntries(modes.map((mode) => [mode, [] as Frame[][]])) as Record<typeof modes[number], Frame[][]>;
    for (let lap = 0; lap < LAPS; lap += 1) for (const mode of lap % 2 ? [...modes].reverse() : modes) {
      const [rule, stage] = mode.split(" ") as ["old" | "new", "off" | "full"], page = pages[stage];
      await page.bringToFront();
      await drawHidden(page, rule === "old");
      blocks[mode].push(await frames(page, WARM, FRAMES));
      if (lap === LAPS - 1) await shot(page, `hidden-${view.id}-${stage}-${rule}`);
    }
    // A frame the device rejected was not drawn, and reads as a cheap one: its numbers mean nothing.
    expect(own.errors.slice(0, 3)).toEqual([]);
    await pages.off.waitForTimeout(500);
    // Every frame together: the rule changes how many of them capture.
    const rows = modes.map((mode) => {
      const all = blocks[mode].flat(), ms = all.map(({ gpuMs }) => gpuMs), submit = all.map(({ submitMs }) => submitMs);
      return { mode, captures: round(all.filter(({ capture }) => capture).length / all.length), gpuMean: round(ms.reduce((sum, value) => sum + value, 0) / ms.length), gpuP50: round(at(ms, 0.5)), gpuP95: round(at(ms, 0.95)), submitP50: round(at(submit, 0.5)), draws: at(all.map(({ draws }) => draws), 0.5) };
    });
    const cost = (a: typeof modes[number], b: typeof modes[number]) => equalClockCost(blocks[a].flat(), blocks[b].flat(), clock);
    const equalClock = { oldRiver: cost("old off", "old full"), newRiver: cost("new off", "new full"), ruleOff: cost("old off", "new off"), ruleFull: cost("old full", "new full") };
    results[view.id] = { view, rows, equalClock, blocks };
    console.log(view.id);
    console.table(rows);
    for (const [name, value] of Object.entries(equalClock)) console.log(`  ${name}: ${clocks(value)}`);
  }
  // Up out of the valley until the lakes and the ocean show: how long the held image is seen.
  const page = pages.full, start = views[0]!, reveal: Record<string, unknown> = {};
  await page.bringToFront();
  for (const rule of ["old", "new"] as const) {
    await settle(page, start);
    await drawHidden(page, rule === "old");
    await frames(page, 60, 1);
    const rise: { metres: number; capture: boolean; seen: string[] }[] = [];
    for (let i = 0; i <= 160; i += 1) {
      const metres = i * 0.5, [x, y, z] = start.position, [tx, ty, tz] = start.target;
      rise.push({ metres, ...await evaluate(page, async (dev, { position: [x, y, z], target }) => {
        const host = dev.host() as unknown as { renderer: { backend: { isOccluded(context: unknown, object: unknown): boolean } }; scene: { traverse(run: (object: { name: string; visible: boolean; occlusionTest?: boolean; onBeforeRender: unknown }) => void): void } };
        dev.moveCamera(x, y, z, target);
        const { backend } = host.renderer, { isOccluded } = backend, seen: string[] = [];
        // What the query itself says, whatever the page makes the renderer answer.
        backend.isOccluded = (context, object) => { const hidden = isOccluded.call(backend, context, object); if (!hidden) seen.push((object as { name: string }).name); return hidden; };
        try { await dev.step(1000 / 60, true); } finally { backend.isOccluded = isOccluded; }
        return { capture: dev.host().gpuDriven.lastViews.some(({ role }) => role === "camera"), seen };
      }, { position: [x, y + metres, z] as [number, number, number], target: [tx, ty + metres * 0.6, tz] as [number, number, number] }) });
      if (i % 20 === 0) await shot(page, `reveal-${String(metres).padStart(2, "0")}-${rule}`);
    }
    reveal[rule] = rise;
    console.log(`rise ${rule}: ${rise.map(({ capture, seen }) => (capture ? "C" : ".") + (seen.length || "")).join(" ")}`);
  }
  await drawHidden(page, false);
  await record("hidden", { results, reveal }, own);
  for (const page of Object.values(pages)) await page.context().close();
  expect(own.errors).toEqual([]);
});

const summary = (samples: readonly FlightSample[]) => {
  const stat = (key: "wallMs" | "gpuMs" | "submitMs" | "cpuMs" | "draws" | "pending" | "queued" | "cells") => { const all = samples.map((s) => s[key]); return { p50: round(at(all, 0.5)), p95: round(at(all, 0.95)), max: round(Math.max(...all)) }; };
  return { wallMs: stat("wallMs"), gpuMs: stat("gpuMs"), submitMs: stat("submitMs"), cpuMs: stat("cpuMs"), draws: stat("draws"), pending: stat("pending"), queued: stat("queued"), cells: stat("cells"),
    over50: samples.filter(({ wallMs }) => wallMs > 50).map(({ metres, wallMs, cpuMs, gpuMs, pipelines }) => ({ metres: round(metres), wallMs: round(wallMs), cpuMs: round(cpuMs), gpuMs: round(gpuMs), pipelines })),
    pipelines: samples.reduce((sum, s) => sum + s.pipelines, 0), shaderModules: samples.reduce((sum, s) => sum + s.shaderModules, 0), peakMiB: round(Math.max(...samples.map(({ liveMiB }) => liveMiB))) };
};
/** The full stage less the bare one at the same place: the median over every 20 m of the way, of the warm passes. */
const alongWay = (off: readonly FlightSample[][], full: readonly FlightSample[][]) => {
  const bins = new Map<number, Record<"off" | "full", FlightSample[]>>();
  for (const [stage, passes] of [["off", off], ["full", full]] as const) for (const pass of passes) for (const sample of pass) {
    if (sample.capture) continue;
    const bin = Math.floor(sample.metres / 20) * 20;
    if (!bins.has(bin)) bins.set(bin, { off: [], full: [] });
    bins.get(bin)![stage].push(sample);
  }
  return [...bins].sort(([a], [b]) => a - b).flatMap(([metres, { off, full }]) => {
    if (!off.length || !full.length) return [];
    const ms = (samples: FlightSample[], share: number) => at(samples.map(({ gpuMs }) => gpuMs), share), equal = equalClockCost(off, full, clock, 10)[0];
    return [{ metres, p50: round(ms(full, 0.5) - ms(off, 0.5)), p95: round(ms(full, 0.95) - ms(off, 0.95)), off: round(ms(off, 0.5)), equalP50: equal?.p50 ?? null, equalP95: equal?.p95 ?? null }];
  });
};

/** The full stage less the bare one over every pass, frames that capture a reflection apart: as measured and at equal clocks. */
const flownCosts = (out: Record<"off" | "full", FlightSample[][]>) => Object.fromEntries(([["plain", false], ["capture", true]] as const).map(([kind, capture]) => {
  const [off, full] = (["off", "full"] as const).map((stage) => out[stage].flat().filter((sample) => sample.capture === capture)) as [FlightSample[], FlightSample[]];
  if (!off.length || !full.length) return [kind, null];
  const delta = (key: "gpuMs" | "submitMs", share: number) => round(at(full.map((s) => s[key]), share) - at(off.map((s) => s[key]), share));
  return [kind, { frames: [off.length, full.length], gpuP50: delta("gpuMs", 0.5), gpuP95: delta("gpuMs", 0.95), submitP50: delta("submitMs", 0.5), equalClock: equalClockCost(off, full, clock) }];
}));

/** Cold there and back, then twice warm, the two stages in turn. */
async function passes(pages: Record<"off" | "full", Page>, path: (Pose & { metres: number })[], warmLaps = pick(0, 2)) {
  const out: Record<"off" | "full", FlightSample[][]> = { off: [], full: [] };
  for (let lap = 0; lap <= warmLaps; lap += 1) for (const stage of lap % 2 ? (["full", "off"] as const) : (["off", "full"] as const)) {
    await settle(pages[stage], path[0]!);
    for (const way of [path, [...path].reverse()]) out[stage].push(await fly(pages[stage], way, riverIds));
  }
  // The last frame's clock is bracketed by the next reading.
  await pages.off.waitForTimeout(500);
  const costs = flownCosts(out);
  console.log(`cost ${JSON.stringify(costs)}`);
  return { samples: out, costs, summary: Object.fromEntries((["off", "full"] as const).map((stage) => [stage, out[stage].map(summary)])), way: alongWay(out.off.slice(pick(1, 2)), out.full.slice(pick(1, 2))) };
}

test("river scale flight", async ({ browser }) => {
  const own = part(), course = courses[0]!;
  const from = course[0]!.metres + 20, to = Math.min(from + FLIGHT.metres, course.at(-1)!.metres - FLIGHT.ahead - 20), step = FLIGHT.speed / RIVER_CAMERA.hz;
  const path = Array.from({ length: Math.floor((to - from) / step) + 1 }, (_, i) => ({ ...flightPose(course, bed, from + i * step, FLIGHT.height, FLIGHT.ahead), metres: i * step }));
  const pages = {} as Record<"off" | "full", Page>;
  for (const stage of ["off", "full"] as const) pages[stage] = (await openStage(browser, base(), stage, path[0]!, own.errors)).page;
  const flown = await passes(pages, path);
  console.log(`flight ${round(to - from)} m of ${round(course.at(-1)!.metres)} m`);
  for (const stage of ["off", "full"] as const) for (const [i, pass] of flown.summary[stage]!.entries()) console.log(`${stage} ${i < 2 ? "cold" : "warm"} ${i % 2 ? "back" : "there"}: ${JSON.stringify({ ...pass, over50: pass.over50.length })}`);
  const flight = { flight: FLIGHT, metres: to - from, way: flown.way, costs: flown.costs, summary: flown.summary, samples: flown.samples };
  // Kept if the run is cut while it measures the layers; the same file is written whole at the end.
  await record("flight", flight, own);
  // The dearest places at least 100 m apart, each layer's share of them.
  const peaks: { metres: number; p50: number; p95: number; equalP50: number | null }[] = [];
  for (const bin of [...flown.way].sort((a, b) => (b.equalP50 ?? b.p50) - (a.equalP50 ?? a.p50))) if (peaks.length < pick(1, 3) && peaks.every(({ metres }) => Math.abs(metres - bin.metres) >= 100)) peaks.push(bin);
  const layers = [];
  for (const peak of peaks) {
    const pose = { ...flightPose(course, bed, from + peak.metres + 10, FLIGHT.height, FLIGHT.ahead), id: `peak-${peak.metres}` };
    for (const stage of ["off", "full"] as const) { await settle(pages[stage], pose); await frames(pages[stage], WARM, 1); await shot(pages[stage], `${pose.id}-${stage}`); }
    const blocks = await alternate(pages, ["off", "full"]), costs = compare(blocks, ["off", "full"]);
    // Where a lake is in sight every frame may capture: the layers are read on the kind most frames are.
    const captures = blocks.full.flat().filter(({ capture }) => capture).length, kind = captures * 2 > blocks.full.flat().length ? "capture" : "plain";
    await pages.full.bringToFront();
    const roles = await layerCosts(pages.full, layerGroups([SCALE_PROFILES[0]]), pick(2, 4), WARM, pick(12, 30), clock, kind);
    layers.push({ peak, pose, kind, costs, roles, ring: ringOf(await placements(pages.full), riverIds) });
    console.log(`${pose.id}: ${kind} ${JSON.stringify((costs.full as unknown as Record<typeof kind, { delta: object } | null>)[kind]?.delta)}`);
    console.table(roles.map(({ role, batches, gpuP50, gpuP95, submitP50, draws, equalClock }) => ({ role, batches, equalClock: clocks(equalClock), gpuP50: show(gpuP50), gpuP95: show(gpuP95), submitP50: show(submitP50), draws })));
  }
  await record("flight", { ...flight, layers }, own);
  for (const page of Object.values(pages)) await page.context().close();
  expect(own.errors).toEqual([]);
});

test("river scale peak", async ({ browser }) => {
  const own = part(), course = courses[0]!, metres = Number(process.env.FORGE_RIVER_SCALE_PEAK ?? 240);
  const pose = { ...flightPose(course, bed, course[0]!.metres + 20 + metres + 10, FLIGHT.height, FLIGHT.ahead), id: `peak-${metres}` };
  const { page } = await openStage(browser, base(), "full", pose, own.errors);
  await settle(page, pose);
  const before = await gpuMemory(page), sample = await frames(page, WARM, 30);
  const captures = sample.filter(({ capture }) => capture).length, kind = captures * 2 > sample.length ? "capture" : "plain";
  const roles = await layerCosts(page, layerGroups([SCALE_PROFILES[0]]), 2, WARM, pick(12, 30), clock, kind);
  const after = await gpuMemory(page);
  console.log(`${pose.id}: ${captures} of ${sample.length} frames capture, layers on ${kind} frames; ${after.pipelines - before.pipelines} pipelines, ${after.shaderModules - before.shaderModules} modules meanwhile`);
  console.table(roles.map(({ role, batches, gpuP50, gpuP95, submitP50, draws, equalClock }) => ({ role, batches, equalClock: clocks(equalClock), gpuP50: show(gpuP50), gpuP95: show(gpuP95), submitP50: show(submitP50), draws })));
  await record("peak", { pose, kind, sample, roles, pipelines: after.pipelines - before.pipelines, pipelineLabels: after.pipelineLabels, ring: ringOf(await placements(page), riverIds) }, own);
  await page.context().close();
  expect(own.errors).toEqual([]);
});

test("river scale approach", async ({ browser }) => {
  const own = part(), view = scaleViews(courses, bed).find(({ id }) => id === "thick-bank")!;
  const pages = {} as Record<"off" | "full", Page>;
  for (const stage of ["off", "full"] as const) pages[stage] = (await openStage(browser, base(), stage, view, own.errors)).page;
  const walks: Record<string, (Pose & { metres: number })[]> = { bridge: bridgeWalk(courses[1]!, bed) };
  // From 60 m off to the reeds' edge, past every mesh LOD start, 3 m/s.
  const [vx, , vz] = view.position, [tx, ty, tz] = view.target, reach = Math.hypot(vx - tx, vz - tz), back = [(vx - tx) / reach, (vz - tz) / reach] as const;
  walks.reeds = Array.from({ length: 1080 }, (_, i) => {
    const away = 60 - i * 0.05, x = tx + back[0] * away, z = tz + back[1] * away;
    return { id: "reeds", metres: i * 0.05, position: [x, Math.max((bed(x, z) ?? ty) + 1.7, ty + 1), z], target: [tx, ty, tz] };
  });
  const results: Record<string, unknown> = {};
  for (const [id, whole] of Object.entries(walks)) {
    // The short run walks at twice the pace.
    const path = FULL ? whole : whole.filter((_, i) => i % 2 === 0);
    const { samples, costs, summary: sums, way } = await passes(pages, path);
    results[id] = { path: path.length, costs, summary: sums, way, samples };
    for (const stage of ["off", "full"] as const) for (const [i, pass] of sums[stage]!.entries()) console.log(`${id} ${stage} ${i < 2 ? "cold" : "warm"} ${i % 2 ? "back" : "there"}: ${JSON.stringify({ ...pass, over50: pass.over50.length })}`);
    console.table(way);
  }
  await record("approach", { results }, own);
  for (const page of Object.values(pages)) await page.context().close();
  expect(own.errors).toEqual([]);
});

test("river scale quality", async ({ browser }) => {
  const own = part(), views = scaleViews(courses, bed).filter(({ id }) => (FULL ? id !== "mouth" : id === "thick-bank")), results: Record<string, unknown> = {};
  // `high` is the views test's own.
  for (const quality of pick(["low", "medium"], ["low", "medium", "high"])) {
    const stages = ["off", "dense"] as const, pages = {} as Record<typeof stages[number], Page>;
    for (const stage of stages) pages[stage] = (await openStage(browser, base(), stage, views[0]!, own.errors, quality)).page;
    for (const view of views) {
      const held: Record<string, Awaited<ReturnType<typeof resources>>> = {};
      for (const stage of stages) { await settle(pages[stage], view); held[stage] = await resources(pages[stage], riverIds); await shot(pages[stage], `${view.id}-${stage}-${quality}`); }
      const costs = compare(await alternate(pages, stages), stages);
      results[`${quality} ${view.id}`] = { costs, held };
      const { total, delta } = (costs.dense as unknown as { plain: { total: Record<string, { p50: number; p95: number }>; delta: Record<string, ReturnType<typeof spread> | null> } }).plain;
      console.log(`${quality} ${view.id}: gpu ${total.gpuMs!.p50}/${total.gpuMs!.p95} draws ${total.draws!.p50} river ${held.dense!.river.instances} | + gpu p95 ${show(delta.gpuP95!)} p50 ${show(delta.gpuP50!)} submit ${show(delta.submitP50!)} ${round(held.dense!.liveMiB - held.off!.liveMiB)} MiB`);
    }
    for (const page of Object.values(pages)) await page.context().close();
  }
  await record("quality", { results }, own);
  expect(own.errors).toEqual([]);
});

test("river scale edit", async ({ browser }) => {
  const own = part(), view = scaleViews(courses, bed).find(({ id }) => id === "thick-bank")!, steps: Record<string, unknown>[] = [];
  const bare = await openStage(browser, base(), "off", view, own.errors);
  await settle(bare.page, view);
  const without = await resources(bare.page, riverIds);
  await bare.context.close();
  const { context, page } = await openStage(browser, base(), "full", view, own.errors);
  await settle(page, view);
  type Held = Awaited<ReturnType<typeof resources>>;
  const brief = ({ instances: _, bufferKinds: __, ...held }: Held) => held;
  const first = await resources(page, riverIds);
  // The land's far trees aside: a block grown before its terrain tiles came keeps the coarse ground's plants.
  const near = ({ instances }: Held) => Object.fromEntries(Object.entries(instances).filter(([name]) => !name.startsWith("foliage-far/")));
  const run = async (name: string, change: Parameters<typeof edit>[1]): Promise<Held> => {
    const timing = await edit(page, change), held = await resources(page, riverIds);
    steps.push({ name, timing, held: brief(held) });
    console.log(`${name}: ${JSON.stringify(Object.fromEntries(Object.entries(timing).map(([key, value]) => [key, round(value)])))} ${JSON.stringify(brief(held))}`);
    return held;
  };
  const wetland = riverIds[1]!, both = riverIds;
  // The bank at the view, 12 m of it, every layer: the shared exclusion.
  const cells = new Set<string>();
  lakeBrushDab(cells, view.target[0], view.target[2], 6);
  await run("erase one bank", { patch: { brushMask: [{ layer: "", paint: "", erase: [...cells].sort().join(" ") }] }, ids: [wetland] });
  const restored = await run("restore the bank", { patch: { brushMask: [] }, ids: [wetland] });
  expect.soft(near(restored), "the bank grows back the same").toEqual(near(first));
  await run("another profile", { patch: { profile: scaleProfileId("TemperateRiver") }, ids: [wetland] });
  const again = await run("the first profile", { patch: { profile: scaleProfileId(SCALE_PROFILES[1]) }, ids: [wetland] });
  expect.soft(near(again), "the profile grows back the same").toEqual(near(first));

  const cycles: Record<string, { away: object; back: object }[]> = { far: [], toggle: [], delete: [] }, leaks: string[] = [];
  const raw = scaleLevel("full").actors.filter(({ id }) => riverIds.includes(id));
  const compareBack = (kind: string, back: Held[]) => {
    const settled = back[0]!, last = back.at(-1)!;
    expect.soft(near(last), `${kind}: the same plants`).toEqual(near(first));
    for (const key of ["textures", "cacheEntries", "batches", "emptyBatches"] as const) if (last[key] !== settled[key]) leaks.push(`${kind} ${key} ${settled[key]} -> ${last[key]}`);
    // three's per-pass scratch buffers come and go with the frame the snapshot falls on.
    if (Math.abs(last.buffers - settled.buffers) > 2) leaks.push(`${kind} buffers ${settled.buffers} -> ${last.buffers}`);
    if (Math.abs(last.liveMiB - settled.liveMiB) > 0.25) {
      const grown = Object.entries(last.bufferKinds).filter(([key, count]) => count !== settled.bufferKinds[key]).map(([key, count]) => `${key} ${settled.bufferKinds[key] ?? 0} -> ${count}`);
      leaks.push(`${kind} MiB ${settled.liveMiB} -> ${last.liveMiB} (buffers by size:usage: ${grown.join(", ")})`);
    }
  };
  const [x, y, z] = view.position, away: Pose = { id: "away", position: [x + 6000, y, z], target: [x + 6050, y - 5, z] };
  let gone: Held | null = null;
  for (const [kind, leave, enter] of [
    ["far", null, null],
    ["toggle", { patch: { enabled: false }, ids: both }, { patch: { enabled: true }, ids: both }],
    ["delete", { destroy: both }, { spawn: raw }],
  ] as const) {
    const back: Held[] = [];
    for (let lap = 1; lap <= (kind === "far" ? pick(1, CYCLES) : CYCLES); lap += 1) {
      let out: Held, here: Held;
      if (leave) {
        out = await run(`${kind} ${lap} out`, leave);
        here = await run(`${kind} ${lap} back`, enter);
        expect.soft(out.river.rules, `${kind} ${lap}: no ring left`).toBe(0);
      } else {
        await settle(page, away, FULL); out = await resources(page, riverIds);
        await settle(page, view, FULL); here = await resources(page, riverIds);
        console.log(`far ${lap}: ${JSON.stringify({ away: brief(out), back: brief(here) })}`);
      }
      cycles[kind]!.push({ away: brief(out), back: brief(here) });
      back.push(here);
      if (kind === "delete") gone = out;
    }
    compareBack(kind, back);
  }
  console.log(`never on: ${JSON.stringify(brief(without))}`);
  console.log(`deleted : ${JSON.stringify(brief(gone!))}`);
  await page.reload();
  await expect(page.locator("canvas[data-forge-ready='1']")).toBeVisible({ timeout: 120_000 });
  await prove(page);
  await settle(page, view, FULL);
  const reloaded = await resources(page, riverIds);
  expect.soft(near(reloaded), "the reload grows the same plants").toEqual(near(first));
  await shot(page, "edit-reloaded");
  await record("edit", { view, without: brief(without), first: brief(first), steps, cycles, leaks, deleted: brief(gone!), reloaded: brief(reloaded) }, own);
  await evaluate(page, (dev) => dev.pause(), null);
  await context.close();
  expect.soft(leaks).toEqual([]);
  expect(own.errors).toEqual([]);
});
