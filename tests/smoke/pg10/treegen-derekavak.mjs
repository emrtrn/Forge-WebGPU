// A paired Derekavak P2 run on a private copy of the reference project.
import assert from "node:assert/strict";
import { copyFile, cp, mkdir, mkdtemp, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { stringifyDocument } from "../../../src/core/index.ts";
import { outputId } from "../../../tools/procgen/outputs.ts";
import { installGpuMemory, gpuMemory, resetGpuPeak } from "../gpuMemory.ts";
import { REFERENCE_PROJECT, REPO_ROOT, SMOKE_VIEWPORT } from "../renderPaths.ts";
import { SMOKE_SCENES } from "../renderScenes.ts";
import { openSmokeLevel } from "../smokePage.ts";
import { requireWebGpu, watchPageErrors, withCaptureBrowser } from "../tge/shared.mjs";

const sourcePath = process.argv[2];
assert.ok(sourcePath, "Pass the forest CLI report");
const read = async path => JSON.parse(await readFile(path, "utf8"));
const source = await read(sourcePath);
const run = await mkdtemp(join(REPO_ROOT, ".forge-cache", "pg10", "treegen-derekavak-"));
const project = join(run, "starter");
await mkdir(project);
for (const folder of ["content", "src"]) await cp(join(REFERENCE_PROJECT, folder), join(project, folder), { recursive: true });
for (const file of ["forge.project.json", "tsconfig.json"]) await copyFile(join(REFERENCE_PROJECT, file), join(project, file));
const dest = join(project, "content", "treegen-benchmark");
await mkdir(dest);
const family = {};
const seasonalPath = process.argv[3];
const seasonal = seasonalPath ? await read(seasonalPath) : null;
const inputs = seasonal ? [["seasonal", "treegen-oak", seasonal.project]]
  : [["game", "english-oak-334", source.project], ["forest", "english-oak-334-forest", source.project]];
if (seasonal) family.reference = null;
for (const [name, stem, fromProject] of inputs) {
  const from = join(fromProject, "content", "trees"), recipe = `${stem}.treegenrecipe.json`;
  await copyFile(join(from, recipe), join(dest, recipe));
  await cp(join(from, stem), join(dest, stem), { recursive: true });
  family[name] = outputId((await read(join(dest, recipe))).id, "treegen/family");
}
console.log(run);

const broadleafTypes = ["ast_a75e79d09827ed1083cbee6e91599e19", "ast_fd9c3ba18eeb4eda2821b6c5d9c05064", "ast_210cff335f9f9f31601eb1a0278e1e3d"];
const scene = SMOKE_SCENES.find(scene => scene.id === "derekavak");
const pose = scene.poses.find(pose => pose.id === "p2");
const count = 180;
function percentiles(values) {
  assert.ok(values.every(Number.isFinite), "Missing GPU timing");
  const sorted = values.toSorted((a, b) => a - b);
  return { mean: values.reduce((sum, value) => sum + value, 0) / values.length,
    p50: sorted[Math.ceil(sorted.length * 0.5) - 1], p95: sorted[Math.ceil(sorted.length * 0.95) - 1] };
}
const variants = await withCaptureBrowser(run, async (browser, baseURL) => {
  const results = [];
  for (const [name, id] of Object.entries(family)) {
    const page = await browser.newPage({ baseURL, viewport: SMOKE_VIEWPORT });
    await installGpuMemory(page);
    const errors = watchPageErrors(page);
    await openSmokeLevel(page, scene.level, pose);
    const canvas = page.locator("canvas[data-forge-ready='1']");
    const backend = await requireWebGpu(canvas);
    assert.ok(backend.timestampQuery);
    await page.evaluate(async ({ types, family }) => {
      const dev = window.__forgeDev;
      if (family) for (const type of types) await dev.foliageType(type, { family, prototype: 0 });
      dev.setSeason("summer");
    }, { types: broadleafTypes, family: id });
    let ring, last = "", stable = 0;
    for (let i = 0; i < 120 && stable < 3; i++) {
      await page.waitForTimeout(1000);
      ring = await page.evaluate(() => window.__forgeDev.gpuDriven.level());
      const key = JSON.stringify(ring);
      stable = ring && ring.pending === 0 && ring.cells > 0 && key === last ? stable + 1 : 0;
      last = key;
    }
    assert.ok(stable >= 3, "Derekavak foliage failed to settle");
    await page.evaluate(() => window.__forgeDev.pause());
    await resetGpuPeak(page);
    const frames = await page.evaluate(async ({ count, pose, types }) => {
      const dev = window.__forgeDev, frames = [];
      const [x, y, z] = pose.position, [tx, ty, tz] = pose.target;
      const horizontal = Math.hypot(tx - x, tz - z);
      for (let frame = -30; frame < count; frame++) {
        const distance = Math.max(0, frame) / 60 * 15;
        const dx = distance * (tx - x) / horizontal, dz = distance * (tz - z) / horizontal;
        dev.moveCamera(x + dx, y, z + dz, [tx + dx, ty, tz + dz]);
        const timing = await dev.step(1000 / 60);
        if (frame >= 0) {
          const host = dev.host();
          frames.push({ ran: timing.ran, cpu: timing.cpuMs, submit: timing.submitMs, gpu: timing.gpuMs,
            draws: host.renderer.info.render.drawCalls + host.gpuDriven.lastDraws,
            oakBatches: host.gpuDriven.lastBatches.filter(batch => types.some(type => batch.name.includes(type))).length });
        }
      }
      return frames;
    }, { count, pose, types: broadleafTypes });
    assert.ok(frames.every(frame => frame.ran));
    assert.ok(frames.some(frame => frame.oakBatches > 0), "No oak batch rendered");
    const summary = Object.fromEntries(["cpu", "submit", "gpu", "draws"].map(k => [k, percentiles(frames.map(frame => frame[k]))]));
    const path = join(run, `${name}.png`);
    await canvas.screenshot({ path });
    const memory = await gpuMemory(page);
    assert.deepEqual(errors, []);
    console.log(name, summary, ring.instances);
    results.push({ name, id, backend, summary, frames, ring, memory, path });
    await page.close();
  }
  return results;
});
assert.equal(variants[0].ring.instances, variants[1].ring.instances);
await writeFile(join(run, "report.json"), stringifyDocument({ project, sourcePath, seasonalPath, pose, broadleafTypes, variants }));
console.log(join(run, "report.json"));
