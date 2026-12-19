// PRE-13b: what each part of a river ecosystem costs, `npm run measure:river-ecosystem -- -g cost`. Headed Chrome
// on the real GPU, 1080p `high`, DPR 1, the loop paused and stepped at 60 Hz.
//
// - One page per stage (riverEcosystemScene.ts: bare, bank shading, main mass, middle layer, whole profile), all
//   open at once and measured in alternating blocks, forwards then backwards: GPU clocks drift over minutes, and
//   stages measured one after the other compare different clocks.
// - `delta`: each stage less the bare river, from the two blocks of the same lap; the median over the laps and
//   their range.
// Record: render-refs/runs/<stamp>-river-ecosystem-<seed>-<profile>.json, shots render-refs/candidates/pre13b-*.png.
// It fails on a non-WebGPU run or a page error, never on the costs.
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { expect, test, type BrowserContext, type Page } from "@playwright/test";
import { gpuMemory, installGpuMemory } from "./gpuMemory.ts";
import { evaluate, frames, settle, type Frame } from "./lakeMeasurePage.ts";
import { RENDER_REFS, SMOKE_QUALITY, SMOKE_VIEWPORT } from "./renderPaths.ts";
import { RIVER_PROFILES, RIVER_SEEDS, RIVER_STAGES, riverLevel, type RiverStage } from "./riverEcosystemScene.ts";
import { RIVER_CAMERA, RIVER_POSES } from "./riverReference.ts";
import { git, isOptionalHlodMiss, openSmokeLevel } from "./smokePage.ts";

const LAPS = 6, WARM = 10, FRAMES = 40;
const KEYS = ["gpuMs", "submitMs", "cullMs", "computeMs", "renderMs", "cpuMs", "draws", "dispatches"] as const;
type Key = typeof KEYS[number];
const round = (value: number) => Math.round(value * 100) / 100;
const at = (values: readonly number[], share: number) => [...values].sort((a, b) => a - b)[Math.min(values.length - 1, Math.floor(values.length * share))]!;

for (const seed of RIVER_SEEDS) for (const profile of RIVER_PROFILES) test(`river cost ${seed} ${profile}`, async ({ browser }) => {
  const pose = RIVER_POSES.find((entry) => entry.seed === seed && (entry.id === "G1" || entry.id === "G2"))!;
  const errors: string[] = [];
  const pages = {} as Record<RiverStage, Page>;
  const contexts: BrowserContext[] = [];
  const states: Partial<Record<RiverStage, unknown>> = {}, memory: Partial<Record<RiverStage, number>> = {};
  mkdirSync(join(RENDER_REFS, "candidates"), { recursive: true });
  mkdirSync(join(RENDER_REFS, "runs"), { recursive: true });
  for (const stage of RIVER_STAGES) {
    const context = await browser.newContext({ viewport: SMOKE_VIEWPORT, deviceScaleFactor: 1, baseURL: test.info().project.use.baseURL! });
    contexts.push(context);
    const page = pages[stage] = await context.newPage();
    page.on("pageerror", (error) => errors.push(`${stage}: ${error.message}`));
    page.on("console", (message) => {
      if (message.type() === "error" && !isOptionalHlodMiss(message) || /Device lost|Foliage worker failed|not drawn|not read|validation error/i.test(message.text())) errors.push(`${stage}: ${message.text().slice(0, 300)}`);
    });
    await installGpuMemory(page);
    await page.bringToFront();
    await openSmokeLevel(page, riverLevel(seed, profile, stage), pose);
    await expect(page.locator("canvas[data-forge-backend='webgpu']")).toBeVisible();
    await evaluate(page, (dev, camera) => { (dev as unknown as { cameraFov(fov: number): void }).cameraFov(camera.fov); dev.setHour(camera.hour); }, RIVER_CAMERA);
    states[stage] = await settle(page, pose);
    await frames(page, 12, 1);
    await page.getByTestId("forge-canvas").screenshot({ path: join(RENDER_REFS, "candidates", `pre13b-${seed}-${profile}-${stage}.png`) });
    memory[stage] = round((await gpuMemory(page)).liveBytes / 1048576);
  }

  const blocks = Object.fromEntries(RIVER_STAGES.map((stage) => [stage, [] as Frame[][]])) as Record<RiverStage, Frame[][]>;
  for (let lap = 0; lap < LAPS; lap += 1) for (const stage of lap % 2 === 0 ? RIVER_STAGES : [...RIVER_STAGES].reverse()) {
    await pages[stage].bringToFront();
    blocks[stage].push(await frames(pages[stage], WARM, FRAMES));
  }

  const result = Object.fromEntries(RIVER_STAGES.map((stage) => {
    const all = blocks[stage].flat();
    const total = Object.fromEntries(KEYS.map((key) => [key, { p50: round(at(all.map((frame) => frame[key]), 0.5)), p95: round(at(all.map((frame) => frame[key]), 0.95)) }]));
    const delta = (key: Key, share: number) => {
      const laps = blocks[stage].map((block, lap) => at(block.map((frame) => frame[key]), share) - at(blocks.off[lap]!.map((frame) => frame[key]), share));
      return { median: round(at(laps, 0.5)), min: round(Math.min(...laps)), max: round(Math.max(...laps)) };
    };
    return [stage, { total, memoryMiB: memory[stage], state: states[stage],
      delta: { gpuP50: delta("gpuMs", 0.5), gpuP95: delta("gpuMs", 0.95), submitP50: delta("submitMs", 0.5), draws: delta("draws", 0.5), memoryMiB: round(memory[stage]! - memory.off!) } }];
  }));
  for (const [stage, { total, delta, memoryMiB }] of Object.entries(result)) {
    const { gpuMs, submitMs, cullMs, computeMs, renderMs, draws } = total as Record<Key, { p50: number; p95: number }>;
    const show = ({ median, min, max }: { median: number; min: number; max: number }) => `${median} (${min}..${max})`;
    console.log(`${seed} ${profile} ${stage}: gpu ${gpuMs.p50}/${gpuMs.p95} submit ${submitMs.p50}/${submitMs.p95} [cull ${cullMs.p50} compute ${computeMs.p50} render ${renderMs.p50}] draws ${draws.p50} ${memoryMiB} MiB`
      + ` | + gpu p95 ${show(delta.gpuP95)} p50 ${show(delta.gpuP50)} submit ${show(delta.submitP50)} ${delta.memoryMiB} MiB`);
  }
  const date = new Date().toISOString();
  const file = join(RENDER_REFS, "runs", `${date.replace(/[:.]/g, "-")}-river-ecosystem-${seed}-${profile}.json`);
  writeFileSync(file, `${JSON.stringify({ date, commit: git(["rev-parse", "HEAD"]), dirty: git(["status", "--porcelain"]) !== "", seed, profile, pose, viewport: SMOKE_VIEWPORT,
    quality: SMOKE_QUALITY, laps: LAPS, framesPerBlock: FRAMES, result, errors, blocks }, null, 1)}\n`);
  console.log(`record: ${file}`);
  for (const context of contexts) await context.close();
  expect(errors).toEqual([]);
});
