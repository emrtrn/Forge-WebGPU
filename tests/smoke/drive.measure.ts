// A vehicle driven along L01's coast road, every frame taken apart (measure:drive): the engine's subsystems, the
// scene sync per binding, physics, the host's submission by stage and pass, GPU time by pass, how long the queue
// calls blocked, what was compiled, and the Long Animation Frames. The same code is driven twice (FORGE_DRIVE_RUNS):
// a change smaller than the two runs' difference is not a finding.
//
// FORGE_DRIVE_LENGTH metres (950), FORGE_DRIVE_QUALITY profile (ultra). The browser's profile is kept between runs,
// as a player's is: shaders and baked road paint come from its caches; FORGE_DRIVE_COLD=1 starts from an empty one.
//
// Records: `.forge-cache/measure-drive/<stamp>-<run>.json` (every frame), `render-refs/runs/<stamp>-drive.json`
// (summaries and the comparison).
import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import { cpus } from "node:os";
import { join } from "node:path";
import { chromium, expect, test, type BrowserContext } from "@playwright/test";
import type { DriveRecord } from "../../tools/measure/driveFrames.ts";
import { compareDrives, driveTable, summarizeDrive } from "../../tools/measure/driveReport.ts";
import { installDriveLog, startDrive, type DriveProgress } from "./drivePage.ts";
import { DRIVE_LEVEL, DRIVE_ROOT, DRIVE_VEHICLE, driveRoad, driveWorldHash } from "./driveScene.ts";
import { watchGpuClock } from "./gpuClock.ts";
import smoke from "./playwright.config.ts";
import { RENDER_REFS, SMOKE_VIEWPORT } from "./renderPaths.ts";
import { git, isOptionalHlodMiss } from "./smokePage.ts";

const RUNS = Number(process.env.FORGE_DRIVE_RUNS ?? 2);
const LENGTH = Number(process.env.FORGE_DRIVE_LENGTH ?? 950);
const PROFILE = process.env.FORGE_DRIVE_QUALITY ?? "ultra";
const CHROME = join(DRIVE_ROOT, "chrome");
const READY_MS = 240_000;

/** A headed page locks the user's real cursor: the lock is a fake one. */
function fakePointerLock(): void {
  let locked: Element | null = null;
  const change = (element: Element | null): void => { locked = element; queueMicrotask(() => document.dispatchEvent(new Event("pointerlockchange"))); };
  Object.defineProperty(Document.prototype, "pointerLockElement", { configurable: true, get: () => locked });
  Element.prototype.requestPointerLock = function () { change(this); return Promise.resolve(); };
  Document.prototype.exitPointerLock = () => { if (locked) change(null); };
}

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
    await page.evaluate(startDrive, { road: driveRoad(), vehicle: DRIVE_VEHICLE, length: LENGTH, timeoutMs: 180_000 });
    const progress = () => page.evaluate(() => (window as unknown as { __drive: { progress(): DriveProgress } }).__drive.progress());
    let state = await progress();
    while (!state.finished) {
      await page.waitForTimeout(1000);
      state = await progress();
    }
    console.log(`computer load by second, %: ${load().join(" ")}`);
    console.log(`${state.finished} after ${Math.round(state.d)} m, ${state.frames} frames`);
    const result = await page.evaluate(() => (window as unknown as { __drive: { result(): Promise<Pick<DriveRecord, "frames" | "longFrames" | "compiles">> } }).__drive.result());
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
