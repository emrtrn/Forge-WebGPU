// FORGE_SMOKE_PORT=... node tests/smoke/yuzey/riverReview.mjs <run of riverWaterPrepare.mjs> <label> [night bridge motion]
// Yuzey.8.5 on RiverValley, headed Chrome, real WebGPU, High 1080p. FORGE_RIVER_VARIANTS (after) picks the levels.
// - night: the target's bend from above and from the bank at 22:00 and 05:30.
// - bridge: from the water, towards and under two bridges, day and night.
// - motion: 40 stepped frames (60 Hz) with the camera still, walking the bank at 4 m/s and flying at 14 m/s. The
//   same points of the water are followed from frame to frame: how much their luminance jumps beyond what the
//   still camera sees is what the camera's own movement adds. motion.json, and a strip of crops to look at.
import assert from "node:assert/strict";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import sharp from "sharp";
import { createBriefTerrain, naturalLandscape } from "../../../src/engine/worldbuilder/briefTerrain.ts";
import { riverDistances } from "../../../src/engine/worldbuilder/riverBed.ts";
import { riverShapeAt } from "../../../src/engine/worldbuilder/riverShape.ts";
import { normalizeWorldBrief } from "../../../src/engine/worldbuilder/worldBrief.ts";
import { SMOKE_VIEWPORT } from "../renderPaths.ts";
import { openSmokeLevel } from "../smokePage.ts";
import { moveAndSettle, plantsSettled, requireWebGpu, setCaptureEnvironment, stats, watchPageErrors, withCaptureBrowser } from "../tge/shared.mjs";

const [directory, label, ...only] = process.argv.slice(2);
assert.ok(directory && label);
const run = resolve(directory), output = join(run, label);
await mkdir(output, { recursive: true });
const parts = only.length ? only : ["night", "bridge", "motion"];
const variants = process.env.FORGE_RIVER_VARIANTS?.split(",") ?? ["after"];
const doc = JSON.parse(await readFile(join(run, "starter/content/levels/RiverValley-after/RiverValley-after.worldbrief.json"), "utf8"));
const [{ points, surface, shape }] = createBriefTerrain(naturalLandscape(normalizeWorldBrief(doc.data).brief)).courses;
const arc = riverDistances(points);
/** Metres along the course, across it (downstream right) and over the water. */
const at = (d, side = 0, up = 0) => {
  const i = Math.max(1, arc.findIndex(v => v >= d)), [x, z] = points[i], [u, w] = points[i - 1];
  const t = (d - arc[i - 1]) / (arc[i] - arc[i - 1]), length = Math.hypot(x - u, z - w);
  return [u + (x - u) * t - (z - w) / length * side, surface[i - 1] + (surface[i] - surface[i - 1]) * t + up, w + (z - w) * t + (x - u) / length * side];
};
const nearest = (x, z) => arc[points.reduce((best, p, i) => Math.hypot(p[0] - x, p[1] - z) < Math.hypot(points[best][0] - x, points[best][1] - z) ? i : best, 0)];
const aerial = { id: "aerial", position: at(840, 0, 43), target: at(1010) }, low = { id: "low", position: at(885, 15, 7), target: at(930, -2) };

await withCaptureBrowser(run, async (browser, baseURL) => {
  const motion = {};
  for (const variant of variants) {
    const page = await browser.newPage({ baseURL, viewport: SMOKE_VIEWPORT, deviceScaleFactor: 1 });
    const errors = watchPageErrors(page);
    await openSmokeLevel(page, `content/levels/RiverValley-${variant}`, low);
    const canvas = page.locator("canvas[data-forge-ready='1']");
    await requireWebGpu(canvas);
    await setCaptureEnvironment(page);
    const shot = async (pose, hour) => {
      await page.evaluate(h => window.__forgeDev.setHour(h), hour);
      await moveAndSettle(page, pose, true);
      await plantsSettled(page);
      await writeFile(join(output, `${pose.id}-${hour}-${variant}.png`), await canvas.screenshot({ timeout: 45000 }));
    };
    if (parts.includes("night")) for (const hour of [22, 5.5]) for (const pose of [aerial, low]) await shot(pose, hour);
    if (parts.includes("bridge")) for (const [n, [x, z]] of [[57.1, -112], [65.3, 31.6]].entries()) {
      const d = nearest(x, z);
      await shot({ id: `bridge-${n + 1}`, position: at(d - 17, 0, 1.6), target: at(d + 12, 0, .4) }, 16);
      await shot({ id: `under-${n + 1}`, position: at(d - 2, 2, 1.3), target: at(d + 16, -2, 0) }, 16);
      if (!n) await shot({ id: `bridge-${n + 1}`, position: at(d - 17, 0, 1.6), target: at(d + 12, 0, .4) }, 22);
    }
    if (parts.includes("motion")) motion[variant] = await follow(page, canvas, variant);
    assert.equal(await canvas.getAttribute("data-forge-resource-errors"), "0");
    assert.deepEqual(errors, []);
    await page.close();
  }
  if (parts.includes("motion")) await writeFile(join(output, "motion.json"), JSON.stringify(motion, null, 2) + "\n");
  for (const [variant, paths] of Object.entries(motion)) for (const [path, groups] of Object.entries(paths)) console.log(variant, path, JSON.stringify(groups));
}, { cache: "vite-shots" });
console.log(output);

async function follow(page, canvas, variant) {
  // Water only, clear of the banks; a point every 1.5 m.
  const world = [];
  for (let d = 860; d < 1000; d += 1.5) {
    const s = riverShapeAt(shape, d);
    for (let side = s.leftShore + .6; side < s.rightShore - .6; side += 1.5) world.push(at(d, side));
  }
  const paths = {
    still: () => ({ position: at(885, 12, 2.2), target: at(905, 2) }),
    walk: t => ({ position: at(885 + 4 * t, 12, 2.2), target: at(905 + 4 * t, 2) }),
    fly: t => ({ position: at(840 + 14 * t, 4, 14), target: at(885 + 14 * t) }),
    "fly-still": () => ({ position: at(840, 4, 14), target: at(885) }),
  };
  const result = {};
  await page.evaluate(() => window.__forgeDev.setHour(16));
  for (const [id, pose] of Object.entries(paths)) {
    await page.evaluate(() => window.__forgeDev.resume());
    await moveAndSettle(page, pose(0), true);
    await plantsSettled(page);
    await page.evaluate(() => window.__forgeDev.pause());
    const tracks = world.map(() => []), crops = [];
    for (let f = -6; f < 40; f++) {
      const { position, target } = pose(Math.max(0, f) / 60);
      const pixels = await page.evaluate(async ({ position, target, world }) => {
        const dev = window.__forgeDev;
        dev.moveCamera(...position, target);
        await dev.step(1000 / 60);
        return dev.project(world);
      }, { position, target, world });
      if (f < 0) continue;
      const png = await canvas.screenshot({ timeout: 45000 });
      if (f % 8 === 0 || f === 39) crops.push(await sharp(png).extract({ left: 480, top: 430, width: 960, height: 540 }).resize(640).png().toBuffer());
      const { data, info } = await sharp(png).greyscale().raw().toBuffer({ resolveWithObject: true });
      for (const [i, pixel] of pixels.entries()) {
        const [x, y] = pixel ?? [-1, -1], dx = world[i][0] - position[0], dz = world[i][2] - position[2];
        const inside = x > 3 && y > 3 && x < info.width - 4 && y < info.height - 60;
        tracks[i].push(inside ? { v: patch(data, info, x, y), distance: Math.hypot(dx, dz) } : null);
      }
    }
    await sharp({ create: { width: 1284, height: 1088, channels: 3, background: "#000" } })
      .composite(crops.map((input, i) => ({ input, left: i % 2 * 644, top: Math.floor(i / 2) * 364 })))
      .png().toFile(join(output, `motion-${id}-${variant}.png`));
    // The second difference: a pattern that drifts evenly past a point changes smoothly, a flickering one does not.
    result[id] = [[4, 15], [15, 35], [35, 80]].map(([from, to]) => {
      const jumps = [];
      for (const track of tracks) for (let f = 1; f + 1 < track.length; f++) {
        const [a, b, c] = [track[f - 1], track[f], track[f + 1]];
        if (a && b && c && b.distance >= from && b.distance < to) jumps.push(Math.abs(a.v - 2 * b.v + c.v) / 2);
      }
      const s = stats(jumps);
      return s && { metres: `${from}-${to}`, samples: s.samples, mean: +s.mean.toFixed(2), p95: +s.p95.toFixed(2), p99: +s.p99.toFixed(2) };
    }).filter(Boolean);
  }
  await page.evaluate(() => window.__forgeDev.resume());
  return result;
}

/** Mean of 3 x 3 pixels round a point between pixels. */
function patch(data, { width, channels }, x, y) {
  const i = Math.floor(x), j = Math.floor(y), fx = x - i, fy = y - j;
  let sum = 0;
  for (let v = -1; v <= 1; v++) for (let u = -1; u <= 1; u++) {
    const read = (a, b) => data[((j + v + b) * width + i + u + a) * channels];
    sum += (1 - fy) * ((1 - fx) * read(0, 0) + fx * read(1, 0)) + fy * ((1 - fx) * read(0, 1) + fx * read(1, 1));
  }
  return sum / 9;
}
