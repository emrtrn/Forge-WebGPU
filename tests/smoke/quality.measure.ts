// What a quality change costs on screen (measure:quality): L01's harbour village, opened on High from an empty
// shader cache, then taken through the changes the runtime makes: High to Medium, every rung of the adaptive
// ladder below it, High and Ultra. Each goes through the runtime quality driver, as another tab's setting
// does. Per change: the longest frame and where it went (the page's CPU, or waiting for the GPU process), what was
// compiled, and the errors WebGPU reported. FORGE_QUALITY_STEPS=<regex> runs the matching changes only;
// FORGE_QUALITY_CPU=1 writes a Chrome CPU profile of each to .forge-cache/measure-drive/, FORGE_QUALITY_SHOTS=1 a picture.
//
// Record: render-refs/runs/<stamp>-quality.json.
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { expect, test, type Page } from "@playwright/test";
import { effectiveQualitySettings, selectReductionRung } from "../../src/engine/perf/adaptiveQuality.ts";
import { resolveQualitySettings, type GraphicsPreferences } from "../../src/engine/perf/qualityProfiles.ts";
import type { Compile, LongFrame } from "../../tools/measure/driveFrames.ts";
import { fakePointerLock, installDriveLog } from "./drivePage.ts";
import { DRIVE_LEVEL, DRIVE_ROOT } from "./driveScene.ts";
import { RENDER_REFS, SMOKE_VIEWPORT } from "./renderPaths.ts";
import { git, isOptionalHlodMiss } from "./smokePage.ts";

interface Row { at: number; interval: number; cpu: number; done: number | null; modules: number; sync: number; async: number; compileMs: number }
interface Change { name: string; graphics: Partial<GraphicsPreferences> }

const SHOTS = process.env.FORGE_QUALITY_SHOTS === "1";
const PROFILE = process.env.FORGE_QUALITY_CPU === "1";
const KEY = "forge.userSettings";
/** A change is over when this long passed without a pipeline, a module or a frame over 50 ms. */
const QUIET_MS = 2500;
const LONGEST_MS = 40_000;

const stored = (graphics: Partial<GraphicsPreferences>) => JSON.stringify({
  schema: 1, updatedAt: new Date().toISOString(), payload: {
    audio: { busVolumes: {} }, locale: null,
    graphics: { adaptiveOptimizationEnabled: false, targetFrameRate: 60, selectedQualityLevel: "high", allowAdaptiveFineTuning: false, manuallySelected: true, startupCalibrated: true, ...graphics },
  },
});

function changes(): Change[] {
  const list: Change[] = [{ name: "high > medium", graphics: { selectedQualityLevel: "medium" } }];
  const medium = resolveQualitySettings("medium"), rungs: string[] = [];
  for (;;) {
    const rung = selectReductionRung(effectiveQualitySettings(medium, rungs), "gpu");
    if (!rung) break;
    rungs.push(rung.id);
    list.push({ name: `medium ${rungs.length}: ${rung.id}`, graphics: { selectedQualityLevel: "custom", customSettings: effectiveQualitySettings(medium, rungs) } });
  }
  for (const level of ["high", "ultra", "medium"] as const) list.push({ name: `> ${level}`, graphics: { selectedQualityLevel: level } });
  const only = process.env.FORGE_QUALITY_STEPS;
  return only ? list.filter(({ name }) => new RegExp(only).test(name)) : list;
}

/** Every frame's interval, the host's CPU time and when the GPU finished it. */
function recordFrames(): void {
  type Log = { counters: { modules: number; syncPipelines: number; asyncPipelines: number; compileMs: number }; onFrame: ((now: number) => void) | null };
  const win = window as unknown as { __driveLog: Log; __rows: Row[]; __forgeDev: { armFrameCapture(listener: (frame: { totalMs: number | null }) => void): void; host(): { renderer: { backend: { device: { queue: { onSubmittedWorkDone(): Promise<void> } } } } } } };
  const rows: Row[] = (win.__rows = []);
  const { queue } = win.__forgeDev.host().renderer.backend.device;
  let was = { ...win.__driveLog.counters }, open: Row | null = null, now = 0;
  win.__driveLog.onFrame = (time) => {
    const c = win.__driveLog.counters;
    if (open) Object.assign(open, { interval: time - open.at, modules: c.modules - was.modules, sync: c.syncPipelines - was.syncPipelines, async: c.asyncPipelines - was.asyncPipelines, compileMs: c.compileMs - was.compileMs });
    was = { ...c };
    open = null;
    now = time;
  };
  const listener = ({ totalMs }: { totalMs: number | null }): void => {
    const row: Row = { at: now, interval: 0, cpu: totalMs ?? 0, done: null, modules: 0, sync: 0, async: 0, compileMs: 0 };
    rows.push(row);
    open = row;
    const ended = performance.now();
    void queue.onSubmittedWorkDone().then(() => { row.done = performance.now() - ended; });
    win.__forgeDev.armFrameCapture(listener);
  };
  win.__forgeDev.armFrameCapture(listener);
}

async function settle(page: Page): Promise<void> {
  await page.waitForFunction(({ quiet, longest }) => {
    const win = window as unknown as { __rows: Row[]; __from: number; __pendingAt?: number; __forgeDev: { host(): { warmupProgress(): { completed: number; total: number } } } };
    // The new quality compiles off the frame: quiet frames alone do not mean it is drawn yet.
    const { completed, total } = win.__forgeDev.host().warmupProgress();
    if (completed < total) win.__pendingAt = performance.now();
    const rows = win.__rows, last = rows.at(-1)!, now = performance.now();
    if (now - win.__from > longest) return true;
    const busy = rows.filter((row) => row.interval > 50 || row.modules + row.sync + row.async > 0).at(-1);
    return now - win.__from > quiet && last.at - Math.max(win.__from, busy ? busy.at + busy.interval : 0, win.__pendingAt ?? 0) > quiet;
  }, { quiet: QUIET_MS, longest: LONGEST_MS }, { timeout: LONGEST_MS + 30_000, polling: 200 });
}

test.use({ viewport: SMOKE_VIEWPORT });

test("quality changes", async ({ page }) => {
  const errors: { at: string; text: string }[] = [];
  let step = "open";
  const report = (text: string): void => { errors.push({ at: step, text: text.slice(0, 1500) }); };
  page.on("pageerror", (error) => report(error.message));
  page.on("console", (message) => {
    if ((message.type() === "error" || message.type() === "warning") && !isOptionalHlodMiss(message) && /webgpu|pipeline|valid|GPU|forge render|THREE/i.test(message.text())) report(message.text());
  });
  await page.addInitScript(fakePointerLock);
  await page.addInitScript(installDriveLog);
  await page.addInitScript(([key, value]) => { if (!localStorage.getItem(key!)) localStorage.setItem(key!, value!); }, [KEY, stored({})]);
  await page.goto(`/?frameProfile&level=${encodeURIComponent(DRIVE_LEVEL)}`);
  await expect(page.locator("canvas[data-forge-ready='1']")).toBeVisible({ timeout: 240_000 });
  await page.evaluate(recordFrames);
  await page.evaluate(() => { (window as unknown as { __from: number }).__from = performance.now(); });
  await page.waitForTimeout(1000);
  await settle(page);

  const results = [];
  for (const { name, graphics } of changes()) {
    step = name;
    const session = PROFILE ? await page.context().newCDPSession(page) : null;
    if (session) {
      await session.send("Profiler.enable");
      await session.send("Profiler.setSamplingInterval", { interval: 500 });
      await session.send("Profiler.start");
    }
    await page.evaluate(([key, value]) => {
      (window as unknown as { __from: number }).__from = performance.now();
      localStorage.setItem(key!, value!);
      window.dispatchEvent(new StorageEvent("storage", { key: key! }));
    }, [KEY, stored(graphics)]);
    await settle(page);
    if (session) {
      const { profile } = await session.send("Profiler.stop");
      writeFileSync(join(DRIVE_ROOT, `quality-${name.replace(/[^a-z0-9]+/gi, "-")}.cpuprofile`), JSON.stringify(profile));
      await session.detach();
    }
    const { rows, compiles, longFrames } = await page.evaluate(() => {
      const win = window as unknown as { __rows: Row[]; __from: number; __driveLog: { compiles: Compile[]; longFrames: LongFrame[] } };
      const from = win.__from;
      return {
        rows: win.__rows.filter((row) => row.at + row.interval >= from).map((row) => ({ ...row, at: row.at - from })),
        compiles: win.__driveLog.compiles.filter((one) => one.at >= from).map((one) => ({ ...one, at: one.at - from })),
        longFrames: win.__driveLog.longFrames.filter((one) => one.at + one.ms >= from).map((one) => ({ ...one, at: one.at - from })),
      };
    });
    // What is drawn at the end, so a change that never landed shows.
    const drawn = await page.evaluate(() => {
      const host = (window as unknown as { __forgeDev: { host(): { quality: { level: string }; world: { scene: Scene } | null } } }).__forgeDev.host();
      type Scene = { traverse(visit: (object: { name: string; userData: Record<string, unknown>; material?: { uuid: string; name: string } }) => void): void };
      const materials: Record<string, string> = {};
      host.world?.scene.traverse(({ material }) => { if (material && (material.name === "ocean" || material.name === "terrain")) materials[material.name] = material.uuid.slice(0, 8); });
      const { __from, __pendingAt } = window as unknown as { __from: number; __pendingAt?: number };
      return { level: host.quality.level, landedMs: Math.round(Math.max(0, (__pendingAt ?? 0) - __from)), ...materials };
    });
    if (SHOTS) await page.screenshot({ path: join(DRIVE_ROOT, `quality-${name.replace(/[^a-z0-9]+/gi, "-")}.png`) });
    const slow = rows.filter((row) => row.interval > 100);
    const worst = rows.reduce((a, b) => (b.interval > a.interval ? b : a));
    const sum = (key: "modules" | "sync" | "async") => rows.reduce((total, row) => total + row[key], 0);
    const result = {
      name, longest: Math.round(worst.interval), over100: slow.length, frozenMs: Math.round(slow.reduce((total, row) => total + row.interval, 0)),
      worst: { cpu: Math.round(worst.cpu), waited: Math.round(Math.max(0, worst.interval - worst.cpu)), done: worst.done && Math.round(worst.done) },
      cpuMax: Math.round(Math.max(...rows.map((row) => row.cpu))),
      modules: sum("modules"), sync: sum("sync"), async: sum("async"), errors: errors.filter((error) => error.at === name).length,
    };
    console.log(`${name.padEnd(34)} longest ${String(result.longest).padStart(5)} ms (cpu ${result.worst.cpu}, waited ${result.worst.waited}), over 100 ms: ${result.over100} = ${result.frozenMs} ms, modules ${result.modules}, sync ${result.sync}, async ${result.async}, errors ${result.errors}, drawn ${JSON.stringify(drawn)}`);
    results.push({ ...result, drawn, slow, compiles, longFrames });
  }
  if (errors.length > 0) console.log(`errors:\n${errors.slice(0, 12).map((error) => `[${error.at}] ${error.text}`).join("\n")}`);
  mkdirSync(join(RENDER_REFS, "runs"), { recursive: true });
  writeFileSync(join(RENDER_REFS, "runs", `${new Date().toISOString().replace(/[:.]/g, "-")}-quality.json`),
    `${JSON.stringify({ date: new Date().toISOString(), commit: git(["rev-parse", "HEAD"]), dirty: git(["status", "--porcelain", "--", "src"]) !== "", errors, results }, null, 1)}\n`);
});
