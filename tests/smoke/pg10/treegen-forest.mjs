// Compare fixed English Oak placements, with shadow and alpha controls.
import assert from "node:assert/strict";
import { copyFile, cp, mkdir, mkdtemp, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { createId, stringifyDocument } from "../../../src/core/index.ts";
import { outputId } from "../../../tools/procgen/outputs.ts";
import { readGlb } from "../../../src/engine/procgen/glb.ts";
import { openWorldProject, readLabelBytes } from "../../../tools/world/worldProject.ts";
import { createClassStore, createDocumentCheck } from "../../../tools/save/documentCheck.ts";
import { createSaveService } from "../../../tools/save/transaction.ts";
import { createWritePolicy } from "../../../tools/server/projectPaths.ts";
import { REPO_ROOT, SMOKE_VIEWPORT } from "../renderPaths.ts";
import { installGpuMemory, gpuMemory, resetGpuPeak } from "../gpuMemory.ts";
import { openSmokeLevel } from "../smokePage.ts";
import { requireWebGpu, watchPageErrors, withCaptureBrowser } from "../tge/shared.mjs";

const sourcePath = process.argv[2];
assert.ok(sourcePath, "Pass the generated forest CLI report");
const read = async path => JSON.parse(await readFile(path, "utf8"));
const source = await read(sourcePath);
const run = await mkdtemp(join(REPO_ROOT, ".forge-cache", "pg10", "treegen-forest-"));
const project = join(run, "starter");
await mkdir(project);
for (const folder of ["content", "src"]) await cp(join(source.project, folder), join(project, folder), { recursive: true });
for (const file of ["forge.project.json", "tsconfig.json"]) await copyFile(join(source.project, file), join(project, file));
console.log(run);
const baseLevel = "content/levels/english-oak-334";
const original = await read(join(project, baseLevel, "level.json"));
const target = await openWorldProject(REPO_ROOT, project);
const { index } = target;
const stock = original.actors.find(actor => actor.components.plant);
const variants = [{ name: "game", family: stock.components.plant.family, shadows: true },
  { name: "forest", family: source.family, shadows: true }, { name: "forest-no-shadow", family: source.family, shadows: false }];
const writes = [];
const put = (path, value) => writes.push({ path, base: null, text: stringifyDocument(value) });
const id = role => outputId(source.family, `forest-benchmark/${role}`);
const fileOf = guid => {
  const { root, path } = index.entries.get(guid);
  return `${root}/${path}`;
};
const forest = index.jsonAssets.get(source.family);
const opaqueLods = await Promise.all(forest.prototypes[0].lods.map(async ({ mesh, screenSize }, i) => {
  const material = index.metas.get(mesh).import.materials[1], opaque = id(`leaf${i}`);
  const clone = id(`model${i}`), name = `content/trees/forest-opaque/lod${i}`;
  const { generated: _, ...meta } = index.metas.get(mesh);
  put(`${name}.material.json`, { ...index.jsonAssets.get(material), id: opaque, alphaMode: "opaque" });
  const staged = join(run, `${clone}.glb`);
  await writeFile(staged, await readLabelBytes(target, fileOf(mesh)));
  writes.push({ path: `${name}.glb`, base: null, staged });
  put(`${name}.glb.meta.json`, { ...meta, id: clone, import: { ...meta.import, materials: [meta.import.materials[0], opaque] } });
  return { mesh: clone, screenSize };
}));
put("content/trees/forest-opaque/forest.plantfamily.json", { ...forest, id: id("opaque"),
  prototypes: [{ ...forest.prototypes[0], lods: opaqueLods }] });
variants.push({ name: "forest-opaque", family: id("opaque"), shadows: true });
const treeCount = 196;
for (const variant of variants) {
  const level = structuredClone(original);
  level.id = createId("level");
  level.actors = level.actors.filter(actor => !actor.components.plant);
  level.actors.find(actor => actor.components.sun).components.sun.castShadow = variant.shadows;
  for (let n = 0; n < treeCount; n++) {
    const tree = structuredClone(stock), angle = n * 2.399963229728653;
    tree.id = `act_${(n + 16).toString(16).padStart(32, "0")}`;
    tree.transform.p = [(n % 14 - 6.5) * 7 + Math.sin(angle) * 1.65, 0, Math.floor(n / 14) * 7 + Math.cos(angle) * 1.65];
    tree.transform.r = [0, Math.sin(angle / 2), 0, Math.cos(angle / 2)];
    Object.assign(tree.components.plant, { family: variant.family, seed: n + 334, castShadow: variant.shadows });
    level.actors.push(tree);
  }
  variant.level = `content/levels/forest-${variant.name}`;
  put(`${variant.level}/level.json`, level);
}
const saved = await createSaveService({ policy: createWritePolicy(project, target.manifest.contentRoots),
  check: createDocumentCheck(target.registry, createClassStore(project, target.registry, index)) }).commit({ writes });
assert.equal(saved.status, "saved", JSON.stringify(saved));
const verified = await openWorldProject(REPO_ROOT, project);
assert.deepEqual(verified.index.issues, []);
for (const variant of variants) {
  const lods = verified.index.jsonAssets.get(variant.family).prototypes[0].lods;
  variant.modelTriangles = await Promise.all(lods.map(async ({ mesh }) => {
    const { root, path } = verified.index.entries.get(mesh);
    const { json } = readGlb(await readLabelBytes(verified, `${root}/${path}`));
    return json.meshes[0].primitives.reduce((sum, p) => sum + json.accessors[p.indices].count / 3, 0);
  }));
}

const pose = { position: [33, 18, -115], target: [0, 4, 43] };
const count = 90;
function percentiles(values) {
  assert.ok(values.every(Number.isFinite), "Missing timing measurement");
  const sorted = values.toSorted((a, b) => a - b);
  const at = p => sorted[Math.ceil(p * sorted.length) - 1];
  return { p50: at(0.50), p95: at(0.95) };
}
await withCaptureBrowser(run, async (browser, baseURL) => {
  for (const variant of variants) {
    const page = await browser.newPage({ baseURL, viewport: SMOKE_VIEWPORT, deviceScaleFactor: 1 });
    await installGpuMemory(page);
    const errors = watchPageErrors(page);
    await openSmokeLevel(page, variant.level, pose);
    const canvas = page.locator("canvas[data-forge-ready='1']");
    variant.backend = await requireWebGpu(canvas);
    assert.equal(variant.backend.timestampQuery, true);
    await page.waitForFunction(expected => {
      const host = window.__forgeDev.host();
      return host.gpuDriven.stats().instances === expected && host.gpuDriven.lastDraws > 0 &&
        host.preparingObjects().length === 0 && host.cache.stats().pending === 0;
    }, treeCount, { timeout: 90_000 });
    await page.evaluate(() => window.__forgeDev.pause());
    await resetGpuPeak(page);
    variant.frames = await page.evaluate(async ({ count, pose }) => {
      const dev = window.__forgeDev, frames = [];
      for (let frame = -24; frame < count; frame++) {
        const t = Math.max(0, frame) / (count - 1);
        dev.moveCamera(pose.position[0] - t * 14, pose.position[1] - t * 3, pose.position[2] + t * 72, pose.target);
        const timing = await dev.step(1000 / 60);
        if (frame < 0) continue;
        const host = dev.host(), batches = host.gpuDriven.lastBatches;
        const row = { ran: timing.ran, gpu: timing.gpuMs, cpu: timing.cpuMs, submit: timing.submitMs,
          draws: host.renderer.info.render.drawCalls + host.gpuDriven.lastDraws,
          shadowViews: host.gpuDriven.lastViews.filter(view => view.role === "shadow").length };
        if ([0, Math.floor(count / 2), count - 1].includes(frame)) {
          row.viewCounts = await Promise.all(host.gpuDriven.lastViews.map(async view => ({ role: view.role,
            batches: await Promise.all(batches.map(batch => {
              const at = batch.viewLayers.indexOf(view.layer);
              return at < 0 ? null : batch.readCounts(host.renderer, at);
            })),
          })));
        }
        frames.push(row);
      }
      return frames;
    }, { count, pose });
    assert.ok(variant.frames.every(row => row.ran));
    variant.summary = Object.fromEntries(["gpu", "cpu", "submit", "draws"].map(key => [key, percentiles(variant.frames.map(row => row[key]))]));
    variant.memory = await gpuMemory(page);
    variant.shot = join(run, `${variant.name}.png`);
    await canvas.screenshot({ path: variant.shot });
    assert.deepEqual(errors, []);
    console.log(variant.name, variant.summary, variant.memory.peakBytes);
    await page.close();
  }
});
await writeFile(join(run, "report.json"), stringifyDocument({ sourcePath, project, pose, frames: count, treeCount, variants,
  alphaControl: "Opaque card control includes the change in depth rejection and visible coverage.", assetIndexIssues: verified.index.issues }));
console.log(join(run, "report.json"));
