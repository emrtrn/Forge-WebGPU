// node tests/smoke/yuzey/geometryGpu.mjs [Yüzey.0 run]
// Probe the same vertices as the lit pass, on a disposable two-tile control.
import assert from "node:assert/strict";
import { cp, mkdir, mkdtemp, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { prepareStarter } from "../pri/prepare.mjs";
import { openSmokeLevel } from "../smokePage.ts";
import { moveAndSettle, requireWebGpu, setCaptureEnvironment, watchPageErrors, withCaptureBrowser } from "../tge/shared.mjs";
import { prepareControls } from "./controls.mjs";

const level = "content/levels/SurfaceFlat";
await mkdir(".forge-cache", { recursive: true });
const run = await mkdtemp(resolve(".forge-cache/yuzey2-gpu-"));
console.log(run);
const project = await prepareStarter(run);
if (process.argv[2]) await cp(join(resolve(process.argv[2]), "starter", level), join(project, level), { recursive: true });
else await prepareControls(run);

async function measure() {
  const { taggedTerrainViews } = await import("/src/render/sync/debugTags.ts");
  const { readTerrainHeights } = await import("/src/render/sync/terrainHeightProbe.ts");
  const { terrainVisualSample } = await import("/src/engine/terrain/terrainVisualHeight.ts");
  const { TerrainDeformationRuntime } = await import("/src/engine/terrain/terrainDeformation.ts");
  const { GEOMETRY_CASES: cases, GEOMETRY_SPACINGS } = await import("/tests/smoke/yuzey/geometryCases.mjs");
  const dev = window.__forgeDev;
  const host = dev.host();
  const [{ view, def }] = taggedTerrainViews(host.world.scene);
  const [ox, oy, oz] = def.origin;
  dev.pause();
  dev.setWeatherDrivesSurface(false);
  dev.setSurface({ snowDepth: 0, snowCoverage: 0 });
  const records = [];
  const move = async ([x, z], away = 0) => {
    dev.moveCamera(x + away, 5, z + 7, [x, 0, z]);
    await dev.step(0);
  };
  async function read(id, focus, profile, size = 16, ppm = 8) {
    const { points, pixels, visual: { surface, nodes } } =
      await readTerrainHeights(host.renderer, view, host.camera, focus, size, true, ppm);
    if (points.length !== 3 * pixels) throw new Error(id + " missing pixels " + (pixels - points.length / 3));
    const errors = [];
    let twinMax = 0;
    for (let i = 0; i < points.length; i += 3) {
      const x = points[i], y = points[i + 1], z = points[i + 2];
      const sample = terrainVisualSample(surface, nodes, x - ox, z - oz);
      if (!sample || !Number.isFinite(y + sample.height)) throw new Error(id + " invalid height at " + [x, z]);
      twinMax = Math.max(twinMax, Math.abs(y - oy - sample.height));
      if (profile?.contains(x, z)) errors.push(Math.abs(y - profile.profile(x, z)));
    }
    errors.sort((a, b) => a - b);
    const bed = nodes.find(n => n.x0 <= 20 - ox && n.x0 + n.size > 20 - ox && n.z0 <= -12 - oz && n.z0 + n.size > -12 - oz);
    records.push({ id, pixels, patches: nodes.length, twinMax, samples: errors.length,
      p95: errors[Math.ceil(0.95 * errors.length) - 1], max: errors.at(-1),
      bedSpacing: bed?.size / surface.patchQuads, stitched: nodes.filter(n => n.edgeMorph?.some(Boolean)).length });
    return points;
  }
  const maxDifference = (a, b) => {
    let max = 0;
    for (let i = 1; i < a.length; i += 3) max = Math.max(max, Math.abs(a[i] - b[i]));
    return max;
  };
  const paint = cases.find(c => c.id === "paint");
  await move(paint.focus);
  await read("base", paint.focus);
  view.setSurfaceRegions([paint.createRegion(0.25)]);
  await move(paint.focus);
  await read("paint", paint.focus, paint);
  for (const c of cases.filter(c => c !== paint)) {
    for (const spacing of GEOMETRY_SPACINGS) {
      view.setSurfaceRegions([c.createRegion(spacing)]);
      await move(c.focus);
      if (spacing === 0.25) await window.captureSurface(c.id);
      await read(c.id + "-" + spacing, c.focus, c, 16, 16);
    }
  }
  const fixed = [{ minX: 18, maxX: 23, minZ: -15, maxZ: -10, levels: 2 }];
  const centre = [0, 0];
  view.setSurfaceRegions(cases.map(c => c.createRegion(0.25)), { fixed });
  await move(centre);
  const near = await read("near", centre, null, 80, 4);
  // Move less than the normal selection threshold inside the height fade.
  // Keep culling off between reads so it cannot force a fresh selection.
  await move(centre, 39);
  const fade = await read("fade", centre, null, 4, 8);
  host.camera.position.x += 0.125;
  const step = await read("step", centre, null, 4, 8);
  host.camera.position.x -= 0.125;
  const reverse = await read("reverse", centre, null, 4, 8);
  await move(centre, 96);
  const far = await read("far", centre, null, 80, 4);
  await move(centre);
  const back = await read("back", centre, null, 80, 4);
  const bare = await read("bare", centre);
  dev.setSurface({ snowCoverage: 1, snowDepth: 0.35 });
  await dev.step(0);
  const snow = await read("snow", centre);
  // Controlled wheel grooves in the engine's deformation fields, without a driver.
  const ruts = new TerrainDeformationRuntime({ windowSize: 32, cellSize: 0.125 });
  ruts.step(0, null, [], () => null, undefined, 0.35);
  for (const side of [-0.85, 0.85]) {
    for (let x = -4; x <= 4; x += 0.25) {
      const p = [x, x * 25 / 46 + side];
      ruts.field.stampDisc(p, 0.32, 0.04);
      ruts.snowField.stampDisc(p, 0.32, 0.09);
    }
  }
  view.tracks.sync({ field: () => ruts.field, trail: () => ruts.trail, snowField: () => ruts.snowField,
    snowCoverDepth: () => ruts.coverDepth, rutRipples: () => [], takeDirty: () => [] }, 0);
  const tracked = await read("snow-tracks", centre);
  view.tracks.sync(undefined, 0);
  dev.setSurface({ snowCoverage: 0, snowDepth: 0 });
  view.setSurfaceRegions([]);
  await move(paint.focus);
  await read("reset", paint.focus, paint);
  return { records, returnMax: maxDifference(near, back), awayMax: maxDifference(near, far),
    smallStep: maxDifference(fade, step), reverseMax: maxDifference(fade, reverse),
    snowMax: maxDifference(bare, snow), trackMax: maxDifference(snow, tracked) };
}

await withCaptureBrowser(run, async (browser, baseURL) => {
  const page = await browser.newPage({ baseURL, viewport: { width: 1280, height: 720 }, deviceScaleFactor: 1 });
  const errors = watchPageErrors(page);
  page.on("console", msg => {
    if (/GPUValidationError|Error while parsing WGSL|invalid shader|uncaptured error/i.test(msg.text())) errors.push(msg.text());
  });
  const pose = { position: [0, 5, 7], target: [0, 0, 0] };
  try {
    await openSmokeLevel(page, level, pose);
    const canvas = page.locator("canvas[data-forge-ready='1']");
    const proof = await requireWebGpu(canvas);
    await setCaptureEnvironment(page);
    await moveAndSettle(page, pose);
    await page.exposeFunction("captureSurface", id => canvas.screenshot({ path: join(run, id + ".png") }).then(() => true));
    const result = await page.evaluate(measure);
    await writeFile(join(run, "geometryGpu.json"), JSON.stringify({ proof, ...result, errors }, null, 2));
    console.log(result);
    assert.deepEqual(errors, []);
    const { records } = result;
    const record = id => records.find(r => r.id === id);
    for (const r of records) {
      assert.ok(r.twinMax <= 0.003, r.id + " GPU vs CPU " + r.twinMax);
      if (r.id.endsWith("-0.25") || r.id.endsWith("-0.5")) assert.ok(r.samples > 0 && r.p95 <= 0.02, r.id + " p95 " + r.p95);
    }
    for (const id of ["paint", "reset"]) {
      assert.equal(record(id).patches, record("base").patches);
      assert.equal(record(id).max, 0);
    }
    for (const id of ["near", "far", "back", "snow", "snow-tracks"]) assert.equal(record(id).bedSpacing, 0.5);
    assert.ok(record("near").stitched > 0 && result.awayMax > 0.2);
    assert.equal(result.returnMax, 0);
    assert.ok(result.smallStep > 0 && result.smallStep < 0.005);
    assert.equal(result.reverseMax, 0);
    assert.ok(result.snowMax > 0.1 && result.trackMax > 0.01);
  } finally {
    if (errors.length) console.error(errors.slice(0, 3));
  }
});
