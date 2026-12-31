import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { expect, test, type Page } from "@playwright/test";
import { terrainSnowDriftDepth } from "../../src/engine/environment/snowSurface.ts";
import { SNOW_TRAFFIC } from "../../src/engine/environment/snowTraffic.ts";
import { SNOW_PLOUGH } from "../../src/engine/environment/snowPlough.ts";
import type { measureSnowSurfaces, SnowSurfaceOptions } from "../../src/render/viewer/debug/snowSurfaceMatch.ts";
import { fakePointerLock } from "./drivePage.ts";
import { installGpuApiLog } from "./gpuApiLog.ts";
import { DRIVE_LEVEL, DRIVE_PROJECT, DRIVE_VEHICLE, driveRoad, driveWorldHash } from "./driveScene.ts";
import { installSnowDrive } from "./snowSurfacePage.ts";
import { RENDER_REFS, SMOKE_VIEWPORT } from "./renderPaths.ts";
import { git, isOptionalHlodMiss } from "./smokePage.ts";

type Point = [number, number];
type Samples = Awaited<ReturnType<typeof measureSnowSurfaces>>;
interface Dev {
  pause(): void;
  moveCamera(x: number, y: number, z: number, look: number[], hold: boolean): void;
  step(ms: number): Promise<unknown>;
  setSeason(season: "summer" | "winter"): void;
  setWeather(preset: "clear" | "snow", intensity?: number): void;
  advanceEnvironment(seconds: number): void;
  setWeatherDrivesSurface(on: boolean): void;
  setSurface(surface: Record<string, number>): void;
  setSurfaceSettings(settings: Record<string, number>): void;
  environmentState(): { surface: Record<"snowDepth" | "snowCoverage" | "freshSnow" | "snowThaw" | "snowAge", number> };
  snowSurfaces(options: SnowSurfaceOptions): Promise<Samples>;
  snowTracksReady(): Promise<boolean>;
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
    expect(read(full).bareShare).toBe(0);
    expect(read(gone).max).toBe(0);
  }
  // 30 s of snow is 3 cm nominal at 30 % cover: open ground's first patches stand over 1 cm beside bare ground.
  const ground = (moment: typeof dry) => stats(moment, "terrain");
  expect(ground(early).max).toBeGreaterThan(0.01);
  expect(ground(early).bareShare).toBeGreaterThan(0.2);
  expect(ground(start).max).toBeGreaterThan(0.05);
  expect(ground(start).bareShare).toBeLessThan(ground(early).bareShare!);
  expect(ground(retreat).bareShare).toBeGreaterThan(ground(thinning).bareShare!);
  expect(ground(late).bareShare).toBeGreaterThan(ground(retreat).bareShare!);
  expect(ground(late).max).toBeGreaterThan(0.01);
  expect(ground(half).max).toBeGreaterThan(0.2);
  expect(ground(half).bareShare).toBeGreaterThan(0.1);
  // A road whitens first, thinner than the terrain can show, then thickens everywhere at once: no patch lies across it.
  const paved = (moment: typeof dry) => stats(moment, "road");
  expect(paved(early).max).toBeLessThan(0.012);
  expect(paved(start).bareShare).toBe(0);
  expect(paved(start).max).toBeLessThan(0.05);
  expect(paved(half).bareShare).toBe(0);
  expect(paved(late).max).toBeLessThan(0.012);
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

test("IZ-02: road wheel lines, churned junction and untouched snow in Play", async ({ page }) => {
  test.setTimeout(180_000);
  const errors: string[] = [];
  page.on("pageerror", error => errors.push(error.message));
  page.on("console", message => {
    if (message.type() === "error" && !isOptionalHlodMiss(message)) errors.push(message.text());
  });
  await page.goto("/?level=" + encodeURIComponent(DRIVE_LEVEL));
  const canvas = page.locator("canvas[data-forge-ready='1']");
  await expect(canvas).toBeVisible({ timeout: 120_000 });
  await expect(canvas).toHaveAttribute("data-forge-backend", "webgpu");
  const candidates = join(RENDER_REFS, "candidates");
  mkdirSync(candidates, { recursive: true });
  const shot = (name: string) => canvas.screenshot({ path: join(candidates, "iz02-" + name + ".png") });

  const { data } = JSON.parse(readFileSync(join(DRIVE_PROJECT, DRIVE_LEVEL, "terrain", "terrain.terrain.json"), "utf8")) as {
    data: { splines: { name: string; points: { position: [number, number, number] }[] }[] };
  };
  const roadPoints = (name: string) => data.splines.find(s => s.name === name)!.points.map(p => p.position);
  // Follow the side road into its mouth. A search along the main route
  // also finds paved transitions between different widths of road.
  const side = roadPoints("net-e16");
  const [sx, , sz] = side[0]!, [tx, , tz] = side[1]!;
  const length = Math.hypot(tx - sx, tz - sz), dx = (tx - sx) / length, dz = (tz - sz) / length;
  const search = [1, .5, 0, 1.5, 2].map(d => ({ x: sx + d * dx, z: sz + d * dz, nx: -dz, nz: dx }));
  const junction = await page.evaluate(async search => {
    const dev = (window as unknown as { __forgeDev: Dev }).__forgeDev;
    dev.pause();
    dev.setWeather("clear", 0);
    // The weather link enables wheel contacts. Frozen time keeps the manually set snow constant.
    dev.setWeatherDrivesSurface(true);
    dev.setSurfaceSettings({ snowSpread: 1, snowTraffic: 1 });
    dev.setSurface({ snowCoverage: 1, snowDepth: .3, wetness: 0, puddleFill: 0 });
    const points = search.map(({ x, z }): Point => [x, z]);
    for (let i = 0; i < 30; i++) {
      await dev.step(0);
      const frames = await dev.snowSurfaces({ points, mode: "locate" });
      const index = frames.findIndex(({ frame }) => frame && !frame.framed && frame.churn > .95 && frame.traffic > 0);
      if (index >= 0) return { ...search[index]!, y: frames[index]!.frame!.top };
    }
    throw new Error("No paved junction at net-e16");
  }, search);
  const camera = (eye: number[], target: number[]) => page.evaluate(async ({ eye, target }) => {
    const dev = (window as unknown as { __forgeDev: Dev }).__forgeDev;
    dev.setSurfaceSettings({ snowTraffic: 1 });
    dev.setSurface({ snowCoverage: 1, snowDepth: .3, wetness: 0, puddleFill: 0 });
    dev.moveCamera(eye[0]!, eye[1]!, eye[2]!, target, true);
    await dev.step(0);
    for (let i = 0; i < 600 && !await dev.snowTracksReady(); i++) await dev.step(0);
    for (let i = 0; i < 6; i++) await dev.step(0);
    if (!await dev.snowTracksReady()) throw new Error("Snow tracks did not finish baking");
  }, { eye, target });
  const places = locations().map(({ road, nx, nz }) => ({ x: road[0]![0], z: road[0]![1], y: 14.6, nx, nz }));
  for (const [index, site] of [...places, junction].entries()) {
    const isMouth = index === places.length;
    const { x, z, nx, nz } = site;
    const points = Array.from({ length: 31 }, (_, i): Point => [x + nx * (i - 15) / 4, z + nz * (i - 15) / 4]);
    const read = (snowTraffic: number) => page.evaluate(async ({ site, points, snowTraffic }) => {
      const dev = (window as unknown as { __forgeDev: Dev }).__forgeDev;
      const { x, y, z, nx, nz } = site;
      dev.moveCamera(x - nz * 6 + nx * 2, y + 6, z + nx * 6 + nz * 2, [x, y, z], true);
      dev.setSurfaceSettings({ snowTraffic });
      dev.setSurface({ snowCoverage: 1, snowDepth: .3, wetness: 0, puddleFill: 0 });
      await dev.step(0);
      for (let i = 0; snowTraffic && i < 600 && !await dev.snowTracksReady(); i++) await dev.step(0);
      for (let i = 0; i < 5; i++) await dev.step(0);
      return dev.snowSurfaces({ points, fromY: y + 30, mode: "fine" });
    }, { site, points, snowTraffic });
    const on = await read(1);
    if (isMouth) {
      const { y } = junction;
      await camera([x + 16 * dx + 8 * nx, y + 20, z + 16 * dz + 8 * nz], [x - 3 * dx, y, z - 3 * dz]);
      await shot("junction");
      const [a, , b] = side[2]!;
      const top = await page.evaluate(async ([a, b]: Point) => {
        const dev = (window as unknown as { __forgeDev: Dev }).__forgeDev;
        return (await dev.snowSurfaces({ points: [[a, b]], mode: "locate" }))[0]!.frame!.top;
      }, [a, b] as Point);
      await camera([a, top + 2, b], [x, y + .6, z]);
      await shot("junction-low");
      // Along the main road, no wheel line may break where the side road joins.
      const through = await page.evaluate(async ({ x, y, z, dx, dz, nx, nz }) => {
        const dev = (window as unknown as { __forgeDev: Dev }).__forgeDev;
        const points: Point[] = [];
        for (let out = -9; out <= -1; out += .125) for (let along = -10; along <= 10; along += 1) {
          points.push([x + dx * out + nx * along, z + dz * out + nz * along]);
        }
        return dev.snowSurfaces({ points, fromY: y + 30, mode: "fine" });
      }, { x, y, z, dx, dz, nx, nz });
      const deepest = new Map<string, number>();
      for (const s of through) {
        const frame = s.frame;
        if (!frame?.framed || !frame.lines || s.ground?.kind !== "road" || s.exclusion) continue;
        frame.lines.forEach(line => {
          if (Math.abs(frame.across - line) > .3) return;
          const id = line.toFixed(2) + " @ " + Math.round(frame.along);
          deepest.set(id, Math.min(deepest.get(id) ?? Infinity, s.physics.snowDepth));
        });
      }
      const broken = [...deepest].filter(([, depth]) => depth > .1);
      console.log("IZ-02 through lines", { stations: deepest.size, shallowest: Math.max(...deepest.values()), broken });
      expect(deepest.size).toBeGreaterThan(40);
      expect(broken).toEqual([]);
    }
    if (index === 0) {
      await shot("road");
      await page.evaluate(async ({ x, z, nx, nz, y }) => {
        const dev = (window as unknown as { __forgeDev: Dev }).__forgeDev;
        dev.moveCamera(x, y + 1.7, z, [x + nz * 14, y + .6, z - nx * 14], true);
        for (let i = 0; i < 4; i++) await dev.step(0);
      }, { ...site, y: on[15]!.ground!.y });
      await shot("low");
    }
    const off = await read(0);
    if (index === 0) await shot("road-off");
    const road = (s: Samples[number]) => s.ground?.kind === "road" && s.physics.hasSampler && s.frame && !s.frame.strip && !s.exclusion;
    const lines: number[] = [], between: number[] = [], gaps: number[] = [];
    for (let i = 1; i < points.length - 1; i += 2) {
      const s = on[i]!, bare = off[i]!;
      if (!road(s)) continue;
      expect(road(bare)).toBeTruthy();
      const untouched = terrainSnowDriftDepth(.3, ...s.point);
      expect(bare.physics.snowDepth).toBeCloseTo(untouched, 4);
      const depth = s.physics.snowDepth, frame = s.frame!;
      if (!isMouth && frame.framed && frame.lines) {
        const [a, b] = frame.lines;
        if (Math.min(Math.abs(frame.across - a), Math.abs(frame.across - b)) <= .26) lines.push(depth);
        if (Math.abs(frame.across - (a + b) / 2) <= .26) between.push(depth);
      }
      if (isMouth && frame.framed) continue;
      const neighbours = [on[i - 1]!, s, on[i + 1]!];
      const depths = neighbours.map(p => p.physics.snowDepth);
      if (!neighbours.every(road) || Math.max(...depths) - Math.min(...depths) >= .03) continue;
      if (isMouth) expect(depth).toBeLessThan(untouched);
      for (const sample of [s, bare]) {
        expect(sample.drawn).not.toBeNull();
        gaps.push(Math.abs(sample.gap));
        expect(Math.abs(sample.gap), JSON.stringify(sample)).toBeLessThanOrEqual(.02);
      }
    }
    console.log("IZ-02", { site, lines, between, compared: gaps.length / 2, maxGap: Math.max(...gaps) });
    expect(gaps.length).toBeGreaterThan(0);
    if (!isMouth) {
      expect(lines.length).toBeGreaterThan(0);
      expect(between.length).toBeGreaterThan(0);
      expect(Math.min(...lines)).toBeLessThan(Math.max(...between));
    }
  }
  const street = roadPoints("wb-street-settlement-1-2");
  const [x, y, z] = street[2]!;
  await camera([x, y + 5, z], street[7]!);
  await shot("street");
  expect(errors).toEqual([]);
});

/** Play on L01 in frozen, clear weather. Terrain collides around the player only; `snowFocus` lets a test choose that place. */
async function openSnowPlay(page: Page) {
  const errors: string[] = [];
  page.on("pageerror", error => errors.push(error.message));
  page.on("console", message => {
    if (message.type() === "error" && !isOptionalHlodMiss(message)) errors.push(message.text());
  });
  await page.route("**/src/main.ts*", async route => {
    const response = await route.fetch();
    const source = await response.text();
    const marker = "window.__forgeDev =";
    if (!source.includes(marker)) throw new Error("Cannot locate the Forge dev hook");
    await route.fulfill({ response, body: `import { TerrainPhysicsFocusKey } from "/src/engine/terrain/terrainResidency.ts";\n` +
      source.replace(marker, `window.snowFocus = booted.world.services.require(TerrainPhysicsFocusKey);\n${marker}`) });
  });
  await page.goto("/?level=" + encodeURIComponent(DRIVE_LEVEL));
  const canvas = page.locator("canvas[data-forge-ready='1']");
  await expect(canvas).toBeVisible({ timeout: 120_000 });
  await expect(canvas).toHaveAttribute("data-forge-backend", "webgpu");
  const candidates = join(RENDER_REFS, "candidates");
  mkdirSync(candidates, { recursive: true });
  await page.evaluate(() => {
    const dev = (window as unknown as { __forgeDev: Dev }).__forgeDev;
    dev.pause();
    dev.setWeather("clear", 0);
    dev.setWeatherDrivesSurface(true);
    dev.setSurfaceSettings({ snowSpread: 1 });
  });
  return { canvas, candidates, errors };
}

test("IZ-03: people tread the snow down on sidewalks, footpaths and trails", async ({ page }) => {
  test.setTimeout(180_000);
  const { canvas, candidates, errors } = await openSnowPlay(page);
  // Eye at one end of the walk, looking along it; the cuts start beside the road's wheel lines, past its bank.
  const sites = {
    sidewalk: { eye: [-541, 20.1, -81.3], target: [-527, 18.2, -77.5], from: 1.5 },
    footpath: { eye: [-535.7, 27.6, -287.6], target: [-528.3, 26.4, -280.6], from: -2 },
    trail: { eye: [53.2, 17.1, 336.3], target: [46.4, 15.2, 341.1], from: -2 },
  };
  for (const [name, { eye, target, from }] of Object.entries(sites)) {
    const dx = target[0]! - eye[0]!, dz = target[2]! - eye[2]!, l = Math.hypot(dx, dz);
    // Four cuts across the walk, 25 cm apart.
    const points = [2, 3.5, 5, 6.5].flatMap(at => Array.from({ length: 17 }, (_, i): Point => {
      const side = from + i / 4;
      return [eye[0]! + dx / l * at - dz / l * side, eye[2]! + dz / l * at + dx / l * side];
    }));
    const read = (snowTraffic: number) => page.evaluate(async ({ eye, target, points, snowTraffic }) => {
      const { __forgeDev: dev, snowFocus } = window as unknown as {
        __forgeDev: Dev; snowFocus: { sources(): { position: Point }[] };
      };
      snowFocus.sources = () => [{ position: [eye[0]!, eye[2]!] }];
      dev.moveCamera(eye[0]!, eye[1]!, eye[2]!, target, true);
      dev.setSurfaceSettings({ snowTraffic });
      dev.setSurface({ snowCoverage: 1, snowDepth: .3, wetness: 0, puddleFill: 0 });
      await dev.step(0);
      for (let i = 0; snowTraffic && i < 600 && !await dev.snowTracksReady(); i++) await dev.step(0);
      for (let i = 0; i < 6; i++) await dev.step(0);
      const solid = async () => (await dev.snowSurfaces({ points: points.slice(0, 1), fromY: eye[1]! + 20, mode: "fine" }))[0]!.physics.hasSampler;
      for (let i = 0; i < 200 && !await solid(); i++) await dev.step(0);
      return dev.snowSurfaces({ points, fromY: eye[1]! + 20, mode: "fine" });
    }, { eye, target, points, snowTraffic });
    const on = await read(1);
    await canvas.screenshot({ path: join(candidates, "iz03-" + name + ".png") });
    const off = await read(0);
    const pressed: number[] = [], gaps: number[] = [];
    for (let i = 0; i < points.length; i++) {
      const s = on[i]!, bare = off[i]!;
      if (!s.physics.hasSampler || s.exclusion || s.drawn === null || bare.drawn === null) continue;
      pressed.push(bare.physics.snowDepth - s.physics.snowDepth);
      // The steep wall of the trodden band falls between two vertices of the drawn grid.
      const near = [on[i - 1], on[i + 1]].filter(p => p !== undefined).map(p => p.physics.snowDepth);
      if (near.some(depth => Math.abs(depth - s.physics.snowDepth) > .03)) continue;
      gaps.push(Math.abs(s.gap) - Math.abs(bare.gap));
    }
    console.log("IZ-03", name, { samples: pressed.length, deepest: Math.max(...pressed), compared: gaps.length, worstGap: Math.max(...gaps) });
    expect(gaps.length).toBeGreaterThan(10);
    expect(Math.max(...pressed)).toBeGreaterThan(name === "trail" ? .04 : .12);
    expect(Math.min(...pressed)).toBeGreaterThan(-.001);
    expect(Math.max(...gaps)).toBeLessThanOrEqual(.02);
  }
  expect(errors).toEqual([]);
});

test("IZ-04: road and sidewalk tracks survive fresh snow and thin during melt", async ({ page }) => {
  test.setTimeout(240_000);
  await page.addInitScript(installGpuApiLog);
  const { canvas, candidates, errors } = await openSnowPlay(page);
  const { road, nx, nz } = locations()[0]!, [x, z] = road[0]!;
  const cut = (cx: number, cz: number, dx: number, dz: number, from: number): Point[] =>
    Array.from({ length: 33 }, (_, i): Point => [cx + dx * (from + i / 4), cz + dz * (from + i / 4)]);
  const sites = {
    road: { eye: [x - nz * 6 + nx * 2, 20.6, z + nx * 6 + nz * 2], target: [x, 14.6, z], points: cut(x, z, nx, nz, -4) },
    sidewalk: { eye: [-541, 20.1, -81.3], target: [-527, 18.2, -77.5], points: cut(-537.6, -80.4, -.262, .965, -2) },
  };
  const states = {
    tracks: { freshSnow: 0, snowThaw: 0, snowAge: 0 }, fresh: { freshSnow: 1, snowThaw: 0, snowAge: 0 },
    aged: { freshSnow: 0, snowThaw: 0, snowAge: 1 }, thawed: { freshSnow: 0, snowThaw: 1, snowAge: 1 },
  };
  const compiled = () => page.evaluate(() => (window as unknown as { __pipelines: { name: string }[] }).__pipelines
    .filter(({ name }) => /Pipeline|ShaderModule/.test(name)).length);
  for (const [name, { eye, target, points }] of Object.entries(sites)) {
    const read = (surface: Record<string, number>, snowTraffic = 1) => page.evaluate(async ({ eye, target, points, surface, snowTraffic }) => {
      const { __forgeDev: dev, snowFocus } = window as unknown as {
        __forgeDev: Dev; snowFocus: { sources(): { position: Point }[] };
      };
      snowFocus.sources = () => [{ position: [target[0]!, target[2]!] }];
      dev.moveCamera(eye[0]!, eye[1]!, eye[2]!, target, true);
      dev.setSurfaceSettings({ snowTraffic });
      dev.setSurface({ snowCoverage: 1, snowDepth: .3, wetness: 0, puddleFill: 0, ...surface });
      await dev.step(0);
      for (let i = 0; snowTraffic && i < 600 && !await dev.snowTracksReady(); i++) await dev.step(0);
      for (let i = 0; i < 6; i++) await dev.step(0);
      const solid = async () => (await dev.snowSurfaces({ points: points.slice(0, 1), fromY: eye[1]! + 20, mode: "fine" }))[0]!.physics.hasSampler;
      for (let i = 0; i < 200 && !await solid(); i++) await dev.step(0);
      return dev.snowSurfaces({ points, fromY: eye[1]! + 20, mode: "fine" });
    }, { eye, target, points, surface, snowTraffic });
    const bare = await read(states.tracks, 0), tracks = await read(states.tracks);
    const before = await compiled();
    const fresh = await read(states.fresh), aged = await read(states.aged), thawed = await read(states.thawed);
    expect(await compiled(), name + ": the weather compiles nothing").toBe(before);
    const kept = points.map((_, i) => i).filter(i => bare[i]!.physics.hasSampler && !bare[i]!.exclusion && bare[i]!.drawn !== null);
    const depth = (samples: Samples) => kept.map(i => samples[i]!.physics.snowDepth);
    const untouched = depth(bare), worn = depth(tracks), open = depth(thawed);
    expect(kept.some((_, i) => untouched[i]! - worn[i]! > .1), name + ": a visible track").toBe(true);
    // Snowfall outruns the plough by a few centimetres. It never closes a track; the sidewalk stays as it was.
    const falling = depth(fresh);
    // This cut starts in the bank beside the street.
    if (name === "sidewalk") expect(falling.slice(16)).toEqual(worn.slice(16));
    falling.forEach((d, i) => { if (untouched[i]! - worn[i]! > .1) expect(d - worn[i]!).toBeLessThanOrEqual(SNOW_PLOUGH.keep[1] - SNOW_PLOUGH.keep[0] + .001); });
    expect(depth(aged)).toEqual(worn);
    kept.forEach((_, i) => {
      expect(open[i]!).toBeLessThanOrEqual(worn[i]! + 1e-6);
      if (Math.abs(untouched[i]! - worn[i]!) < 1e-6) expect(open[i]!).toBeCloseTo(untouched[i]!, 5);
    });
    expect(Math.min(...open), name + ": the melt reaches the residual layer").toBeCloseTo(SNOW_TRAFFIC.bareDepth, 4);
    const gaps: number[] = [];
    for (const samples of [fresh, thawed]) for (const i of kept) {
      const near = [samples[i - 1], samples[i], samples[i + 1]].flatMap(s => (s ? [s.physics.snowDepth] : []));
      if (Math.max(...near) - Math.min(...near) > .03) continue;
      gaps.push(Math.abs(samples[i]!.gap) - Math.abs(bare[i]!.gap));
    }
    console.log("IZ-04", name, { samples: kept.length, compared: gaps.length, worstGap: Math.max(...gaps),
      worn: Math.min(...worn), fresh: Math.min(...depth(fresh)), thawed: Math.min(...open) });
    expect(gaps.length).toBeGreaterThan(10);
    expect(Math.max(...gaps)).toBeLessThanOrEqual(.02);
  }

  // The same three numbers from the weather alone, on a village corner: avenue, sidewalk, side street.
  const weather = (preset: "clear" | "snow", seconds: number) => page.evaluate(async ({ preset, seconds }) => {
    const dev = (window as unknown as { __forgeDev: Dev }).__forgeDev;
    dev.setWeather(preset, 1);
    for (let t = 0; t < seconds; t += 1) dev.advanceEnvironment(1);
    for (let i = 0; i < 4; i++) await dev.step(0);
    if (!await dev.snowTracksReady()) throw new Error("The weather rebuilt the track maps");
    return dev.environmentState().surface;
  }, { preset, seconds });
  await page.evaluate(async () => {
    const dev = (window as unknown as { __forgeDev: Dev }).__forgeDev;
    dev.moveCamera(-561, 24, -92, [-552, 18, -84], true);
    dev.setSurface({ snowCoverage: 1, snowDepth: .3, wetness: 0, puddleFill: 0, freshSnow: 0, snowThaw: 0, snowAge: 0 });
    dev.setSeason("winter");
    await dev.step(0);
    for (let i = 0; i < 900 && !await dev.snowTracksReady(); i++) await dev.step(0);
  });
  const shot = (name: string) => canvas.screenshot({ path: join(candidates, "iz04-" + name + ".png") });
  const snowing = await weather("snow", 60);
  await shot("snowing");
  const after = await weather("clear", 80);
  await shot("after");
  const old = await weather("clear", 300);
  await shot("aged");
  console.log("IZ-04 weather", { snowing, after, old });
  expect(snowing).toMatchObject({ freshSnow: 1, snowAge: 0 });
  expect(after.freshSnow).toBe(0);
  expect(after.snowAge).toBeLessThan(old.snowAge);
  expect(errors).toEqual([]);
});

test("IZ-05: net-e17 has a ploughed lane, a bank and a trodden passage to door p13", async ({ page }) => {
  test.setTimeout(180_000);
  const { canvas, candidates, errors } = await openSnowPlay(page);
  // Metres out from p13 along its +Z, with a parallel cut 4 m up the street.
  // Probe fine readback pixel centres, including on the steep face of the bank.
  const centre = (v: number) => (Math.floor(v * 32) + .5) / 32;
  const cut = (at: number[], side = 0) => at.map((d): Point => [
    centre(-512.04 - .677 * d + .736 * side), centre(-38.83 + .736 * d + .677 * side),
  ]);
  const bank = Array.from({ length: 11 }, (_, i) => 10.25 + i / 8);
  const points = [...cut([3.5, 4, 4.5]), ...cut([12.5, 13.5, 14.5]), ...cut(bank), ...cut(bank, 4)];
  const samples = await page.evaluate(async points => {
    const { __forgeDev: dev, snowFocus } = window as unknown as {
      __forgeDev: Dev; snowFocus: { sources(): { position: Point }[] };
    };
    snowFocus.sources = () => [{ position: [-516, -34] }];
    dev.moveCamera(-510, 20, -25, [-517, 15, -35], true);
    dev.setSeason("winter");
    dev.setSurfaceSettings({ snowTraffic: 1, snowDirt: 1 });
    dev.setSurface({ snowCoverage: 1, snowDepth: .3, wetness: 0, puddleFill: 0, freshSnow: 0, snowThaw: 0, snowAge: .7 });
    for (let i = 0; i < 600; i++) {
      await dev.step(0);
      if (i < 6 || !await dev.snowTracksReady()) continue;
      const probe = await dev.snowSurfaces({ points: points.slice(0, 1), fromY: 40, mode: "fine" });
      if (probe[0]!.physics.hasSampler) break;
    }
    // Ready means queued: the relief pictures reach the screen with the next frame.
    for (let i = 0; i < 8; i++) await dev.step(0);
    return dev.snowSurfaces({ points, fromY: 40, mode: "fine" });
  }, points);
  await canvas.screenshot({ path: join(candidates, "iz05-doors.png") });
  await page.evaluate(async () => {
    const dev = (window as unknown as { __forgeDev: Dev }).__forgeDev;
    dev.moveCamera(-497, 20.5, -14, [-516, 14.6, -28], true);
    for (let i = 0; i < 8; i++) await dev.step(0);
  });
  await canvas.screenshot({ path: join(candidates, "iz05-street.png") });
  const depth = samples.map(s => s.physics.snowDepth);
  const crest = Math.max(...depth.slice(6 + bank.length));
  const gap = Math.max(...samples.map(s => Math.abs(s.gap)));
  console.log("IZ-05", { crest, gap, depth });
  expect(samples.every(s => s.physics.hasSampler && s.drawn && !s.exclusion)).toBe(true);
  expect(crest).toBeGreaterThanOrEqual(.4);
  expect(crest).toBeLessThanOrEqual(.8);
  expect(Math.max(...depth.slice(0, 3))).toBeLessThan(.2);
  expect(Math.max(...depth.slice(3, 6 + bank.length))).toBeLessThan(.12);
  expect(gap).toBeLessThanOrEqual(.02);
  expect(errors).toEqual([]);
});
