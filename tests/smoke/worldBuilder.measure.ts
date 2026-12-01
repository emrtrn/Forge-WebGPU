// The editor and Play on a World Builder world (measure:world-builder; the config builds the world).
// Three parts, each with the page's own frame intervals (rAF) and Long Animation Frames:
//
// - Open: the editor opens the level looking over all of it (the pose the World Builder window
//   stores): time to the editor's ready signal, to the first drawn frame (`data-forge-ready`), the
//   longest frame and the time spent in frames over 50 ms.
// - Flight: the editor opens again low over the south-west forest and flies across the world toward
//   the north-east at ~25 m/s for FLIGHT_S seconds (right mouse held, W, the wheel's speed steps), as
//   a person navigating does: frame interval percentiles, frames over 50 / 100 / 500 ms, the time
//   spent in frames over 50 ms.
// - Play: the editor's Play; the game tab's address is opened in a page of the same browser: time
//   to its first drawn frame and its longest frame on the way.
//
// Record: render-refs/runs/<stamp>-world-builder.json. Not in the gate or CI.
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { expect, test, type BrowserContext, type Page } from "@playwright/test";
import { RENDER_REFS } from "./renderScenes.ts";
import { git } from "./smokePage.ts";
import { WORLD_BUILDER_LEVEL, WORLD_BUILDER_PROJECT_NAME } from "./worldBuilderScene.ts";

const FLIGHT_S = 45;
/** Wheel steps while flying: 5.5 m/s x 1.15^11 ~ 25 m/s. */
const SPEED_STEPS = 11;
const READY_MS = 600_000;
const POSE_KEY = `forge.editor.cameraPose.${encodeURIComponent(`${WORLD_BUILDER_PROJECT_NAME}/${WORLD_BUILDER_LEVEL}`)}`;

interface Pose { position: [number, number, number]; quaternion: [number, number, number, number]; up: [number, number, number] }

function yawPitch(position: [number, number, number], yawDeg: number, pitchDeg: number): Pose {
  const yaw = (yawDeg * Math.PI) / 180, pitch = (pitchDeg * Math.PI) / 180;
  const [sy, cy, sp, cp] = [Math.sin(yaw / 2), Math.cos(yaw / 2), Math.sin(pitch / 2), Math.cos(pitch / 2)];
  // Yaw about Y, then pitch about the camera's X.
  return { position, quaternion: [cy * sp, sy * cp, -sy * sp, cy * cp], up: [0, 1, 0] };
}

/** The World Builder window's first view of a 2 km world, and a low pose over the south-west forest facing north-east. */
const OVERVIEW = yawPitch([0, 700, 300], 0, -40);
const LOW = yawPitch([-800, 45, -800], -135, -8);

/** Frame intervals and Long Animation Frames from the page's first script on. */
function installFrameLog(): void {
  const log = { gaps: [] as number[], loaf: [] as { start: number; duration: number; blocking: number }[], from: 0 };
  (window as unknown as { __frames: typeof log }).__frames = log;
  try {
    new PerformanceObserver((list) => {
      for (const entry of list.getEntries()) {
        const frame = entry as PerformanceEntry & { blockingDuration?: number };
        log.loaf.push({ start: frame.startTime, duration: frame.duration, blocking: frame.blockingDuration ?? 0 });
      }
    }).observe({ type: "long-animation-frame", buffered: true });
  } catch {
    // No Long Animation Frames: the intervals alone.
  }
  let last = 0;
  const tick = (now: number): void => {
    if (last) log.gaps.push(now - last);
    last = now;
    requestAnimationFrame(tick);
  };
  requestAnimationFrame(tick);
}

async function framesSince(page: Page, from: number) {
  return page.evaluate((start) => {
    const log = (window as unknown as { __frames: { gaps: number[]; loaf: { start: number; duration: number; blocking: number }[] } }).__frames;
    return { gaps: log.gaps.slice(start), loaf: log.loaf };
  }, from);
}

const frameCount = (page: Page) => page.evaluate(() => (window as unknown as { __frames: { gaps: number[] } }).__frames.gaps.length);

function stats(gaps: readonly number[]) {
  const sorted = [...gaps].sort((a, b) => a - b);
  const quantile = (q: number) => sorted.length ? sorted[Math.min(sorted.length - 1, Math.ceil(q * sorted.length) - 1)]! : 0;
  const over = (ms: number) => gaps.filter((gap) => gap > ms);
  const round = (value: number) => Math.round(value * 10) / 10;
  return {
    frames: gaps.length, median: round(quantile(0.5)), p95: round(quantile(0.95)), p99: round(quantile(0.99)), max: round(sorted.at(-1) ?? 0),
    over50: over(50).length, over100: over(100).length, over500: over(500).length,
    /** Time spent in frames over 50 ms: how long the view stood still, ms. */
    frozenMs: Math.round(over(50).reduce((sum, gap) => sum + gap, 0)),
    totalMs: Math.round(gaps.reduce((sum, gap) => sum + gap, 0)),
  };
}

async function openEditor(context: BrowserContext, pose: Pose) {
  const page = await context.newPage();
  await page.addInitScript(({ key, value }) => { try { localStorage.setItem(key, value); } catch { /* the default framing */ } }, { key: POSE_KEY, value: JSON.stringify(pose) });
  const started = Date.now();
  await page.goto(`/?editor&level=${encodeURIComponent(WORLD_BUILDER_LEVEL)}`);
  await expect(page.getByTestId("forge-editor")).toHaveAttribute("data-editor-ready", "1", { timeout: READY_MS });
  const editorReadyMs = Date.now() - started;
  const canvas = page.getByTestId("forge-canvas");
  await expect(canvas).toHaveAttribute("data-forge-ready", "1", { timeout: READY_MS });
  const drawnMs = Date.now() - started;
  await expect(canvas).toHaveAttribute("data-forge-backend", "webgpu");
  return { page, editorReadyMs, drawnMs };
}

test("World Builder world: editor open, a low flight and Play", async ({ browser }) => {
  test.setTimeout(1_800_000);
  const context = await browser.newContext({ viewport: { width: 1600, height: 900 }, deviceScaleFactor: 1 });
  await context.addInitScript(installFrameLog);

  // Open, looking over the world.
  const overview = await openEditor(context, OVERVIEW);
  const open = { editorReadyMs: overview.editorReadyMs, drawnMs: overview.drawnMs, frames: stats((await framesSince(overview.page, 0)).gaps) };
  await overview.page.close();

  // Low flight.
  const low = await openEditor(context, LOW);
  const page = low.page;
  await page.waitForTimeout(3000);
  const canvas = page.getByTestId("forge-canvas");
  const box = (await canvas.boundingBox())!;
  const [cx, cy] = [box.x + box.width / 2, box.y + box.height / 2];
  await page.mouse.move(cx, cy);
  await page.mouse.down({ button: "right" });
  for (let step = 0; step < SPEED_STEPS; step += 1) await page.mouse.wheel(0, -100);
  const from = await frameCount(page);
  await page.keyboard.down("KeyW");
  const until = Date.now() + FLIGHT_S * 1000;
  for (let i = 0; Date.now() < until; i += 1) {
    await page.mouse.move(cx + Math.sin(i / 40) * 3, cy);
    await page.waitForTimeout(100);
  }
  await page.keyboard.up("KeyW");
  const flight = stats((await framesSince(page, from)).gaps);
  await page.mouse.up({ button: "right" });

  // Play: the game tab's address, opened in a page of this browser.
  const popup = context.waitForEvent("page");
  await page.getByTestId("editor-play").click();
  const game = await popup;
  await game.waitForURL(/[?&]play=/, { timeout: 120_000 });
  const playUrl = game.url();
  await game.close();
  await page.close();
  const played = await context.newPage();
  const started = Date.now();
  await played.goto(playUrl);
  await expect(played.locator("canvas[data-forge-ready='1']")).toHaveCount(1, { timeout: READY_MS });
  const play = { readyMs: Date.now() - started, frames: stats((await framesSince(played, 0)).gaps) };
  await context.close();

  const record = {
    schema: 1, date: new Date().toISOString(), commit: git(["rev-parse", "HEAD"]), dirty: git(["status", "--porcelain"]) !== "",
    level: WORLD_BUILDER_LEVEL, size: process.env.FORGE_WB_SIZE ?? "medium", flightSeconds: FLIGHT_S, open, flight, play,
  };
  console.log(JSON.stringify(record, null, 2));
  mkdirSync(join(RENDER_REFS, "runs"), { recursive: true });
  const stamp = new Date().toISOString().replace(/[:.]/g, "-");
  writeFileSync(join(RENDER_REFS, "runs", `${stamp}-world-builder.json`), `${JSON.stringify(record, null, 2)}\n`);
});
