// Run with node tests/smoke/pg10/treegen-catalog.mjs <forest CLI report.json>.
import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { copyFile, cp, mkdir, mkdtemp, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { promisify } from "node:util";
import { NodeIO, getBounds } from "@gltf-transform/core";
import { EXTMeshoptCompression, KHRMeshQuantization } from "@gltf-transform/extensions";
import { MeshoptDecoder } from "meshoptimizer";
import { createId, stringifyDocument } from "../../../src/core/index.ts";
import { coverPlantRules, DEFAULT_COVER_DENSITIES } from "../../../src/engine/worldbuilder/groundCover.ts";
import { fileRevision } from "../../../tools/assets/revision.ts";
import { outputId, sha256 } from "../../../tools/procgen/outputs.ts";
import { openWorldProject, readLabelBytes } from "../../../tools/world/worldProject.ts";
import { REPO_ROOT, SMOKE_VIEWPORT } from "../renderPaths.ts";
import { openSmokeLevel } from "../smokePage.ts";
import { requireWebGpu, watchPageErrors, withCaptureBrowser } from "../tge/shared.mjs";

const baseline = process.argv[2];
assert.ok(baseline, "Pass the forest CLI report");
const read = async path => JSON.parse(await readFile(path, "utf8"));
const source = await read(baseline);
const run = await mkdtemp(join(REPO_ROOT, ".forge-cache", "pg10", "treegen-catalog-"));
const project = join(run, "starter");
await mkdir(project);
for (const folder of ["content", "src"]) await cp(join(source.project, folder), join(project, folder), { recursive: true });
for (const file of ["forge.project.json", "tsconfig.json"]) await copyFile(join(source.project, file), join(project, file));
console.log(run);
const oak = await read(join(project, "content/trees/english-oak-334-forest.treegenrecipe.json"));
const original = await read(join(project, "content/levels/english-oak-334/level.json"));
const cli = promisify(execFile);
const catalog = JSON.parse((await cli(process.execPath, ["tools/forge.ts", "treegen", "catalog"], { cwd: REPO_ROOT })).stdout);
const cases = [
  ["Scots Pine", "tree"], ["Western Sword Fern", "fern"], ["Granite Boulder", "rock"],
  ["Blue Blossom", "shrub"], ["Blue Fescue", "grass"], ["Oxeye Daisy", "flower"],
  ["White Water Lily", "aquatic"], ["Fly Agaric", "fungus"], ["Fallen Oak Log", "debris"],
];
const results = [];
for (const [species, kind] of cases) {
  const entry = catalog.assets.find(asset => asset.name === species);
  assert.equal(entry.kind, kind);
  const id = outputId(oak.id, `catalog/${species}`), slug = species.toLowerCase().replaceAll(" ", "-");
  const label = `content/trees/${slug}.treegenrecipe.json`;
  const seed = 334;
  await writeFile(join(project, label), stringifyDocument({ ...oak, id, data: {
    ...oak.data, profile: "game", recipe: { species, seed, resolution: 256 },
    ...(kind === "rock" ? { collision: "hull" } : {}),
  } }));
  const args = ["tools/forge.ts", "generate", "--project", project, "--recipe", label, "--json"];
  const generation = JSON.parse((await cli(process.execPath, args, { cwd: REPO_ROOT })).stdout);
  const mesh = outputId(id, `treegen/${seed}/lod0`), foliage = outputId(id, `treegen/${seed}/foliageType`);
  const family = entry.output === "model" ? null : outputId(id, "treegen/family");
  const level = structuredClone(original);
  level.id = createId("level");
  const actor = level.actors.find(actor => actor.components.plant);
  actor.name = species;
  actor.components = family ? { plant: { ...actor.components.plant, family } }
    : { model: { type: "forge.staticMesh@2", mesh, collision: kind === "rock", castShadow: false } };
  const levelPath = `content/levels/treegen-catalog-${slug}`, folder = join(project, levelPath), text = stringifyDocument(level);
  await mkdir(folder, { recursive: true });
  await writeFile(join(folder, "level.json"), text);
  await writeFile(join(folder, "cells.json"), stringifyDocument({ schema: "forge.levelCells/1", level: level.id, persistent: fileRevision(text), cells: {} }));
  results.push({ species, kind, family, mesh, foliage, generation, levelPath, args });
  console.log(species, generation.stats[0]);
}
const target = await openWorldProject(REPO_ROOT, project);
assert.deepEqual(target.index.issues, []);
await MeshoptDecoder.ready;
const io = new NodeIO().registerExtensions([EXTMeshoptCompression, KHRMeshQuantization])
  .registerDependencies({ "meshopt.decoder": MeshoptDecoder });
for (const item of results) {
  const type = target.index.jsonAssets.get(item.foliage);
  assert.equal(type.family, item.family);
  assert.equal(type.mesh, item.mesh);
  assert.equal(type.collision, item.kind === "rock");
  if (item.kind === "rock") assert.ok(target.index.metas.get(item.mesh).import.collision.convex[0].points.length >= 12);
  const asset = target.index.entries.get(item.mesh);
  const binary = await readLabelBytes(target, `${asset.root}/${asset.path}`);
  const model = await io.readBinary(binary);
  const bounds = getBounds(model.getRoot().listScenes()[0]);
  const center = bounds.min.map((min, i) => (min + bounds.max[i]) / 2);
  const size = Math.max(...bounds.min.map((min, i) => bounds.max[i] - min));
  item.pose = { position: [center[0] + size * 1.0, center[1] + size * 0.34, center[2] + size * 1.6], target: center };
  item.sha256 = sha256(binary);
}
const used = coverPlantRules({ plants: results.map((item, seed) => ({ id: `treegen-${seed}`, layer: "forest", foliageType: item.foliage,
  density: 0.02, minWeight: 0.5, seed })), roles: { forest: "forest" }, stands: [] }, DEFAULT_COVER_DENSITIES);
assert.deepEqual(used.missing, []);
assert.deepEqual(used.rejected, []);
assert.equal(used.rules.length, results.length);
await withCaptureBrowser(run, async (browser, baseURL) => {
  for (const item of results) {
    const page = await browser.newPage({ baseURL, viewport: SMOKE_VIEWPORT });
    const errors = watchPageErrors(page);
    await openSmokeLevel(page, item.levelPath, item.pose);
    const canvas = page.locator("canvas[data-forge-ready='1']");
    item.backend = await requireWebGpu(canvas);
    await page.evaluate(async () => {
      const dev = window.__forgeDev;
      await dev.foliageLod(0);
      for (let frame = 0; frame < 15; frame++) await new Promise(resolve => requestAnimationFrame(resolve));
    });
    await page.waitForFunction(() => {
      const host = window.__forgeDev.host();
      return host.cache.stats().pending === 0 && host.preparingObjects().length === 0;
    }, null, { timeout: 60_000 });
    item.shot = join(run, `${item.kind}.png`);
    await canvas.screenshot({ path: item.shot });
    assert.deepEqual(errors, []);
    await page.close();
  }
});
await writeFile(join(run, "report.json"), stringifyDocument({ baseline, project, catalogSize: catalog.assets.length,
  worldBuilderRules: used.rules.length, results, indexIssues: target.index.issues }));
console.log(join(run, "report.json"));
