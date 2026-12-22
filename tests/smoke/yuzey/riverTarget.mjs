// FORGE_SMOKE_PORT=... node tests/smoke/yuzey/riverTarget.mjs <run of riverWaterPrepare.mjs> <label> [variant ...]
// The RiverValley frame closest to the river's visual target (Y8-K9), headed Chrome, real WebGPU, High. Writes
// <run>/<label>/<pose>-<variant>.png and target.png: the target, `before` and `after` side by side. The target is
// a local file (FORGE_RIVER_TARGET); without it the sheet holds the two shots. `before` is shot once and kept.
import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { homedir } from "node:os";
import { join, resolve } from "node:path";
import { createBriefTerrain, naturalLandscape } from "../../../src/engine/worldbuilder/briefTerrain.ts";
import { riverDistances } from "../../../src/engine/worldbuilder/riverBed.ts";
import { normalizeWorldBrief } from "../../../src/engine/worldbuilder/worldBrief.ts";
import { openSmokeLevel } from "../smokePage.ts";
import { moveAndSettle, requireWebGpu, setCaptureEnvironment, watchPageErrors, withCaptureBrowser } from "../tge/shared.mjs";

const [directory, label, ...only] = process.argv.slice(2);
assert.ok(directory && label);
const run = resolve(directory), output = join(run, label), kept = join(run, "before");
await mkdir(output, { recursive: true });
await mkdir(kept, { recursive: true });
const target = process.env.FORGE_RIVER_TARGET ?? join(homedir(), "Desktop/Referans Görseller/river/Hedef Görsel Kalite/RDR2 nehir vadisi.png");
const poses = await framePoses();
const file = (pose, variant) => join(variant === "before" ? kept : output, `${pose}-${variant}.png`);
const variants = (only.length ? only : ["before", "after"]).filter(v => v !== "before" || poses.some(p => !existsSync(file(p.id, v))));

await withCaptureBrowser(run, async (browser, baseURL) => {
  await Promise.all(variants.map(async variant => {
    const page = await browser.newPage({ baseURL, viewport: poses[0].size, deviceScaleFactor: 1 });
    const errors = watchPageErrors(page);
    await openSmokeLevel(page, `content/levels/RiverValley-${variant}`, poses[0]);
    const canvas = page.locator("canvas[data-forge-ready='1']");
    await requireWebGpu(canvas);
    await setCaptureEnvironment(page);
    for (const pose of poses) {
      await page.setViewportSize(pose.size);
      await moveAndSettle(page, pose, true);
      await plantsSettled(page);
      await writeFile(file(pose.id, variant), await canvas.screenshot({ timeout: 45000 }));
    }
    assert.equal(await canvas.getAttribute("data-forge-resource-errors"), "0");
    assert.deepEqual(errors, []);
    await page.close();
  }));
  const page = await browser.newPage({ viewport: { width: 2400, height: 1020 } });
  const sheet = async (name, entries, columns) => {
    const images = await Promise.all(entries.filter(([, path]) => existsSync(path)).map(async ([title, path]) =>
      `<figure><img src="data:image/png;base64,${(await readFile(path)).toString("base64")}"><figcaption>${title}</figcaption></figure>`));
    await page.setContent(`<style>body{margin:0;display:grid;gap:4px;grid-template-columns:repeat(${columns},1fr);font:18px sans-serif}
      figure{margin:0;position:relative}img{width:100%;display:block}figcaption{position:absolute;top:8px;left:8px;background:#000b;color:#fff;padding:4px 10px}</style>${images.join("")}`);
    await page.screenshot({ path: join(output, name), fullPage: true });
  };
  await sheet("target.png", [["Hedef (RDR 2)", target], ["Önce", file("target", "before")], ["Sonra", file("target", "after")]], existsSync(target) ? 3 : 2);
  await sheet("close.png", poses.slice(1).flatMap(p => [["Önce · " + p.id, file(p.id, "before")], ["Sonra · " + p.id, file(p.id, "after")]]), 2);
}, { cache: "vite-shots" });
console.log(output);

/** After a jump the ring replans some frames later and reads as settled until then: wait for it to stop changing. */
async function plantsSettled(page) {
  await page.evaluate(async () => {
    let last = "", since = 0, frames = 0;
    for (const end = performance.now() + 45000; performance.now() < end;) {
      await new Promise(requestAnimationFrame);
      const ring = await window.__forgeDev.gpuDriven.level();
      const now = `${ring?.cells}/${ring?.instances}/${ring?.pending}`;
      if (now !== last || ring?.pending) { last = now; since = performance.now(); frames = 0; }
      else if (++frames >= 45 && performance.now() - since > 1500) return;
    }
    throw new Error("the plants did not settle");
  });
}

/** Metres along the course, across it (downstream right) and over the water; the course is the same in every version. */
async function framePoses() {
  const doc = JSON.parse(await readFile(join(run, "starter/content/levels/RiverValley-before/RiverValley-before.worldbrief.json"), "utf8"));
  const [{ points, surface }] = createBriefTerrain(naturalLandscape(normalizeWorldBrief(doc.data).brief)).courses;
  const arc = riverDistances(points);
  const at = (d, side = 0, up = 0) => {
    const i = Math.max(1, arc.findIndex(v => v >= d)), [x, z] = points[i], [u, w] = points[i - 1];
    const length = Math.hypot(x - u, z - w);
    return [x - (z - w) / length * side, surface[i] + up, z + (x - u) / length * side];
  };
  const portrait = { width: 1270, height: 1620 }, wide = { width: 1920, height: 1080 };
  const mean = [0, 1, 2].map(k => Array.from({ length: 13 }, (_, i) => at(800 + 10 * i)[k]).reduce((a, b) => a + b) / 13);
  const look = at(1010);
  return [
    { id: "target", size: portrait, position: [mean[0] - (look[0] - mean[0]) * .25, at(840)[1] + 43, mean[2] - (look[2] - mean[2]) * .25], target: look },
    { id: "low", size: wide, position: at(885, 15, 7), target: at(930, -2) },
    { id: "bank", size: wide, position: at(925, -13, 2.6), target: at(945, 6) },
  ];
}
