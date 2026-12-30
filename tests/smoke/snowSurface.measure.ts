import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { expect, test } from "@playwright/test";
import type { measureSnowSurfaces } from "../../src/render/viewer/debug/snowSurfaceMatch.ts";
import { fakePointerLock } from "./drivePage.ts";
import { DRIVE_LEVEL, DRIVE_VEHICLE, driveRoad, driveWorldHash } from "./driveScene.ts";
import { installSnowDrive } from "./snowSurfacePage.ts";
import { RENDER_REFS, SMOKE_VIEWPORT } from "./renderPaths.ts";
import { git, isOptionalHlodMiss } from "./smokePage.ts";

type Point = [number, number];
type Samples = Awaited<ReturnType<typeof measureSnowSurfaces>>;
interface Dev {
  pause(): void;
  moveCamera(x: number, y: number, z: number, look: number[], hold: boolean): void;
  step(ms: number): Promise<unknown>;
  setSeason(season: "summer"): void;
  setWeather(preset: "clear" | "snow", intensity?: number): void;
  advanceEnvironment(seconds: number): void;
  setWeatherDrivesSurface(on: boolean): void;
  setSurface(surface: Record<string, number>): void;
  setSurfaceSettings(settings: Record<string, number>): void;
  environmentState(): { surface: { snowDepth: number; snowCoverage: number } };
  snowSurfaces(options: { points: Point[]; fromY: number }): Promise<Samples>;
}

function locations() {
  const line = driveRoad();
  return [56, 88, 120].map(index => {
    const [x, z] = line[index]!;
    const [a, b] = line[index + 8]!;
    const length = Math.hypot(a - x, b - z);
    const nx = -(b - z) / length, nz = (a - x) / length;
    const road = [line[index]!, line[index + 8]!];
    const beside = road.map(([rx, rz]) => [15, -15, 18, -18, 13, -13].map((d): Point => [rx + nx * d, rz + nz * d]));
    return { road, beside, nx, nz };
  });
}

function patchStats(samples: Samples) {
  const depths = samples.map(s => s.physics.snowDepth).sort((a, b) => a - b);
  const gaps = samples.map(s => Math.abs(s.gap)).sort((a, b) => a - b);
  const percentile = (sorted: number[], p: number) => sorted[Math.ceil(sorted.length * p) - 1] ?? null;
  return {
    count: depths.length,
    bareShare: depths.length ? depths.filter(d => d < 0.001).length / depths.length : null,
    median: percentile(depths, 0.5), p95: percentile(depths, 0.95), max: depths.at(-1) ?? null,
    p99Gap: percentile(gaps, 0.99), maxGap: gaps.at(-1) ?? null,
  };
}

test.use({ viewport: SMOKE_VIEWPORT });

test.beforeEach(async ({ context }) => {
  await context.addInitScript(fakePointerLock);
  await context.addInitScript(profile => localStorage.setItem("forge.userSettings", JSON.stringify({
    schema: 1, updatedAt: new Date().toISOString(), payload: {
      audio: { busVolumes: {} }, locale: null,
      graphics: { adaptiveOptimizationEnabled: false, targetFrameRate: 60, selectedQualityLevel: profile,
        allowAdaptiveFineTuning: false, manuallySelected: true, startupCalibrated: true },
    },
  })), process.env.FORGE_DRIVE_QUALITY ?? "ultra");
});

test("KAR-02: the same drive on a dry road and on 10 and 30 cm of snow", async ({ context }) => {
  const page = await context.newPage();
  const errors: string[] = [];
  page.on("pageerror", error => errors.push(error.message));
  page.on("console", message => {
    if (message.type() === "error" && !isOptionalHlodMiss(message)) errors.push(message.text());
  });
  // Only the served test page sees the same runtime services as the vehicle feature.
  await page.route("**/src/main.ts*", async route => {
    const response = await route.fetch();
    const source = await response.text();
    const marker = "window.__forgeDev =";
    if (!source.includes(marker)) throw new Error("Cannot locate the Forge dev hook");
    const body = `
      import { PhysicsRuntimeKey } from "/src/engine/physics/physicsService.ts";
      import { VehicleEntryKey } from "/src/engine/physics/vehicle/worldVehicle.ts";
    ` + source.replace(marker, `
      window.snowProbe = {
        get physics() { return booted.world.services.require(PhysicsRuntimeKey).physics; },
        ids: id => booted.world.services.require(PhysicsRuntimeKey).ids(id),
        mounted: () => booted.world.services.require(VehicleEntryKey).mounted(),
        environment: booted.world.services.require(WorldEnvironmentKey).controller
      };
      ${marker}`);
    await route.fulfill({ response, body });
  });
  await page.goto("/?level=" + encodeURIComponent(DRIVE_LEVEL));
  const canvas = page.locator("canvas[data-forge-ready='1']");
  await expect(canvas).toBeVisible({ timeout: 150_000 });
  await expect(canvas).toHaveAttribute("data-forge-backend", "webgpu");
  await page.keyboard.down("KeyW");
  await page.keyboard.down("KeyA");
  await page.waitForFunction(() => (window as unknown as { __forgeDev: { streaming(): { camera: number[] } } })
    .__forgeDev.streaming().camera[2]! > 43.45, null, { timeout: 8000 });
  await page.keyboard.up("KeyA");
  await page.keyboard.up("KeyW");
  await page.waitForTimeout(200);
  await page.keyboard.press("KeyE");
  await page.waitForTimeout(2200);
  const driver = await page.evaluateHandle(installSnowDrive, { vehicle: DRIVE_VEHICLE, road: driveRoad() });
  const date = new Date().toISOString();
  const runs = join(RENDER_REFS, "runs"), candidates = join(RENDER_REFS, "candidates");
  mkdirSync(runs, { recursive: true });
  mkdirSync(candidates, { recursive: true });
  const results = [];
  for (const [target, crossing] of [[0, false], [0.1, false], [0.3, false], [0.3, true]] as const) {
    const run = await driver.evaluate((drive, options) => drive(options), { target, crossing });
    results.push(run);
    if (target) {
      await page.evaluate(async () => {
        const dev = (window as unknown as { __forgeDev: Dev }).__forgeDev;
        for (let i = 0; i < 8; i++) await dev.step(0);
      });
      const shot = crossing ? "kar02-road-edge-30" : "kar02-road-ruts-" + target * 100;
      await canvas.screenshot({ path: join(candidates, shot + ".png") });
    }
  }
  const file = join(runs, date.replace(/[:.]/g, "-") + "-snow-road-drive.json");
  const invalid: string[] = [];
  const record = { schema: 1, date, commit: git(["rev-parse", "HEAD"]), world: driveWorldHash(), level: DRIVE_LEVEL,
    vehicle: DRIVE_VEHICLE, backend: await canvas.getAttribute("data-forge-backend"), results, errors };
  writeFileSync(file, JSON.stringify(record, (key, value: unknown) => {
    if (typeof value === "number" && !Number.isFinite(value)) {
      invalid.push(key);
      return String(value);
    }
    return value;
  }));
  console.log(file);
  console.table(results.map(({ target, crossing, distance, speeds, stats, peakRut, maxDeltaVy, maxStep, returned }) =>
    ({ target, crossing, distance, speeds: speeds.map(s => s.speed.toFixed(2)).join(", "), ...stats, peakRut, maxDeltaVy, maxStep, returned })));
  expect(errors).toEqual([]);
  expect(invalid).toEqual([]);
  for (const run of results.filter(r => !r.crossing)) {
    if (!run.target) expect(run.peakRut).toBe(0);
    else {
      expect(run.peakRut).toBeGreaterThan(0.01);
      expect(run.peakRut).toBeLessThan(run.target);
    }
  }
  expect(results[2]!.distance).toBeLessThan(results[0]!.distance);
});

test("KAR-01b: snow at wheel contacts and on the GPU terrain", async ({ context }) => {
  const page = await context.newPage();
  const errors: string[] = [];
  page.on("pageerror", error => errors.push(error.message));
  page.on("console", message => {
    if (message.type() === "error" && !isOptionalHlodMiss(message)) errors.push(message.text());
  });
  await page.goto("/?level=" + encodeURIComponent(DRIVE_LEVEL));
  const canvas = page.locator("canvas[data-forge-ready='1']");
  await expect(canvas).toBeVisible({ timeout: 200_000 });
  await expect(canvas).toHaveAttribute("data-forge-backend", "webgpu");
  const places = locations();
  const { rows, skipped } = await page.evaluate(async sites => {
    const dev = (window as unknown as { __forgeDev: Dev }).__forgeDev;
    dev.pause();
    dev.setWeather("clear");
    dev.setWeatherDrivesSurface(true);
    dev.setSurfaceSettings({ snowSpread: 1 });
    const surface = async (snowDepth: number) => {
      dev.setSurface({ snowCoverage: snowDepth ? 1 : 0, wetness: 0, puddleFill: 0, snowDepth });
      await dev.step(0);
      return dev.environmentState().surface.snowDepth;
    };
    const rows = [];
    const skipped = [];
    for (const { road, beside, nx, nz } of sites) {
      const [x, z] = road[0]!;
      const points = [...road, ...beside.flat()];
      // A controlled camera would otherwise replace this pose on the next step.
      dev.moveCamera(x + nx * 10, 21, z + nz * 10, [x, 14.6, z], true);
      await surface(0);
      const reason = (sample: Samples[number], wanted: string) => {
        if (sample.ground?.kind !== wanted) return "ground: " + (sample.ground?.kind ?? "missing");
        if (!sample.drawn) return "no GPU coverage";
        if (wanted === "road" && sample.ground.y - sample.drawn.terrainBase > 0.55) return "elevated road";
        return sample.exclusion;
      };
      // Wait for the same road and open ground on consecutive frames. Keep the
      // selection fixed across depths, independent of the measured snow response.
      let dry: Samples = [];
      let stable = 0, previous = "";
      const count = beside[0]!.length;
      for (let attempt = 0; attempt < 60; attempt++) {
        await dev.step(16);
        dry = await dev.snowSurfaces({ points, fromY: 35 });
        const ids = dry.map(s => s.ground?.id).join(",");
        const ready = dry.slice(0, 2).every(s => !reason(s, "road"))
          && beside.every((_, i) => dry.slice(2 + i * count, 2 + (i + 1) * count).some(s => !reason(s, "terrain")));
        stable = ready && previous === ids ? stable + 1 : 0;
        previous = ids;
        if (stable >= 3) break;
      }
      const selected = [...road];
      for (const [i, offsets] of beside.entries()) {
        for (const [j, candidate] of offsets.entries()) {
          const sample = dry[2 + i * count + j]!;
          const skip = reason(sample, "terrain");
          if (skip) skipped.push({ ...sample, skip });
          else {
            selected.push(candidate);
            break;
          }
        }
      }
      for (const depth of [0, 0.1, 0.3]) {
        const actual = await surface(depth);
        const samples = await dev.snowSurfaces({ points: selected, fromY: 35 });
        for (const [i, sample] of samples.entries()) {
          const wanted = i < 2 ? "road" : "terrain";
          rows.push({ depth, actual, wanted, skip: reason(sample, wanted), ...sample });
        }
      }
    }
    return { rows, skipped };
  }, places);

  const date = new Date().toISOString();
  const runs = join(RENDER_REFS, "runs"), candidates = join(RENDER_REFS, "candidates");
  mkdirSync(runs, { recursive: true });
  mkdirSync(candidates, { recursive: true });
  const accepted = rows.filter(row => !row.skip);
  console.table(accepted.map(({ depth, point, ground, physics, drawn, buried, gap }) => ({
    depth, point: point.join(","), ground: ground!.kind, y: ground!.y, ...physics, ...drawn, buried, gap,
  })));
  const edge = accepted.find(row => row.depth === 0.3 && row.wanted === "road");
  if (edge) {
    const place = places.find(p => p.road.some(([x, z]) => Math.floor(x) === Math.floor(edge.point[0]) && Math.floor(z) === Math.floor(edge.point[1])))!;
    await page.evaluate(async ({ x, z, y, nx, nz }) => {
      const dev = (window as unknown as { __forgeDev: Dev }).__forgeDev;
      dev.moveCamera(x + nx * 9 + nz * 6, y + 1.35, z + nz * 9 - nx * 6, [x + nx * 6, y + 0.3, z + nz * 6], true);
      for (let i = 0; i < 8; i++) await dev.step(0);
    }, { x: edge.point[0], z: edge.point[1], y: edge.ground!.y, nx: place.nx, nz: place.nz });
    await canvas.screenshot({ path: join(candidates, "kar01-road-snow.png") });
  }
  const file = join(runs, date.replace(/[:.]/g, "-") + "-snow-surface.json");
  writeFileSync(file, JSON.stringify({ schema: 1, date, commit: git(["rev-parse", "HEAD"]), world: driveWorldHash(),
    level: DRIVE_LEVEL, backend: await canvas.getAttribute("data-forge-backend"), rows, skipped, errors }, null, 2));
  console.log(file);
  expect(errors).toEqual([]);
  for (const depth of [0, 0.1, 0.3]) {
    const group = accepted.filter(row => row.depth === depth);
    for (const kind of ["road", "terrain"]) expect(group.filter(row => row.wanted === kind)).toHaveLength(6);
    for (const row of group) {
      expect(row.actual).toBeCloseTo(depth, 5);
      expect(Math.abs(row.gap), JSON.stringify(row)).toBeLessThan(0.02);
      if (depth && row.wanted === "road") expect(row.physics.snowDepth, JSON.stringify(row)).toBeGreaterThan(0);
      if (!depth) expect(Math.max(Math.abs(row.drawn!.terrainRise), row.buried, row.physics.snowDepth, row.physics.snowShare)).toBeLessThan(0.02);
    }
  }
});

test("KAR-03: snow piles up in patches before it covers the ground", async ({ page }) => {
  test.setTimeout(90_000);
  const errors: string[] = [];
  page.on("pageerror", error => errors.push(error.message));
  page.on("console", message => {
    if (message.type() === "error" && !isOptionalHlodMiss(message)) errors.push(message.text());
  });
  // L01 uses accelerated editor rates. Restore the simulation defaults in this response only.
  const rates = { snowAccumulationRate: 0.01, snowDepthRate: 0.001, snowMeltRate: 0.005, snowDepthMeltRate: 0.0005 };
  await page.route(url => url.pathname === "/__forge/read" && url.searchParams.get("path")?.replaceAll("\\", "/").endsWith("/L01/level.json") === true,
    async route => {
      const response = await route.fetch();
      const level = await response.json() as { actors: { components: { environment?: { surface: object } } }[] };
      const environment = level.actors.find(actor => actor.components.environment)?.components.environment;
      if (!environment) throw new Error("Missing L01 environment");
      Object.assign(environment.surface, rates);
      await route.fulfill({ response, json: level });
    });
  await page.goto("/?level=" + encodeURIComponent(DRIVE_LEVEL));
  const canvas = page.locator("canvas[data-forge-ready='1']");
  await expect(canvas).toBeVisible({ timeout: 80_000 });
  await expect(canvas).toHaveAttribute("data-forge-backend", "webgpu");
  const { road, nx, nz } = locations()[0]!;
  const [x, z] = road[0]!;
  const points = Array.from({ length: 24 * 24 }, (_, i): Point =>
    [Math.floor(x + nx * 5) + i % 24 - 12 + 0.5, Math.floor(z + nz * 5) + Math.floor(i / 24) - 12 + 0.5]);
  await page.evaluate(async ({ x, z, nx, nz, points }) => {
    const dev = (window as unknown as { __forgeDev: Dev }).__forgeDev;
    dev.pause();
    dev.setSeason("summer");
    dev.setWeather("clear", 1);
    dev.setWeatherDrivesSurface(true);
    dev.setSurfaceSettings({ snowSpread: 1 });
    dev.setSurface({ snowCoverage: 0, snowDepth: 0, wetness: 0, puddleFill: 0 });
    dev.moveCamera(x + nx * 10 + nz * 7, 22, z + nz * 10 - nx * 7, [x + nx * 5, 14.6, z + nz * 5], true);
    let previous = "", stable = 0;
    for (let i = 0; i < 60; i++) {
      await dev.step(16);
      const probes = await dev.snowSurfaces({ points, fromY: 35 });
      const ids = probes.map(p => p.ground?.id).join(",");
      stable = ids === previous && probes.some(p => p.ground?.kind === "road" && p.drawn)
        && probes.some(p => p.ground?.kind === "terrain" && p.drawn) ? stable + 1 : 0;
      if (stable >= 3) return;
      previous = ids;
    }
    throw new Error("Road and terrain did not settle");
  }, { x, z, nx, nz, points });

  const date = new Date().toISOString();
  const runs = join(RENDER_REFS, "runs"), candidates = join(RENDER_REFS, "candidates");
  mkdirSync(runs, { recursive: true });
  mkdirSync(candidates, { recursive: true });
  let previousPhase = "", previousSeconds = 0;
  const measure = async (phase: "snow" | "melt" | "spread-half", seconds: number, shot?: string) => {
    const elapsed = phase === previousPhase ? seconds - previousSeconds : seconds;
    previousPhase = phase;
    previousSeconds = seconds;
    const result = await page.evaluate(async ({ phase, seconds, points, shot }) => {
      const dev = (window as unknown as { __forgeDev: Dev }).__forgeDev;
      if (phase === "spread-half") dev.setSurfaceSettings({ snowSpread: 0.5 });
      dev.setWeather(phase === "melt" ? "clear" : "snow", 1);
      if (seconds) dev.advanceEnvironment(seconds);
      for (let i = 0; i < (shot ? 8 : 1); i++) await dev.step(0);
      return { state: dev.environmentState(), samples: await dev.snowSurfaces({ points, fromY: 35 }) };
    }, { phase, seconds: elapsed, points, shot });
    if (shot) await canvas.screenshot({ path: join(candidates, "kar03-" + shot + ".png") });
    return { phase, seconds, ...result };
  };
  // Seconds since each phase began. Clear weather reaches 10 cm at 300 s and bare ground at 500 s.
  const dry = await measure("snow", 0);
  const early = await measure("snow", 30, "early");
  const start = await measure("snow", 60, "start");
  const closed = await measure("snow", 100);
  const full = await measure("snow", 250);
  const thinning = await measure("melt", 300);
  const retreat = await measure("melt", 400, "melt");
  const late = await measure("melt", 440);
  const gone = await measure("melt", 505);
  const half = await measure("spread-half", 400, "spread-half");
  const moments = [dry, early, start, closed, full, thinning, retreat, late, gone, half];

  // Keep a fixed cohort. Only a positive bank already present at full cover
  // within one lattice diagonal of the opposite surface qualifies as a kerb.
  // Road chunks without a sampler under full snow are the walls beside the road, static geometry.
  const accepted = dry.samples.flatMap(({ ground, drawn, exclusion }, i) => {
    if (!ground || !drawn || exclusion || (ground.kind !== "road" && ground.kind !== "terrain")) return [];
    if (ground.kind === "road" && (!full.samples[i]!.physics.hasSampler || ground.y - drawn.terrainBase > 0.55)) return [];
    return [i];
  });
  const edges = new Set(accepted.filter(i => {
    const { ground, point, gap } = full.samples[i]!;
    return gap > 0.02 && accepted.some(j => {
      const other = full.samples[j]!;
      return ground?.kind !== other.ground?.kind && Math.hypot(point[0] - other.point[0], point[1] - other.point[1]) <= Math.SQRT2;
    });
  }));
  const stats = (moment: typeof dry, kind: "terrain" | "road") => {
    const ids = accepted.filter(i => dry.samples[i]!.ground!.kind === kind);
    const all = patchStats(ids.map(i => moment.samples[i]!));
    const interior = patchStats(ids.filter(i => !edges.has(i)).map(i => moment.samples[i]!));
    return { ...all, kept: interior.count, keptP99Gap: interior.p99Gap, keptMaxGap: interior.maxGap };
  };
  const results = moments.map(moment => ({ ...moment, road: stats(moment, "road"), terrain: stats(moment, "terrain") }));
  const file = join(runs, date.replace(/[:.]/g, "-") + "-snow-patches.json");
  writeFileSync(file, JSON.stringify({ schema: 1, date, commit: git(["rev-parse", "HEAD"]), world: driveWorldHash(),
    level: DRIVE_LEVEL, backend: await canvas.getAttribute("data-forge-backend"), rates, accepted, edges: [...edges], results, errors }));
  console.log(file);
  console.table(results.flatMap(({ phase, seconds, state, road, terrain }) =>
    [{ phase, seconds, ...state.surface, kind: "road", ...road }, { phase, seconds, ...state.surface, kind: "terrain", ...terrain }]));
  expect(errors).toEqual([]);
  for (const moment of moments) {
    expect(accepted.every(i => {
      const s = moment.samples[i]!;
      return s.drawn && !s.exclusion && s.ground?.id === dry.samples[i]!.ground!.id;
    }), moment.phase + " stable ground").toBe(true);
  }
  for (const kind of ["terrain", "road"] as const) {
    const read = (moment: typeof dry) => stats(moment, kind);
    expect(read(full).kept, kind).toBeGreaterThan(0);
    expect(read(dry).max).toBe(0);
    // 30 s of snow is 3 cm nominal at 30 % cover: the first patches stand over 1 cm beside bare ground.
    expect(read(early).max, kind).toBeGreaterThan(0.01);
    expect(read(early).bareShare, kind).toBeGreaterThan(0.2);
    expect(read(start).max, kind).toBeGreaterThan(0.05);
    expect(read(start).bareShare, kind).toBeLessThan(read(early).bareShare!);
    expect(read(full).bareShare).toBe(0);
    expect(read(retreat).bareShare).toBeGreaterThan(read(thinning).bareShare!);
    expect(read(late).bareShare).toBeGreaterThan(read(retreat).bareShare!);
    expect(read(late).max).toBeGreaterThan(0.01);
    expect(read(gone).max).toBe(0);
    expect(read(half).max).toBeGreaterThan(0.2);
    expect(read(half).bareShare).toBeGreaterThan(0.1);
  }
  expect(start.state.surface.snowDepth).toBeCloseTo(0.06, 5);
  expect(start.state.surface.snowCoverage).toBeCloseTo(0.6, 5);
  expect(closed.state.surface.snowCoverage).toBeCloseTo(1, 5);
  expect(full.state.surface.snowDepth).toBeCloseTo(0.25, 5);
  expect(full.state.surface.snowCoverage).toBe(1);
  expect(thinning.state.surface.snowCoverage).toBeCloseTo(1, 5);
  expect(thinning.state.surface.snowDepth).toBeCloseTo(0.1, 5);
  expect(gone.state.surface.snowCoverage).toBe(0);
  expect(gone.state.surface.snowDepth).toBe(0);
  expect(half.state.surface.snowDepth).toBeCloseTo(0.4, 5);
  for (const moment of [early, start, retreat, late, half]) {
    for (const kind of ["terrain", "road"] as const) {
      expect.soft(stats(moment, kind).keptP99Gap, kind + " " + moment.phase + " " + moment.state.surface.snowDepth).toBeLessThanOrEqual(0.02);
    }
  }
});
