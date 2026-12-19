// node tests/smoke/yuzey/paintGpu.mjs [Yüzey.0 run]
import assert from "node:assert/strict";
import { cp, mkdir, mkdtemp, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { prepareStarter } from "../pri/prepare.mjs";
import { openSmokeLevel } from "../smokePage.ts";
import { moveAndSettle, requireWebGpu, watchPageErrors, withCaptureBrowser } from "../tge/shared.mjs";
import { prepareControls } from "./controls.mjs";

const level = "content/levels/SurfaceFlat";
await mkdir(".forge-cache", { recursive: true });
const run = await mkdtemp(resolve(".forge-cache/yuzey3-gpu-"));
console.log(run);
const project = await prepareStarter(run);
if (process.argv[2]) await cp(join(resolve(process.argv[2]), "starter", level), join(project, level), { recursive: true });
else await prepareControls(run);

await withCaptureBrowser(run, async (browser, baseURL) => {
  const page = await browser.newPage({ baseURL, viewport: { width: 1280, height: 720 }, deviceScaleFactor: 1 });
  const errors = watchPageErrors(page);
  const pose = { position: [0, 8, -16.03], target: [0, 0, -15.03] };
  try {
    await openSmokeLevel(page, level, pose);
    const canvas = page.locator("canvas[data-forge-ready='1']");
    const proof = await requireWebGpu(canvas);
    await moveAndSettle(page, pose);
    await page.exposeFunction("capturePaint", name => canvas.screenshot({ path: join(run, name + ".png") }).then(() => true));
    const result = await page.evaluate(async () => (await import("/tests/smoke/yuzey/paintProbe.mjs")).measurePaint());
    await writeFile(join(run, "paintGpu.json"), JSON.stringify({ proof, ...result, errors }, null, 2));
    console.log(result);
    assert.deepEqual(errors, []);
    assert.equal(result.basePatches, result.trailPatches);
    assert.ok(result.gpuTrailPeak > 0.99);
    assert.ok(result.widthError <= 0.02 && result.seamWidthDifference < 0.01 && result.edgeGroups === 0);
    assert.ok(result.shifted.drawn - result.initial.drawn <= 8 && result.afterShiftDiff <= 0.0001);
    assert.ok(result.afterEdit.drawn - result.beforeEdit.drawn < result.initial.drawn);
    assert.ok(result.movingWidths.every(row => row.thresholdCrossings <= 2));
    assert.ok(result.largestCameraStep < 0.02);
    assert.ok(result.farDiff < 0.0001 && result.returnDiff < 0.0001);
    assert.ok(result.coveredRoad < 0.001 && result.coveredRock > 0.99 && result.erasedRock < 0.1);
    assert.ok(result.undoDiff < 0.0001 && result.removeDiff < 0.0001 && result.resetDiff < 0.0001);
  } finally {
    if (errors.length) console.error(errors.slice(0, 3));
  }
});
