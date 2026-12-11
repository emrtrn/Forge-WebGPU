// node tests/smoke/oceanShoreMeasure.mjs <SurfCoast level folder> <baseline checkout>
// Same Ocean, scene and camera on both code revisions. Alternate the order of 30-frame blocks.
import assert from "node:assert/strict";
import { cp, readFile, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { gpuMemory, installGpuMemory, resetGpuPeak } from "./gpuMemory.ts";
import { SMOKE_PORT, SMOKE_VIEWPORT } from "./renderPaths.ts";
import { git, openSmokeLevel } from "./smokePage.ts";
import { moveAndSettle, prepareStarter, requireWebGpu, setCaptureEnvironment, watchPageErrors,
  withCaptureBrowser, withCaptureServer } from "./tge/shared.mjs";

const [sceneFolder, oldCheckout] = process.argv.slice(2);
assert.ok(sceneFolder && oldCheckout, "Supply the same SurfCoast fixture and an unmodified baseline checkout.");
const baseline = resolve(oldCheckout);
const baselineRevision = git(["-C", baseline, "rev-parse", "HEAD"]);
assert.ok(baselineRevision && baselineRevision !== git(["rev-parse", "HEAD"]));
const { run, projectRoot } = await prepareStarter("ocean-shore-measure-");
const level = "content/levels/SurfCoast";
const folder = join(projectRoot, level);
await cp(resolve(sceneFolder), folder, { recursive: true });
const { actors } = JSON.parse(await readFile(join(folder, "level.json"), "utf8"));
const ocean = actors.find(actor => actor.components.water?.type === "forge.ocean@1");
assert.equal(ocean?.components.water.reflectionMode, "planar");
assert.ok(ocean.components.water.foamStrength > 0, "Measure the authored foam.");
const pose = { position: [-268, 7.8, 9], target: [-278, 0, 0] };
const p95 = series => [...series].sort((a, b) => a - b)[Math.ceil(series.length * 0.95) - 1];
const MiB = bytes => bytes / 1024 ** 2;
const path = join(run, "comparison.json");
console.log(path);

await withCaptureBrowser(run, (browser, currentURL) => withCaptureServer(run, async baselineURL => {
  const prepare = async baseURL => {
    const page = await browser.newPage({ baseURL, viewport: SMOKE_VIEWPORT, deviceScaleFactor: 1 });
    const errors = watchPageErrors(page);
    page.on("console", message => {
      if (message.type() !== "error" && /GPUValidationError|Error while (?:parsing|validating)|Pipeline.*invalid/.test(message.text())) {
        errors.push(message.text());
      }
    });
    await installGpuMemory(page);
    await openSmokeLevel(page, level, pose);
    const canvas = page.locator("canvas[data-forge-ready='1']");
    const backend = await requireWebGpu(canvas);
    await page.waitForFunction(() =>
      JSON.parse(document.querySelector("canvas[data-forge-perf]")?.dataset.forgePerf ?? "{}").pipeline?.includes("smaa"));
    const pipeline = JSON.parse(await canvas.getAttribute("data-forge-perf")).pipeline;
    await page.waitForFunction(async id => (await window.__forgeDev.waterResult(id)) === "Hazır.", ocean.id, { timeout: 60000 });
    await setCaptureEnvironment(page);
    await page.evaluate(() => window.__forgeDev.setHour(12));
    await moveAndSettle(page, pose);
    await page.evaluate(async () => {
      const dev = window.__forgeDev;
      dev.pause();
      for (let frame = 0; frame < 35; frame++) await dev.step(1000 / 60, true);
    });
    await resetGpuPeak(page);
    return { page, errors, backend, pipeline, frames: [] };
  };

  const before = await prepare(baselineURL);
  const after = await prepare(currentURL);
  for (let block = 0; block < 10; block++) {
    for (const scene of block % 2 === 0 ? [before, after] : [after, before]) {
      await scene.page.bringToFront();
      const frames = await scene.page.evaluate(async () => {
        const dev = window.__forgeDev;
        const frames = [];
        for (let frame = 0; frame < 30; frame++) {
          const result = await dev.step(1000 / 60, true);
          frames.push({ render: result.gpuMs, compute: result.computeMs, skyCaptures: result.captures, ran: result.ran });
        }
        return frames;
      });
      assert.ok(frames.every(frame => frame.ran && Number.isFinite(frame.render) && Number.isFinite(frame.compute)));
      scene.frames.push(...frames);
    }
  }
  assert.equal(before.frames.length, 300);
  assert.equal(after.frames.length, 300);
  const stats = async ({ page, frames, backend, pipeline, errors }) => ({
    backend, pipeline, errors, renderP95Ms: p95(frames.map(frame => frame.render)),
    computeP95Ms: p95(frames.map(frame => frame.compute)), totalP95Ms: p95(frames.map(frame => frame.render + frame.compute)),
    skyCaptures: frames.reduce((sum, frame) => sum + frame.skyCaptures, 0),
    planarSources: await page.evaluate(() => window.__forgeDev.planarCaptures()),
    memory: await gpuMemory(page), frames,
  });
  const old = await stats(before);
  const current = await stats(after);
  const difference = after.frames.map((frame, i) => ({
    render: frame.render - before.frames[i].render, compute: frame.compute - before.frames[i].compute,
  }));
  const record = {
    baselineRevision, revision: git(["rev-parse", "HEAD"]), viewport: SMOKE_VIEWPORT, profile: "high", dpr: 1,
    sceneFolder: resolve(sceneFolder), pose, ocean, pairCount: difference.length, sampling: "alternating 30-frame blocks at 60 Hz",
    deltaRenderP95Ms: p95(difference.map(frame => frame.render)),
    deltaComputeP95Ms: p95(difference.map(frame => frame.compute)),
    deltaTotalP95Ms: p95(difference.map(frame => frame.render + frame.compute)),
    deltaLiveMiB: MiB(current.memory.liveBytes - old.memory.liveBytes),
    deltaPeakMiB: MiB(current.memory.peakBytes - old.memory.peakBytes),
    before: old, after: current,
  };
  await writeFile(path, JSON.stringify(record, null, 2));
  assert.deepEqual([...before.errors, ...after.errors], []);
  assert.ok(old.planarSources > 0 && current.planarSources > 0, "Both revisions must hold a planar reflection source.");
  console.log("300 pairs. Coast p95 delta (ms)", record.deltaTotalP95Ms, "live/peak delta (MiB)", record.deltaLiveMiB, record.deltaPeakMiB);
}, { engineRoot: baseline, port: SMOKE_PORT + 1, cache: "vite-baseline" }));
