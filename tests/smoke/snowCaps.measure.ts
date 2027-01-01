// KAR-04: snow piles up on static models. A platform of shapes above L01's shore (dev hook; the level is not written)
// carries a garage, a wall, two boxes, a ramp and a rail; the drawn shell is read back from the GPU against the CPU's
// own snow depth. The pictures, and those of L01's village, are for the eye.
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { expect, test, type Page } from "@playwright/test";
import { snowCapShare } from "../../src/engine/environment/snowCap.ts";
import { terrainSnowDriftDepth } from "../../src/engine/environment/snowSurface.ts";
import { fakePointerLock } from "./drivePage.ts";
import { DRIVE_LEVEL, driveRoad, driveWorldHash } from "./driveScene.ts";
import { RENDER_REFS, SMOKE_VIEWPORT } from "./renderPaths.ts";
import { git, isOptionalHlodMiss } from "./smokePage.ts";

type Vec3 = [number, number, number];
interface Stats { pending: number; meshes: number; instances: number; triangles: number; longestUpdateMs: number }
interface Dev {
  spawn(raw: unknown[]): string[];
  pause(): void;
  step(ms: number): Promise<{ cpuMs: number; gpuMs: number | null }>;
  host(): { world: { scene: { traverse(run: (object: { name: string; layers: { mask: number } }) => void): void } } };
  setWeather(preset: string, intensity?: number): void;
  setWeatherDrivesSurface(on: boolean): void;
  setSurface(surface: Record<string, number>): void;
  setSurfaceSettings(settings: Record<string, number>): void;
  moveCamera(x: number, y: number, z: number, look: readonly number[], hold: boolean): void;
  snowCaps(points: Vec3[]): Promise<{ heights: (number | null)[]; stats: Stats }>;
}

const SHAPE_SIZE = 0.5;
let made = 0;
/** A box of shapes: centre, size (m), turn about Z (degrees). */
function box(centre: Vec3, size: Vec3, tilt = 0): unknown {
  const half = (tilt * Math.PI) / 360;
  return {
    id: `act_ca4${(made += 1).toString(16).padStart(29, "0")}`, name: `Snow cap ${made}`, spatiallyLoaded: false,
    transform: { p: centre, r: [0, 0, Math.sin(half), Math.cos(half)], s: size.map((v) => v / SHAPE_SIZE) },
    components: { shape: { type: "forge.shape@2", primitive: "cube", color: "#8a5f4a", castShadow: true, collision: false, landmark: false } },
  };
}

/** The platform's top at `o`, 18 x 12 m; the garage opens toward +Z. */
const scene = ([x, y, z]: Vec3): unknown[] => [
  box([x, y - 1.5, z], [18, 3, 12]),
  box([x - 7.9, y + 1.3, z - 2], [0.2, 2.6, 6]), box([x - 2.1, y + 1.3, z - 2], [0.2, 2.6, 6]), box([x - 5, y + 1.3, z - 4.9], [6, 2.6, 0.2]),
  box([x - 5, y + 2.7, z - 2], [6.4, 0.2, 6.4]),
  box([x + 0.5, y + 1, z - 2], [0.3, 2, 5]),
  box([x + 3, y + 0.15, z - 3], [1.4, 0.3, 1.4]), box([x + 6, y + 0.3, z - 3], [1.4, 0.6, 1.4]),
  box([x + 5, y + 0.6, z + 3], [4, 0.2, 2], 25),
  box([x - 5, y + 0.9, z + 4.5], [5, 0.08, 0.08]), box([x - 7.4, y + 0.45, z + 4.5], [0.08, 0.9, 0.08]), box([x - 2.6, y + 0.45, z + 4.5], [0.08, 0.9, 0.08]),
];

test.use({ viewport: SMOKE_VIEWPORT });
test.beforeEach(async ({ context }) => {
  await context.addInitScript(fakePointerLock);
  await context.addInitScript((profile) => localStorage.setItem("forge.userSettings", JSON.stringify({
    schema: 1, updatedAt: new Date().toISOString(), payload: {
      audio: { busVolumes: {} }, locale: null,
      graphics: { adaptiveOptimizationEnabled: false, targetFrameRate: 60, selectedQualityLevel: profile, allowAdaptiveFineTuning: false, manuallySelected: true, startupCalibrated: true },
    },
  })), process.env.FORGE_DRIVE_QUALITY ?? "ultra");
});

async function open(page: Page): Promise<string[]> {
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  page.on("console", (message) => { if (message.type() === "error" && !isOptionalHlodMiss(message)) errors.push(message.text()); });
  await page.goto("/?level=" + encodeURIComponent(DRIVE_LEVEL));
  const canvas = page.locator("canvas[data-forge-ready='1']");
  await expect(canvas).toBeVisible({ timeout: 150_000 });
  await expect(canvas).toHaveAttribute("data-forge-backend", "webgpu");
  await page.evaluate(async () => {
    const dev = (window as unknown as { __forgeDev: Dev }).__forgeDev;
    dev.pause();
    dev.setWeather("clear");
    dev.setWeatherDrivesSurface(true);
    dev.setSurfaceSettings({ snowSpread: 1 });
    dev.setSurface({ snowCoverage: 0, snowDepth: 0, wetness: 0, puddleFill: 0 });
    await dev.step(0);
  });
  return errors;
}

/** The camera at `at`; frames until every shell near it is built. Returns the frames' CPU times. */
async function look(page: Page, at: Vec3, to: Vec3, depth: number, coverage = depth ? 1 : 0): Promise<{ frames: number[]; stats: Stats }> {
  return page.evaluate(async ({ at, to, depth, coverage }) => {
    const dev = (window as unknown as { __forgeDev: Dev }).__forgeDev;
    dev.moveCamera(...at, to, true);
    dev.setSurface({ snowCoverage: coverage, snowDepth: depth });
    const frames: number[] = [];
    let settled = 0, stats: Stats = { pending: 1, meshes: 0, instances: 0, triangles: 0, longestUpdateMs: 0 };
    for (let i = 0; i < 240 && settled < 20; i += 1) {
      // No time passes: L01 melts fast.
      frames.push((await dev.step(0)).cpuMs);
      // The first shell waits for its pipeline, the cover for its next draw.
      await new Promise((done) => setTimeout(done, 10));
      if (i % 5 === 4) ({ stats } = await dev.snowCaps([]));
      settled = stats.pending === 0 && (depth === 0 || stats.meshes > 0) ? settled + 1 : 0;
    }
    return { frames, stats };
  }, { at, to, depth, coverage });
}

const candidates = join(RENDER_REFS, "candidates");
const shot = async (page: Page, name: string): Promise<void> => {
  mkdirSync(candidates, { recursive: true });
  await page.locator("canvas[data-forge-ready='1']").screenshot({ path: join(candidates, `kar04-${name}.png`) });
};
const record = (name: string, data: object): void => {
  const date = new Date().toISOString(), runs = join(RENDER_REFS, "runs");
  mkdirSync(runs, { recursive: true });
  const file = join(runs, `${date.replace(/[:.]/g, "-")}-${name}.json`);
  writeFileSync(file, JSON.stringify({ schema: 1, date, commit: git(["rev-parse", "HEAD"]), world: driveWorldHash(), level: DRIVE_LEVEL, ...data }, null, 2));
  console.log(file);
};

test("KAR-04 platform: open tops rise, walls and the garage floor stay bare", async ({ page }) => {
  const errors = await open(page);
  const [rx, rz] = driveRoad()[56]!;
  const o: Vec3 = [Math.round(rx), 26, Math.round(rz)], [x, y, z] = o;
  await page.evaluate(({ actors }) => { (window as unknown as { __forgeDev: Dev }).__forgeDev.spawn(actors); }, { actors: scene(o) });
  const eye: Vec3 = [x + 3, y + 5.5, z + 15], at: Vec3 = [x - 0.5, y + 0.6, z];
  await look(page, eye, at, 0);
  await shot(page, "platform-dry");

  /** name: looked down on from `from`, standing at `base`, footing allows `limit`. */
  const spots: Record<string, { p: Vec3; base: number; limit?: number; tilt?: number }> = {
    platform: { p: [x + 3, y + 5, z + 1], base: y }, "platform edge": { p: [x + 8.8, y + 5, z + 1], base: y },
    "garage roof": { p: [x - 5, y + 8, z - 2], base: y + 2.8 },
    "low box": { p: [x + 3, y + 5, z - 3], base: y + 0.3 }, "high box": { p: [x + 6, y + 5, z - 3], base: y + 0.6 },
    "wall top": { p: [x + 0.5, y + 8, z - 2], base: y + 2, limit: 0.425 },
    ramp: { p: [x + 5, y + 5, z + 3], base: y + 0.6 + 0.1 / Math.cos((25 * Math.PI) / 180) },
    rail: { p: [x - 5, y + 5, z + 4.5], base: y + 0.94, limit: 0.118 },
  };
  /** Under the garage roof, a metre and more from the door; seen from below the roof. */
  const dry: Vec3[] = [[x - 5, y + 2.5, z - 2], [x - 7, y + 2.5, z - 4], [x - 3, y + 2.5, z - 3]];
  const rows: { depth: number; spot: string; expected: number; drawn: number | null }[] = [];
  const inside: (number | null)[] = [];
  for (const depth of [0.1, 0.4, 0.7]) {
    await look(page, eye, at, depth);
    const names = Object.keys(spots);
    const { heights } = await page.evaluate((points) => (window as unknown as { __forgeDev: Dev }).__forgeDev.snowCaps(points), [...names.map((name) => spots[name]!.p), ...dry]);
    for (const [i, name] of names.entries()) {
      const { p, base, limit = Infinity } = spots[name]!;
      rows.push({ depth, spot: name, expected: Math.min(limit, terrainSnowDriftDepth(depth * snowCapShare(depth), p[0], p[2])), drawn: heights[i] === null ? null : heights[i]! - base });
    }
    inside.push(...heights.slice(names.length).map((h) => (h === null ? null : h - y)));
    await shot(page, `platform-${depth * 100}`);
  }
  await look(page, [x - 5, y + 1.5, z + 7], [x - 5, y + 1, z - 3], 0.4);
  await shot(page, "garage");
  await look(page, [x + 4.5, y + 0.9, z + 3], [x + 4.5, y + 0.6, z - 3], 0.7);
  await shot(page, "boxes-side");
  await look(page, eye, at, 0.08, 0.5);
  await shot(page, "platform-patches");
  console.table(rows);
  console.log("garage floor", inside);
  record("snow-caps", { rows, inside, errors });
  expect(errors).toEqual([]);
  for (const row of rows) expect(Math.abs((row.drawn ?? NaN) - row.expected), JSON.stringify(row)).toBeLessThan(0.03);
  for (const height of inside) expect(height ?? -1).toBeLessThan(0);
});

test("KAR-04 village: roofs of L01 and what the shells cost", async ({ page }) => {
  const errors = await open(page);
  const eye: Vec3 = [-300, 32, -30], at: Vec3 = [-345, 16, -20];
  const cost: Record<string, unknown> = {};
  await look(page, eye, at, 0);
  await shot(page, "village-dry");
  for (const depth of [0.1, 0.4]) {
    const { frames, stats } = await look(page, eye, at, depth);
    cost[depth] = { ...stats, frames: frames.length, longest: Math.max(...frames), median: [...frames].sort((a, b) => a - b)[frames.length >> 1] };
    await shot(page, `village-${depth * 100}`);
  }
  // The same frames with and without the shells, in alternating blocks.
  const blocks = await page.evaluate(async () => {
    const dev = (window as unknown as { __forgeDev: Dev }).__forgeDev;
    const times: Record<"on" | "off", { gpu: number[]; cpu: number[] }> = { on: { gpu: [], cpu: [] }, off: { gpu: [], cpu: [] } };
    for (let block = 0; block < 12; block += 1) {
      const kind = block % 2 ? "off" : "on";
      dev.host().world.scene.traverse((object) => { if (object.name === "snow cap") object.layers.mask = kind === "on" ? 1 : 0; });
      for (let i = 0; i < 30; i += 1) {
        const { cpuMs, gpuMs } = await dev.step(0);
        if (i < 5) continue;
        times[kind].cpu.push(cpuMs);
        if (gpuMs !== null) times[kind].gpu.push(gpuMs);
      }
    }
    dev.host().world.scene.traverse((object) => { if (object.name === "snow cap") object.layers.mask = 1; });
    return times;
  });
  const middle = (values: number[]): number => [...values].sort((a, b) => a - b)[values.length >> 1] ?? NaN;
  for (const kind of ["on", "off"] as const) cost[`shells ${kind}`] = { gpuMs: middle(blocks[kind].gpu), cpuMs: middle(blocks[kind].cpu) };
  await look(page, [-322, 25, -28], [-335, 20, -21], 0.4);
  await shot(page, "village-roof");
  console.table(cost);
  record("snow-caps-village", { cost, errors });
  expect(errors).toEqual([]);
});
