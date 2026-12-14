// node tests/smoke/pri/capture.mjs <prepared-run> [--only=PriVillage,Derekavak] [--no-drive]
//
// PRI.0 shots and drive sample for a run `prepare.mjs` made (`.forge-cache/pri/<name>`):
// headed Chrome on real WebGPU, `high`, DPR 1, 1920 x 1080, 16:00 summer clear. Per level: the
// poses of cameras.json (walk, vehicle, village from 40 m, junction, slope, river crossing) to
// `shots/<level>-<pose>.png`, then the chase camera driven along the vehicle road at 25 m/s with
// the page's frame intervals and the renderer's GPU time and draws (`frameMs`, `gpuMs`,
// `drawCalls`). Record: `shots/<level>.json`. Port 5283, or `FORGE_SMOKE_PORT`.
// Not in the gate or CI.
import assert from "node:assert/strict";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { frameWindow, installLoadTiming, loadTiming } from "../measurementPage.ts";
import { gpuMemory, installGpuMemory } from "../gpuMemory.ts";
import { REPO_ROOT, SMOKE_PORT, SMOKE_VIEWPORT } from "../renderPaths.ts";
import { openSmokeLevel } from "../smokePage.ts";
import { digest, moveAndSettle, requireWebGpu, setCaptureEnvironment, settle, stats, watchPageErrors } from "../tge/shared.mjs";
import { REFERENCE_PROJECT, packHashes } from "./prepare.mjs";

async function withBrowser(projectRoot, cacheDir, fn) {
  const { createServer } = await import("vite");
  const { chromium } = await import("playwright");
  process.env.FORGE_PROJECT_ROOT = projectRoot;
  const server = await createServer({ root: REPO_ROOT, configFile: join(REPO_ROOT, "vite.config.ts"),
    configLoader: "native", cacheDir, optimizeDeps: { entries: ["index.html"] },
    server: { host: "127.0.0.1", port: SMOKE_PORT, strictPort: true, watch: { ignored: ["**/.forge-cache/**"] }, hmr: false } });
  try {
    await server.listen();
    const browser = await chromium.launch({ channel: "chrome", headless: false, args: [
      "--disable-gpu-vsync", "--disable-frame-rate-limit", "--disable-backgrounding-occluded-windows",
      "--disable-renderer-backgrounding", "--disable-background-timer-throttling",
    ] });
    try {
      return await fn(browser, server.resolvedUrls.local[0]);
    } finally {
      await browser.close();
    }
  } finally {
    await server.close();
  }
}

/** Moves the camera through `frames` (by distance `s`) over `duration` ms, one step per frame. */
function drive(page, frames, duration) {
  return page.evaluate(async ({ frames, duration }) => {
    const start = performance.now();
    let i = 0, t = 0;
    do {
      const now = await new Promise(requestAnimationFrame);
      t = Math.max(0, Math.min(1, (now - start) / duration));
      const s = frames.at(-1).s * t;
      while (i + 2 < frames.length && frames[i + 1].s < s) i++;
      const a = frames[i], b = frames[i + 1], f = (s - a.s) / (b.s - a.s);
      const mix = (key) => a[key].map((v, k) => v + (b[key][k] - v) * f);
      window.__forgeDev.moveCamera(...mix("position"), mix("target"));
    } while (t < 1);
  }, { frames, duration });
}

async function measureDrive(page, { frames, durationMs }) {
  await moveAndSettle(page, frames[0], true);
  await page.waitForTimeout(10000);
  await settle(page, true);
  const [, sample] = await Promise.all([drive(page, frames, durationMs), frameWindow(page, durationMs)]);
  assert.ok(sample.visible && sample.intervals.length > 1 && sample.witnesses.length > 1);
  assert.ok(sample.witnesses.every((w) => w.quality === "high" && w.adaptive === false));
  const counters = ["gpuMs", "drawCalls", "renderSubmitMs", "jsHeapBytes"];
  return { durationMs: sample.durationMs, frameMs: stats(sample.intervals),
    ...Object.fromEntries(counters.map((key) => [key, stats(sample.witnesses.map((w) => w[key]).filter(Number.isFinite))])) };
}

async function captureLevel(browser, baseURL, name, scene, fov, out, withDrive) {
  const page = await browser.newPage({ baseURL, viewport: SMOKE_VIEWPORT, deviceScaleFactor: 1 });
  const errors = watchPageErrors(page);
  page.on("console", (msg) => {
    if (msg.type() === "warning" && /paints with its colour|missing asset|failed to load/i.test(msg.text())) errors.push(msg.text());
  });
  try {
    await installLoadTiming(page);
    await installGpuMemory(page);
    await openSmokeLevel(page, scene.level, scene.poses[0]);
    const canvas = page.locator("canvas[data-forge-ready='1']");
    const proof = await requireWebGpu(canvas);
    assert.equal(await page.evaluate(() => devicePixelRatio), 1);
    await page.evaluate((v) => window.__forgeDev.cameraFov(v), fov);
    const environment = await setCaptureEnvironment(page);
    const info = { level: scene.level, proof, environment, readyMs: (await loadTiming(page)).readyMs,
      browser: browser.version(), viewport: SMOKE_VIEWPORT, fov, shots: [], errors };
    for (const pose of scene.poses) {
      await moveAndSettle(page, pose, true);
      const file = `${name}-${pose.id}.png`;
      const png = await canvas.screenshot({ path: join(out, file), timeout: 45000 });
      assert.equal(png.readUInt32BE(16), SMOKE_VIEWPORT.width);
      assert.equal(png.readUInt32BE(20), SMOKE_VIEWPORT.height);
      info.shots.push({ file, pose: pose.id, road: pose.road, hash: digest(png) });
    }
    console.log(name, info.shots.length, "shots");
    if (withDrive && scene.drive) {
      info.drive = { road: scene.drive.road, metres: scene.drive.metres, ...await measureDrive(page, scene.drive) };
      console.log(name, "drive frame p95", info.drive.frameMs.p95, "gpu median", info.drive.gpuMs?.median, "draws median", info.drive.drawCalls?.median);
    }
    const memory = await gpuMemory(page);
    info.gpuPeakBytes = memory.peakBytes;
    info.resourceErrors = Number(await canvas.getAttribute("data-forge-resource-errors"));
    await writeFile(join(out, `${name}.json`), JSON.stringify(info, null, 2));
    assert.equal(info.resourceErrors, 0);
    assert.deepEqual(info.errors, []);
  } finally {
    await page.close();
  }
}

export async function capture() {
  const run = resolve(process.argv[2]);
  const only = process.argv.find((a) => a.startsWith("--only="))?.slice(7).split(",");
  const withDrive = !process.argv.includes("--no-drive");
  const cameras = JSON.parse(await readFile(join(run, "cameras.json"), "utf8"));
  const generation = JSON.parse(await readFile(join(run, "generation.json"), "utf8"));
  assert.deepEqual(await packHashes(), generation.packs, "pack content changed since prepare");
  const out = join(run, "shots");
  await mkdir(out, { recursive: true });
  for (const [name, scene] of Object.entries(cameras.scenes)) {
    if (only && !only.includes(name)) continue;
    const projectRoot = scene.project === "reference" ? REFERENCE_PROJECT : join(run, "starter");
    console.log("Opening", name);
    await withBrowser(projectRoot, join(run, `vite-${scene.project}`), (browser, baseURL) =>
      captureLevel(browser, baseURL, name, scene, cameras.fov, out, withDrive));
  }
}

if (import.meta.main) await capture();
