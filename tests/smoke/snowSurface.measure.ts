import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { expect, test } from "@playwright/test";
import type { measureSnowSurfaces } from "../../src/render/viewer/debug/snowSurfaceMatch.ts";
import { fakePointerLock } from "./drivePage.ts";
import { DRIVE_LEVEL, driveRoad, driveWorldHash } from "./driveScene.ts";
import { RENDER_REFS, SMOKE_VIEWPORT } from "./renderPaths.ts";
import { git, isOptionalHlodMiss } from "./smokePage.ts";

type Point = [number, number];
type Samples = Awaited<ReturnType<typeof measureSnowSurfaces>>;
interface Dev {
  pause(): void;
  moveCamera(x: number, y: number, z: number, look: number[], hold: boolean): void;
  step(ms: number): Promise<unknown>;
  setWeather(preset: "clear"): void;
  setWeatherDrivesSurface(on: boolean): void;
  setSurface(surface: Record<string, number>): void;
  setSurfaceSettings(settings: Record<string, number>): void;
  environmentState(): { surface: { snowDepth: number } };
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

test.use({ viewport: SMOKE_VIEWPORT });

test("KAR-01b: snow at wheel contacts and on the GPU terrain", async ({ context }) => {
  await context.addInitScript(fakePointerLock);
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
        return wanted === "terrain" ? sample.exclusion : null;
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
      if (row.wanted === "terrain") expect(Math.abs(row.gap), JSON.stringify(row)).toBeLessThan(0.02);
      if (!depth) expect(Math.max(Math.abs(row.drawn!.terrainRise), row.buried, row.physics.snowDepth, row.physics.snowShare)).toBeLessThan(0.02);
    }
  }
});
