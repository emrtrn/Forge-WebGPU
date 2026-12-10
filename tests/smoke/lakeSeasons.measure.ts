// PLE-10: lake-plant seasons on the prepared lake ecosystem world, headed WebGPU.
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { expect, test, type Page } from "@playwright/test";
import { gpuMemory, installGpuMemory } from "./gpuMemory.ts";
import { LAKE_LEVELS } from "./lakeEcosystemScene.ts";
import { AWAY, evaluate, frames, HOME, POSES, settle, state, type Pose } from "./lakeMeasurePage.ts";
import { RENDER_REFS, SMOKE_QUALITY, SMOKE_VIEWPORT } from "./renderPaths.ts";
import { git, isOptionalHlodMiss, openSmokeLevel } from "./smokePage.ts";

const BANK = POSES.find(({ id }) => id === "lake-1-bank")!;
const STATES = [
  { id: "summer", season: "summer", snowCoverage: 0 },
  { id: "autumn", season: "autumn", snowCoverage: 0 },
  { id: "winter", season: "winter", snowCoverage: 0 },
  { id: "winter-snow", season: "winter", snowCoverage: 1 },
  { id: "spring", season: "spring", snowCoverage: 0 },
] as const;
const HOUR = 12;
const WARM = 60, SAMPLES = 180, SEASON_SECONDS = 2, CYCLES = 3;
/** Null for no values: a block may hold no capturing (or no plain) frame. */
const median = (values: number[]): number | null => {
  if (values.length === 0) return null;
  values.sort((a, b) => a - b);
  return (values[Math.floor((values.length - 1) / 2)]! + values[Math.floor(values.length / 2)]!) / 2;
};

async function ringCounts(page: Page) {
  const ring = await evaluate(page, (dev) => dev.gpuDriven.level(), null);
  if (!ring || ring.cells === undefined) throw new Error("No foliage ring");
  return { cells: ring.cells, instances: ring.instances };
}

async function cycleSnapshot(page: Page, pose: Pose) {
  await settle(page, pose);
  const { three } = await state(page);
  const { buffers, textures, liveBytes, bufferBytes, textureBytes } = await gpuMemory(page);
  const season = await evaluate(page, (dev) => dev.environmentState()?.season ?? null, null);
  return { ring: await ringCounts(page), three, buffers, textures, liveBytes, bufferBytes, textureBytes, season };
}

test.use({ viewport: SMOKE_VIEWPORT });

test("lake seasons: appearance, uniform-only transitions and stable streaming", async ({ page }) => {
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  page.on("console", (message) => {
    if ((message.type() === "error" && !isOptionalHlodMiss(message))
      || /Device lost|Foliage worker failed|not drawn|lake ecosystem .*not read/.test(message.text())) errors.push(message.text());
  });
  await installGpuMemory(page);
  await openSmokeLevel(page, LAKE_LEVELS.on, HOME);
  await expect(page.locator("canvas[data-forge-backend='webgpu']")).toBeVisible();
  expect(await evaluate(page, (dev) => dev.environmentState(), null), "the level has a World Environment").not.toBeNull();
  await evaluate(page, (dev, hour) => {
    dev.setWeather("clear");
    dev.setWeatherDrivesSurface(false);
    dev.setHour(hour);
  }, HOUR);

  const date = new Date().toISOString();
  const candidates = join(RENDER_REFS, "candidates");
  const runs = join(RENDER_REFS, "runs");
  mkdirSync(candidates, { recursive: true });
  mkdirSync(runs, { recursive: true });
  const file = join(runs, `${date.replace(/[:.]/g, "-")}-lake-seasons.json`);
  const poses: Record<string, unknown> = {};
  const transitions: Record<string, unknown> = {};
  const cycles: { away: Awaited<ReturnType<typeof cycleSnapshot>>; back: Awaited<ReturnType<typeof cycleSnapshot>> }[] = [];
  const record = {
    schema: 1, date, commit: git(["rev-parse", "HEAD"]), dirty: git(["status", "--porcelain"]) !== "",
    viewport: SMOKE_VIEWPORT, quality: SMOKE_QUALITY, hour: HOUR, warmFrames: WARM, samples: SAMPLES,
    seasonSeconds: SEASON_SECONDS, poses, transitions, cycles, errors,
  };
  const save = () => writeFileSync(file, `${JSON.stringify(record, null, 2)}\n`);

  for (const pose of [HOME, BANK]) {
    await settle(page, pose);
    const reference = await ringCounts(page);
    const states: Record<string, unknown> = {};
    poses[pose.id] = { pose, states };
    for (const target of STATES) {
      await evaluate(page, (dev, { season, snowCoverage }) => {
        dev.setSeason(season);
        dev.setSurface({ snowCoverage, wetness: 0 });
      }, target);
      const sampled = target.id === "summer" || target.id === "winter";
      const steps = await frames(page, WARM, sampled ? SAMPLES : 0);
      const ring = await ringCounts(page);
      expect.soft(ring, `PV-WES-01 ${pose.id} ${target.id}`).toEqual(reference);
      const environment = await evaluate(page, (dev) => dev.environmentState(), null);
      expect.soft(environment).toMatchObject({ hour: HOUR, season: target.season, surface: { snowCoverage: target.snowCoverage } });
      const shot = `ple10-${pose.id}-${target.id}.png`;
      await page.getByTestId("forge-canvas").screenshot({ path: join(candidates, shot) });
      states[target.id] = {
        shot, ring, frames: steps.length, captures: steps.filter(({ capture }) => capture).length,
        // A frame that captures the planar reflection costs more: summarised apart (lakeEcosystem.measure.ts).
        ...(sampled ? Object.fromEntries((["plain", "capture"] as const).map((kind) => {
          const own = steps.filter(({ capture }) => capture === (kind === "capture"));
          return [kind, { frames: own.length, gpuMedianMs: median(own.map((s) => s.gpuMs)), submitMedianMs: median(own.map((s) => s.submitMs)) }];
        })) : {}),
      };
    }
    save();
  }

  // The camera stays at the warmed bank pose, with planar captures active.
  await evaluate(page, (dev) => dev.setSeason("summer"), null);
  await frames(page, WARM, 0);
  const before = await gpuMemory(page);
  const changes = [];
  for (const season of ["autumn", "winter", "spring", "summer"] as const) {
    await evaluate(page, (dev, request) => dev.transitionSeason(request), { season, seconds: SEASON_SECONDS });
    // Allow for rounding at the end of the simulation's 120 steps.
    const steps = await frames(page, 0, SEASON_SECONDS * 60 + 2);
    const end = await evaluate(page, (dev) => dev.environmentState(), null);
    expect.soft(end?.season, `${season} reached`).toBe(season);
    expect.soft(end?.seasonFrom, `${season} transition ended`).toBeUndefined();
    changes.push({ season, frames: steps.length, captures: steps.filter(({ capture }) => capture).length,
      longestMs: Math.max(...steps.map((s) => s.cpuMs)), gpuMaxMs: Math.max(...steps.map((s) => s.gpuMs)) });
  }
  const after = await gpuMemory(page);
  const pipelinesCreated = after.pipelines - before.pipelines, shaderModulesCreated = after.shaderModules - before.shaderModules;
  Object.assign(transitions, { pose: BANK.id, changes, pipelinesCreated, shaderModulesCreated });
  expect.soft(pipelinesCreated, "PV-WES-08 pipelines").toBe(0);
  expect.soft(shaderModulesCreated, "PV-WES-08 shader modules").toBe(0);
  save();

  await evaluate(page, (dev) => dev.setSeason("winter"), null);
  for (let lap = 0; lap < CYCLES; lap += 1) {
    const away = await cycleSnapshot(page, AWAY), back = await cycleSnapshot(page, HOME);
    cycles.push({ away, back });
    expect.soft(away.season, `PV-WES-05 lap ${lap + 1} away season`).toBe("winter");
    expect.soft(back.season, `PV-WES-05 lap ${lap + 1} return season`).toBe("winter");
    if (lap > 0) {
      const first = cycles[0]!.back;
      expect.soft(back.ring, `PV-WES-05 lap ${lap + 1} return placement`).toEqual(first.ring);
      expect.soft(back.textures, `PV-WES-05 lap ${lap + 1} return textures`).toBe(first.textures);
      // A scratch buffer or two comes and goes with the frame's passes (measure:lake-ecosystem's allowance).
      expect.soft(Math.abs(back.buffers - first.buffers), `PV-WES-05 lap ${lap + 1} return buffers`).toBeLessThanOrEqual(2);
      expect.soft(Math.abs(back.liveBytes - first.liveBytes), `PV-WES-05 lap ${lap + 1} return bytes`).toBeLessThan(65536);
    }
    save();
  }
  expect(errors).toEqual([]);
  console.log(`record: ${file}`);
});
