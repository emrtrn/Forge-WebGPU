// Run with node tests/smoke/pg10/treegen-far.mjs <treegen-cli report.json> [--transition].
import assert from "node:assert/strict";
import { copyFile, cp, mkdir, mkdtemp, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { createId, stringifyDocument } from "../../../src/core/index.ts";
import { rasterize } from "../../../src/engine/procgen/bake/rasterizer.ts";
import { readGlb, writeGlb } from "../../../src/engine/procgen/glb.ts";
import { cross, sub, unit } from "../../../src/engine/procgen/vector.ts";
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
import { makeFarOak } from "../../../tools/procgen/treegenCards.mjs";
import { crownLuminance, mask, measureNaturalTransition, overlap, pixels, strip } from "./treegen-far-transition.mjs";

const [baselinePath, mode] = process.argv.slice(2);
assert.ok(baselinePath, "Pass report.json from tests/smoke/pg10/treegen-cli.mjs");
assert.ok(mode === undefined || mode === "--transition", "Unknown option. Use --transition for the paired cards and camera route.");
const readJson = async path => JSON.parse(await readFile(path, "utf8"));
const baseline = await readJson(baselinePath);
const [game, lean] = baseline.candidates;
assert.equal(game.lods[0].triangles, 39006);
assert.equal(lean.lods[2].triangles, 1670);

const cache = join(REPO_ROOT, ".forge-cache", "pg10");
await mkdir(cache, { recursive: true });
const run = await mkdtemp(join(cache, "treegen-far-"));
const project = join(run, "starter");
await mkdir(project);
// Copy the previous capture's inputs into a new project; its assets and report stay intact.
for (const folder of ["content", "src"]) await cp(join(baseline.project, folder), join(project, folder), { recursive: true });
for (const file of ["forge.project.json", "tsconfig.json"]) await copyFile(join(baseline.project, file), join(project, file));
console.log(run);

const target = await openWorldProject(REPO_ROOT, project);
assert.deepEqual(target.index.issues, []);
const family = target.index.jsonAssets.get(game.family);
const leanFamily = target.index.jsonAssets.get(lean.family);
const chain = family.prototypes[0].lods;
const leaf = target.index.jsonAssets.get(family.materials.leaf);
const pathOf = guid => {
  const { root, path } = target.index.entries.get(guid);
  return `${root}/${path}`;
};
const texture = await decodeKtx2Rgba(await readLabelBytes(target, pathOf(leaf.baseColorTexture)));
const source = target.index.metas.get(chain[0].mesh);
const foliage = target.index.jsonAssets.get(outputId(game.document.id, "treegen/334/foliageType"));
const baseLevel = await readJson(join(project, game.level, "level.json"));
const writes = [];
function document(path, json) {
  writes.push({ path, base: null, text: stringifyDocument(json) });
}
async function binary(path, bytes, guid, type, settings) {
  const staged = join(run, `${guid}.bin`);
  await writeFile(staged, bytes);
  writes.push({ path, base: null, staged });
  document(`${path}.meta.json`, {
    schema: "forge.assetMeta/1", id: guid, type, license: source.license, source: source.source, import: settings,
  });
}

async function stageCandidate(name, pairedFaces) {
  const stem = pairedFaces ? "english-oak-334-paired" : "english-oak-334-clusters";
  const folder = `content/trees/${stem}`;
  const levelPath = `content/levels/${stem}`;
  const id = role => outputId(game.document.id, `far-experiment${pairedFaces ? "-paired" : ""}/${role}`);
  const baked = await makeFarOak(join(project, pathOf(chain[0].mesh)),
    join(project, pathOf(leanFamily.prototypes[0].lods[2].mesh)), { ...texture, rgba: texture.data }, leaf.alphaTest, { pairedFaces });
  const textureBytes = await encodeRgbaKtx2(baked.atlas.width, baked.atlas.height, baked.atlas.rgba, { srgb: true });
  const modelBytes = await compressGlb(writeGlb({
    generator: "Forge TreeGen cluster card experiment",
    nodes: [{ name: "English Oak 334 LOD2", primitives: [baked.wood, baked.primitive] }],
    materials: [{ name: "Wood", doubleSided: true }, { name: "LeafClusters", doubleSided: !pairedFaces }],
  }));
  const glb = readGlb(modelBytes).json;
  const counts = glb.meshes[0].primitives.map(({ attributes, indices }) => ({
    vertices: glb.accessors[attributes.POSITION].count, triangles: glb.accessors[indices].count / 3,
  }));
  const totals = counts.reduce((sum, part) => ({ vertices: sum.vertices + part.vertices, triangles: sum.triangles + part.triangles }),
    { vertices: 0, triangles: 0 });
  assert.ok(totals.triangles <= 800, `LOD2 exceeded 800 triangles: ${totals.triangles}`);
  assert.equal(counts[1].triangles, baked.cards * (pairedFaces ? 4 : 2));
  await binary(`${folder}/clusters.ktx2`, textureBytes, id("atlas"), "forge.texture@2", { anisotropy: 4, mipmaps: true });
  await binary(`${folder}/oak_lod2.glb`, modelBytes, id("lod2"), "forge.model@2",
    { materials: [family.materials.wood, id("cardsMaterial")], optimize: GENERATED_MODEL_OPTIMIZE });
  const alphaTest = 0.32;
  const baseColor = pairedFaces ? "#d2d2d2" : leaf.baseColor;
  document(`${folder}/clusters.material.json`, {
    schema: "forge.material/1", id: id("cardsMaterial"), materialType: "standard", baseColor,
    baseColorTexture: id("atlas"), alphaMode: "mask", alphaTest, side: pairedFaces ? "front" : "double", flipY: false,
    roughness: leaf.roughness, metalness: leaf.metalness,
  });
  const lods = [...chain.slice(0, 2), { ...chain[2], mesh: id("lod2") }];
  document(`${folder}/oak.plantfamily.json`, { ...family, id: id("family"), prototypes: [{ ...family.prototypes[0], lods }] });
  document(`${folder}/oak.foliagetype.json`, { ...foliage, id: id("foliage"), family: id("family"), lods: lods.slice(1) });
  const level = structuredClone(baseLevel);
  level.id = createId("level");
  const plant = level.actors.find(actor => actor.components.plant);
  plant.name = `English Oak 334, ${name}`;
  plant.components.plant.family = id("family");
  document(`${levelPath}/level.json`, level);
  console.log(`${name}: ${totals.vertices} vertices, ${totals.triangles} triangles (${counts[0].triangles} wood + ${counts[1].triangles} cards)`);
  return { wood: baked.wood, referenceWood: baked.referenceWood, id, report: { name, candidateLevel: levelPath, ...totals, counts,
    bake: { cards: baked.cards, clusters: baked.clusters, width: baked.atlas.width, height: baked.atlas.height,
      alphaTest, baseColor, woodError: baked.woodError, pairedFaces },
    files: { model: { bytes: modelBytes.length, sha256: sha256(modelBytes) }, atlas: { bytes: textureBytes.length, sha256: sha256(textureBytes) } },
  } };
}

const candidates = [await stageCandidate("cards-lod2", false)];
if (mode === "--transition") candidates.push(await stageCandidate("paired-lod2", true));
const saved = await createSaveService({
  policy: createWritePolicy(project, target.manifest.contentRoots),
  check: createDocumentCheck(target.registry, createClassStore(project, target.registry, target.index)),
}).commit({ writes });
assert.equal(saved.status, "saved", JSON.stringify(saved));
const { index } = await openWorldProject(REPO_ROOT, project);
assert.deepEqual(index.issues, []);
for (const { id } of candidates) {
  assert.equal(index.jsonAssets.get(id("family")).prototypes[0].lods[2].mesh, id("lod2"));
  assert.equal(index.metas.get(id("lod2")).import.materials[1], id("cardsMaterial"));
}

const rotate = (pose, angle) => {
  const [x, y, z] = pose.position;
  return { ...pose, position: [x * Math.cos(angle) - z * Math.sin(angle), y, x * Math.sin(angle) + z * Math.cos(angle)] };
};
const poses = {
  far: baseline.poses.far,
  "far-120": rotate(baseline.poses.far, 2 * Math.PI / 3),
  "far-240": rotate(baseline.poses.far, 4 * Math.PI / 3),
  middle: baseline.poses.middle,
  elevated: { ...baseline.poses.far, position: [57.1, 55, 99.6] },
};
const variants = [
  { name: "game-lod0", level: game.level, lod: 0 },
  { name: "game-lod2", level: game.level, lod: 2 },
  { name: "lean-lod2", level: lean.level, lod: 2 },
  ...candidates.map(({ report }) => ({ name: report.name, level: report.candidateLevel, lod: 2 })),
];

function woodMask(primitive, pose) {
  const forward = unit(sub(pose.target, pose.position)), right = unit(cross(forward, [0, 1, 0])), up = cross(right, forward);
  const [image] = rasterize([{ mesh: primitive.mesh, layer: 0 }], {
    center: pose.target, right, up, forward, halfWidth: 6.5, halfHeight: 6.5, halfDepth: 8,
  }, { width: 384, height: 384, layers: 1 });
  return image.albedo.filter((_, i) => i % 4 === 3).map(alpha => Number(alpha > 63));
}

const captured = await withCaptureBrowser(run, async (browser, baseURL) => {
  async function open(label) {
    const page = await browser.newPage({ baseURL, viewport: SMOKE_VIEWPORT, deviceScaleFactor: 1 });
    const errors = watchPageErrors(page);
    await openSmokeLevel(page, label, poses.far);
    const canvas = page.locator("canvas[data-forge-ready='1']");
    const backend = await requireWebGpu(canvas);
    return { page, canvas, errors, backend };
  }
  const empty = await open(baseline.blank);
  const background = await pixels(await empty.canvas.screenshot());
  assert.deepEqual(empty.errors, []);
  await empty.page.close();
  const transitions = {};
  for (const item of variants) {
    const { page, canvas, backend, errors } = await open(item.level);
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
    if (mode === "--transition" && candidates.some(({ report }) => report.name === item.name)) {
      transitions[item.name] = await measureNaturalTransition(page, canvas, poses["far-240"], run, item.name);
    }
    assert.deepEqual(errors, []);
    await page.close();
  }
  const evidence = {};
  for (const [name, pose] of Object.entries(poses)) {
    const shots = variants.map(item => item.shots[name]);
    const path = await strip(join(run, `compare-${name}.png`), shots, baseline.rig.background);
    const rgbs = await Promise.all(shots.map(pixels));
    const [ref, ...others] = rgbs.map(rgb => mask(rgb, background));
    const refWood = woodMask(candidates[0].referenceWood, pose);
    evidence[name] = { path, wood: Object.fromEntries(candidates.map(({ report, wood }) => [report.name, overlap(refWood, woodMask(wood, pose))])),
      silhouettes: Object.fromEntries(variants.slice(1).map((item, i) => [item.name, overlap(ref, others[i])])),
      crownLuminance: Object.fromEntries(variants.map((item, i) => [item.name, crownLuminance(rgbs[i])])),
    };
  }
  let transitionStrip;
  if (mode === "--transition") {
    const horizontal = ["far", "far-120", "far-240"];
    const spread = variant => {
      const tones = horizontal.map(name => evidence[name].crownLuminance[variant].mean);
      return Math.max(...tones) - Math.min(...tones);
    };
    const jump = (variant, i) => {
      const { from, to } = transitions[variant].switches[i];
      return Math.abs(to.crownLuminance.mean - from.crownLuminance.mean);
    };
    assert.ok(spread("paired-lod2") < spread("cards-lod2"), "Paired faces must reduce the horizontal light variation");
    for (const i of [0, 1]) assert.ok(jump("paired-lod2", i) < jump("cards-lod2", i), "Paired faces must reduce the LOD switch's light jump");
    const rows = candidates.flatMap(({ report }) => {
      const { from, to } = transitions[report.name].switches[0];
      return [from, to];
    });
    transitionStrip = await strip(join(run, "compare-transition.png"), rows.map(row => row.path), baseline.rig.background);
    for (const item of Object.values(transitions)) for (const change of item.switches) {
      const [from, to] = await Promise.all([change.from.path, change.to.path].map(pixels));
      change.silhouette = overlap(mask(from, background), mask(to, background));
    }
  }
  return { comparisons: evidence, transitions, transitionStrip };
});

const report = { baselinePath, project, source: game.document.data.source, rig: baseline.rig, poses, variants, ...captured,
  assetIndex: { entries: index.entries.size, issues: index.issues },
  ...candidates[0].report, candidates: candidates.map(({ report }) => report),
};
const reportPath = join(run, "report.json");
await writeFile(reportPath, stringifyDocument(report));
console.log(reportPath);
