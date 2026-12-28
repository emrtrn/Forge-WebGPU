// PB3 (buildings plan §8): the cost of World Builder's generated buildings. Same seed, one page per variant, the
// variants interleaved in blocks so the GPU's clock steps hit all of them; `full` less `none` is the buildings' cost,
// `none` less `bare` the walls' and steps'. A second test photographs the handover from the real buildings to HLOD.
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { expect, test, type Browser, type BrowserContext, type Page } from "@playwright/test";
import { buildingPoses, buildingsLevel, BUILDINGS_WORLD, FENCE_VARIANTS, roleCounts, SETTLEMENTS, type SettlementName, type Variant } from "./buildingsScene.ts";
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
const SHOTS = join(RENDER_REFS, "candidates");

const round = (value: number, digits = 2) => Math.round(value * 10 ** digits) / 10 ** digits;
const at = (values: readonly number[], share: number) => [...values].sort((a, b) => a - b)[Math.min(values.length - 1, Math.floor(values.length * share))]!;
const KEYS = ["gpuMs", "gpuComputeMs", "submitMs", "cullMs", "computeMs", "renderMs", "cpuMs"] as const;
const summary = (block: readonly Frame[]) => Object.fromEntries(KEYS.map((key) => {
  const values = block.map((frame) => frame[key]);
  return [key, { p50: round(at(values, 0.5)), p95: round(at(values, 0.95)) }];
})) as Record<(typeof KEYS)[number], { p50: number; p95: number }>;

/** `variant` in a context of its own on the real GPU; the level keeps its own light. */
async function open(browser: Browser, baseURL: string, settlement: SettlementName, { id, variant, query }: Stage, pose: Pose, errors: string[]) {
  const context: BrowserContext = await browser.newContext({ viewport: SMOKE_VIEWPORT, deviceScaleFactor: 1, baseURL });
  const page = await context.newPage();
  const report = (text: string) => { if (errors.push(`${id}: ${text}`) <= 10) console.log(`PAGE ERROR ${id}: ${text}`); };
  page.on("pageerror", (error) => report(error.message));
  page.on("console", (message) => {
    if (message.type() === "error" && !isOptionalHlodMiss(message) || /Device lost|validation error/i.test(message.text())) report(message.text().slice(0, 300));
  });
  await installGpuMemory(page);
  await page.bringToFront();
  await openSmokeLevel(page, buildingsLevel(settlement, variant), pose, query, SMOKE_QUALITY);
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

/** Every stage's page at every pose, in blocks that take turns; `name` is the record's. */
async function measureCosts(browser: Browser, baseURL: string, settlement: SettlementName, name: string, STAGES: readonly Stage[], COSTS: readonly (readonly [name: string, a: string, b: string])[]): Promise<void> {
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
      const blocks = new Map<string, Frame[]>(STAGES.map(({ id }) => [id, []]));
      const settled: Record<string, Awaited<ReturnType<typeof settle>>> = {};
      for (const { id } of STAGES) settled[id] = await settle(pages.get(id)!, pose);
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
        if (!LOD) await shot(page, `${name.endsWith("fences") ? "pb4" : "pb3"}-${settlement}-${pose.id}-${id}`);
      }
      await pages.get(STAGES[0]!.id)!.waitForTimeout(400); // The clock's last samples.
      const stages = Object.fromEntries(STAGES.map(({ id }) => [id, { ...summary(blocks.get(id)!), frames: blocks.get(id)!.length, ...held[id], settled: settled[id] }]));
      const costs = Object.fromEntries(COSTS.map(([name, a, b]) => [name, {
        ...Object.fromEntries(KEYS.map((key) => [key, round(stages[a]![key].p50 - stages[b]![key].p50)])),
        gpuEqualClock: equalClockCost(blocks.get(b)!, blocks.get(a)!, clock),
      }]));
      results.push({ pose, stages, costs });
      for (const { id } of STAGES) {
        const { gpuMs, submitMs, cpuMs } = stages[id]!, { draws } = held[id] as { draws: Awaited<ReturnType<typeof cityDraws>> };
        const views = Object.entries(draws.perView).map(([view, { draws: count, triangles }]) => `${view} ${count}/${round(triangles / 1e6)}M`).join(" ");
        console.log(`${settlement}/${pose.id}/${id}: GPU ${gpuMs.p50} (p95 ${gpuMs.p95}), submit ${submitMs.p50} (${submitMs.p95}), main ${cpuMs.p50} (${cpuMs.p95}), hlod ${draws.streaming.hlod.visible}; ${views}`);
      }
      for (const [name, cost] of Object.entries(costs)) console.log(`  ${name}: ${JSON.stringify(cost)}`);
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
