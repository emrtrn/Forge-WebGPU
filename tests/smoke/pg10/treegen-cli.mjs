// CLI / WebGPU acceptance for §9.16.1. Run with node tests/smoke/pg10/treegen-cli.mjs.
import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { access, copyFile, mkdir, mkdtemp, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { promisify } from "node:util";
import sharp from "sharp";
import { Matrix4, Quaternion, Vector3 } from "three";
import { normalizeDataDocument } from "../../../src/core/index.ts";
import { readGlb } from "../../../src/engine/procgen/glb.ts";
import { TreeGenRecipeAssetType } from "../../../src/features/procgen/schema.ts";
import { fileRevision } from "../../../tools/assets/revision.ts";
import { isKtx2 } from "../../../tools/procgen/ktx2.ts";
import { outputId, sha256 } from "../../../tools/procgen/outputs.ts";
import { openWorldProject } from "../../../tools/world/worldProject.ts";
import { REPO_ROOT, SMOKE_VIEWPORT } from "../renderPaths.ts";
import { openSmokeLevel } from "../smokePage.ts";
import { requireWebGpu, watchPageErrors, withCaptureBrowser } from "../tge/shared.mjs";

const cache = join(REPO_ROOT, ".forge-cache", "pg10");
await mkdir(cache, { recursive: true });
const run = await mkdtemp(join(cache, "treegen-cli-"));
console.log(run);
const project = join(run, "starter");
const content = "content/trees";
const base = JSON.parse(await readFile(new URL("./english-oak-334.treegenrecipe.json", import.meta.url), "utf8"));
const readJson = async path => JSON.parse(await readFile(path, "utf8"));
const writeJson = (path, value) => writeFile(path, `${JSON.stringify(value, null, 2)}\n`);
const rig = { from: [-6, 10, 8], light: "#fff1d1", intensity: 3.28, ambient: 0.68, background: "#777979" };
const poses = {
  whole: { position: [9, 5.2, 15.7], target: [0, 5, 0] },
  fork: { position: [1.25, 2.52, 3.1], target: [-0.15, 2.25, 0] },
  middle: { position: [27, 5.6, 47.1], target: [0, 5, 0] },
  far: { position: [63, 6.4, 109.9], target: [0, 5, 0] },
};
const candidates = [
  { name: "english-oak-334", document: base, triangles: [39006, 23184, 7096] },
  { name: "english-oak-334-lean", document: { ...base, id: outputId(base.id, "comparison/lean"),
    data: { ...base.data, lodFactors: [0.08, 0.003, 0.0001] } }, triangles: [32362, 3700] },
  { name: "english-oak-334-full", document: { ...base, id: outputId(base.id, "comparison/full"),
    data: { ...base.data, profile: "full" } }, triangles: [216196, 52670, 24606] },
];

function actor(id, name, components, r = [0, 0, 0, 1]) {
  return { id: `act_${id.toString(16).padStart(32, "0")}`, name, class: null, parent: null, spatiallyLoaded: false,
    transform: { p: [0, 0, 0], r, s: [1, 1, 1] }, components };
}

async function levelOf(name, index, family) {
  const label = `content/levels/${name}`;
  const folder = join(project, label);
  await mkdir(folder, { recursive: true });
  const level = `lvl_${(index + 1).toString(16).padStart(32, "0")}`;
  const light = new Quaternion().setFromRotationMatrix(new Matrix4().lookAt(new Vector3(...rig.from), new Vector3(), new Vector3(0, 1, 0)));
  const actors = [
    actor(1, "Ambient", { sky: { type: "forge.skyLight@1", intensity: 0, ambientIntensity: rig.ambient, backgroundColor: rig.background } }),
    actor(2, "Key light", { sun: { type: "forge.directionalLight@1", color: rig.light, intensity: rig.intensity, castShadow: false } }, light.toArray()),
  ];
  if (family) actors.push(actor(3, name, { plant: { type: "forge.plant@1", family, prototype: 0, seed: 334, castShadow: false } }));
  const levelPath = join(folder, "level.json");
  await writeJson(levelPath, { schema: "forge.level/1", id: level, settings: { wind: { directionDeg: 0, strength: 0, gust: 0 } }, actors });
  await writeJson(join(folder, "cells.json"), { schema: "forge.levelCells/1", level,
    persistent: fileRevision(await readFile(levelPath)), cells: {} });
  return label;
}

async function cli(recipe, ...args) {
  const { stdout } = await promisify(execFile)(process.execPath, ["tools/forge.ts", "generate", "--project", project, "--recipe", recipe, "--json", ...args],
    { cwd: REPO_ROOT });
  const result = JSON.parse(stdout);
  assert.equal(result.generator, "treegen");
  return result;
}

async function fingerprints(files) {
  return Object.fromEntries(await Promise.all(files.map(async ({ path }) => {
    const bytes = await readFile(join(project, path));
    return [path, { sha256: sha256(bytes), ...(path.endsWith(".json") ? { id: JSON.parse(bytes).id } : {}) }];
  })));
}

function modelCounts(bytes) {
  const { json } = readGlb(bytes);
  const [root] = json.nodes;
  const { factor } = root.extras.treegen;
  assert.equal(root.extras.treegen.commit, base.data.source.commit);
  const counts = json.meshes[root.mesh].primitives.map(({ attributes, indices }) => ({
    vertices: json.accessors[attributes.POSITION].count, triangles: json.accessors[indices].count / 3,
    attributes: Object.keys(attributes).sort(),
  }));
  assert.deepEqual(counts.map(part => part.attributes), [
    ["COLOR_0", "NORMAL", "POSITION", "TEXCOORD_0", "_TREEGEN_JOINT"],
    ["COLOR_0", "NORMAL", "POSITION", "TEXCOORD_0"],
  ]);
  return { factor, counts, vertices: counts.reduce((sum, part) => sum + part.vertices, 0),
    triangles: counts.reduce((sum, part) => sum + part.triangles, 0) };
}

async function prepare() {
  await mkdir(join(project, "src"), { recursive: true });
  await mkdir(join(project, content), { recursive: true });
  await copyFile(join(REPO_ROOT, "samples", "starter", "tsconfig.json"), join(project, "tsconfig.json"));
  await writeFile(join(project, "src", "game.ts"), 'import { defineGameModule } from "@forge/sdk";\nexport default defineGameModule({ id: "treegen.main" });\n');
  const blank = await levelOf("empty", candidates.length, null);
  for (const [index, item] of candidates.entries()) {
    item.recipe = `${content}/${item.name}.treegenrecipe.json`;
    item.family = outputId(item.document.id, "treegen/family");
    item.level = await levelOf(item.name, index, item.family);
    await writeJson(join(project, item.recipe), item.document);
  }
  await writeJson(join(project, "forge.project.json"), { schema: "forge.project/1", id: "treegenoak", name: "TreeGen Oak CLI",
    sdkVersion: "0.1", contentRoots: ["content"], contentPacks: [], startLevel: candidates[0].level,
    game: { module: "src/game.ts" }, devPort: 5497 });

  const [game] = candidates;
  const dryRun = await cli(game.recipe, "--dry-run");
  assert.equal(dryRun.files.length, 22);
  assert.ok(dryRun.files.every(file => file.status === "new"));
  await assert.rejects(access(join(project, content, game.name)), { code: "ENOENT" });
  await writeJson(join(run, "dry-run.json"), dryRun);
  for (const item of candidates) {
    item.generation = await cli(item.recipe);
    assert.ok(item.generation.files.every(file => file.status === "new"));
    console.log(item.generation.stats.join("\n"));
  }
  assert.deepEqual(game.generation.files, dryRun.files);
  const before = await fingerprints(game.generation.files);
  const second = await cli(game.recipe, "--force");
  assert.ok(second.files.every(file => file.status === "unchanged"));
  assert.deepEqual(second.removed, []);
  assert.deepEqual(await fingerprints(second.files), before);
  await writeJson(join(run, "fingerprints.json"), before);

  const { index } = await openWorldProject(REPO_ROOT, project);
  assert.deepEqual(index.issues, []);
  for (const item of candidates) {
    const { id, data } = item.document;
    const recipe = normalizeDataDocument(await readJson(join(project, item.recipe)), TreeGenRecipeAssetType, { strict: true });
    assert.ok(recipe.ok);
    assert.deepEqual(recipe.value, item.document);
    assert.equal(index.entries.get(id).type, "forge.treeGenRecipe");
    const family = index.jsonAssets.get(item.family);
    const prototype = family.prototypes[0];
    assert.equal(prototype.seed, data.recipe.seed);
    const foliage = index.jsonAssets.get(outputId(id, "treegen/334/foliageType"));
    assert.equal(foliage.family, item.family);
    assert.equal(foliage.mesh, prototype.lods[0].mesh);
    assert.deepEqual(foliage.lods, prototype.lods.slice(1));
    const binary = async (guid, type) => {
      const entry = index.entries.get(guid);
      assert.equal(entry.type, type);
      const bytes = await readFile(join(project, entry.root, entry.path));
      const meta = index.metas.get(guid);
      assert.equal(meta.license, "MIT");
      assert.ok(meta.source.url.endsWith(data.source.commit));
      assert.deepEqual(meta.generated, { recipe: id, generator: "treegen", generatorVersion: data.adapterVersion, contentHash: sha256(bytes) });
      return bytes;
    };
    for (const kind of ["wood", "leaf"]) {
      const material = index.jsonAssets.get(family.materials[kind]);
      for (const slot of ["baseColorTexture", "normalTexture", "ormTexture"]) {
        assert.equal(isKtx2(await binary(material[slot], "forge.texture")), true);
      }
    }
    item.lods = await Promise.all(prototype.lods.map(async ({ mesh }, i) => {
      const model = modelCounts(await binary(mesh, "forge.model"));
      const counts = /: (\d+) vertices, (\d+) triangles/.exec(item.generation.stats[i]);
      if (item.triangles[i]) assert.equal(model.triangles, item.triangles[i]);
      assert.equal(model.triangles, Number(counts[2]));
      return { ...model, sourceVertices: Number(counts[1]) };
    }));
  }
  return { blank, assetIndex: { entries: index.entries.size, issues: index.issues }, verifiedUnchanged: second.files.length };
}

async function screenshot(page, canvas, pose, lod, path) {
  await page.evaluate(async ({ pose, lod }) => {
    const dev = window.__forgeDev;
    await dev.foliageLod(lod);
    dev.moveCamera(...pose.position, pose.target);
    for (let i = 0; i < 16; i++) await new Promise(resolve => requestAnimationFrame(resolve));
  }, { pose, lod });
  return canvas.screenshot({ path });
}

async function pixels(png) {
  return sharp(png).removeAlpha().raw().toBuffer();
}

function silhouette(reference, candidate, background) {
  const threshold = 10;
  let ref = 0, test = 0, overlap = 0, union = 0;
  for (let i = 0; i < background.length; i += 3) {
    const present = pixels => Math.max(...[0, 1, 2].map(channel => Math.abs(pixels[i + channel] - background[i + channel]))) > threshold;
    const a = present(reference), b = present(candidate);
    ref += Number(a);
    test += Number(b);
    overlap += Number(a && b);
    union += Number(a || b);
  }
  assert.ok(ref > 0 && test > 0, "Both views must draw a visible tree");
  return { threshold, referencePixels: ref, candidatePixels: test, iou: overlap / union, coverageRatio: test / ref };
}

async function capture(blank) {
  return withCaptureBrowser(run, async (browser, baseURL) => {
    const open = async (level, tree) => {
      const page = await browser.newPage({ baseURL, viewport: SMOKE_VIEWPORT, deviceScaleFactor: 1 });
      const errors = watchPageErrors(page);
      await openSmokeLevel(page, level, poses.whole);
      const canvas = page.locator("canvas[data-forge-ready='1']");
      const backend = await requireWebGpu(canvas);
      if (tree) await page.waitForFunction(() => {
        const host = window.__forgeDev.host();
        return host.gpuDriven.lastDraws > 0 && host.preparingObjects().length === 0 && host.cache.stats().pending === 0;
      }, null, { timeout: 60_000 });
      return { page, canvas, backend, errors };
    };
    const empty = await open(blank, false);
    const background = await pixels(await screenshot(empty.page, empty.canvas, poses.whole, 0, join(run, "background.png")));
    assert.deepEqual(empty.errors, []);
    await empty.page.close();
    const views = [
      { name: "whole", pose: "whole", lod: 0 },
      { name: "fork", pose: "fork", lod: 0 },
      { name: "middle-lod0", pose: "middle", lod: 0 },
      { name: "middle-lod1", pose: "middle", lod: 1 },
      { name: "far-lod0", pose: "far", lod: 0 },
      { name: "far-lod2", pose: "far", lod: 2 },
    ];
    for (const [i, item] of candidates.entries()) {
      const { page, canvas, backend, errors } = await open(item.level, true);
      item.backend = backend;
      item.shots = {};
      for (const view of (i === 2 ? views.slice(0, 2) : views)) {
        const path = join(run, `${item.name}-${view.name}.png`);
        await screenshot(page, canvas, poses[view.pose], view.lod, path);
        item.shots[view.name] = path;
      }
      assert.deepEqual(errors, []);
      await page.close();
    }
    const [game, lean, full] = candidates;
    const comparisons = {};
    for (const [name, images] of Object.entries({
      whole: [game.shots.whole, lean.shots.whole, full.shots.whole],
      fork: [game.shots.fork, lean.shots.fork, full.shots.fork],
      middle: [game.shots["middle-lod0"], game.shots["middle-lod1"], lean.shots["middle-lod1"]],
      far: [game.shots["far-lod0"], game.shots["far-lod2"], lean.shots["far-lod2"]],
    })) {
      const panels = await Promise.all(images.map(path => sharp(path).resize(960, 540).png().toBuffer()));
      const path = join(run, `compare-${name}.png`);
      await sharp({ create: { width: 2880, height: 540, channels: 3, background: rig.background } })
        .composite(panels.map((input, i) => ({ input, left: 960 * i, top: 0 }))).png().toFile(path);
      const [reference, second, third] = await Promise.all(images.map(pixels));
      comparisons[name] = { path, panels: images, second: silhouette(reference, second, background), third: silhouette(reference, third, background) };
    }
    return comparisons;
  });
}

const prepared = await prepare();
await writeJson(join(run, "prepared.json"), { project, ...prepared, candidates });
const comparisons = await capture(prepared.blank);
await writeJson(join(run, "report.json"), { project, ...prepared, candidates, rig, poses, comparisons });
console.log(join(run, "report.json"));
