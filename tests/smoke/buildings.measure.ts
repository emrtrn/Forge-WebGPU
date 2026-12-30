// PB3 (buildings plan §8): the cost of World Builder's generated buildings. Same seed, one page per variant, the
// variants interleaved in blocks so the GPU's clock steps hit all of them; `full` less `none` is the buildings' cost,
// `none` less `bare` the walls' and steps'. A second test photographs the handover from the real buildings to HLOD. The
// rooms behind the windows (PB6g) are `full` less `noRooms`, by day and by night, and with the distance on one front.
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { expect, test, type Browser, type BrowserContext, type Page } from "@playwright/test";
import { buildingPoses, buildingsLevel, BUILDINGS_WORLD, facadePath, FENCE_VARIANTS, roleCounts, ROOM_VARIANTS, SETTLEMENTS, type SettlementName, type Variant } from "./buildingsScene.ts";
import { cityDraws, requireCityGpu } from "./cityPage.ts";
import { equalClockCost, watchGpuClock } from "./gpuClock.ts";
import { gpuMemory, installGpuMemory } from "./gpuMemory.ts";
import { evaluate, frames, settle, type Frame, type Pose } from "./lakeMeasurePage.ts";
import { FULL, pick } from "./measureLength.ts";
import { RENDER_REFS, SMOKE_QUALITY, SMOKE_VIEWPORT } from "./renderPaths.ts";
import { git, isOptionalHlodMiss, openSmokeLevel } from "./smokePage.ts";

const LAPS = pick(4, 8), WARM = pick(8, 10), FRAMES = pick(20, 40);
/** Static batches as the game draws them, or every one through the automatic LODs (`FORGE_BUILDINGS_LOD=1`). */
const LOD = process.env.FORGE_BUILDINGS_LOD === "1";
interface Stage { readonly id: string; readonly variant: Variant; readonly query: string }
const stage = (variant: Variant, lod = false): Stage => ({ id: lod ? `${variant}+lod` : variant, variant, query: lod ? "&staticPath=gpu" : "" });
const STAGES: readonly Stage[] = LOD ? [stage("full"), stage("none"), stage("full", true), stage("none", true)] : (["full", "cubes", "none", "bare"] as const).map((variant) => stage(variant));
/** What is reported as `a` less `b`. */
const COSTS: readonly (readonly [name: string, a: string, b: string])[] = LOD
  ? [["buildings", "full", "none"], ["buildings with LODs", "full+lod", "none+lod"], ["all with LODs", "full+lod", "full"]]
  : [["buildings", "full", "none"], ["cubes", "cubes", "none"], ["walls and steps", "none", "bare"]];
const FENCE_STAGES: readonly Stage[] = FENCE_VARIANTS.map((variant) => stage(variant));
const FENCE_COSTS: typeof COSTS = [["fences", "full", "noFences"], ["cube fences", "cubeFences", "noFences"], ["furniture", "noFences", "noStreet"], ["fences instead of cubes", "full", "cubeFences"]];
const ROOM_STAGES: readonly Stage[] = ROOM_VARIANTS.map((variant) => stage(variant)), ROOM_COSTS: typeof COSTS = [["rooms", "full", "noRooms"]];
const NOON = 12, EVENING = 20, FRONT_LAPS = 6, FRONT_FRAMES = 40;
const SHOTS = join(RENDER_REFS, "candidates");

const round = (value: number, digits = 2) => Math.round(value * 10 ** digits) / 10 ** digits;
const middle = (values: readonly number[]) => round(at(values, 0.5), 3);
const at = (values: readonly number[], share: number) => [...values].sort((a, b) => a - b)[Math.min(values.length - 1, Math.floor(values.length * share))]!;
const KEYS = ["gpuMs", "gpuComputeMs", "submitMs", "cullMs", "computeMs", "renderMs", "cpuMs"] as const;
const summary = (block: readonly Frame[]) => Object.fromEntries(KEYS.map((key) => {
  const values = block.map((frame) => frame[key]);
  return [key, { p50: round(at(values, 0.5)), p95: round(at(values, 0.95)) }];
})) as Record<(typeof KEYS)[number], { p50: number; p95: number }>;

/** `variant` in a context of its own on the real GPU; the level keeps its own light. */
const open = (browser: Browser, baseURL: string, settlement: SettlementName, { id, variant, query }: Stage, pose: Pose, errors: string[]) =>
  openLevel(browser, baseURL, buildingsLevel(settlement, variant), id, query, pose, errors);
async function openLevel(browser: Browser, baseURL: string, level: string, id: string, query: string, pose: Pose, errors: string[]) {
  const context: BrowserContext = await browser.newContext({ viewport: SMOKE_VIEWPORT, deviceScaleFactor: 1, baseURL });
  const page = await context.newPage();
  const report = (text: string) => { if (errors.push(`${id}: ${text}`) <= 10) console.log(`PAGE ERROR ${id}: ${text}`); };
  page.on("pageerror", (error) => report(error.message));
  page.on("console", (message) => {
    if (message.type() === "error" && !isOptionalHlodMiss(message) || /Device lost|validation error/i.test(message.text())) report(message.text().slice(0, 300));
  });
  await installGpuMemory(page);
  await page.bringToFront();
  await openSmokeLevel(page, level, pose, query, SMOKE_QUALITY);
  await requireCityGpu(page, SMOKE_QUALITY);
  return { context, page };
}

interface DrawItem { object: { name: string; parent: DrawItem["object"] | null } }
/** One frame's draws in every view by what made them, from the object's and its parents' names. */
const drawsBySource = (page: Page): Promise<Record<string, number>> => evaluate(page, async (dev) => {
  const { renderer } = dev.host(), { info } = renderer;
  const backend = (renderer as unknown as { backend: { _draw(...args: unknown[]): void } }).backend, draw = backend._draw;
  const counts: Record<string, number> = {};
  const SOURCES: readonly (readonly [string, RegExp])[] = [["HLOD", /^HLOD/], ["foliage", /^foliage/], ["buildings and rocks", /^(s12-cell\/)?staticMesh\//], ["fences", /^fence|^structure fence/], ["walls and steps", /^structure/],
    ["cubes, fences and signs", /^shape/], ["roads", /road|street|path|kerb/i], ["terrain", /terrain|landscape/i]];
  backend._draw = function (...args) {
    draw.apply(this, args);
    const names: string[] = [];
    for (let object: DrawItem["object"] | null = (args[0] as DrawItem).object; object; object = object.parent) if (object.name) names.push(object.name);
    const source = SOURCES.find(([, test]) => names.some((name) => test.test(name)))?.[0] ?? `other: ${names.join(" < ").slice(0, 60)}`;
    counts[source] = (counts[source] ?? 0) + 1;
  };
  try { info.reset(); await dev.step(1000 / 60, false); } finally { backend._draw = draw; }
  return counts;
}, null);

const shot = (page: Page, name?: string) => page.getByTestId("forge-canvas").screenshot(name === undefined ? {} : { path: join(SHOTS, `${name}.png`) });

function record(name: string, value: object, errors: readonly string[]): void {
  const date = new Date().toISOString();
  mkdirSync(join(RENDER_REFS, "runs"), { recursive: true });
  const file = join(RENDER_REFS, "runs", `${date.replace(/[:.]/g, "-")}-buildings-${name}.json`);
  writeFileSync(file, `${JSON.stringify({ date, commit: git(["rev-parse", "HEAD"]), dirty: git(["--no-optional-locks", "status", "--porcelain"]) !== "",
    world: BUILDINGS_WORLD, viewport: SMOKE_VIEWPORT, quality: SMOKE_QUALITY, ...value, errors }, null, 1)}\n`);
  console.log(`record: ${file}`);
}

/** Every stage's page at every pose and hour (none: the level's own), in blocks that take turns; `name` is the record's. */
async function measureCosts(browser: Browser, baseURL: string, settlement: SettlementName, name: string, STAGES: readonly Stage[], COSTS: readonly (readonly [name: string, a: string, b: string])[], hours: readonly (number | null)[] = [null]): Promise<void> {
  const errors: string[] = [], only = process.env.FORGE_BUILDINGS_POSES?.split(",");
  const poses = buildingPoses(settlement).poses.filter(({ id }) => only?.includes(id) ?? true);
  mkdirSync(SHOTS, { recursive: true });
  const pages = new Map<string, Page>(), contexts: BrowserContext[] = [];
  const clock = watchGpuClock();
  const results = [];
  try {
    for (const entry of STAGES) {
      const { context, page } = await open(browser, baseURL, settlement, entry, poses[0]!, errors);
      contexts.push(context);
      pages.set(entry.id, page);
      // Paused at once: only the page being measured draws.
      await evaluate(page, (dev) => dev.pause(), null);
    }
    for (const pose of poses) {
      const settled: Record<string, Awaited<ReturnType<typeof settle>>> = {};
      for (const { id } of STAGES) settled[id] = await settle(pages.get(id)!, pose);
      for (const hour of hours) {
        const blocks = new Map<string, Frame[]>(STAGES.map(({ id }) => [id, []]));
        // The new light's sky captures are over before the first block.
        if (hour !== null) for (const { id } of STAGES) {
          await evaluate(pages.get(id)!, (dev, hour) => dev.setHour(hour), hour);
          await frames(pages.get(id)!, 40, 1);
        }
        for (let lap = 0; lap < LAPS; lap += 1) for (const { id } of lap % 2 ? [...STAGES].reverse() : STAGES) {
          const page = pages.get(id)!;
          await page.bringToFront();
          blocks.get(id)!.push(...await frames(page, WARM, FRAMES));
        }
        const held: Record<string, object> = {};
        for (const { id } of STAGES) {
          const page = pages.get(id)!, draws = await cityDraws(page);
          const { liveBytes, textures, textureBytes, buffers, bufferBytes } = await gpuMemory(page);
          const foliage = await evaluate(page, (dev) => dev.gpuDriven.levelInstances(), null);
          const sources = await drawsBySource(page);
          console.log(`  ${id} draws: ${JSON.stringify(sources)}`);
          held[id] = { draws, sources, foliage, memory: { liveMiB: round(liveBytes / 1048576), textures, textureMiB: round(textureBytes / 1048576), buffers, bufferMiB: round(bufferBytes / 1048576) } };
          if (!LOD) await shot(page, `${name.endsWith("fences") ? "pb4" : name.endsWith("rooms") ? "pb6g" : "pb3"}-${settlement}-${pose.id}-${hour === null ? "" : `${hour}-`}${id}`);
        }
        await pages.get(STAGES[0]!.id)!.waitForTimeout(400); // The clock's last samples.
        const stages = Object.fromEntries(STAGES.map(({ id }) => [id, { ...summary(blocks.get(id)!), frames: blocks.get(id)!.length, ...held[id], settled: settled[id] }]));
        const costs = Object.fromEntries(COSTS.map(([name, a, b]) => [name, {
          ...Object.fromEntries(KEYS.map((key) => [key, round(stages[a]![key].p50 - stages[b]![key].p50)])),
          gpuEqualClock: equalClockCost(blocks.get(b)!, blocks.get(a)!, clock),
        }]));
        results.push({ pose, hour, stages, costs });
        for (const { id } of STAGES) {
          const { gpuMs, submitMs, cpuMs } = stages[id]!, { draws } = held[id] as { draws: Awaited<ReturnType<typeof cityDraws>> };
          const views = Object.entries(draws.perView).map(([view, { draws: count, triangles }]) => `${view} ${count}/${round(triangles / 1e6)}M`).join(" ");
          console.log(`${settlement}/${pose.id}${hour === null ? "" : `/${hour}`}/${id}: GPU ${gpuMs.p50} (p95 ${gpuMs.p95}), submit ${submitMs.p50} (${submitMs.p95}), main ${cpuMs.p50} (${cpuMs.p95}), hlod ${draws.streaming.hlod.visible}; ${views}`);
        }
        for (const [name, cost] of Object.entries(costs)) console.log(`  ${name}: ${JSON.stringify(cost)}`);
      }
    }
  } finally {
    clock.stop();
    if (results.length) record(name, {
      settlement, laps: LAPS, warm: WARM, framesPerBlock: FRAMES, full: FULL,
      roles: Object.fromEntries([...new Set(STAGES.map(({ variant }) => variant))].map((variant) => [variant, roleCounts(settlement, variant)])), results,
    }, errors);
    for (const context of contexts) await context.close();
  }
  expect(errors).toEqual([]);
}

for (const settlement of SETTLEMENTS) test(`${settlement} cost`, ({ browser, baseURL }) => measureCosts(browser, baseURL!, settlement, `${settlement}${LOD ? "-lod" : ""}`, STAGES, COSTS));
test("town fences", ({ browser, baseURL }) => measureCosts(browser, baseURL!, "town", "town-fences", FENCE_STAGES, FENCE_COSTS));

for (const settlement of SETTLEMENTS) test(`${settlement} rooms`, ({ browser, baseURL }) => measureCosts(browser, baseURL!, settlement, `${settlement}-rooms`, ROOM_STAGES, ROOM_COSTS, [NOON, EVENING]));

/** What fills the picture whatever the distance: both fronts, or one classroom window (the worst a room can cost). */
const FRONTS = { x: 0, y: 5.25, height: 10.5 }, PANE = { x: 6.65, y: 6, height: 1.2 };
/** `view` from `metres` away, always as large in the picture: only the window's distance tiers change. */
const front = (page: Page, metres: number, warm = 2, view = FRONTS) => evaluate(page, async (dev, { metres, warm, x, y, height }) => {
  (dev as unknown as { cameraFov(fov: number): void }).cameraFov(Math.atan(height / 2 / metres) * 360 / Math.PI);
  dev.moveCamera(x, y, metres, [x, y, 0]);
  for (let i = 0; i < warm; i += 1) await dev.step(1000 / 60, false);
}, { metres, warm, ...view });

interface ShotStep { luminance: number; mean: number; p999: number }
/** Each picture's mean luminance, and its mean and 99.9th percentile difference from the one before (0-255). One at a time: the page cannot hold them all. */
async function compareShots(page: Page, shots: readonly Buffer[]): Promise<ShotStep[]> {
  const steps: ShotStep[] = [];
  for (const [i, shot] of shots.entries()) steps.push(await page.evaluate(async ({ source, first }) => {
    const held = window as unknown as { __lastShot?: Float32Array };
    const bitmap = await createImageBitmap(await (await fetch(`data:image/png;base64,${source}`)).blob(), { resizeWidth: 960, resizeHeight: 540 });
    const context = new OffscreenCanvas(960, 540).getContext("2d", { willReadFrequently: true })!;
    context.drawImage(bitmap, 0, 0);
    bitmap.close();
    const { data } = context.getImageData(0, 0, 960, 540), luma = new Float32Array(960 * 540), last = first ? luma : held.__lastShot!;
    for (let k = 0; k < luma.length; k += 1) luma[k] = 0.2126 * data[k * 4]! + 0.7152 * data[k * 4 + 1]! + 0.0722 * data[k * 4 + 2]!;
    const histogram = new Uint32Array(1024);
    let sum = 0, apart = 0, p999 = 1023;
    for (let k = 0; k < luma.length; k += 1) { const step = Math.abs(luma[k]! - last[k]!); sum += luma[k]!; apart += step; histogram[Math.floor(step * 4)]! += 1; }
    held.__lastShot = luma;
    for (let above = histogram[p999]!; above < luma.length / 1000 && p999 > 0; above += histogram[p999]!) p999 -= 1;
    return { luminance: sum / luma.length, mean: apart / luma.length, p999: p999 / 4 };
  }, { source: shot.toString("base64"), first: i === 0 }));
  return steps;
}

for (const [name, hour] of [["day", NOON], ["night", EVENING]] as const) test(`room distance ${name}`, async ({ browser, baseURL }) => {
  const errors: string[] = [], pages = new Map<string, Page>(), contexts: BrowserContext[] = [], clock = watchGpuClock();
  const costs: object[] = [], sweeps: Record<string, object> = {}, still: object[] = [];
  mkdirSync(SHOTS, { recursive: true });
  try {
    for (const variant of ROOM_VARIANTS) {
      const { context, page } = await openLevel(browser, baseURL!, facadePath(variant), variant, "", { id: "front", position: [0, 5, 12], target: [0, 5, 0] }, errors);
      contexts.push(context);
      pages.set(variant, page);
      await page.waitForTimeout(1500);
      await evaluate(page, (dev) => dev.pause(), null);
    }
    for (const page of pages.values()) { await page.bringToFront(); await evaluate(page, (dev, hour) => dev.setHour(hour), hour); await front(page, 12, 40); }
    // One distance inside each tier: every layer, one furniture layer, one picture, none, none and no light.
    for (const metres of [12, 32, 66, 110, 150]) {
      const blocks = { full: [] as Frame[], noRooms: [] as Frame[] };
      for (let lap = 0; lap < FRONT_LAPS; lap += 1) for (const variant of lap % 2 ? [...ROOM_VARIANTS].reverse() : ROOM_VARIANTS) {
        const page = pages.get(variant)!;
        await page.bringToFront();
        await front(page, metres, 2, PANE);
        blocks[variant].push(...await frames(page, WARM, FRONT_FRAMES));
      }
      for (const [variant, page] of pages) await shot(page, `pb6g-pane-${metres}m-${hour}-${variant}`);
      await pages.get("full")!.waitForTimeout(400); // The clock's last samples.
      const cost = { metres, hour, full: middle(blocks.full.map(({ gpuMs }) => gpuMs)), noRooms: middle(blocks.noRooms.map(({ gpuMs }) => gpuMs)), gpuEqualClock: equalClockCost(blocks.noRooms, blocks.full, clock) };
      costs.push(cost);
      console.log(JSON.stringify(cost));
    }
    // Out through every threshold and back, a picture every other metre; the same without rooms is what the view itself changes.
    const out = Array.from({ length: 72 }, (_, i) => 8 + 2 * i);
    for (const [variant, page] of pages) {
      await page.bringToFront();
      const ways: Buffer[][] = [];
      for (const way of [out, [...out].reverse()]) {
        const shots: Buffer[] = [];
        for (const metres of way) { await front(page, metres); shots.push(await shot(page)); }
        ways.push(shots);
      }
      const back = ways[1]!.reverse(), steps = (await compareShots(page, ways[0]!)).map((step, i, all) => ({ to: out[i]!, ...step, change: step.luminance - all[Math.max(0, i - 1)]!.luminance }));
      const returned = [];
      for (const metres of [12, 20, 32, 48, 66, 90, 110, 140]) returned.push({ metres, ...(await compareShots(page, [ways[0]![(metres - 8) / 2]!, back[(metres - 8) / 2]!]))[1]! });
      for (const metres of [12, 32, 66, 90, 110, 150]) writeFileSync(join(SHOTS, `pb6g-front-${metres}m-${hour}-${variant}.png`), ways[0]![(metres - 8) / 2]!);
      sweeps[`${hour}/${variant}`] = { steps, returned };
      const worst = [...steps].sort((a, b) => Math.abs(b.change) - Math.abs(a.change)).slice(0, 4);
      console.log(`${hour}/${variant}: luminance ${out.filter((m) => m % 10 === 0).map((m) => `${m}m ${round(steps[(m - 8) / 2]!.luminance, 1)}`).join(", ")}`);
      console.log(`  largest steps ${JSON.stringify(worst, (_, value: unknown) => typeof value === "number" ? round(value) : value)}; there and back at most ${round(Math.max(...returned.map(({ mean }) => mean)), 3)}`);
    }
    // Standing in the middle of each blend: eight frames one after another.
    for (const metres of [19, 47, 90, 120]) for (const [variant, page] of pages) {
      await page.bringToFront();
      await front(page, metres, 12);
      const shots: Buffer[] = [];
      for (let i = 0; i < 8; i += 1) { await front(page, metres, 1); shots.push(await shot(page)); }
      const steps = await compareShots(page, shots);
      still.push({ hour, metres, variant, mean: Math.max(...steps.map(({ mean }) => mean)), p999: Math.max(...steps.map(({ p999 }) => p999)) });
    }
    console.log(`standing still: ${JSON.stringify(still, (_, value: unknown) => typeof value === "number" ? round(value, 3) : value)}`);
  } finally {
    clock.stop();
    if (costs.length) record(`room-distance-${name}`, { hour, laps: FRONT_LAPS, framesPerBlock: FRONT_FRAMES, pane: PANE, fronts: FRONTS, costs, sweeps, still }, errors);
    for (const context of contexts) await context.close();
  }
  expect(errors).toEqual([]);
});

interface HandoverCompare { iou: number; areaRatio: number; real: number[]; hlod: number[]; deltaE: number; luminance: number }

/** The buildings' pixels are where the picture differs from the one without them; sRGB means and CIE76 between the two masks. */
const compareHandover = (page: Page, shots: Record<"near" | "nearNone" | "full" | "none", Buffer>): Promise<{ result: HandoverCompare; mask: string }> =>
  page.evaluate(async (sources) => {
    const pixels = async (base64: string) => {
      const image = new Image();
      image.src = `data:image/png;base64,${base64}`;
      await image.decode();
      const canvas = document.createElement("canvas");
      canvas.width = image.width; canvas.height = image.height;
      const context = canvas.getContext("2d")!;
      context.drawImage(image, 0, 0);
      return { data: context.getImageData(0, 0, image.width, image.height).data, width: image.width, height: image.height };
    };
    const near = await pixels(sources.near), nearNone = await pixels(sources.nearNone), full = await pixels(sources.full), none = await pixels(sources.none);
    const count = near.width * near.height, THRESHOLD = 14;
    const changed = (a: Uint8ClampedArray, b: Uint8ClampedArray, i: number) => Math.max(Math.abs(a[i]! - b[i]!), Math.abs(a[i + 1]! - b[i + 1]!), Math.abs(a[i + 2]! - b[i + 2]!)) > THRESHOLD;
    const canvas = document.createElement("canvas");
    canvas.width = near.width; canvas.height = near.height;
    const context = canvas.getContext("2d")!, mask = context.createImageData(near.width, near.height);
    const sums = { real: [0, 0, 0], hlod: [0, 0, 0] };
    let real = 0, hlod = 0, both = 0;
    for (let p = 0; p < count; p += 1) {
      const i = p * 4;
      // The fences' yellow cubes: HLOD keeps other pieces of them with the buildings than without.
      if ([near, nearNone, full, none].some(({ data }) => Math.min(data[i]!, data[i + 1]!) - data[i + 2]! > 60)) continue;
      const a = changed(near.data, nearNone.data, i), b = changed(full.data, none.data, i);
      if (a) { real += 1; for (let c = 0; c < 3; c += 1) sums.real[c]! += near.data[i + c]!; }
      if (b) { hlod += 1; for (let c = 0; c < 3; c += 1) sums.hlod[c]! += full.data[i + c]!; }
      if (a && b) both += 1;
      mask.data[i] = a && !b ? 255 : a ? 200 : 0; mask.data[i + 1] = a && b ? 200 : 0; mask.data[i + 2] = b && !a ? 255 : a ? 200 : 0; mask.data[i + 3] = 255;
      if (a && !b) mask.data[i + 2] = 0;
    }
    context.putImageData(mask, 0, 0);
    const mean = (sum: number[], n: number) => sum.map((value) => value / Math.max(1, n));
    const linear = (v: number) => { const s = v / 255; return s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4; };
    const lab = (rgb: number[]) => {
      const [r, g, b] = rgb.map(linear) as [number, number, number];
      const f = (t: number) => (t > 0.008856 ? Math.cbrt(t) : 7.787 * t + 16 / 116);
      const x = f((0.4124 * r + 0.3576 * g + 0.1805 * b) / 0.95047), y = f(0.2126 * r + 0.7152 * g + 0.0722 * b), z = f((0.0193 * r + 0.1192 * g + 0.9505 * b) / 1.08883);
      return [116 * y - 16, 500 * (x - y), 200 * (y - z)];
    };
    const realMean = mean(sums.real, real), hlodMean = mean(sums.hlod, hlod), a = lab(realMean), b = lab(hlodMean);
    return {
      result: { iou: both / Math.max(1, real + hlod - both), areaRatio: hlod / Math.max(1, real), real: realMean, hlod: hlodMean,
        deltaE: Math.hypot(...a.map((value, i) => value - b[i]!)), luminance: b[0]! - a[0]! },
      mask: canvas.toDataURL("image/png").split(",")[1]!,
    };
  }, Object.fromEntries(Object.entries(shots).map(([key, buffer]) => [key, buffer.toString("base64")])) as Record<keyof typeof shots, string>);

/** The real buildings on the left half, their HLOD on the right, a third row down: the masks' difference. */
const pair = (page: Page, images: readonly string[]): Promise<string> => page.evaluate(async (sources) => {
  const loaded = await Promise.all(sources.map(async (source) => { const image = new Image(); image.src = `data:image/png;base64,${source}`; await image.decode(); return image; }));
  const canvas = document.createElement("canvas"), [first] = loaded;
  canvas.width = first!.width * loaded.length; canvas.height = first!.height;
  loaded.forEach((image, i) => canvas.getContext("2d")!.drawImage(image, i * first!.width, 0));
  return canvas.toDataURL("image/png").split(",")[1]!;
}, images);

for (const settlement of SETTLEMENTS) test(`${settlement} handover`, async ({ browser, baseURL }) => {
  const errors: string[] = [], results = [];
  mkdirSync(SHOTS, { recursive: true });
  const { poses, handover } = buildingPoses(settlement);
  const views = [{ ...poses.find(({ id }) => id === "far")!, fov: 44 }, handover];
  const shots = new Map<string, Buffer>();
  let last: { context: BrowserContext; page: Page } | null = null;
  for (const variant of ["near", "nearNone", "full", "none"] as const) {
    await last?.context.close();
    last = await open(browser, baseURL!, settlement, stage(variant), views[0]!, errors);
    const { page } = last;
    // Without the plants the silhouettes are the buildings' own: a tree sways differently in every page.
    for (const plants of [true, false]) for (const view of views) {
      await evaluate(page, (dev, fov) => (dev as unknown as { cameraFov(fov: number): void }).cameraFov(fov), view.fov);
      await settle(page, view);
      if (!plants) await evaluate(page, (dev) => {
        for (const batch of dev.host().gpuDriven.lastBatches as unknown as { name: string; setZoneMode(mode: string): void }[]) {
          if (batch.name.startsWith("foliage")) batch.setZoneMode("hidden");
        }
      }, null);
      await frames(page, 40, 1);
      shots.set(`${view.id}/${plants}/${variant}`, await shot(page));
    }
    const { hlod } = await evaluate(page, (dev) => dev.streaming() as unknown as { hlod: { visible: number } }, null);
    console.log(`${settlement}/${variant}: ${hlod.visible} HLOD cells drawn`);
  }
  for (const view of views) for (const plants of [true, false]) {
    const of = (variant: string) => shots.get(`${view.id}/${plants}/${variant}`)!;
    const name = `pb3-hlod-${settlement}-${view.id}${plants ? "" : "-noplants"}`;
    const images = [of("near"), of("full")].map((image) => image.toString("base64"));
    if (!plants) {
      const { result, mask } = await compareHandover(last!.page, { near: of("near"), nearNone: of("nearNone"), full: of("full"), none: of("none") });
      images.push(mask);
      results.push({ settlement, view, ...result });
      console.log(`${settlement}/${view.id}: ${JSON.stringify(result, (_, value: unknown) => typeof value === "number" ? round(value, 3) : value)}`);
    }
    writeFileSync(join(SHOTS, `${name}.png`), Buffer.from(await pair(last!.page, images), "base64"));
  }
  await last?.context.close();
  record(`${settlement}-handover`, { results }, errors);
  expect(errors).toEqual([]);
});
