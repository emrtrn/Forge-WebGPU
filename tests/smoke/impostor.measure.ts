// PG3b.0 / PG3b.1 baseline (PG3B_ADVANCED_OCTAHEDRAL_IMPOSTOR_PLAN.md, shared with ALWR-0):
// `npm run measure:impostor`. Headed Chrome on the real GPU, the smoke server and profile, 1080p `high`, DPR 1,
// the frame loop paused and stepped at 60 Hz. Two tests (`-g cost`, `-g diagnostics`):
//
// - cost: Derekavak's forest drawn as the starter families (as measure:forest) at P2 and from an overlook
//   80 m above it; the level's foliage hidden / natural LOD / every batch forced to LOD 2 / to the impostor,
//   each with the scene's shadows on and off (`forge.shadowSettings@1` spawned for the run): GPU, main thread
//   and submission. What the impostor and its shadow cost is the difference against the hidden run.
// - diagnostics: one `forge.plant` of each starter tree family in L03 (adult prototype 0, and the first young
//   one), wind calm. The impostor starts where the tree's sphere covers the impostor's `screenSize` of the view
//   height (T); from T at 0 / 22.5 / 45Â° around, 15 / 30 / 60Â° up and above, at 0.5 T and 2 T, in autumn /
//   winter / winter with snow / wet, and at 07:00: LOD 0, LOD 2 and the impostor from the same camera, cropped
//   to the tree, side by side (nearest-upscaled) in render-refs/candidates/pg3b-baseline/ for the eye; the
//   silhouette IoU of LOD 2 against the impostor (4 px blocks, what changes against the shot without the
//   tree), the impostor's covered pixels against LOD 2's and the mean colour step where both draw.
//
// The record goes to render-refs/runs/<stamp>-impostor.json; it fails only on a non-WebGPU run, a boot error,
// an unsettled ring or a page error, never on the numbers.

import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { expect, test, type Page } from "@playwright/test";
import { stepParts, type FrameParts } from "./frameParts.ts";
import { REPO_ROOT, RENDER_REFS, SMOKE_SCENES, SMOKE_VIEWPORT } from "./renderScenes.ts";
import { SMOKE_QUALITY } from "./renderPaths.ts";
import { git, isOptionalHlodMiss, openSmokeLevel } from "./smokePage.ts";
import { WORLD_BUILDER_LEVEL } from "./worldBuilderScene.ts";

const FRAME_MS = 1000 / 60;
const WARM_FRAMES = 60;
const FRAMES = 240;
/** The impostor is the batch's last LOD (three model LODs + impostor in every starter tree). */
const IMPOSTOR_LOD = 3;
const SHADOWS_OFF_ID = "act_000000000000000000000000000d3b01";

interface Step { ran: boolean; cpuMs: number; gpuMs: number | null; submitMs: number | null }
interface Ring { rings: number; cells: number; instances: number; pending: number }
interface Dev {
  pause(): void;
  resume(): void;
  step(ms: number): Promise<Step>;
  moveCamera(x: number, y: number, z: number, look?: readonly [number, number, number]): void;
  project(points: readonly (readonly [number, number, number])[]): ([number, number] | null)[];
  host(): { camera: { fov?: number } } | null;
  levelSettings(patch: unknown): unknown;
  setSeason(season: string): void;
  setSurface(surface: { snowCoverage?: number; wetness?: number }): void;
  setHour(hour: number): void;
  environmentState(): { season?: string; hour?: number } | null;
  foliageType(guid: string, patch: Record<string, unknown> | null): Promise<void>;
  foliageLod(lod: number | null): Promise<void>;
  impostorTightCard(on: boolean): Promise<void>;
  impostorCoverage(coverage: { woodScale?: number; leafScale?: number }): Promise<{ woodScale: number; leafScale: number }>;
  impostorMipBias(offset: number): Promise<number>;
  cameraFov(fov: number | null): void;
  terrainHeights(points: readonly (readonly [number, number])[]): Promise<(number | null)[]>;
  crownTerms(terms: Partial<Record<"shade" | "normalMap" | "through" | "sun" | "normals" | "albedo", number>>): Promise<unknown>;
  spawn(raw: unknown[]): string[];
  destroy(ids: string[]): void;
  gpuDriven: {
    stats(): { batches: number; instances: number; draws: number; views: number } | null;
    level(): Promise<Ring | null>;
    levelVisible(visible: boolean): Promise<void>;
  };
}

const evaluate = <T>(page: Page, run: (dev: Dev, arg: unknown) => T | Promise<T>, arg?: unknown): Promise<T> =>
  page.evaluate(([source, value]) => {
    const fn = new Function("dev", "arg", `return (${source})(dev, arg);`) as (dev: Dev, arg: unknown) => unknown;
    return fn((window as unknown as { __forgeDev: Dev }).__forgeDev, value);
  }, [run.toString(), arg] as const) as Promise<T>;
const step = (page: Page): Promise<Step> => evaluate(page, (d, ms) => d.step(ms as number), FRAME_MS);
const steps = async (page: Page, count: number): Promise<void> => { for (let i = 0; i < count; i += 1) await step(page); };

const mean = (values: readonly number[]): number => values.reduce((a, b) => a + b, 0) / Math.max(values.length, 1);
const percentile = (values: readonly number[], p: number): number => {
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.min(sorted.length - 1, Math.floor(p * sorted.length))] ?? NaN;
};
const round = (value: number): number => Math.round(value * 1000) / 1000;
/** The stepped frames' CPU self time by function (`FORGE_PROFILE=<pose>-<on|off>-<variant>`, shadows on / off), to `FORGE_PROFILE_OUT`. */
async function cpuProfile(page: Page): Promise<void> {
  const cdp = await page.context().newCDPSession(page);
  await cdp.send("Profiler.enable");
  await cdp.send("Profiler.setSamplingInterval", { interval: 100 });
  await cdp.send("Profiler.start");
  await steps(page, 120);
  const { profile } = await cdp.send("Profiler.stop");
  await cdp.detach();
  writeFileSync(process.env.FORGE_PROFILE_OUT ?? "profile.cpuprofile", JSON.stringify(profile));
}

const summary = (values: readonly number[]) => (values.length ? { mean: round(mean(values)), p5: round(percentile(values, 0.05)), p50: round(percentile(values, 0.5)), p95: round(percentile(values, 0.95)), max: round(Math.max(...values)) } : null);

const collectErrors = (page: Page): string[] => {
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  page.on("console", (message) => {
    if (message.type() === "error" && !isOptionalHlodMiss(message)) errors.push(message.text());
    if (/Foliage worker failed|not drawn|could not read a texture/.test(message.text())) errors.push(message.text());
  });
  return errors;
};

const writeRecord = (kind: string, suffix: string, body: Record<string, unknown>): void => {
  const date = new Date().toISOString();
  const record = { schema: 1, kind, date, commit: git(["rev-parse", "HEAD"]), dirty: git(["status", "--porcelain"]) !== "", viewport: SMOKE_VIEWPORT, frameMs: FRAME_MS, ...body };
  mkdirSync(join(RENDER_REFS, "runs"), { recursive: true });
  writeFileSync(join(RENDER_REFS, "runs", `${date.replace(/[:.]/g, "-")}-${suffix}.json`), `${JSON.stringify(record, null, 2)}\n`);
};

test.use({ viewport: SMOKE_VIEWPORT });

// ---------------------------------------------------------------------------------------------------------------
// Cost: the impostor's and its shadow's share of the frame on a generated forest.

/** Derekavak's tree / bush Foliage Types and the family each is drawn as (measure:forest's mapping). */
const CONIFER = "ast_07a452d81c19c7908b08569cde5297e9";
const BROADLEAF = "ast_e6beb70fb2c3ee3f49dc40b4d332462c";
const FOREST: readonly { type: string; family: string; prototype: number }[] = [
  { type: "ast_a75e79d09827ed1083cbee6e91599e19", family: BROADLEAF, prototype: 0 },
  { type: "ast_a360fd61f7d3dee09259472826aabedd", family: CONIFER, prototype: 0 },
  { type: "ast_0bded742743b730dc9da99971f2d0764", family: CONIFER, prototype: 1 },
  { type: "ast_fd9c3ba18eeb4eda2821b6c5d9c05064", family: BROADLEAF, prototype: 1 },
  { type: "ast_210cff335f9f9f31601eb1a0278e1e3d", family: BROADLEAF, prototype: 2 },
];

/**
 * FORGE_IMPOSTOR_WORLD=1 (`measure:impostor:world`): the cost test on measure:world-builder's World Builder world
 * (2 km, forest cover, starter families) instead of Derekavak, from low over the south-west forest and from the
 * World Builder window's overview.
 */
const WORLD = process.env.FORGE_IMPOSTOR_WORLD === "1";

/** `FORGE_IMPOSTOR_MIP_BIASES=-1,-2` (PG3b crown clumps): the impostor variant again with each leaf mip bias offset. */
const COST_MIP_BIASES = (process.env.FORGE_IMPOSTOR_MIP_BIASES ?? "").split(",").map((v) => v.trim()).filter((v) => v !== "").map(Number);

/** Running until the ring and the GPU-driven batches stay the same over three polls a second apart, then paused. */
async function settleRing(page: Page, label: string): Promise<void> {
  await evaluate(page, (d) => d.resume());
  let last = "", same = 0;
  const deadline = Date.now() + 180_000;
  while (same < 3) {
    if (Date.now() > deadline) throw new Error(`${label}: the ring does not settle (${last})`);
    await page.waitForTimeout(1000);
    const ring = await evaluate(page, (d) => d.gpuDriven.level());
    const stats = await evaluate(page, (d) => d.gpuDriven.stats());
    const key = JSON.stringify([ring?.cells, ring?.instances, stats?.batches, stats?.instances]);
    same = ring && ring.pending === 0 && key === last ? same + 1 : 0;
    last = key;
  }
  await evaluate(page, (d) => d.pause());
  await steps(page, 8);
}

test("impostor cost: the impostor's and its shadow's share on a generated forest", async ({ page }) => {
  test.setTimeout(1_800_000);
  const errors = collectErrors(page);
  const derekavak = SMOKE_SCENES.find((entry) => entry.id === "derekavak")!;
  const p2 = derekavak.poses.find((entry) => entry.id === "p2")!;
  const low = { id: "wb-low", position: [-800, 45, -800] as [number, number, number], target: [-400, 20, -400] as [number, number, number] };
  await openSmokeLevel(page, WORLD ? WORLD_BUILDER_LEVEL : derekavak.level, WORLD ? low : p2);
  await expect(page.locator("canvas[data-forge-backend='webgpu']")).toBeVisible();
  const [x, y, z] = WORLD ? low.position : p2.position!;
  const [tx, ty, tz] = WORLD ? low.target : p2.target ?? [x, y, z + 1];

  const settle = (label: string) => settleRing(page, label);

  await settle("own");
  if (!WORLD) {
    for (const entry of FOREST) await evaluate(page, (d, arg) => { const [t, f, p] = arg as [string, string, number]; return d.foliageType(t, { family: f, prototype: p }); }, [entry.type, entry.family, entry.prototype]);
    await settle("forest");
  }

  const length = Math.hypot(tx - x, tz - z) || 1;
  const dir = [(tx - x) / length, (tz - z) / length] as const;
  const poses = WORLD ? [
    { id: "wb-low", eye: [x, y, z] as const, look: [tx, ty, tz] as const },
    { id: "wb-overview", eye: [0, 700, 300] as const, look: [0, 0, -534] as const },
  ] : [
    { id: "p2", eye: [x, y, z] as const, look: [tx, ty, tz] as const },
    { id: "overlook", eye: [x, y + 80, z] as const, look: [x + dir[0] * 400, y, z + dir[1] * 400] as const },
  ];
  /** `FORGE_IMPOSTOR_VARIANTS=hidden,natural`: only these (ALWR-0 experiments). */
  const only = process.env.FORGE_IMPOSTOR_VARIANTS ? new Set(process.env.FORGE_IMPOSTOR_VARIANTS.split(",").map((v) => v.trim())) : null;
  const variants = [
    { id: "hidden", visible: false, lod: null },
    { id: "natural", visible: true, lod: null },
    { id: "lod2", visible: true, lod: 2 },
    { id: "impostor", visible: true, lod: IMPOSTOR_LOD },
    // PG3b.3: the same impostors on the full PG3 card (the tight card's saving).
    { id: "impostor-full", visible: true, lod: IMPOSTOR_LOD, tight: false },
    // PG3b crown clumps: the impostors with their leaf mip bias offset (FORGE_IMPOSTOR_MIP_BIASES).
    ...COST_MIP_BIASES.map((bias) => ({ id: `impostor-bias${bias}`, visible: true, lod: IMPOSTOR_LOD, mipBias: bias })),
  ] as const;

  const results: Record<string, unknown>[] = [];
  for (const pose of poses) {
    await evaluate(page, (d, arg) => { const [a, b, c, e, f, g] = arg as number[]; d.moveCamera(a!, b!, c!, [e!, f!, g!]); }, [...pose.eye, ...pose.look]);
    await settle(pose.id);
    for (const shadows of [true, false]) {
      if (!shadows) {
        await evaluate(page, (d, id) => d.spawn([{ id, name: "PG3b shadows off", class: null, parent: null, spatiallyLoaded: false,
          transform: { p: [0, 0, 0], r: [0, 0, 0, 1], s: [1, 1, 1] }, components: { shadows: { type: "forge.shadowSettings@1", enabled: false } } }]), SHADOWS_OFF_ID);
      }
      for (const variant of variants) {
        if (only && !only.has(variant.id)) continue;
        await evaluate(page, (d, arg) => d.gpuDriven.levelVisible(arg as boolean), variant.visible);
        await evaluate(page, (d, arg) => d.foliageLod(arg as number | null), variant.lod);
        await evaluate(page, (d, arg) => d.impostorTightCard(arg as boolean), !("tight" in variant && variant.tight === false));
        await evaluate(page, (d, arg) => d.impostorMipBias(arg as number), "mipBias" in variant ? variant.mipBias : 0);
        // Forced LODs and the shadow switch may compile programs: twice the warm-up before counting.
        await steps(page, WARM_FRAMES * 2);
        const sample: FrameParts[] = [];
        for (let i = 0; i < FRAMES; i += 1) sample.push(await stepParts(page));
        const part = (read: (s: FrameParts) => number | null) => summary(sample.map((s) => read(s) ?? NaN).filter(Number.isFinite));
        const last = sample.at(-1)!;
        const stats = await evaluate(page, (d) => d.gpuDriven.stats());
        const result = {
          pose: pose.id, shadows, variant: variant.id,
          instances: stats?.instances ?? 0, gpuDrivenDraws: stats?.draws ?? 0,
          batches: last.batches, groups: last.groups, objects: last.objects,
          views: last.views, dispatches: last.dispatches, draws: last.draws,
          gpuMs: part((s) => s.gpuMs), gpuComputeMs: part((s) => s.gpuComputeMs),
          cpuMs: part((s) => s.cpuMs), submitMs: part((s) => s.submitMs),
          // ALWR-0: the submission's parts (frameParts.ts).
          cullMs: part((s) => s.cullMs), computeMs: part((s) => s.computeMs), renderMs: part((s) => s.renderMs),
        };
        results.push(result);
        console.log(`${pose.id} shadows ${shadows ? "on" : "off"} ${variant.id}: gpu ${result.gpuMs?.mean ?? "-"} / p95 ${result.gpuMs?.p95 ?? "-"} ms, `
          + `main ${result.cpuMs?.mean} ms, submit ${result.submitMs?.mean ?? "-"} ms (cull ${result.cullMs?.mean}, compute ${result.computeMs?.mean}, render ${result.renderMs?.mean}), `
          + `${result.instances} instances, ${result.batches} batches, ${result.groups} groups, ${result.objects} objects, ${result.views} views, ${result.dispatches} dispatches, ${result.draws} draws`);
        if (process.env.FORGE_PROFILE === `${pose.id}-${shadows ? "on" : "off"}-${variant.id}`) await cpuProfile(page);
      }
      if (!shadows) await evaluate(page, (d, id) => d.destroy([id as string]), SHADOWS_OFF_ID);
      await evaluate(page, (d) => d.foliageLod(null));
      await evaluate(page, (d) => d.gpuDriven.levelVisible(true));
    }
  }

  // Shares against the hidden run of the same pose and shadow state (GPU mean, ms).
  const gpu = (pose: string, shadows: boolean, variant: string) =>
    (results.find((r) => r.pose === pose && r.shadows === shadows && r.variant === variant)?.gpuMs as { mean: number } | null)?.mean ?? NaN;
  const shares = poses.flatMap((pose) => [true, false].map((shadows) => ({
    pose: pose.id, shadows,
    natural: round(gpu(pose.id, shadows, "natural") - gpu(pose.id, shadows, "hidden")),
    lod2: round(gpu(pose.id, shadows, "lod2") - gpu(pose.id, shadows, "hidden")),
    impostor: round(gpu(pose.id, shadows, "impostor") - gpu(pose.id, shadows, "hidden")),
    impostorFull: round(gpu(pose.id, shadows, "impostor-full") - gpu(pose.id, shadows, "hidden")),
    ...Object.fromEntries(COST_MIP_BIASES.map((bias) => [`impostorBias${bias}`, round(gpu(pose.id, shadows, `impostor-bias${bias}`) - gpu(pose.id, shadows, "hidden"))])),
  })));
  for (const share of shares) {
    console.log(`share ${share.pose} shadows ${share.shadows ? "on" : "off"}: foliage natural +${share.natural}, all LOD 2 +${share.lod2}, `
      + `all impostor +${share.impostor} (full card +${share.impostorFull}`
      + `${COST_MIP_BIASES.map((bias) => `, mip bias ${bias} +${(share as Record<string, unknown>)[`impostorBias${bias}`]}`).join("")}) ms GPU`);
  }
  expect(errors).toEqual([]);
  writeRecord("PG3b.0 / ALWR-0 baseline: impostor and shadow share on a generated forest", WORLD ? "impostor-cost-world" : "impostor-cost",
    { scene: WORLD ? { level: WORLD_BUILDER_LEVEL, size: process.env.FORGE_WB_SIZE ?? "2km" } : { level: derekavak.level, forest: FOREST }, warmFrames: WARM_FRAMES * 2, frames: FRAMES, scenarios: results, shares });
});

// ---------------------------------------------------------------------------------------------------------------
// Diagnostics: LOD 0 / LOD 2 / impostor side by side per family.

const TREES_DIR = join(REPO_ROOT, "content/packs/starter/procgen/trees");
/** Starter tree families (vegetation plan PG5b); Hazel is a bush and draws no distant impostor worth judging here. */
const ALL_FAMILIES = ["Broadleaf", "Oak", "Birch", "Maple", "Poplar", "Pine", "Conifer"] as const;
/** `FORGE_IMPOSTOR_FAMILIES=Oak,Birch`: only these (PG3b.4 experiments); `FORGE_IMPOSTOR_CASES=T-az0,T-winter`: only these cases. */
const FAMILIES = process.env.FORGE_IMPOSTOR_FAMILIES ? process.env.FORGE_IMPOSTOR_FAMILIES.split(",").map((v) => v.trim()) : ALL_FAMILIES;
const CASE_FILTER = process.env.FORGE_IMPOSTOR_CASES ? new Set(process.env.FORGE_IMPOSTOR_CASES.split(",").map((v) => v.trim())) : null;
/** `FORGE_IMPOSTOR_CAST_SHADOW=0`: the tree casts no shadow (LOD 0 loses its self-shadowing; PG3b.4 crown texture). */
const CAST_SHADOW = process.env.FORGE_IMPOSTOR_CAST_SHADOW !== "0";
const TREE: readonly [number, number] = [300, 322];
/** `FORGE_IMPOSTOR_CANDIDATES` names the folder (PG3b.0 baseline: `pg3b-baseline`), so a later step keeps the earlier shots. */
const CANDIDATES_NAME = process.env.FORGE_IMPOSTOR_CANDIDATES ?? "pg3b";
const CANDIDATES = join(RENDER_REFS, "candidates", CANDIDATES_NAME);
/** `FORGE_IMPOSTOR_COVERAGE=<wood scale>,<leaf scale>` (PG3b.4 sweep): every impostor's cuts times these for the run; absent: 1. */
const COVERAGE = (() => {
  const [woodScale, leafScale] = (process.env.FORGE_IMPOSTOR_COVERAGE ?? "").split(",").map((v) => (v.trim() === "" ? undefined : Number(v)));
  return { ...(woodScale !== undefined ? { woodScale } : {}), ...(leafScale !== undefined ? { leafScale } : {}) };
})();

interface Prototype { family: string; guid: string; index: number; young: boolean; height: number; radius: number; impostorScreenSize: number }

function prototypesOf(name: string): Prototype[] {
  const family = JSON.parse(readFileSync(join(TREES_DIR, name, `${name}.plantfamily.json`), "utf8")) as { id: string; prototypes: { young: boolean; height: number }[] };
  const adults = family.prototypes.filter((p) => !p.young).length;
  const pick = [0, adults];
  return pick.map((index) => {
    const young = index >= adults;
    const file = young ? `${name}_${index - adults + 11}_young.foliagetype.json` : `${name}_${index + 1}.foliagetype.json`;
    const type = JSON.parse(readFileSync(join(TREES_DIR, name, file), "utf8")) as { radius: number; impostor: { screenSize: number } };
    return { family: name, guid: family.id, index, young, height: family.prototypes[index]!.height, radius: type.radius, impostorScreenSize: type.impostor.screenSize };
  });
}

interface Case {
  id: string;
  /** Distance as a multiple of T, azimuth around the tree and elevation (deg; 90 is straight above). */
  distance: number; azimuth: number; elevation: number;
  season: "summer" | "autumn" | "winter"; snow: number; wet: number; hour: number | null;
}

function casesOf(young: boolean): Case[] {
  const all = allCasesOf(young);
  return CASE_FILTER ? all.filter((c) => CASE_FILTER.has(c.id)) : all;
}

function allCasesOf(young: boolean): Case[] {
  const base = { distance: 1, azimuth: 0, elevation: 0, season: "summer", snow: 0, wet: 0, hour: null } as const;
  if (young) return [{ ...base, id: "young-T" }];
  return [
    { ...base, id: "T-az0" },
    { ...base, id: "T-az22", azimuth: 22.5 },
    { ...base, id: "T-az45", azimuth: 45 },
    { ...base, id: "T-up15", elevation: 15 },
    { ...base, id: "T-up30", elevation: 30 },
    { ...base, id: "T-up60", elevation: 60 },
    { ...base, id: "T-above", elevation: 89 },
    { ...base, id: "near-0.5T", distance: 0.5 },
    { ...base, id: "far-2T", distance: 2 },
    { ...base, id: "far-4T", distance: 4 },
    { ...base, id: "far-2T-winter", distance: 2, season: "winter" },
    { ...base, id: "far-4T-winter", distance: 4, season: "winter" },
    { ...base, id: "T-autumn", season: "autumn" },
    { ...base, id: "T-winter", season: "winter" },
    { ...base, id: "T-winter-snow", season: "winter", snow: 1 },
    { ...base, id: "T-wet", wet: 1 },
    { ...base, id: "T-hour7", hour: 7 },
  ];
}

interface Clip { x: number; y: number; width: number; height: number }
interface Metrics {
  iou: number; lod0Iou: number; coverage: number; lod2Pixels: number; impostorPixels: number; colourStep: number; lumaLod2: number; lumaImpostor: number;
  /** PG3b.3: share of the impostor's or the full card's pixels that differ between the two (> 2 per channel); 0 is the same image. */
  cardDiff: number;
  /** PG3b.4: the impostor against LOD 0 (the reference where LOD 2 drops twigs, winter): IoU and coverage ratio. */
  iouLod0: number; coverageLod0: number;
  /**
   * PG3b.4 crown texture: share of the covered 4 px blocks' pixels that are drawn (gaps inside the silhouette lower
   * it) and the mean luma Laplacian over drawn pixels (leaf clumps and their shadows raise it), LOD 0 and impostor.
   */
  fillLod0: number; fillImpostor: number; detailLod0: number; detailImpostor: number;
  /**
   * PG3b crown clumps: the luma Laplacian inside the crown only (a block counts when it and its four neighbours
   * are fully drawn: no silhouette edge, no background), on the image box-reduced 1Ã—, 2Ã— and 4Ã—. 2Ã— / 4Ã— see the
   * 3-8 px clump light and not the sub-pixel shimmer of far leaf cards.
   */
  midLod0: CrownScales; midImpostor: CrownScales;
}
interface CrownScales { x1: number; x2: number; x4: number }

/** {@link Metrics.midLod0}: runs in the page (passed as source); `d` and `empty` RGBA of one w Ã— h crop. */
function crownScales(d: Uint8ClampedArray, empty: Uint8ClampedArray, w: number, h: number): CrownScales {
  const lum = (p: Uint8ClampedArray, i: number) => 0.2126 * p[i]! + 0.7152 * p[i + 1]! + 0.0722 * p[i + 2]!;
  const at = (f: number): number => {
    const bw = Math.floor(w / f), bh = Math.floor(h / f);
    const luma = new Float32Array(bw * bh), full = new Uint8Array(bw * bh);
    for (let by = 0; by < bh; by++) for (let bx = 0; bx < bw; bx++) {
      let sum = 0, drawn = 0;
      for (let y = by * f; y < (by + 1) * f; y++) for (let x = bx * f; x < (bx + 1) * f; x++) {
        const i = (y * w + x) * 4;
        sum += lum(d, i);
        if (Math.abs(lum(d, i) - lum(empty, i)) > 10) drawn += 1;
      }
      luma[by * bw + bx] = sum / (f * f);
      full[by * bw + bx] = drawn === f * f ? 1 : 0;
    }
    let detail = 0, count = 0;
    for (let y = 1; y < bh - 1; y++) for (let x = 1; x < bw - 1; x++) {
      const k = y * bw + x;
      if (!full[k] || !full[k - 1] || !full[k + 1] || !full[k - bw] || !full[k + bw]) continue;
      detail += Math.abs(4 * luma[k]! - luma[k - 1]! - luma[k + 1]! - luma[k - bw]! - luma[k + bw]!);
      count += 1;
    }
    return count ? detail / count : 0;
  };
  return { x1: at(1), x2: at(2), x4: at(4) };
}

/** LOD 0 / LOD 2 / impostor (tight card) / impostor (full card) cropped shots against the empty one: metrics and the side-by-side PNG (base64). */
async function compare(page: Page, images: Buffer[], scale: number, labels: string[]): Promise<{ metrics: Metrics; png: string }> {
  return page.evaluate(async ([sources, s, names, scalesSource]) => {
    const scalesOf = new Function(`return (${scalesSource as string});`)() as typeof crownScales;
    const decoded = await Promise.all((sources as string[]).map(async (base64) => {
      const image = new Image();
      image.src = `data:image/png;base64,${base64}`;
      await image.decode();
      return image;
    }));
    const w = decoded[0]!.width, h = decoded[0]!.height;
    const pixels = decoded.map((image) => {
      const c = document.createElement("canvas");
      c.width = w; c.height = h;
      const ctx = c.getContext("2d")!;
      ctx.drawImage(image, 0, 0);
      return ctx.getImageData(0, 0, w, h).data;
    });
    const [empty, lod0, lod2, impostor, full] = pixels as [Uint8ClampedArray, Uint8ClampedArray, Uint8ClampedArray, Uint8ClampedArray, Uint8ClampedArray];
    const lum = (d: Uint8ClampedArray, i: number) => 0.2126 * d[i]! + 0.7152 * d[i + 1]! + 0.0722 * d[i + 2]!;
    const block = 4, columns = Math.ceil(w / block);
    const blocks = [new Set<number>(), new Set<number>(), new Set<number>()];
    const counts = [0, 0, 0];
    let both = 0, step = 0, lumA = 0, lumB = 0, cardEither = 0, cardDiffer = 0;
    for (let i = 0; i < empty.length; i += 4) {
      const pixel = i / 4, cell = Math.floor(Math.floor(pixel / w) / block) * columns + Math.floor((pixel % w) / block);
      const base = lum(empty, i);
      const changed = [lod0, lod2, impostor].map((d) => Math.abs(lum(d, i) - base) > 10);
      if (changed[2] || Math.abs(lum(full, i) - base) > 10) {
        cardEither += 1;
        if (Math.abs(impostor[i]! - full[i]!) > 2 || Math.abs(impostor[i + 1]! - full[i + 1]!) > 2 || Math.abs(impostor[i + 2]! - full[i + 2]!) > 2) cardDiffer += 1;
      }
      changed.forEach((on, k) => { if (on) { blocks[k]!.add(cell); counts[k]! += 1; } });
      if (changed[1] && changed[2]) {
        both += 1;
        step += (Math.abs(lod2[i]! - impostor[i]!) + Math.abs(lod2[i + 1]! - impostor[i + 1]!) + Math.abs(lod2[i + 2]! - impostor[i + 2]!)) / 3;
        lumA += lum(lod2, i); lumB += lum(impostor, i);
      }
    }
    const crownOf = (d: Uint8ClampedArray, cells: Set<number>, count: number) => {
      let detail = 0, drawn = 0;
      for (let y = 1; y < h - 1; y++) for (let x = 1; x < w - 1; x++) {
        const i = (y * w + x) * 4;
        if (Math.abs(lum(d, i) - lum(empty, i)) <= 10) continue;
        drawn += 1;
        detail += Math.abs(4 * lum(d, i) - lum(d, i - 4) - lum(d, i + 4) - lum(d, i - 4 * w) - lum(d, i + 4 * w));
      }
      return { fill: cells.size ? count / (cells.size * block * block) : 0, detail: drawn ? detail / drawn : 0 };
    };
    const crownLod0 = crownOf(lod0, blocks[0]!, counts[0]!), crownImpostor = crownOf(impostor, blocks[2]!, counts[2]!);
    const iouOf = (a: Set<number>, b: Set<number>) => {
      let shared = 0;
      for (const cell of a) if (b.has(cell)) shared += 1;
      const either = a.size + b.size - shared;
      return either ? shared / either : 0;
    };
    const metrics = {
      iou: iouOf(blocks[1]!, blocks[2]!), lod0Iou: iouOf(blocks[0]!, blocks[1]!), iouLod0: iouOf(blocks[0]!, blocks[2]!),
      coverageLod0: counts[0] ? counts[2]! / counts[0]! : 0,
      coverage: counts[1] ? counts[2]! / counts[1]! : 0, lod2Pixels: counts[1]!, impostorPixels: counts[2]!,
      colourStep: both ? step / both : 0, lumaLod2: both ? lumA / both : 0, lumaImpostor: both ? lumB / both : 0,
      cardDiff: cardEither ? cardDiffer / cardEither : 0,
      fillLod0: crownLod0.fill, fillImpostor: crownImpostor.fill, detailLod0: crownLod0.detail, detailImpostor: crownImpostor.detail,
      midLod0: scalesOf(lod0, empty, w, h), midImpostor: scalesOf(impostor, empty, w, h),
    };
    // Side by side, nearest-upscaled, a label strip on top.
    const scaleBy = s as number, gap = 6, strip = 22, panels = decoded.length - 1;
    const out = document.createElement("canvas");
    out.width = panels * w * scaleBy + (panels - 1) * gap; out.height = h * scaleBy + strip;
    const ctx = out.getContext("2d")!;
    ctx.fillStyle = "#202020"; ctx.fillRect(0, 0, out.width, out.height);
    ctx.imageSmoothingEnabled = false;
    decoded.slice(1).forEach((image, k) => {
      ctx.drawImage(image, k * (w * scaleBy + gap), strip, w * scaleBy, h * scaleBy);
      ctx.fillStyle = "#e0e0e0"; ctx.font = "14px sans-serif";
      ctx.fillText((names as string[])[k]!, k * (w * scaleBy + gap) + 4, 16);
    });
    return { metrics, png: out.toDataURL("image/png").replace(/^data:image\/png;base64,/, "") };
  }, [images.map((image) => image.toString("base64")), scale, labels, crownScales.toString()] as const);
}

/**
 * `FORGE_IMPOSTOR_TERMS=1` (PG3b crown clumps): every case's LOD 0 and impostor again with one crown shading term
 * off at a time (`__forgeDev.crownTerms`), then a ladder down to the coverage alone: where the mesh's mid-scale crown contrast comes from.
 */
const TERMS = process.env.FORGE_IMPOSTOR_TERMS === "1";
type Terms = { shade: number; normalMap: number; through: number; sun: number; normals: number; albedo: number };
const ON: Terms = { shade: 1, normalMap: 1, through: 1, sun: 1, normals: 1, albedo: 1 };
const FLAT: Terms = { shade: 0, normalMap: 0, through: 0, sun: 0, normals: 1, albedo: 1 };
/** One term off at a time, then a ladder down to the coverage alone (no light term, normals up, flat green). */
const TERM_VARIANTS: readonly { id: string; terms: Terms }[] = [
  { id: "all", terms: ON },
  { id: "noShade", terms: { ...ON, shade: 0 } },
  { id: "noSun", terms: { ...ON, sun: 0 } },
  { id: "noNormals", terms: { ...ON, normals: 0 } },
  { id: "noAlbedo", terms: { ...ON, albedo: 0 } },
  { id: "flat", terms: FLAT },
  { id: "flatUp", terms: { ...FLAT, normals: 0 } },
  { id: "coverage", terms: { ...FLAT, normals: 0, albedo: 0 } },
];

/**
 * The reference without the mesh's sub-pixel shimmer: LOD 0 from the same place through a field of view SUPER times
 * narrower, box-reduced SUPER Ã— SUPER in linear light to the normal crop (the same perspective, every pixel the mean
 * of SUPERÂ² samples). `FORGE_IMPOSTOR_SUPER` (default 4; 0 skips it).
 */
const SUPER = Number(process.env.FORGE_IMPOSTOR_SUPER ?? 4);

/** `FORGE_IMPOSTOR_PROFILE=medium` (PG3b crown clumps): the diagnostics in another quality profile (medium: no GTAO); default the smoke profile. */
const PROFILE = process.env.FORGE_IMPOSTOR_PROFILE ?? SMOKE_QUALITY;

/** `FORGE_IMPOSTOR_MIP_BIAS=-1` (PG3b crown clumps): every impostor's leaf mip bias offset for the diagnostics run. */
const MIP_BIAS = Number(process.env.FORGE_IMPOSTOR_MIP_BIAS ?? 0);
/**
 * `FORGE_IMPOSTOR_SHIMMER=-1,-2` (PG3b crown clumps): per case, LOD 0 and the impostor at mip bias offset 0 and each
 * of these while the camera slides sideways SHIMMER_PX page pixels a frame (eye and look point together, so the
 * view keeps its direction). Flicker: the crown's mean |s(k+1) - 2 s(k) + s(k-1)| (luma, every shot drawn there):
 * a steady slide cancels to first order, aliasing does not.
 */
const SHIMMER = process.env.FORGE_IMPOSTOR_SHIMMER === undefined ? null
  : process.env.FORGE_IMPOSTOR_SHIMMER.split(",").map((v) => v.trim()).filter((v) => v !== "").map(Number);
const SHIMMER_PX = 0.37;
const SHIMMER_SHOTS = 12;

/**
 * `FORGE_IMPOSTOR_WIND=0.3` (PG3b.1 motion): per case, the world's wind at this strength (direction 45Â°, gust 0.3, the
 * defaults) and WIND_SHOTS shots WIND_STEP frames apart of LOD 0 and of the impostor (which does not sway). Silhouette
 * IoU of each shot against the first (how much the tree moves) and of each LOD 0 shot against the impostor's.
 */
const WIND = process.env.FORGE_IMPOSTOR_WIND === undefined ? null : Number(process.env.FORGE_IMPOSTOR_WIND);
const WIND_SHOTS = 12;
const WIND_STEP = 15;

/** Pixel silhouettes (luma differs from `empty` by > 10): mean / min IoU of `a`'s shots against its first, and against `b`'s. */
async function windIous(page: Page, empty: Buffer, a: Buffer[], b: Buffer[]): Promise<{ selfA: [number, number]; selfB: [number, number]; cross: [number, number] }> {
  return page.evaluate(async ([emptySource, aSources, bSources]) => {
    const read = async (base64: string) => {
      const image = new Image();
      image.src = `data:image/png;base64,${base64}`;
      await image.decode();
      const c = document.createElement("canvas");
      c.width = image.width; c.height = image.height;
      const ctx = c.getContext("2d")!;
      ctx.drawImage(image, 0, 0);
      const data = ctx.getImageData(0, 0, image.width, image.height).data;
      const luma = new Float32Array(image.width * image.height);
      for (let i = 0; i < luma.length; i++) luma[i] = 0.2126 * data[i * 4]! + 0.7152 * data[i * 4 + 1]! + 0.0722 * data[i * 4 + 2]!;
      return luma;
    };
    const base = await read(emptySource as string);
    const mask = async (source: string) => { const l = await read(source); return l.map((v, i) => (Math.abs(v - base[i]!) > 10 ? 1 : 0)); };
    const as = await Promise.all((aSources as string[]).map(mask)), bs = await Promise.all((bSources as string[]).map(mask));
    const iou = (x: Float32Array, y: Float32Array) => { let i = 0, u = 0; for (let k = 0; k < x.length; k++) { i += x[k]! & y[k]!; u += x[k]! | y[k]!; } return u ? i / u : 1; };
    const stats = (values: number[]): [number, number] => [values.reduce((s, v) => s + v, 0) / values.length, Math.min(...values)];
    return {
      selfA: stats(as.slice(1).map((m) => iou(m, as[0]!))),
      selfB: stats(bs.slice(1).map((m) => iou(m, bs[0]!))),
      cross: stats(as.map((m, k) => iou(m, bs[k % bs.length]!))),
    };
  }, [empty.toString("base64"), a.map((x) => x.toString("base64")), b.map((x) => x.toString("base64"))] as const);
}

/** Mean second temporal difference of luma over pixels every shot draws (differs from `empty` by > 10). */
async function flicker(page: Page, empty: Buffer, shots: Buffer[]): Promise<number> {
  return page.evaluate(async ([emptySource, sources]) => {
    const read = async (base64: string) => {
      const image = new Image();
      image.src = `data:image/png;base64,${base64}`;
      await image.decode();
      const c = document.createElement("canvas");
      c.width = image.width; c.height = image.height;
      const ctx = c.getContext("2d")!;
      ctx.drawImage(image, 0, 0);
      const data = ctx.getImageData(0, 0, image.width, image.height).data;
      const luma = new Float32Array(image.width * image.height);
      for (let i = 0; i < luma.length; i++) luma[i] = 0.2126 * data[i * 4]! + 0.7152 * data[i * 4 + 1]! + 0.0722 * data[i * 4 + 2]!;
      return luma;
    };
    const base = await read(emptySource as string);
    const frames = await Promise.all((sources as string[]).map(read));
    let sum = 0, count = 0;
    for (let i = 0; i < base.length; i++) {
      if (frames.some((f) => Math.abs(f[i]! - base[i]!) <= 10)) continue;
      for (let k = 1; k < frames.length - 1; k++) { sum += Math.abs(frames[k + 1]![i]! - 2 * frames[k]![i]! + frames[k - 1]![i]!); count += 1; }
    }
    return count ? sum / count : 0;
  }, [empty.toString("base64"), shots.map((b) => b.toString("base64"))] as const);
}

/** A zoomed shot box-reduced by `factor` in linear light (PNG base64 in, PNG Buffer out). */
async function reduce(page: Page, image: Buffer, factor: number, width: number, height: number): Promise<Buffer> {
  const png = await page.evaluate(async ([source, f, w, h]) => {
    const image = new Image();
    image.src = `data:image/png;base64,${source as string}`;
    await image.decode();
    const c = document.createElement("canvas");
    c.width = image.width; c.height = image.height;
    const ctx = c.getContext("2d")!;
    ctx.drawImage(image, 0, 0);
    const src = ctx.getImageData(0, 0, image.width, image.height).data;
    const toLinear = (v: number) => { const x = v / 255; return x <= 0.04045 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4; };
    const toSrgb = (x: number) => Math.round(255 * (x <= 0.0031308 ? 12.92 * x : 1.055 * x ** (1 / 2.4) - 0.055));
    const out = document.createElement("canvas");
    out.width = w as number; out.height = h as number;
    const octx = out.getContext("2d")!;
    const data = octx.createImageData(w as number, h as number);
    const step = f as number;
    for (let y = 0; y < (h as number); y++) for (let x = 0; x < (w as number); x++) {
      const sum = [0, 0, 0];
      let n = 0;
      for (let j = 0; j < step; j++) for (let i = 0; i < step; i++) {
        const sx = x * step + i, sy = y * step + j;
        if (sx >= image.width || sy >= image.height) continue;
        const k = (sy * image.width + sx) * 4;
        sum[0]! += toLinear(src[k]!); sum[1]! += toLinear(src[k + 1]!); sum[2]! += toLinear(src[k + 2]!);
        n += 1;
      }
      const k = (y * (w as number) + x) * 4;
      data.data[k] = toSrgb(sum[0]! / Math.max(n, 1)); data.data[k + 1] = toSrgb(sum[1]! / Math.max(n, 1)); data.data[k + 2] = toSrgb(sum[2]! / Math.max(n, 1));
      data.data[k + 3] = 255;
    }
    octx.putImageData(data, 0, 0);
    return out.toDataURL("image/png").replace(/^data:image\/png;base64,/, "");
  }, [image.toString("base64"), factor, width, height] as const);
  return Buffer.from(png, "base64");
}

/** The term variants' crown metrics per row (LOD 0, LOD 0 supersampled, impostor) and a PNG, one row each. */
async function compareTerms(page: Page, empty: Buffer, rows: { name: string; shots: Buffer[] }[], scale: number, labels: string[]) {
  return page.evaluate(async ([emptySource, sources, rowNames, s, names, scalesSource]) => {
    const scalesOf = new Function(`return (${scalesSource as string});`)() as typeof crownScales;
    const decode = async (base64: string) => {
      const image = new Image();
      image.src = `data:image/png;base64,${base64}`;
      await image.decode();
      return image;
    };
    const emptyImage = await decode(emptySource as string);
    const rows = await Promise.all((sources as string[][]).map((row) => Promise.all(row.map(decode))));
    const w = emptyImage.width, h = emptyImage.height;
    const pixelsOf = (image: HTMLImageElement) => {
      const c = document.createElement("canvas");
      c.width = w; c.height = h;
      const ctx = c.getContext("2d")!;
      ctx.drawImage(image, 0, 0);
      return ctx.getImageData(0, 0, w, h).data;
    };
    const base = pixelsOf(emptyImage);
    const lum = (d: Uint8ClampedArray, i: number) => 0.2126 * d[i]! + 0.7152 * d[i + 1]! + 0.0722 * d[i + 2]!;
    const statsOf = (image: HTMLImageElement) => {
      const d = pixelsOf(image);
      let luma = 0, drawn = 0;
      for (let i = 0; i < d.length; i += 4) if (Math.abs(lum(d, i) - lum(base, i)) > 10) { luma += lum(d, i); drawn += 1; }
      return { luma: drawn ? luma / drawn : 0, ...scalesOf(d, base, w, h) };
    };
    // The term's field: the luma difference against the row's first shot (every term on), inside the crown of that
    // shot; holes and the outline are in both and cancel, what is left is the light pattern the term draws.
    const fieldOf = (on: Uint8ClampedArray, off: Uint8ClampedArray) => {
      const at = (f: number) => {
        const bw = Math.floor(w / f), bh = Math.floor(h / f);
        const field = new Float32Array(bw * bh), full = new Uint8Array(bw * bh);
        for (let by = 0; by < bh; by++) for (let bx = 0; bx < bw; bx++) {
          let sum = 0, drawn = 0;
          for (let y = by * f; y < (by + 1) * f; y++) for (let x = bx * f; x < (bx + 1) * f; x++) {
            const i = (y * w + x) * 4;
            sum += lum(on, i) - lum(off, i);
            if (Math.abs(lum(on, i) - lum(base, i)) > 10) drawn += 1;
          }
          field[by * bw + bx] = sum / (f * f);
          full[by * bw + bx] = drawn === f * f ? 1 : 0;
        }
        let detail = 0, count = 0;
        for (let y = 1; y < bh - 1; y++) for (let x = 1; x < bw - 1; x++) {
          const k = y * bw + x;
          if (!full[k] || !full[k - 1] || !full[k + 1] || !full[k - bw] || !full[k + bw]) continue;
          detail += Math.abs(4 * field[k]! - field[k - 1]! - field[k + 1]! - field[k - bw]! - field[k + bw]!);
          count += 1;
        }
        return count ? detail / count : 0;
      };
      return { fx1: at(1), fx2: at(2), fx4: at(4) };
    };
    const metrics = rows.map((row) => {
      const on = pixelsOf(row[0]!);
      return row.map((image, k) => ({ ...statsOf(image), ...(k > 0 ? fieldOf(on, pixelsOf(image)) : {}) }));
    });
    const scaleBy = s as number, gap = 6, strip = 22, columns = rows[0]!.length;
    const out = document.createElement("canvas");
    out.width = columns * w * scaleBy + (columns - 1) * gap; out.height = rows.length * (h * scaleBy + strip);
    const ctx = out.getContext("2d")!;
    ctx.fillStyle = "#202020"; ctx.fillRect(0, 0, out.width, out.height);
    ctx.imageSmoothingEnabled = false;
    rows.forEach((row, r) => row.forEach((image, k) => {
      const x = k * (w * scaleBy + gap), y = r * (h * scaleBy + strip);
      ctx.drawImage(image, x, y + strip, w * scaleBy, h * scaleBy);
      ctx.fillStyle = "#e0e0e0"; ctx.font = "14px sans-serif";
      ctx.fillText(`${(rowNames as string[])[r]!} ${(names as string[])[k]!}`, x + 4, y + 16);
    }));
    return { metrics, png: out.toDataURL("image/png").replace(/^data:image\/png;base64,/, "") };
  }, [empty.toString("base64"), rows.map((row) => row.shots.map((b) => b.toString("base64"))), rows.map((row) => row.name), scale, labels, crownScales.toString()] as const);
}

test("impostor diagnostics: LOD 0 / LOD 2 / impostor per family, view, distance and season", async ({ page }) => {
  test.setTimeout(3_600_000);
  const errors = collectErrors(page);
  const scene = SMOKE_SCENES.find((entry) => entry.id === "l03")!;
  await openSmokeLevel(page, scene.level, scene.poses[0]!, "", PROFILE);
  await expect(page.locator("canvas[data-forge-backend='webgpu']")).toBeVisible();
  await page.waitForTimeout(800);
  await evaluate(page, (d) => d.pause());
  await evaluate(page, (d) => d.levelSettings({ wind: { directionDeg: 45, strength: 0, gust: 0 } }));
  const coverage = await evaluate(page, (d, arg) => d.impostorCoverage(arg as Record<string, number>), COVERAGE);
  const mipBias = await evaluate(page, (d, arg) => d.impostorMipBias(arg as number), MIP_BIAS);
  const fov = (await evaluate(page, (d) => d.host()?.camera.fov ?? null)) ?? 60;
  const startHour = (await evaluate(page, (d) => d.environmentState()?.hour ?? null)) ?? 12;
  const canvasBox = (await page.getByTestId("forge-canvas").boundingBox())!;
  mkdirSync(CANDIDATES, { recursive: true });
  const [x, z] = TREE;
  const tanHalf = Math.tan((fov * Math.PI) / 360);

  const setEnvironment = async (c: Case) => {
    await evaluate(page, (d, arg) => {
      const [season, snow, wet, hour] = arg as [string, number, number, number];
      d.setSeason(season); d.setSurface({ snowCoverage: snow, wetness: wet }); d.setHour(hour);
    }, [c.season, c.snow, c.wet, c.hour ?? startHour]);
  };
  const place = async (proto: Prototype, c: Case) => {
    const t = proto.radius / (proto.impostorScreenSize * tanHalf);
    const d = t * c.distance, az = (c.azimuth * Math.PI) / 180, el = (c.elevation * Math.PI) / 180;
    const centre = [x, proto.height / 2, z] as const;
    const eye = [centre[0] + d * Math.cos(el) * Math.sin(az), centre[1] + d * Math.sin(el), centre[2] + d * Math.cos(el) * Math.cos(az)] as const;
    // Straight above: lookAt needs a horizontal nudge.
    await evaluate(page, (dev, arg) => { const [a, b, e, f, g, h] = arg as number[]; dev.moveCamera(a!, b!, e!, [f!, g!, h!]); },
      [eye[0], eye[1], eye[2] + (c.elevation > 80 ? 0.5 : 0), ...centre]);
    // The tree's box (sphere radius around, ground to top) on the page: the crop.
    const corners: [number, number, number][] = [];
    for (const cx of [-1, 1]) for (const cz of [-1, 1]) for (const cy of [0, proto.height]) corners.push([x + cx * proto.radius, cy, z + cz * proto.radius]);
    const points = (await evaluate(page, (dev, arg) => dev.project(arg as [number, number, number][]), corners)).filter((p): p is [number, number] => p !== null);
    const margin = 12;
    const minX = points.length ? Math.min(...points.map((p) => p[0])) : canvasBox.x + canvasBox.width / 2 - 200;
    const maxX = points.length ? Math.max(...points.map((p) => p[0])) : canvasBox.x + canvasBox.width / 2 + 200;
    const minY = points.length ? Math.min(...points.map((p) => p[1])) : canvasBox.y + canvasBox.height / 2 - 200;
    const maxY = points.length ? Math.max(...points.map((p) => p[1])) : canvasBox.y + canvasBox.height / 2 + 200;
    const left = Math.max(canvasBox.x, Math.floor(minX - margin)), top = Math.max(canvasBox.y, Math.floor(minY - margin));
    const right = Math.min(canvasBox.x + canvasBox.width, Math.ceil(maxX + margin)), bottom = Math.min(canvasBox.y + canvasBox.height, Math.ceil(maxY + margin));
    return { clip: { x: left, y: top, width: Math.max(16, right - left), height: Math.max(16, bottom - top) } satisfies Clip, distance: round(d), t: round(t),
      eye: [eye[0], eye[1], eye[2] + (c.elevation > 80 ? 0.5 : 0)] as const, look: centre, metres: d };
  };
  const shoot = (clip: Clip) => page.screenshot({ clip });

  const results: Record<string, unknown>[] = [];
  for (const name of FAMILIES) {
    for (const proto of prototypesOf(name)) {
      const cases = casesOf(proto.young);
      if (cases.length === 0) continue;
      // Without the tree first: each case's camera, environment and crop.
      const empties: { clip: Clip; distance: number; t: number; image: Buffer }[] = [];
      for (const c of cases) {
        await setEnvironment(c);
        const placed = await place(proto, c);
        await steps(page, 24);
        empties.push({ ...placed, image: await shoot(placed.clip) });
      }
      const id = `act_${(0xd3b100 + results.length).toString(16).padStart(32, "0")}`;
      await evaluate(page, (d, arg) => d.spawn(arg as unknown[]), [{
        id, name: `PG3b ${name} ${proto.index}`, class: null, parent: null, spatiallyLoaded: true,
        transform: { p: [x, 0, z], r: [0, 0, 0, 1], s: [1, 1, 1] },
        components: { plant: { type: "forge.plant@1", family: proto.guid, prototype: proto.index, seed: 7, castShadow: CAST_SHADOW } },
      }]);
      // Models, textures and programs: step until every representation draws.
      await setEnvironment(cases[0]!);
      await place(proto, cases[0]!);
      for (const lod of [0, 2, IMPOSTOR_LOD]) { await evaluate(page, (d, arg) => d.foliageLod(arg as number), lod); await steps(page, 120); }
      for (const [index, c] of cases.entries()) {
        const empty = empties[index]!;
        await setEnvironment(c);
        await place(proto, c);
        const shots: Buffer[] = [];
        for (const lod of [0, 2, IMPOSTOR_LOD]) {
          await evaluate(page, (d, arg) => d.foliageLod(arg as number), lod);
          await steps(page, 24);
          shots.push(await shoot(empty.clip));
        }
        await evaluate(page, (d) => d.impostorTightCard(false));
        await steps(page, 24);
        shots.push(await shoot(empty.clip));
        await evaluate(page, (d) => d.impostorTightCard(true));
        const scale = Math.max(1, Math.min(4, Math.round(360 / empty.clip.height)));
        const label = `${name}${proto.young ? "-young" : ""}-${c.id}`;
        const { metrics, png } = await compare(page, [empty.image, ...shots], scale, ["LOD 0", "LOD 2", "Impostor", "Impostor (full card)"]);
        writeFileSync(join(CANDIDATES, `${label}.png`), Buffer.from(png, "base64"));
        const roundAll = (value: unknown): unknown => (typeof value === "number" ? round(value)
          : value && typeof value === "object" ? Object.fromEntries(Object.entries(value).map(([key, entry]) => [key, roundAll(entry)])) : value);
        const rounded = roundAll(metrics) as Record<string, number> & { midLod0: CrownScales; midImpostor: CrownScales };
        let terms: Record<string, unknown> | null = null;
        if (TERMS) {
          const lod0Shots: Buffer[] = [], superShots: Buffer[] = [], impostorShots: Buffer[] = [];
          // The zoomed crop: page pixels scale by SUPER about the canvas centre (the tree's centre is the look point).
          const cx = canvasBox.x + canvasBox.width / 2, cy = canvasBox.y + canvasBox.height / 2;
          const zoom = { x: cx + SUPER * (empty.clip.x - cx), y: cy + SUPER * (empty.clip.y - cy), width: SUPER * empty.clip.width, height: SUPER * empty.clip.height };
          const fits = SUPER > 1 && zoom.x >= canvasBox.x && zoom.y >= canvasBox.y && zoom.x + zoom.width <= canvasBox.x + canvasBox.width && zoom.y + zoom.height <= canvasBox.y + canvasBox.height;
          if (SUPER > 1 && !fits) console.log(`  (no supersampled reference: ${zoom.width}x${zoom.height} leaves the canvas)`);
          for (const variant of TERM_VARIANTS) {
            await evaluate(page, (d, arg) => d.crownTerms(arg as Record<string, number>), variant.terms);
            for (const [lod, into] of [[0, lod0Shots], [IMPOSTOR_LOD, impostorShots]] as const) {
              await evaluate(page, (d, arg) => d.foliageLod(arg as number), lod);
              await steps(page, 24);
              into.push(await shoot(empty.clip));
            }
            if (fits) {
              await evaluate(page, (d, arg) => d.foliageLod(arg as number), 0);
              await evaluate(page, (d, arg) => d.cameraFov(arg as number), (2 * Math.atan(tanHalf / SUPER) * 180) / Math.PI);
              await steps(page, 24);
              superShots.push(await reduce(page, await page.screenshot({ clip: zoom }), SUPER, empty.clip.width, empty.clip.height));
              await evaluate(page, (d) => d.cameraFov(null));
            }
          }
          await evaluate(page, (d, arg) => d.crownTerms(arg as Terms), ON);
          const ids = TERM_VARIANTS.map((v) => v.id);
          const rows = [{ name: "LOD 0", shots: lod0Shots }, ...(fits ? [{ name: `LOD 0 x${SUPER}`, shots: superShots }] : []), { name: "Impostor", shots: impostorShots }];
          const compared = await compareTerms(page, empty.image, rows, scale, ids);
          writeFileSync(join(CANDIDATES, `${name}${proto.young ? "-young" : ""}-${c.id}-terms.png`), Buffer.from(compared.png, "base64"));
          const keys = ["lod0", ...(fits ? ["super"] : []), "impostor"];
          terms = Object.fromEntries(ids.map((termId, k) => [termId, roundAll(Object.fromEntries(keys.map((key, r) => [key, compared.metrics[r]![k]])))]));
          for (const termId of ids) {
            const entry = terms[termId] as Record<string, CrownScales & { luma: number }>;
            const field = (e: Record<string, number>) => ("fx2" in e ? ` field ${e.fx1} / ${e.fx2} / ${e.fx4}` : "");
            console.log(`  ${termId}: ${keys.map((key) => `${key} luma ${entry[key]!.luma} mid ${entry[key]!.x1} / ${entry[key]!.x2} / ${entry[key]!.x4}${field(entry[key] as unknown as Record<string, number>)}`).join("; ")}`);
          }
        }
        let shimmer: Record<string, number> | null = null;
        if (SHIMMER) {
          const placed = await place(proto, c);
          // Sideways in the view's horizontal: one page pixel at the tree is 2 d tan(fov / 2) / canvas height metres.
          const fx = placed.look[0] - placed.eye[0], fz = placed.look[2] - placed.eye[2], fl = Math.hypot(fx, fz) || 1;
          const side = [fz / fl, -fx / fl] as const, perPx = (2 * placed.metres * tanHalf) / canvasBox.height;
          shimmer = {};
          const sweep = async () => {
            const frames: Buffer[] = [];
            for (let k = 0; k < SHIMMER_SHOTS; k++) {
              const o = (k - SHIMMER_SHOTS / 2) * SHIMMER_PX * perPx;
              await evaluate(page, (dev, arg) => { const [a, b, e, f, g, h] = arg as number[]; dev.moveCamera(a!, b!, e!, [f!, g!, h!]); },
                [placed.eye[0] + side[0] * o, placed.eye[1], placed.eye[2] + side[1] * o, placed.look[0] + side[0] * o, placed.look[1], placed.look[2] + side[1] * o]);
              await step(page);
              frames.push(await shoot(empty.clip));
            }
            return round(await flicker(page, empty.image, frames));
          };
          // Ahead of each sweep the camera sits at its start for TRAA to settle.
          const settleAtStart = async () => {
            const o = (-SHIMMER_SHOTS / 2 - 1) * SHIMMER_PX * perPx;
            await evaluate(page, (dev, arg) => { const [a, b, e, f, g, h] = arg as number[]; dev.moveCamera(a!, b!, e!, [f!, g!, h!]); },
              [placed.eye[0] + side[0] * o, placed.eye[1], placed.eye[2] + side[1] * o, placed.look[0] + side[0] * o, placed.look[1], placed.look[2] + side[1] * o]);
            await steps(page, 24);
          };
          await evaluate(page, (d) => d.foliageLod(0));
          await settleAtStart();
          shimmer.lod0 = await sweep();
          await evaluate(page, (d, arg) => d.foliageLod(arg as number), IMPOSTOR_LOD);
          for (const [k, bias] of [0, ...SHIMMER].entries()) {
            await evaluate(page, (d, arg) => d.impostorMipBias(arg as number), MIP_BIAS + bias);
            await settleAtStart();
            shimmer[`impostor${bias === 0 ? "" : `Bias${bias}`}${k > 0 && bias === 0 ? `#${k}` : ""}`] = await sweep();
          }
          await evaluate(page, (d, arg) => d.impostorMipBias(arg as number), MIP_BIAS);
          await place(proto, c);
          console.log(`  flicker: ${Object.entries(shimmer).map(([key, value]) => `${key} ${value}`).join(", ")}`);
        }
        let wind: Record<string, number> | null = null;
        if (WIND !== null) {
          await evaluate(page, (d, arg) => d.levelSettings({ wind: { directionDeg: 45, strength: arg as number, gust: 0.3 } }), WIND);
          const series = async (lod: number) => {
            await evaluate(page, (d, arg) => d.foliageLod(arg as number), lod);
            await steps(page, 60);
            const frames: Buffer[] = [];
            for (let k = 0; k < WIND_SHOTS; k++) { await steps(page, WIND_STEP); frames.push(await shoot(empty.clip)); }
            return frames;
          };
          const lod0 = await series(0), impostor = await series(IMPOSTOR_LOD);
          const ious = await windIous(page, empty.image, lod0, impostor);
          // The same pixel IoU without wind (the diagnostics' own LOD 0 and impostor shots).
          const still = await windIous(page, empty.image, [shots[0]!], [shots[2]!]);
          await evaluate(page, (d) => d.levelSettings({ wind: { directionDeg: 45, strength: 0, gust: 0 } }));
          wind = { lod0Self: round(ious.selfA[0]), lod0SelfMin: round(ious.selfA[1]), impostorSelf: round(ious.selfB[0]), impostorSelfMin: round(ious.selfB[1]), crossStill: round(still.cross[0]), cross: round(ious.cross[0]), crossMin: round(ious.cross[1]) };
          console.log(`  wind ${WIND}: ${Object.entries(wind).map(([key, value]) => `${key} ${value}`).join(", ")}`);
        }
        results.push({ family: name, prototype: proto.index, young: proto.young, case: c, t: empty.t, distance: empty.distance, cropPx: [empty.clip.width, empty.clip.height], ...rounded, ...(terms ? { terms } : {}), ...(shimmer ? { shimmer } : {}), ...(wind ? { wind } : {}) });
        console.log(`${label}: ${empty.distance} m (T ${empty.t} m), IoU ${rounded.iou} (LOD0-LOD2 ${rounded.lod0Iou}), coverage ${rounded.coverage}, colour step ${rounded.colourStep}, `
          + `luma ${rounded.lumaLod2} -> ${rounded.lumaImpostor}, tight / full card diff ${rounded.cardDiff}, against LOD 0: IoU ${rounded.iouLod0}, coverage ${rounded.coverageLod0}, `
          + `fill ${rounded.fillLod0} -> ${rounded.fillImpostor}, detail ${rounded.detailLod0} -> ${rounded.detailImpostor}, `
          + `mid x1/x2/x4 ${rounded.midLod0.x1}/${rounded.midLod0.x2}/${rounded.midLod0.x4} -> ${rounded.midImpostor.x1}/${rounded.midImpostor.x2}/${rounded.midImpostor.x4}, crop ${empty.clip.width}x${empty.clip.height}`);
      }
      await evaluate(page, (d) => d.foliageLod(null));
      await evaluate(page, (d, arg) => d.destroy([arg as string]), id);
      await steps(page, 8);
    }
  }
  await setEnvironment(casesOf(false)[0]!);
  expect(errors).toEqual([]);
  writeRecord("PG3b: LOD 2 against the impostor (tight and full card) per family", "impostor-diagnostics", { fov, startHour, coverage, mipBias, shimmerPx: SHIMMER ? SHIMMER_PX : null, wind: WIND, castShadow: CAST_SHADOW, terms: TERMS, tree: TREE, candidates: `candidates/${CANDIDATES_NAME}`, cases: results });
});

// ---------------------------------------------------------------------------------------------------------------
// Forest from afar (PG3b crown clumps): the generated forest seen from above at a distance, impostors against the
// meshes forced to LOD 0 and a supersampled LOD 0 (the meshes without their sub-pixel shimmer).

/** `FORGE_IMPOSTOR_FAR_DISTANCES=150,300,600`: metres from the camera to the looked-at ground; `FORGE_IMPOSTOR_FAR_PITCH` degrees down (35). */
const FAR_DISTANCES = (process.env.FORGE_IMPOSTOR_FAR_DISTANCES ?? "150,300,600").split(",").map((v) => Number(v.trim())).filter((v) => v > 0);
const FAR_PITCH = Number(process.env.FORGE_IMPOSTOR_FAR_PITCH ?? 35);
/** The compared crop about the canvas centre, page pixels; the supersampled reference needs it SUPER times inside the canvas. */
const FAR_CROP = [400, 225] as const;

/** `FORGE_IMPOSTOR_FAR_LOOK=x,z`: the looked-at ground; default 250 m ahead of P2, in the world (`measure:impostor:world`) its south-west forest. */
const FAR_LOOK = process.env.FORGE_IMPOSTOR_FAR_LOOK ? process.env.FORGE_IMPOSTOR_FAR_LOOK.split(",").map(Number) as [number, number] : null;

test("impostor forest from afar: impostors against LOD 0 over a generated forest", async ({ page }) => {
  test.setTimeout(1_800_000);
  const errors = collectErrors(page);
  const derekavak = SMOKE_SCENES.find((entry) => entry.id === "derekavak")!;
  const p2 = derekavak.poses.find((entry) => entry.id === "p2")!;
  const low = { id: "wb-low", position: [-800, 45, -800] as [number, number, number], target: [-400, 20, -400] as [number, number, number] };
  await openSmokeLevel(page, WORLD ? WORLD_BUILDER_LEVEL : derekavak.level, WORLD ? low : p2, "", PROFILE);
  await expect(page.locator("canvas[data-forge-backend='webgpu']")).toBeVisible();
  await settleRing(page, "own");
  if (!WORLD) for (const entry of FOREST) await evaluate(page, (d, arg) => { const [t, f, p] = arg as [string, string, number]; return d.foliageType(t, { family: f, prototype: p }); }, [entry.type, entry.family, entry.prototype]);
  await settleRing(page, "forest");
  await evaluate(page, (d) => d.levelSettings({ wind: { directionDeg: 45, strength: 0, gust: 0 } }));
  const mipBias = await evaluate(page, (d, arg) => d.impostorMipBias(arg as number), MIP_BIAS);
  const fov = (await evaluate(page, (d) => d.host()?.camera.fov ?? null)) ?? 60;
  const tanHalf = Math.tan((fov * Math.PI) / 360);
  const canvasBox = (await page.getByTestId("forge-canvas").boundingBox())!;
  const cx = canvasBox.x + canvasBox.width / 2, cy = canvasBox.y + canvasBox.height / 2;
  const clip = { x: Math.round(cx - FAR_CROP[0] / 2), y: Math.round(cy - FAR_CROP[1] / 2), width: FAR_CROP[0], height: FAR_CROP[1] };
  const zoom = { x: cx + SUPER * (clip.x - cx), y: cy + SUPER * (clip.y - cy), width: SUPER * clip.width, height: SUPER * clip.height };
  const fits = SUPER > 1 && zoom.x >= canvasBox.x && zoom.y >= canvasBox.y && zoom.x + zoom.width <= canvasBox.x + canvasBox.width && zoom.y + zoom.height <= canvasBox.y + canvasBox.height;
  mkdirSync(CANDIDATES, { recursive: true });

  // Derekavak: along P2's own direction at the ground ahead of it. The world: from its centre out at the south-west forest.
  const [x, , z] = WORLD ? [0, 0, 0] : p2.position!;
  const [tx, , tz] = WORLD ? [FAR_LOOK?.[0] ?? -600, 0, FAR_LOOK?.[1] ?? -600] : p2.target ?? [x, 0, z + 1];
  const length = Math.hypot(tx - x, tz - z) || 1;
  const dir = [(tx - x) / length, (tz - z) / length] as const;
  const lookAt = FAR_LOOK ?? (WORLD ? [tx, tz] as const : [x + dir[0] * 250, z + dir[1] * 250] as const);
  await expect.poll(async () => (await evaluate(page, (d, arg) => d.terrainHeights(arg as [number, number][]), [lookAt]))[0] !== null, { timeout: 60_000 }).toBe(true);
  const groundY = (await evaluate(page, (d, arg) => d.terrainHeights(arg as [number, number][]), [lookAt]))[0]!;
  const pitch = (FAR_PITCH * Math.PI) / 180;

  const results: Record<string, unknown>[] = [];
  for (const distance of FAR_DISTANCES) {
    const eye = [lookAt[0] - dir[0] * distance * Math.cos(pitch), groundY + distance * Math.sin(pitch), lookAt[1] - dir[1] * distance * Math.cos(pitch)] as const;
    const look = [lookAt[0], groundY, lookAt[1]] as const;
    await evaluate(page, (d, arg) => { const [a, b, c, e, f, g] = arg as number[]; d.moveCamera(a!, b!, c!, [e!, f!, g!]); }, [...eye, ...look]);
    await settleRing(page, `${distance} m`);
    const shot = async (lod: number | null, bias: number, visible = true) => {
      await evaluate(page, (d, arg) => d.gpuDriven.levelVisible(arg as boolean), visible);
      await evaluate(page, (d, arg) => d.foliageLod(arg as number | null), lod);
      await evaluate(page, (d, arg) => d.impostorMipBias(arg as number), MIP_BIAS + bias);
      await steps(page, WARM_FRAMES);
      return page.screenshot({ clip });
    };
    const empty = await shot(null, 0, false);
    const natural = await shot(null, 0);
    const bias0 = await shot(null, 1);
    const impostor = await shot(IMPOSTOR_LOD, 0);
    const lod0 = await shot(0, 0);
    let superShot: Buffer | null = null;
    if (fits) {
      await evaluate(page, (d, arg) => d.cameraFov(arg as number), (2 * Math.atan(tanHalf / SUPER) * 180) / Math.PI);
      await steps(page, WARM_FRAMES);
      superShot = await reduce(page, await page.screenshot({ clip: zoom }), SUPER, clip.width, clip.height);
      await evaluate(page, (d) => d.cameraFov(null));
    }
    await evaluate(page, (d) => d.foliageLod(null));
    await evaluate(page, (d, arg) => d.impostorMipBias(arg as number), MIP_BIAS);
    const labels = ["natural", "natural, mip bias +1", "all impostor", "all LOD 0", ...(superShot ? [`LOD 0 x${SUPER}`] : [])];
    const shots = [natural, bias0, impostor, lod0, ...(superShot ? [superShot] : [])];
    const compared = await compareTerms(page, empty, [{ name: `${distance} m`, shots }], 2, labels);
    writeFileSync(join(CANDIDATES, `forest-far-${distance}m.png`), Buffer.from(compared.png, "base64"));
    const metrics = Object.fromEntries(labels.map((label, k) => [label, Object.fromEntries(Object.entries(compared.metrics[0]![k]!).filter(([key]) => !key.startsWith("f")).map(([key, value]) => [key, round(value as number)]))]));
    results.push({ distance, eye, look, metrics });
    console.log(`${distance} m: ${labels.map((label) => { const m = metrics[label] as Record<string, number>; return `${label} luma ${m.luma} mid ${m.x1} / ${m.x2} / ${m.x4}`; }).join("; ")}`);
  }
  expect(errors).toEqual([]);
  writeRecord("PG3b crown clumps: the generated forest from afar, impostors against LOD 0", "impostor-forest-far",
    { scene: WORLD ? { level: WORLD_BUILDER_LEVEL, size: process.env.FORGE_WB_SIZE ?? "2km" } : { level: derekavak.level, forest: FOREST }, pitch: FAR_PITCH, crop: FAR_CROP, super: fits ? SUPER : null, mipBias, candidates: `candidates/${CANDIDATES_NAME}`, results });
});
