// node tests/smoke/tge/capture.mjs <directory printed by prepare.mjs>
import assert from "node:assert/strict";
import { readFile, mkdir, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { SMOKE_VIEWPORT } from "../renderPaths.ts";
import { git, openSmokeLevel } from "../smokePage.ts";
import { frameWindow, installLoadTiming, loadTiming } from "../measurementPage.ts";
import { gpuMemory, installGpuMemory } from "../gpuMemory.ts";
import { routeDeltaX } from "./poses.mjs";
import { moveAndSettle, requireWebGpu, settle, watchPageErrors, withCaptureBrowser } from "./shared.mjs";

assert.ok(process.argv[2], "supply the prepared directory");
const run = resolve(process.argv[2]);
const generation = JSON.parse(await readFile(join(run, "generation.json"), "utf8"));
const output = join(run, "capture-" + new Date().toISOString().replace(/[:.]/g, "-"));
await mkdir(output);

function stats(values) {
  if (!values.length) return null;
  const sorted = [...values].sort((a,b) => a-b);
  const percentile = p => sorted[Math.ceil(sorted.length*p)-1];
  return { samples: sorted.length, mean: values.reduce((a,b) => a+b, 0)/values.length,
    median: percentile(.5), p95: percentile(.95), p99: percentile(.99), max: sorted.at(-1) };
}

await withCaptureBrowser(run, async (browser, baseURL) => {
  const report = { commit: git(["rev-parse", "HEAD"]), browser: browser.version(),
    viewport: SMOKE_VIEWPORT, warmupMs: 10000, routeMs: 15000, routeDeltaX, cases: [] };
  for (const scene of generation.scenes) for (const cover of ["covered", "bare"]) {
    const level = cover === "covered" ? scene.level : scene.bareLevel;
    const page = await browser.newPage({ baseURL, viewport: SMOKE_VIEWPORT, deviceScaleFactor: 1 });
    const errors = watchPageErrors(page);
    await installLoadTiming(page);
    await installGpuMemory(page);
    await openSmokeLevel(page, level, scene.poses[0]);
    const canvas = page.locator("canvas[data-forge-ready='1']");
    const proof = await requireWebGpu(canvas);
    const readyMs = (await loadTiming(page)).readyMs;
    await page.evaluate(() => {
      const dev = window.__forgeDev;
      dev.setHour(12); dev.setSeason("summer"); dev.setWeather("clear");
      dev.setSurface({ snowCoverage: 0, wetness: 0 });
    });
    const screenshots = [];
    for (const pose of scene.poses) {
      await moveAndSettle(page, pose, cover === "covered");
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
});
