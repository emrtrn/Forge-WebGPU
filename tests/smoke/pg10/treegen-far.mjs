// Run with node tests/smoke/pg10/treegen-far.mjs <treegen-cli report.json>.
import assert from "node:assert/strict";
import { copyFile, cp, mkdir, mkdtemp, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import sharp from "sharp";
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
import { makeFarOak } from "./treegen-far-geometry.mjs";

const baselinePath = process.argv[2];
assert.ok(baselinePath, "Pass report.json from tests/smoke/pg10/treegen-cli.mjs");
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
const baked = await makeFarOak(join(project, pathOf(chain[0].mesh)),
  join(project, pathOf(leanFamily.prototypes[0].lods[2].mesh)), { ...texture, rgba: texture.data }, leaf.alphaTest);

const folder = "content/trees/english-oak-334-clusters";
const candidateLevel = "content/levels/english-oak-334-clusters";
const id = role => outputId(game.document.id, `far-experiment/${role}`);
const source = target.index.metas.get(chain[0].mesh);
const textureBytes = await encodeRgbaKtx2(baked.atlas.width, baked.atlas.height, baked.atlas.rgba, { srgb: true });
const modelBytes = await compressGlb(writeGlb({
  generator: "Forge TreeGen cluster card experiment",
  nodes: [{ name: "English Oak 334 LOD2", primitives: [baked.wood, baked.primitive] }],
  materials: [{ name: "Wood", doubleSided: true }, { name: "LeafClusters", doubleSided: true }],
}));
const glb = readGlb(modelBytes).json;
const counts = glb.meshes[0].primitives.map(({ attributes, indices }) => ({
  vertices: glb.accessors[attributes.POSITION].count, triangles: glb.accessors[indices].count / 3,
}));
const totals = counts.reduce((sum, part) => ({ vertices: sum.vertices + part.vertices, triangles: sum.triangles + part.triangles }),
  { vertices: 0, triangles: 0 });
assert.ok(totals.triangles <= 800, `LOD2 exceeded 800 triangles: ${totals.triangles}`);
assert.equal(counts[1].triangles, baked.cards * 2);

const writes = [];
function document(path, json) {
  writes.push({ path, base: null, text: stringifyDocument(json) });
}
async function binary(name, bytes, guid, type, settings) {
  const staged = join(run, name);
  const path = `${folder}/${name}`;
  await writeFile(staged, bytes);
  writes.push({ path, base: null, staged });
  document(`${path}.meta.json`, {
    schema: "forge.assetMeta/1", id: guid, type, license: source.license, source: source.source, import: settings,
  });
}
await binary("clusters.ktx2", textureBytes, id("atlas"), "forge.texture@2", { anisotropy: 4, mipmaps: true });
await binary("oak_lod2.glb", modelBytes, id("lod2"), "forge.model@2",
  { materials: [family.materials.wood, id("cardsMaterial")], optimize: GENERATED_MODEL_OPTIMIZE });
const alphaTest = 0.32;
document(`${folder}/clusters.material.json`, {
  schema: "forge.material/1", id: id("cardsMaterial"), materialType: "standard", baseColor: leaf.baseColor,
  baseColorTexture: id("atlas"), alphaMode: "mask", alphaTest, side: "double", flipY: false,
  roughness: leaf.roughness, metalness: leaf.metalness,
});
const lods = [...chain.slice(0, 2), { ...chain[2], mesh: id("lod2") }];
document(`${folder}/oak.plantfamily.json`, { ...family, id: id("family"), prototypes: [{ ...family.prototypes[0], lods }] });
const foliage = target.index.jsonAssets.get(outputId(game.document.id, "treegen/334/foliageType"));
document(`${folder}/oak.foliagetype.json`, { ...foliage, id: id("foliage"), family: id("family"), lods: lods.slice(1) });
const level = await readJson(join(project, game.level, "level.json"));
level.id = createId("level");
const plant = level.actors.find(actor => actor.components.plant);
plant.name = "English Oak 334, cluster card experiment";
plant.components.plant.family = id("family");
document(`${candidateLevel}/level.json`, level);
const saved = await createSaveService({
  policy: createWritePolicy(project, target.manifest.contentRoots),
  check: createDocumentCheck(target.registry, createClassStore(project, target.registry, target.index)),
}).commit({ writes });
assert.equal(saved.status, "saved", JSON.stringify(saved));
const { index } = await openWorldProject(REPO_ROOT, project);
assert.deepEqual(index.issues, []);
assert.equal(index.jsonAssets.get(id("family")).prototypes[0].lods[2].mesh, id("lod2"));
assert.equal(index.metas.get(id("lod2")).import.materials[1], id("cardsMaterial"));
console.log(`LOD2 ${totals.vertices} vertices, ${totals.triangles} triangles (${counts[0].triangles} wood + ${counts[1].triangles} cards)`);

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
  { name: "cards-lod2", level: candidateLevel, lod: 2 },
];

function overlap(a, b) {
  let reference = 0, candidate = 0, intersection = 0, union = 0;
  for (let i = 0; i < a.length; i++) {
    reference += a[i]; candidate += b[i];
    intersection += a[i] & b[i];
    union += a[i] | b[i];
  }
  assert.ok(reference > 0 && candidate > 0, "Both masks must contain visible geometry");
  return { referencePixels: reference, candidatePixels: candidate, iou: intersection / union, coverageRatio: candidate / reference };
}

function woodMask(primitive, pose) {
  const forward = unit(sub(pose.target, pose.position)), right = unit(cross(forward, [0, 1, 0])), up = cross(right, forward);
  const [image] = rasterize([{ mesh: primitive.mesh, layer: 0 }], {
    center: pose.target, right, up, forward, halfWidth: 6.5, halfHeight: 6.5, halfDepth: 8,
  }, { width: 384, height: 384, layers: 1 });
  return image.albedo.filter((_, i) => i % 4 === 3).map(alpha => Number(alpha > 63));
}

async function pixels(png) {
  return sharp(png).removeAlpha().raw().toBuffer();
}

function mask(rgb, background) {
  return Uint8Array.from({ length: rgb.length / 3 }, (_, i) => {
    const offset = i * 3;
    return Number([0, 1, 2].some(channel => Math.abs(rgb[offset + channel] - background[offset + channel]) > 10));
  });
}

const comparisons = await withCaptureBrowser(run, async (browser, baseURL) => {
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
    assert.deepEqual(errors, []);
    await page.close();
  }
  const evidence = {};
  for (const [name, pose] of Object.entries(poses)) {
    const shots = variants.map(item => item.shots[name]);
    // The full-resolution screenshots are kept, and the strip crops the same rectangle from each.
    const crop = { left: 720, top: 360, width: 480, height: 360 };
    const panels = await Promise.all(shots.map(path => sharp(path).extract(crop).png().toBuffer()));
    const path = join(run, `compare-${name}.png`);
    await sharp({ create: { width: crop.width * panels.length, height: crop.height, channels: 3, background: baseline.rig.background } })
      .composite(panels.map((input, i) => ({ input, left: i * crop.width, top: 0 }))).png().toFile(path);
    const [ref, ...others] = await Promise.all(shots.map(async shot => mask(await pixels(shot), background)));
    const wood = overlap(woodMask(baked.referenceWood, pose), woodMask(baked.wood, pose));
    evidence[name] = { path, wood, silhouettes: Object.fromEntries(variants.slice(1).map((item, i) => [item.name, overlap(ref, others[i])])) };
  }
  return evidence;
});

const report = { baselinePath, project, candidateLevel, source: game.document.data.source, rig: baseline.rig, poses, variants, comparisons,
  assetIndex: { entries: index.entries.size, issues: index.issues }, vertices: totals.vertices, triangles: totals.triangles, counts,
  bake: { cards: baked.cards, clusters: baked.clusters, width: baked.atlas.width, height: baked.atlas.height, alphaTest, woodError: baked.woodError },
  files: { model: { bytes: modelBytes.length, sha256: sha256(modelBytes) }, atlas: { bytes: textureBytes.length, sha256: sha256(textureBytes) } },
};
const reportPath = join(run, "report.json");
await writeFile(reportPath, stringifyDocument(report));
console.log(reportPath);
