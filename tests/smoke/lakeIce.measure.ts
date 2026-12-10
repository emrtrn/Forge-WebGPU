// PLE-12: the lake's ice on the prepared lake ecosystem world, headed WebGPU: freezing and thawing move uniforms
// only, what the ice costs, and the shots the user judges. FORGE_LAKE_ICE=shots: only the shots.
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { expect, test } from "@playwright/test";
import { gpuMemory, installGpuMemory } from "./gpuMemory.ts";
import { LAKE_LEVELS } from "./lakeEcosystemScene.ts";
import { evaluate, frames, HOME, POSES, settle, type Pose } from "./lakeMeasurePage.ts";
import { RENDER_REFS, SMOKE_QUALITY, SMOKE_VIEWPORT } from "./renderPaths.ts";
import { git, isOptionalHlodMiss, openSmokeLevel } from "./smokePage.ts";

const BANK = POSES.find(({ id }) => id === "lake-1-bank")!;
/** Over the ice near the shore, at eye height, and looking down at it. */
const EYE: Pose = { id: "lake-1-eye", position: [124, 8.1, 27], target: [92, 6.6, -2] };
const CLOSE: Pose = { id: "lake-1-close", position: [121, 8.4, 24], target: [117.6, 6.29, 20.6] };
const FULL = 0.15;
const STATES = [
  { id: "open", snowCoverage: 0, snowDepth: 0, hour: 12 },
  // White all over, but no depth yet: what `full` adds to it is the ice alone.
  { id: "snow", snowCoverage: 1, snowDepth: 0, hour: 12 },
  { id: "first", snowCoverage: 1, snowDepth: FULL * 0.2, hour: 12 },
  { id: "half", snowCoverage: 1, snowDepth: FULL * 0.55, hour: 12 },
  { id: "full", snowCoverage: 1, snowDepth: FULL * 1.6, hour: 12 },
  { id: "full-morning", snowCoverage: 1, snowDepth: FULL * 1.6, hour: 7 },
  { id: "full-night", snowCoverage: 1, snowDepth: FULL * 1.6, hour: 0 },
] as const;
const WARM = 60, SAMPLES = 180;
const shotsOnly = process.env.FORGE_LAKE_ICE === "shots";
const only = process.env.FORGE_LAKE_ICE_SHOTS?.split(",");
const median = (values: number[]): number | null => values.length === 0 ? null
  : values.sort((a, b) => a - b)[Math.floor(values.length / 2)]!;

test.use({ viewport: SMOKE_VIEWPORT });

test("lake ice: appearance, uniform-only freezing and its cost", async ({ page }) => {
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  page.on("console", (message) => {
    if ((message.type() === "error" && !isOptionalHlodMiss(message)) || /Device lost|not drawn|lake ice/.test(message.text())) errors.push(message.text());
  });
  await installGpuMemory(page);
  await openSmokeLevel(page, LAKE_LEVELS.on, HOME);
  await expect(page.locator("canvas[data-forge-backend='webgpu']")).toBeVisible();
  await evaluate(page, (dev) => { dev.setWeather("clear"); dev.setWeatherDrivesSurface(false); dev.setSeason("winter"); }, null);

  const date = new Date().toISOString();
  const candidates = join(RENDER_REFS, "candidates"), runs = join(RENDER_REFS, "runs");
  mkdirSync(candidates, { recursive: true });
  mkdirSync(runs, { recursive: true });
  const file = join(runs, `${date.replace(/[:.]/g, "-")}-lake-ice.json`);
  const poses: Record<string, unknown> = {};
  const record: Record<string, unknown> = { schema: 1, date, commit: git(["rev-parse", "HEAD"]), dirty: git(["status", "--porcelain"]) !== "",
    viewport: SMOKE_VIEWPORT, quality: SMOKE_QUALITY, warmFrames: WARM, samples: SAMPLES, poses, errors };
  const save = () => writeFileSync(file, `${JSON.stringify(record, null, 2)}\n`);

  for (const pose of [HOME, BANK, EYE, CLOSE]) {
    const wanted = STATES.filter(({ id }) => !only || only.includes(`${pose.id}-${id}`) || only.includes(id));
    if (wanted.length === 0) continue;
    await settle(page, pose);
    const states: Record<string, unknown> = {};
    poses[pose.id] = states;
    for (const target of wanted) {
      await evaluate(page, (dev, { snowCoverage, snowDepth, hour }) => {
        dev.setHour(hour);
        dev.setSurface({ snowCoverage, snowDepth, wetness: 0 });
      }, target);
      const sampled = !shotsOnly && ["open", "snow", "full"].includes(target.id);
      const steps = await frames(page, WARM, sampled ? SAMPLES : 0);
      const shot = `ple12-${pose.id}-${target.id}.png`;
      await page.getByTestId("forge-canvas").screenshot({ path: join(candidates, shot) });
      // A frame that captures the planar reflection costs more: summarised apart (lakeEcosystem.measure.ts).
      states[target.id] = { shot, ...(sampled ? Object.fromEntries((["plain", "capture"] as const).map((kind) => {
        const own = steps.filter(({ capture }) => capture === (kind === "capture"));
        return [kind, { frames: own.length, gpuMedianMs: median(own.map((s) => s.gpuMs)), submitMedianMs: median(own.map((s) => s.submitMs)) }];
      })) : {}) };
    }
    save();
  }

  if (!shotsOnly) {
    // Freezing and thawing at the bank, planar captures active: 2 s each way, one depth a frame.
    await settle(page, BANK);
    await evaluate(page, (dev) => { dev.setHour(12); dev.setSurface({ snowCoverage: 1, snowDepth: 0 }); }, null);
    await frames(page, WARM, 0);
    const before = await gpuMemory(page);
    let longestMs = 0;
    for (let i = 0; i <= 80; i++) {
      await evaluate(page, (dev, snowDepth) => dev.setSurface({ snowCoverage: 1, snowDepth }), FULL * 1.2 * (1 - Math.abs(i - 40) / 40));
      for (const frame of await frames(page, 0, 3)) longestMs = Math.max(longestMs, frame.cpuMs);
    }
    const after = await gpuMemory(page);
    const pipelinesCreated = after.pipelines - before.pipelines, shaderModulesCreated = after.shaderModules - before.shaderModules;
    record.freezeThaw = { pose: BANK.id, frames: 243, longestMs, pipelinesCreated, shaderModulesCreated };
    expect.soft(pipelinesCreated, "pipelines").toBe(0);
    expect.soft(shaderModulesCreated, "shader modules").toBe(0);
    save();
  }
  expect(errors).toEqual([]);
  console.log(`record: ${file}`);
});
