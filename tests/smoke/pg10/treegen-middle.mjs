// Run with node tests/smoke/pg10/treegen-middle.mjs <treegen-far --transition report.json>.
import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { copyFile, cp, mkdir, mkdtemp, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { promisify } from "node:util";
import { createId, stringifyDocument } from "../../../src/core/index.ts";
import { readGlb, writeGlb } from "../../../src/engine/procgen/glb.ts";
import { compressGlb } from "../../../tools/procgen/glbCompress.ts";
import { decodeKtx2Rgba, encodeRgbaKtx2 } from "../../../tools/procgen/ktx2.ts";
import { GENERATED_MODEL_OPTIMIZE, outputId, sha256 } from "../../../tools/procgen/outputs.ts";
import { createClassStore, createDocumentCheck } from "../../../tools/save/documentCheck.ts";
import { createSaveService } from "../../../tools/save/transaction.ts";
import { createWritePolicy } from "../../../tools/server/projectPaths.ts";
import { openWorldProject, readLabelBytes } from "../../../tools/world/worldProject.ts";
import { REPO_ROOT, SMOKE_VIEWPORT } from "../renderPaths.ts";
import { openSmokeLevel } from "../smokePage.ts";
import { requireWebGpu, watchPageErrors, withCaptureBrowser } from "../tge/shared.mjs";
import { makeMiddleOak } from "../../../tools/procgen/treegenCards.mjs";
import { crownLuminance, crownMask, mask, measureNaturalTransition, overlap, pixels, strip } from "./treegen-far-transition.mjs";

const farReportPath = process.argv[2];
assert.ok(farReportPath, "Pass the report from treegen-far.mjs --transition");
const readJson = async path => JSON.parse(await readFile(path, "utf8"));
const far = await readJson(farReportPath);
const paired = far.candidates.find(item => item.name === "paired-lod2");
assert.equal(paired.triangles, 791);
const baseline = await readJson(far.baselinePath);
const [game, lean] = baseline.candidates;
const cache = join(REPO_ROOT, ".forge-cache", "pg10");
await mkdir(cache, { recursive: true });
const run = await mkdtemp(join(cache, "treegen-middle-"));
const project = join(run, "starter");
await mkdir(project);
for (const folder of ["content", "src"]) await cp(join(far.project, folder), join(project, folder), { recursive: true });
for (const file of ["forge.project.json", "tsconfig.json"]) await copyFile(join(far.project, file), join(project, file));
console.log(run);

const factor = 0.00597;
const role = key => outputId(game.document.id, `middle-experiment/${key}`);
const nativeRecipe = "content/trees/english-oak-334-budget.treegenrecipe.json";
const document = { ...game.document, id: role("recipe"), data: { ...game.document.data, lodFactors: [0.12, factor, 0.0001] } };
await writeFile(join(project, nativeRecipe), stringifyDocument(document));
const { stdout } = await promisify(execFile)(process.execPath,
  ["tools/forge.ts", "generate", "--project", project, "--recipe", nativeRecipe, "--json"], { cwd: REPO_ROOT });
const nativeReport = JSON.parse(stdout);
assert.equal(nativeReport.generator, "treegen");
const target = await openWorldProject(REPO_ROOT, project);
assert.deepEqual(target.index.issues, []);
const readFamily = id => target.index.jsonAssets.get(id);
const lodsOf = family => family.prototypes[0].lods;
const sourceFamily = readFamily(game.family);
const sourceLods = lodsOf(sourceFamily);
const nativeLods = lodsOf(readFamily(outputId(document.id, "treegen/family")));
const leanLods = lodsOf(readFamily(lean.family));
const referenceLevel = await readJson(join(project, paired.candidateLevel, "level.json"));
const plantOf = level => level.actors.find(actor => actor.components.plant);
const pairedFamily = readFamily(plantOf(referenceLevel).components.plant.family);
const pairedLod2 = lodsOf(pairedFamily)[2];
const pathOf = guid => {
  const { root, path } = target.index.entries.get(guid);
  return `${root}/${path}`;
};
const readAsset = guid => readLabelBytes(target, pathOf(guid));
assert.equal(sha256(await readAsset(pairedLod2.mesh)), paired.files.model.sha256);
const sourceMeta = target.index.metas.get(sourceLods[0].mesh);
const sourceLeaf = target.index.jsonAssets.get(sourceFamily.materials.leaf);
const texture = await decodeKtx2Rgba(await readAsset(sourceLeaf.baseColorTexture));
const baked = await makeMiddleOak(join(project, pathOf(sourceLods[0].mesh)), join(project, pathOf(nativeLods[1].mesh)),
  { ...texture, rgba: texture.data }, sourceLeaf.alphaTest);

const writes = [];
function saveJson(path, value) {
  writes.push({ path, base: null, text: stringifyDocument(value) });
}
async function saveBinary(path, id, type, bytes, settings) {
  const staged = join(run, `${id}.bin`);
  await writeFile(staged, bytes);
  writes.push({ path, base: null, staged });
  saveJson(`${path}.meta.json`, { schema: "forge.assetMeta/1", id, type,
    source: sourceMeta.source, license: sourceMeta.license, import: settings });
}

function modelStats(bytes) {
  const { json } = readGlb(bytes);
  const parts = json.meshes[0].primitives.map(({ attributes, indices }) => ({
    vertices: json.accessors[attributes.POSITION].count, triangles: json.accessors[indices].count / 3,
  }));
  return { parts, vertices: parts.reduce((n, part) => n + part.vertices, 0),
    triangles: parts.reduce((n, part) => n + part.triangles, 0), bytes: bytes.length, sha256: sha256(bytes) };
}

const prefix = "content/trees/english-oak-334-middle";
const atlas = await encodeRgbaKtx2(baked.atlas.width, baked.atlas.height, baked.atlas.rgba, { srgb: true });
await saveBinary(`${prefix}/crown.ktx2`, role("atlas"), "forge.texture@2", atlas, { anisotropy: 4, mipmaps: true });
const pairedMaterial = target.index.jsonAssets.get(target.index.metas.get(pairedLod2.mesh).import.materials[1]);
saveJson(`${prefix}/crown.material.json`, { ...pairedMaterial, id: role("material"), baseColorTexture: role("atlas") });
const denseModel = await compressGlb(writeGlb({
  generator: "Forge TreeGen middle LOD experiment",
  nodes: [{ name: "English Oak 334 LOD1", primitives: [baked.wood, baked.primitive] }],
  materials: [{ name: "Wood", doubleSided: true }, { name: "LeafClusters" }],
}));
const originalFoliage = target.index.jsonAssets.get(outputId(game.document.id, "treegen/334/foliageType"));
const variants = [
  { name: "game-lod0", level: game.level, lod: 0, stats: game.lods[0] },
  { name: "game-lod1", level: game.level, lod: 1, stats: game.lods[1] },
];
for (const [name, bytes, leafMaterial, triangles] of [
  ["lean-lod1", await readAsset(leanLods[1].mesh), sourceFamily.materials.leaf, 3700],
  ["native-budget-lod1", await readAsset(nativeLods[1].mesh), sourceFamily.materials.leaf, 4996],
  ["cluster-lod1", denseModel, role("material"), 4884],
]) {
  const stats = modelStats(bytes);
  assert.equal(stats.triangles, triangles);
  assert.ok(stats.triangles <= 5000);
  console.log(`${name}: ${stats.vertices} vertices, ${stats.triangles} triangles`);
  const family = role(`${name}/family`), middle = role(`${name}/model`);
  await saveBinary(`${prefix}/${name}.glb`, middle, "forge.model@2", bytes,
    { materials: [sourceFamily.materials.wood, leafMaterial], optimize: GENERATED_MODEL_OPTIMIZE });
  const lods = [sourceLods[0], { mesh: middle, screenSize: sourceLods[1].screenSize }, pairedLod2];
  saveJson(`${prefix}/${name}.plantfamily.json`, { ...pairedFamily, id: family, prototypes: [{ ...pairedFamily.prototypes[0], lods }] });
  saveJson(`${prefix}/${name}.foliagetype.json`, { ...originalFoliage, id: role(`${name}/foliage`), family, lods: lods.slice(1) });
  const level = structuredClone(referenceLevel), path = `content/levels/english-oak-334-${name}`;
  level.id = createId("level");
  plantOf(level).name = `English Oak 334 ${name}`;
  plantOf(level).components.plant.family = family;
  saveJson(`${path}/level.json`, level);
  variants.push({ name, level: path, lod: 1, stats, family });
}
const saved = await createSaveService({ policy: createWritePolicy(project, target.manifest.contentRoots),
  check: createDocumentCheck(target.registry, createClassStore(project, target.registry, target.index)) }).commit({ writes });
assert.equal(saved.status, "saved", JSON.stringify(saved));
const { index } = await openWorldProject(REPO_ROOT, project);
assert.deepEqual(index.issues, []);
for (const item of variants.filter(item => item.family)) {
  assert.equal(lodsOf(index.jsonAssets.get(item.family))[2].mesh, pairedLod2.mesh);
}

function atMiddle(pose) {
  // Use the earlier route's headings at the original middle-pose distance.
  const scale = Math.hypot(...far.poses.middle.position) / Math.hypot(...pose.position);
  return { ...pose, position: pose.position.map(value => value * scale) };
}
const poses = { middle: far.poses.middle, "middle-120": atMiddle(far.poses["far-120"]), "middle-240": atMiddle(far.poses["far-240"]) };
const captured = await withCaptureBrowser(run, async (browser, baseURL) => {
  async function open(level) {
    const page = await browser.newPage({ baseURL, viewport: SMOKE_VIEWPORT, deviceScaleFactor: 1 });
    const errors = watchPageErrors(page);
    await openSmokeLevel(page, level, poses.middle);
    const canvas = page.locator("canvas[data-forge-ready='1']");
    const backend = await requireWebGpu(canvas);
    return { page, errors, canvas, backend };
  }
  const empty = await open(baseline.blank);
  const background = await pixels(await empty.canvas.screenshot());
  assert.deepEqual(empty.errors, []);
  await empty.page.close();
  const transitions = {};
  for (const item of variants) {
    const { page, errors, canvas, backend } = await open(item.level);
    item.backend = backend;
    item.shots = {};
    await page.waitForFunction(() => {
      const host = window.__forgeDev.host();
      return host.gpuDriven.lastDraws > 0 && host.preparingObjects().length === 0 && host.cache.stats().pending === 0;
    }, null, { timeout: 60_000 });
    for (const [name, pose] of Object.entries(poses)) {
      await page.evaluate(async ({ pose, lod }) => {
        const dev = window.__forgeDev;
        await dev.foliageLod(lod);
        dev.moveCamera(...pose.position, pose.target);
        for (let i = 0; i < 16; i++) await new Promise(resolve => requestAnimationFrame(resolve));
      }, { pose, lod: item.lod });
      const path = join(run, `${name}-${item.name}.png`);
      await canvas.screenshot({ path });
      item.shots[name] = path;
    }
    if (item.family) {
      const transition = await measureNaturalTransition(page, canvas, far.poses["far-240"], run, item.name);
      for (const change of transition.switches) {
        const [from, to] = await Promise.all([change.from.path, change.to.path].map(pixels));
        change.silhouette = overlap(mask(from, background), mask(to, background));
        change.crown = overlap(crownMask(from), crownMask(to));
        change.luminanceJump = change.to.crownLuminance.mean - change.from.crownLuminance.mean;
      }
      transitions[item.name] = transition;
    }
    assert.deepEqual(errors, []);
    await page.close();
  }
  const comparisons = {};
  for (const name of Object.keys(poses)) {
    const shots = variants.map(item => item.shots[name]);
    const path = await strip(join(run, `compare-${name}.png`), shots, far.rig.background);
    const [reference, ...others] = await Promise.all(shots.map(pixels));
    const visible = mask(reference, background), crown = crownMask(reference);
    comparisons[name] = { path, referenceLuminance: crownLuminance(reference),
      candidates: Object.fromEntries(others.map((rgb, i) => [variants[i + 1].name, {
        silhouette: overlap(visible, mask(rgb, background)), crown: overlap(crown, crownMask(rgb)), luminance: crownLuminance(rgb),
      }])),
    };
  }
  const transitionShots = Object.values(transitions).flatMap(({ switches: [{ from, to }] }) => [from.path, to.path]);
  const transitionStrip = await strip(join(run, "compare-transition.png"), transitionShots, far.rig.background);
  return { comparisons, transitions, transitionStrip };
});

const path = join(run, "report.json");
await writeFile(path, stringifyDocument({ project, farReportPath, nativeFactor: factor, nativeReport, variants, poses, ...captured,
  atlas: { width: baked.atlas.width, height: baked.atlas.height, cards: baked.cards, clusters: baked.clusters, bytes: atlas.length, sha256: sha256(atlas) },
  lod2: paired, assetIndex: { entries: index.entries.size, issues: index.issues },
}));
console.log(path);
