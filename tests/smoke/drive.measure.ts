// A vehicle driven along L01's coast road, every frame taken apart (measure:drive): the engine's subsystems, the
// scene sync per binding, physics, the host's submission by stage and pass, GPU time by pass, how long the queue
// calls blocked, what was compiled, and the Long Animation Frames. The same code is driven twice (FORGE_DRIVE_RUNS):
// a change smaller than the two runs' difference is not a finding.
//
// FORGE_DRIVE_LENGTH metres (950), FORGE_DRIVE_QUALITY profile (ultra). The browser's profile is kept between runs,
// as a player's is: shaders and baked road paint come from its caches; FORGE_DRIVE_COLD=1 starts from an empty one.
// FORGE_DRIVE_CPU=1 writes the drive's Chrome CPU profile and what each kind of draw costs
// (`.forge-cache/measure-drive/drive.cpuprofile`, `drive-draws.json`); the profiler slows the frame, so that run tells shares, never times.
//
// FORGE_DRIVE_TRIAL=<script.js> compares variants inside one drive: the script sets `window.__trial` ({ names, set(i) }),
// blocks of 45 frames alternate forward and backward, and the table gives each variant's difference from the first.
//
// Records: `.forge-cache/measure-drive/<stamp>-<run>.json` (every frame), `render-refs/runs/<stamp>-drive.json`
// (summaries and the comparison).
import { mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { cpus } from "node:os";
import { join } from "node:path";
import { chromium, expect, test, type BrowserContext, type Page } from "@playwright/test";
import type { DriveRecord } from "../../tools/measure/driveFrames.ts";
import { compareDrives, driveTable, summarizeDrive } from "../../tools/measure/driveReport.ts";
import { fakePointerLock, installDrawCosts, installDriveLog, startDrive, startTrial, type DriveProgress, type DriveTrial } from "./drivePage.ts";
import { DRIVE_LEVEL, DRIVE_ROOT, DRIVE_VEHICLE, driveRoad, driveWorldHash } from "./driveScene.ts";
import { watchGpuClock } from "./gpuClock.ts";
import smoke from "./playwright.config.ts";
import { RENDER_REFS, SMOKE_VIEWPORT } from "./renderPaths.ts";
import { git, isOptionalHlodMiss } from "./smokePage.ts";

const RUNS = Number(process.env.FORGE_DRIVE_RUNS ?? 2);
const LENGTH = Number(process.env.FORGE_DRIVE_LENGTH ?? 950);
const PROFILE = process.env.FORGE_DRIVE_QUALITY ?? "ultra";
const CPU = process.env.FORGE_DRIVE_CPU === "1";
const TRIAL = process.env.FORGE_DRIVE_TRIAL;
const CHROME = join(DRIVE_ROOT, "chrome");
const READY_MS = 240_000;

/** renderWorld.ts times each binding's sync for this page; the engine keeps no such counters. */
async function timeSceneSync(context: BrowserContext): Promise<void> {
  await context.route(/\/src\/render\/sync\/renderWorld\.ts/, async (route) => {
    const response = await route.fetch();
    let body = await response.text();
    const swap = (from: RegExp, to: string): void => {
      if (body.match(from)?.length !== 1) throw new Error(`measure:drive: renderWorld.ts no longer has ${from}`);
      body = body.replace(from, to);
    };
    const timed = (name: string, call: string) => `{ const began = performance.now(); ${call}; window.__driveSync?.(${name}, performance.now() - began); }`;
    swap(/for \(const instance of instances\)\s+instance\.sync\?\.\(frame\);/g, `instances.forEach((instance, index) => ${timed("bindings[index].feature", "instance.sync?.(frame)")});`);
    swap(/lighting\.sync\(frame\.camera, effectiveQuality\(\), environment\.environment\.override\);/g, timed('"lighting"', "lighting.sync(frame.camera, effectiveQuality(), environment.environment.override)"));
    swap(/planarReflections\.update\(frame\.camera\);/g, timed('"reflections"', "planarReflections.update(frame.camera)"));
    await route.fulfill({ response, body });
  });
}

/** The whole computer's CPU load: another session's work slows every part of a frame alike, and shows here. */
function watchLoad() {
  const read = () => cpus().reduce((sum, { times }) => ({ idle: sum.idle + times.idle, all: sum.all + times.user + times.nice + times.sys + times.irq + times.idle }), { idle: 0, all: 0 });
  const loads: number[] = [];
  let last = read();
  const timer = setInterval(() => {
    const next = read();
    loads.push(1 - (next.idle - last.idle) / Math.max(1, next.all - last.all));
    last = next;
  }, 1000);
  return () => { clearInterval(timer); return loads.map((load) => Math.round(load * 100)); };
}

/** The main thread's time by variant, and each one's difference from the first with the spread between its rounds. */
async function reportTrial(page: Page, frames: DriveRecord["frames"]): Promise<void> {
  const { names, marks } = await page.evaluate(() => {
    const win = window as unknown as { __trial: DriveTrial; __trialFrames: { at: number; variant: number; settled: boolean }[] };
    return { names: [...win.__trial.names], marks: win.__trialFrames };
  });
  const byTime = new Map(frames.map((frame) => [frame.at, frame]));
  const rounds: Record<string, number>[][] = [];
  const round = 45 * names.length * 2;
  for (const [at, mark] of marks.entries()) {
    const frame = byTime.get(mark.at);
    if (!frame || !mark.settled) continue;
    const sums = ((rounds[Math.floor(at / round)] ??= names.map(() => ({ n: 0 })))[mark.variant] ??= { n: 0 });
    const parts: Record<string, number> = { total: frame.cpu.total, render: frame.cpu.render, engine: frame.cpu.engine, ...Object.fromEntries(Object.entries({ ...frame.stages, ...frame.passes })) };
    sums.n! += 1;
    for (const [name, ms] of Object.entries(parts)) sums[name] = (sums[name] ?? 0) + ms;
  }
  const whole = rounds.filter((variants) => variants.every(({ n }) => n! >= 70));
  for (const part of ["total", "render", "engine", "main", "shadow", "mirror", "post", "compute", "cull", "lod"]) {
    const means = whole.map((variants) => variants.map((sums) => (sums[part] ?? 0) / sums.n!));
    const average = (values: number[]) => values.reduce((sum, value) => sum + value, 0) / Math.max(1, values.length);
    console.log(`${part.padEnd(8)} ${names.map((name, variant) => {
      const deltas = means.map((row) => row[variant]! - row[0]!), mean = average(deltas);
      const spread = Math.sqrt(average(deltas.map((delta) => (delta - mean) ** 2)) / Math.max(1, deltas.length - 1));
      return variant === 0 ? `${name} ${average(means.map((row) => row[0]!)).toFixed(2)}` : `${name} ${mean >= 0 ? "+" : ""}${mean.toFixed(2)} ±${spread.toFixed(2)}`;
    }).join(" | ")}`);
  }
  console.log(`${whole.length} rounds of ${names.length * 2} blocks`);
}

async function drive(context: BrowserContext, world: string): Promise<DriveRecord> {
  const page = await context.newPage();
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  page.on("console", (message) => { if (message.type() === "error" && !isOptionalHlodMiss(message)) errors.push(message.text().slice(0, 600)); });
  try {
    const opened = Date.now();
    await page.goto(`/?frameProfile&level=${encodeURIComponent(DRIVE_LEVEL)}`);
    const canvas = page.locator("canvas[data-forge-ready='1']"), bootError = page.getByTestId("boot-error");
    await expect(canvas.or(bootError)).toBeVisible({ timeout: READY_MS });
    if (await bootError.isVisible()) throw new Error(`The boot stopped: ${await bootError.innerText()}`);
    await expect(canvas).toHaveAttribute("data-forge-backend", "webgpu");
    console.log(`ready in ${Math.round((Date.now() - opened) / 1000)} s`);
    // From the Player Start to the vehicle's side, and in.
    const cameraZ = () => page.evaluate(() => (window as unknown as { __forgeDev: { streaming(): { camera: number[] } } }).__forgeDev.streaming().camera[2]!);
    await page.keyboard.down("KeyW");
    await page.keyboard.down("KeyA");
    for (let i = 0; i < 60 && await cameraZ() <= 43.45; i += 1) await page.waitForTimeout(30);
    await page.keyboard.up("KeyA");
    await page.keyboard.up("KeyW");
    await page.waitForTimeout(200);
    await page.keyboard.press("KeyE");
    await page.waitForTimeout(2200);
    const load = watchLoad();
    const session = CPU ? await context.newCDPSession(page) : null;
    await session?.send("Profiler.enable");
    await session?.send("Profiler.setSamplingInterval", { interval: 500 });
    await session?.send("Profiler.start");
    if (CPU) await page.evaluate(installDrawCosts);
    await page.evaluate(startDrive, { road: driveRoad(), vehicle: DRIVE_VEHICLE, length: LENGTH, timeoutMs: 180_000 });
    if (TRIAL) {
      await page.evaluate(readFileSync(TRIAL, "utf8"));
      await page.evaluate(startTrial, 45);
    }
    const progress = () => page.evaluate(() => (window as unknown as { __drive: { progress(): DriveProgress } }).__drive.progress());
    let state = await progress();
    while (!state.finished) {
      await page.waitForTimeout(1000);
      state = await progress();
    }
    if (session) {
      writeFileSync(join(DRIVE_ROOT, "drive.cpuprofile"), JSON.stringify((await session.send("Profiler.stop")).profile));
      writeFileSync(join(DRIVE_ROOT, "drive-draws.json"), JSON.stringify(await page.evaluate(() => (window as unknown as { __drawCosts(): unknown }).__drawCosts()), null, 1));
    }
    console.log(`computer load by second, %: ${load().join(" ")}`);
    console.log(`${state.finished} after ${Math.round(state.d)} m, ${state.frames} frames`);
    const result = await page.evaluate(() => (window as unknown as { __drive: { result(): Promise<Pick<DriveRecord, "frames" | "longFrames" | "compiles">> } }).__drive.result());
    if (TRIAL) await reportTrial(page, result.frames);
    await page.screenshot({ path: join(DRIVE_ROOT, "end.png") });
    expect(state.finished, `the vehicle stopped at ${Math.round(state.d)} m, ${state.err.toFixed(1)} m off the road`).toBe("arrived");
    const size = page.viewportSize()!;
    return {
      schema: 1, date: new Date().toISOString(), commit: git(["rev-parse", "HEAD"]), dirty: git(["status", "--porcelain", "--", "src", "content"]) !== "",
      world, profile: PROFILE, viewport: [size.width, size.height], ...result, errors,
    };
  } finally {
    await page.close();
  }
}

test("L01 drive", async ({ baseURL }) => {
  const stamp = new Date().toISOString().replace(/[:.]/g, "-");
  const world = driveWorldHash();
  if (process.env.FORGE_DRIVE_COLD === "1") rmSync(CHROME, { recursive: true, force: true });
  mkdirSync(DRIVE_ROOT, { recursive: true });
  mkdirSync(join(RENDER_REFS, "runs"), { recursive: true });
  const context = await chromium.launchPersistentContext(CHROME, {
    channel: "chrome", headless: false, viewport: SMOKE_VIEWPORT, deviceScaleFactor: 1, baseURL: baseURL!,
    args: [...smoke.use!.launchOptions!.args!, "--start-maximized"],
  });
  const clock = watchGpuClock();
  try {
    await context.addInitScript(fakePointerLock);
    await context.addInitScript(installDriveLog);
    await context.addInitScript((profile) => localStorage.setItem("forge.userSettings", JSON.stringify({
      schema: 1, updatedAt: new Date().toISOString(), payload: {
        audio: { busVolumes: {} }, locale: null,
        graphics: { adaptiveOptimizationEnabled: false, targetFrameRate: 60, selectedQualityLevel: profile, allowAdaptiveFineTuning: false, manuallySelected: true, startupCalibrated: true },
      },
    })), PROFILE);
    await timeSceneSync(context);
    const summaries = [];
    for (let run = 1; run <= RUNS; run += 1) {
      const began = Date.now();
      const record = await drive(context, world);
      writeFileSync(join(DRIVE_ROOT, `${stamp}-${run}.json`), JSON.stringify(record));
      const summary = summarizeDrive(record);
      summaries.push(summary);
      const speeds = Array.from({ length: Math.floor((Date.now() - began) / 500) }, (_, i) => clock.mhz(began + i * 500)).filter((mhz) => mhz !== null);
      console.log(`run ${run}, GPU clock ${Math.min(...speeds)}-${Math.max(...speeds)} MHz\n${driveTable(summary)}`);
      if (record.errors.length > 0) console.log(`errors:\n${record.errors.join("\n")}`);
    }
    const comparison = summaries.length > 1 ? compareDrives(summaries[0]!, summaries[1]!) : null;
    if (comparison) console.log(JSON.stringify({ ...comparison, cost: undefined }, null, 1));
    writeFileSync(join(RENDER_REFS, "runs", `${stamp}-drive.json`), `${JSON.stringify({ world, profile: PROFILE, length: LENGTH, summaries, comparison }, null, 1)}\n`);
  } finally {
    clock.stop();
    await context.close();
  }
});
