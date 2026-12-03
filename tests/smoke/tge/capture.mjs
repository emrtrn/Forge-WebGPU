// node tests/smoke/tge/capture.mjs <directory printed by prepare.mjs>
import assert from "node:assert/strict";
import { readFile, mkdir, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { chromium } from "playwright";
import { createServer } from "vite";
import { SMOKE_PORT, SMOKE_VIEWPORT } from "../renderPaths.ts";
import { git, isOptionalHlodMiss, openSmokeLevel } from "../smokePage.ts";
import { frameWindow, installLoadTiming, loadTiming } from "../measurementPage.ts";
import { gpuMemory, installGpuMemory } from "../gpuMemory.ts";
import { routeDeltaX } from "./poses.mjs";

assert.ok(process.argv[2], "supply the prepared directory");
const run = resolve(process.argv[2]);
const generation = JSON.parse(await readFile(join(run, "generation.json"), "utf8"));
const output = join(run, "capture-" + new Date().toISOString().replace(/[:.]/g, "-"));
await mkdir(output);
process.env.FORGE_PROJECT_ROOT = join(run, "starter");
const server = await createServer({ configLoader: "native", cacheDir: join(run, "vite"),
  optimizeDeps: { entries: ["index.html"] },
  server: { host: "127.0.0.1", port: SMOKE_PORT, strictPort: true,
    watch: { ignored: ["**/.forge-cache/**"] }, hmr: false } });

function stats(values) {
  if (!values.length) return null;
  const sorted = [...values].sort((a,b) => a-b);
  const percentile = p => sorted[Math.ceil(sorted.length*p)-1];
  return { samples: sorted.length, mean: values.reduce((a,b) => a+b, 0)/values.length,
    median: percentile(.5), p95: percentile(.95), p99: percentile(.99), max: sorted.at(-1) };
}

async function settle(page, covered) {
  await page.waitForFunction(async covered => {
    const dev = window.__forgeDev;
    if (dev.streaming().cache?.pending || dev.streamingFrame()?.pending) return false;
    if (!covered) return true;
    const ring = await dev.gpuDriven.level();
    return ring && ring.cells > 0 && ring.pending === 0;
  }, covered, { timeout: 90000 });
}

let browser;
try {
  await server.listen();
  browser = await chromium.launch({ channel: "chrome", headless: false, args: [
    "--disable-gpu-vsync", "--disable-frame-rate-limit", "--disable-backgrounding-occluded-windows",
    "--disable-renderer-backgrounding", "--disable-background-timer-throttling",
  ] });
  const report = { commit: git(["rev-parse", "HEAD"]), browser: browser.version(),
    viewport: SMOKE_VIEWPORT, warmupMs: 10000, routeMs: 15000, routeDeltaX, cases: [] };
  for (const scene of generation.scenes) for (const cover of ["covered", "bare"]) {
    const level = cover === "covered" ? scene.level : scene.bareLevel;
    const page = await browser.newPage({ baseURL: server.resolvedUrls.local[0], viewport: SMOKE_VIEWPORT, deviceScaleFactor: 1 });
    const errors = [];
    page.on("pageerror", error => errors.push(error.message));
    page.on("console", message => {
      if (message.type() === "error" && !isOptionalHlodMiss(message)) errors.push(message.text());
    });
    await installLoadTiming(page);
    await installGpuMemory(page);
    await openSmokeLevel(page, level, scene.poses[0]);
    const canvas = page.locator("canvas[data-forge-ready='1']");
    const proof = JSON.parse(await canvas.getAttribute("data-forge-backend-proof"));
    assert.equal(proof?.isWebGPUBackend, true);
    const readyMs = (await loadTiming(page)).readyMs;
    await page.evaluate(() => {
      const dev = window.__forgeDev;
      dev.setHour(12); dev.setSeason("summer"); dev.setWeather("clear");
      dev.setSurface({ snowCoverage: 0, wetness: 0 });
    });
    const screenshots = [];
    for (const pose of scene.poses) {
      await page.evaluate(p => window.__forgeDev.moveCamera(...p.position, p.target), pose);
      await page.waitForTimeout(500);
      await settle(page, cover === "covered");
      await page.waitForTimeout(1200);
      const filename = scene.name + "-" + pose.id + "-" + cover + ".png";
      await canvas.screenshot({ path: join(output, filename), timeout: 45000 });
      screenshots.push(filename);
    }
    const start = scene.poses[0];
    await page.evaluate(p => window.__forgeDev.moveCamera(...p.position, p.target), start);
    await page.waitForTimeout(report.warmupMs);
    await settle(page, cover === "covered");
    // Repeatable 60 m aerial traverse. Camera position and target translate together.
    const route = page.evaluate(({ start, dx, duration }) => new Promise(resolve => {
      const t0 = performance.now();
      const move = now => {
        const t = Math.min(1, Math.max(0, (now-t0)/duration));
        const [x,y,z] = start.position, [tx,ty,tz] = start.target;
        window.__forgeDev.moveCamera(x+dx*t,y,z,[tx+dx*t,ty,tz]);
        if (t < 1) requestAnimationFrame(move); else resolve();
      };
      requestAnimationFrame(move);
    }), { start, dx: report.routeDeltaX, duration: report.routeMs });
    const [frames] = await Promise.all([frameWindow(page, report.routeMs), route]);
    const values = key => frames.witnesses.map(w => w[key]).filter(Number.isFinite);
    assert.ok(frames.visible && frames.witnesses.length > 1 && frames.intervals.length > 1);
    assert.ok(frames.witnesses.every(w => w.quality === "high" && w.adaptive === false));
    assert.equal(await page.evaluate(() => devicePixelRatio), 1);
    assert.equal(Number(await canvas.getAttribute("data-forge-resource-errors")), 0);
    const memory = await gpuMemory(page);
    const row = { level, proof, readyMs, screenshots, frameMs: stats(frames.intervals),
      gpuRollingMs: stats(values("gpuMs")), drawCalls: stats(values("drawCalls")),
      submitMs: stats(values("renderSubmitMs")), heapBytes: stats(values("jsHeapBytes")),
      gpuPeakBytes: memory.peakBytes, gpuUnknownFormats: memory.unknownFormats, errors };
    report.cases.push(row);
    await writeFile(join(output, "measure.json"), JSON.stringify(report, null, 2));
    console.log(level, row.frameMs, errors);
    assert.deepEqual(errors, []);
    await page.close();
  }
  console.log(output);
} finally {
  await browser?.close();
  await server.close();
}
