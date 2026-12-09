// The editor and Play on a World Builder world (measure:world-builder; the config builds the world).
// Three parts, each with the page's own frame intervals (rAF) and Long Animation Frames:
//
// - Open: the editor opens the level looking over all of it (the pose the World Builder window
//   stores): time to the editor's ready signal, to the first drawn frame (`data-forge-ready`), the
//   longest frame and the time spent in frames over 50 ms.
// - Flight: the editor opens again low over the south-west forest and flies across the world toward
//   the north-east at ~25 m/s for FLIGHT_S seconds (right mouse held, W, the wheel's speed steps), as
//   a person navigating does: frame interval percentiles, frames over 50 / 100 / 500 ms, the time
//   spent in frames over 50 ms. Per frame over 50 ms (P0): the pipelines, modules and resources made
//   and the bytes uploaded in it (gpuApiLog.ts), and the long animation frames over it with their
//   scripts (what ran: the frame callback, a promise continuation, a timer; none: the page waited on
//   the GPU). `compiles`: every pipeline and module made while flying.
// - Play: the editor's Play; the game tab's address is opened in a page of the same browser: time
//   to its first drawn frame and its longest frame on the way.
//
// Record: render-refs/runs/<stamp>-world-builder.json. Not in the gate or CI.
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { expect, test, type BrowserContext, type Page } from "@playwright/test";
import { installGpuApiLog, type GpuApiEvent } from "./gpuApiLog.ts";
import { RENDER_REFS } from "./renderScenes.ts";
import { git } from "./smokePage.ts";
import { WORLD_BUILDER_LEVEL, WORLD_BUILDER_PROJECT_NAME } from "./worldBuilderScene.ts";

const FLIGHT_S = 45;
/** FORGE_WB_SHADERS=1: every shader module's WGSL by its hash (the record's `compiles` labels), `<stamp>-world-builder-shaders.json`. */
const SHADERS = process.env.FORGE_WB_SHADERS === "1";
/** FORGE_WB_TRACE=<seconds>: a Chrome trace (GPU process included) of the flight's first seconds, `<stamp>-world-builder-flight.trace.json`. */
const TRACE_S = Number(process.env.FORGE_WB_TRACE ?? 0);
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
interface LongFrameScriptEntry { startTime: number; duration: number; invoker: string; sourceFunctionName: string; sourceURL: string; sourceCharPosition: number }
interface LongFrame { start: number; duration: number; blocking: number; renderStart: number; scripts: { start: number; ms: number; invoker: string; source: string }[] }

function installFrameLog(): void {
  const log = { gaps: [] as number[], ends: [] as number[], loaf: [] as LongFrame[], from: 0 };
  (window as unknown as { __frames: typeof log }).__frames = log;
  try {
    new PerformanceObserver((list) => {
      for (const entry of list.getEntries()) {
        const frame = entry as PerformanceEntry & { blockingDuration?: number; renderStart?: number; scripts?: readonly LongFrameScriptEntry[] };
        log.loaf.push({
          start: frame.startTime, duration: frame.duration, blocking: frame.blockingDuration ?? 0, renderStart: frame.renderStart ?? 0,
          // What ran: the rAF callback, a promise continuation, a timer, a worker message; where it came from.
          scripts: (frame.scripts ?? []).map((script) => ({
            start: script.startTime, ms: script.duration, invoker: script.invoker,
            source: `${script.sourceFunctionName} ${script.sourceURL.split("/").pop()?.split("?")[0] ?? ""}:${script.sourceCharPosition}`,
          })),
        });
      }
    }).observe({ type: "long-animation-frame", buffered: true });
  } catch {
    // No Long Animation Frames: the intervals alone.
  }
  let last = 0;
  const tick = (now: number): void => {
    if (last) { log.gaps.push(now - last); log.ends.push(now); }
    last = now;
    requestAnimationFrame(tick);
  };
  requestAnimationFrame(tick);
}

async function framesSince(page: Page, from: number) {
  return page.evaluate((start) => {
    const log = (window as unknown as { __frames: { gaps: number[]; ends: number[]; loaf: LongFrame[] } }).__frames;
    return { gaps: log.gaps.slice(start), ends: log.ends.slice(start), loaf: log.loaf };
  }, from);
}

/**
 * The frames over 50 ms and what the page asked of WebGPU inside each (gpuApiLog.ts): pipelines
 * (sync / async), shader modules, textures, buffers, bind groups and bytes written. A long frame
 * with none of these is GPU-process or script time of another kind.
 */
async function hitchCauses(page: Page, frames: { gaps: number[]; ends: number[]; loaf: LongFrame[] }) {
  const intervals = frames.gaps.flatMap((gap, index) => {
    const end = frames.ends[index]!;
    return gap > 50 ? [{ start: end - gap, end, gap }] : [];
  });
  const eventsByInterval = await page.evaluate((ranges) => {
    const events = (window as unknown as { __pipelines?: GpuApiEvent[] }).__pipelines ?? [];
    // In a large world the resource log is too large to serialize in full through Playwright.
    return ranges.map(({ start, end }) => events.filter((event) => event.at >= start && event.at < end));
  }, intervals);
  const round = (value: number) => Math.round(value * 10) / 10;
  return intervals.map(({ start, end, gap }, index) => {
    const inside = eventsByInterval[index]!;
    const count = (name: string) => inside.filter((event) => event.name === name).length;
    return {
      at: round(start), ms: round(gap),
      syncRender: count("createRenderPipeline"), asyncRender: count("createRenderPipelineAsync"),
      syncCompute: count("createComputePipeline"), modules: count("createShaderModule"),
      textures: count("createTexture"), buffers: count("createBuffer"), bindGroups: count("createBindGroup"),
      uploadKiB: Math.round(inside.filter((event) => event.name.startsWith("write") || event.name.startsWith("copy")).reduce((sum, event) => sum + (event.bytes ?? 0), 0) / 1024),
      // The main thread's long frames over the interval (none: it waited on the GPU or compositor), times from its start.
      longFrames: frames.loaf.filter((frame) => frame.start < end && frame.start + frame.duration > start).map((frame) => ({
        at: round(frame.start - start), ms: round(frame.duration), blocking: round(frame.blocking), render: round(frame.renderStart - start),
        scripts: frame.scripts.filter((script) => script.ms >= 2).map((script) => `${round(script.start - start)} +${round(script.ms)} ${script.invoker} ${script.source}`),
      })),
    };
  });
}

/** The pipelines and shader modules made while flying: when asked, how long until they settled, what. */
async function flightCompiles(page: Page, frames: { gaps: number[]; ends: number[] }) {
  const start = (frames.ends[0] ?? 0) - (frames.gaps[0] ?? 0), end = frames.ends.at(-1) ?? 0;
  const round = (value: number) => Math.round(value * 10) / 10;
  const events = await page.evaluate(([from, to]) => {
    const log = (window as unknown as { __pipelines?: GpuApiEvent[] }).__pipelines ?? [];
    return log.filter((event) => event.at >= from && event.at < to && /Pipeline|ShaderModule/.test(event.name));
  }, [start, end] as const);
  return events.map((event) => ({ at: round(event.at), ms: round(event.ms), name: event.name, label: event.label }));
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
  await context.addInitScript(installGpuApiLog);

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
  const tracing = TRACE_S > 0;
  if (tracing) {
    await browser.startTracing(page, { categories: ["blink.user_timing", "gpu", "gpu.service", "dawn", "disabled-by-default-gpu.dawn", "gpu.dawn", "disabled-by-default-gpu.service", "toplevel", "viz", "v8.execute"] });
  }
  const traceStamp = new Date().toISOString().replace(/[:.]/g, "-");
  await page.evaluate(() => performance.mark("forge-flight-start"));
  const from = await frameCount(page);
  await page.keyboard.down("KeyW");
  const flightStart = Date.now();
  const until = flightStart + FLIGHT_S * 1000;
  let traced = !tracing;
  for (let i = 0; Date.now() < until; i += 1) {
    await page.mouse.move(cx + Math.sin(i / 40) * 3, cy);
    await page.waitForTimeout(100);
    if (!traced && Date.now() - flightStart > TRACE_S * 1000) {
      traced = true;
      const buffer = await browser.stopTracing();
      mkdirSync(join(RENDER_REFS, "runs"), { recursive: true });
      writeFileSync(join(RENDER_REFS, "runs", `${traceStamp}-world-builder-flight.trace.json`), buffer);
    }
  }
  await page.keyboard.up("KeyW");
  const shaders = SHADERS ? await page.evaluate(() => Object.fromEntries((window as unknown as { __shaderSources: Map<string, string> }).__shaderSources)) : null;
  const flown = await framesSince(page, from);
  const flight = { ...stats(flown.gaps), hitches: await hitchCauses(page, flown), compiles: await flightCompiles(page, flown) };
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
    level: WORLD_BUILDER_LEVEL, size: process.env.FORGE_WB_SIZE ?? "2km", flightSeconds: FLIGHT_S, open, flight, play,
  };
  console.log(JSON.stringify(record, null, 2));
  mkdirSync(join(RENDER_REFS, "runs"), { recursive: true });
  const stamp = new Date().toISOString().replace(/[:.]/g, "-");
  writeFileSync(join(RENDER_REFS, "runs", `${stamp}-world-builder.json`), `${JSON.stringify(record, null, 2)}\n`);
  if (shaders) writeFileSync(join(RENDER_REFS, "runs", `${stamp}-world-builder-shaders.json`), JSON.stringify(shaders));
});
