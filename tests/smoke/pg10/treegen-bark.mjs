// node tests/smoke/pg10/treegen-bark.mjs [--prepare-only | --capture-only | --editor-only]
import assert from "node:assert/strict";
import { mkdir, readFile, writeFile, copyFile } from "node:fs/promises";
import { join } from "node:path";
import { NodeIO } from "@gltf-transform/core";
import { EXTMeshoptCompression, KHRMeshQuantization } from "@gltf-transform/extensions";
import { expect } from "@playwright/test";
import { MeshoptDecoder } from "meshoptimizer";
import { Matrix4, Quaternion, Ray, Vector3 } from "three";
import sharp from "sharp";
import { generatedOutputId } from "../../../src/engine/procgen/recipeOutput.ts";
import { fileRevision } from "../../../tools/assets/revision.ts";
import { writeProjectTsconfig } from "../../../tools/project/check.ts";
import { generateFromRecipe } from "../../../tools/procgen/generate.ts";
import { sha256 } from "../../../tools/procgen/outputs.ts";
import { REPO_ROOT, SMOKE_VIEWPORT } from "../renderPaths.ts";
import { openSmokeLevel, quaternionOf } from "../smokePage.ts";
import { requireWebGpu, watchPageErrors, withCaptureBrowser } from "../tge/shared.mjs";
import { barkInput, compareSource, importJson, pin, sourceInput, verifyKtx2, writeJson } from "./treegen-bark-maps.mjs";

const output = join(REPO_ROOT, ".forge-cache", "pg10", "treegen-bark");
const projectRoot = join(output, "starter");
const source = join(REPO_ROOT, "content", "packs", "starter", "procgen", "trees");
const treeAssets = join(projectRoot, "content", "trees");
const levelPath = name => "content/levels/" + name;
const recipeId = "ast_7fcef5726dfe48378b5c6450cb2ecd54";
const shots = join(output, "shots");
const id = (prefix, key) => prefix + "_" + key.toString(16).padStart(32, "0");
const variants = [
  { name: "starter-bark", label: "Starter" },
  { name: "oak-bark-512", label: "oakBark 512", size: 512, profile: "oakBark", uvTiling: [2, 1.5] },
  { name: "oak-bark-1024", label: "oakBark 1024", size: 1024, profile: "oakBark", uvTiling: [2, 1.5] },
  { name: "treegen-512", label: "TreeGen 512", size: 512, profile: "treeGenBark", uvTiling: [4, 3] },
  { name: "treegen-1024", label: "TreeGen 1024", size: 1024, profile: "treeGenBark", uvTiling: [4, 3] },
];

function actor(key, name, components, r = [0, 0, 0, 1]) {
  return { id: id("act", key), name, class: null, parent: null, spatiallyLoaded: false,
    transform: { p: [0, 0, 0], r, s: [1, 1, 1] }, components };
}

const sky = actor(1, "Ambient", { light: { type: "forge.skyLight@1", intensity: 0, ambientIntensity: 0.45, backgroundColor: "#777979" } });
const lights = [-1, 1].map((side, index) => {
  const from = new Vector3(side * 0.88, 0.30, 0.36);
  const rotation = new Quaternion().setFromRotationMatrix(new Matrix4().lookAt(from, new Vector3(), new Vector3(0, 1, 0)));
  return actor(index + 10, side < 0 ? "Left light" : "Right light",
    { sun: { type: "forge.directionalLight@1", color: "#fff6e8", intensity: 2.5, castShadow: false } }, rotation.toArray());
});
const plant = (family, prototype = 0) => actor(2, prototype === 0 ? "Oak_1" : "Oak_11_young",
  { plant: { type: "forge.plant@1", family, prototype, seed: 7 } });

// These are the historical oakBark settings from oak-bark.mjs, including its UV scale.
const previousRecipe = {
  seed: 53, oakBark: { grooveWidth: 0.13, grooveDepth: 0.62, fiberDensity: 62, wear: 0.48, scarFrequency: 3, lichenCoverage: 0.28 },
  colorRamp: [{ at: 0.15, color: "#302620" }, { at: 0.53, color: "#665746" }, { at: 0.88, color: "#8f8170" }],
  normalStrength: 2.4, roughness: [0.94, 0.81], aoStrength: 0.7, metalness: 0,
};

// The mesh draw uses its model import slots; the family also needs the wood link for plant shading.
async function bindWoodMeshes(family, folder, material, recipe) {
  await mkdir(folder, { recursive: true });
  const bindings = [];
  for (const prototype of family.prototypes.filter(item => item.seed === 1 || item.seed === 11)) {
    const name = "Oak_" + prototype.seed + (prototype.young ? "_young" : "");
    for (const [index, lod] of prototype.lods.entries()) {
      const file = name + "_lod" + index + ".glb";
      const upstream = join(source, "Oak", file), local = join(folder, file);
      const meta = await importJson(upstream + ".meta.json");
      assert.equal(meta.id, lod.mesh);
      assert.equal(meta.import.materials[1], family.materials.leaf);
      const mesh = generatedOutputId(recipe, file);
      await copyFile(upstream, local);
      const contentHash = sha256(await readFile(local));
      assert.equal(contentHash, meta.generated.contentHash);
      assert.equal(contentHash, sha256(await readFile(upstream)));
      await writeJson(local + ".meta.json", { ...meta, id: mesh,
        import: { ...meta.import, materials: [material, ...meta.import.materials.slice(1)] } });
      lod.mesh = mesh;
      bindings.push({ file, mesh, starterMesh: meta.id, contentHash, wood: material, leaf: meta.import.materials[1] });
    }
  }
  return bindings;
}

async function prepareVariant(variant, index, starterFamily, starterMaterial) {
  const { name, profile, size, uvTiling } = variant;
  let family = starterFamily, textures, compression, bindings, textureStem = "Bark", material = starterMaterial;
  if (profile) {
    const stem = profile === "treeGenBark" ? "EnglishOak334_" + size : "PreviousOakBark_" + size;
    textureStem = stem;
    const recipe = "content/trees/" + stem + ".surfacetexturerecipe.json";
    const id = generatedOutputId(recipeId, name);
    const inputs = profile === "treeGenBark" ? { seed: sourceInput.seed, treeGenBark: barkInput } : previousRecipe;
    await writeJson(join(projectRoot, recipe), {
      schema: "forge.surfaceTextureRecipe/1", id, size: String(size), profile, format: "ktx2", ...inputs,
    });
    const options = { engineRoot: REPO_ROOT, projectRoot, recipe, force: true };
    textures = await generateFromRecipe(options);
    assert.deepEqual(textures.warnings, []);
    const getFile = slot => join(treeAssets, stem, stem + "_" + slot + ".ktx2");
    if (profile === "treeGenBark") {
      const regenerated = await generateFromRecipe({ ...options, dryRun: true });
      assert.ok(regenerated.files.length === 6 && regenerated.files.every(file => file.status === "unchanged"));
      compression = await verifyKtx2(output, size, getFile);
    }
    material = { ...starterMaterial, id: generatedOutputId(id, "woodMaterial"), uvTiling,
      baseColorTexture: generatedOutputId(id, "surface/basecolor"), normalTexture: generatedOutputId(id, "surface/normal"),
      ormTexture: generatedOutputId(id, "surface/orm") };
    await writeJson(join(treeAssets, "M_" + stem + ".material.json"), material);
    family = { ...structuredClone(starterFamily), id: generatedOutputId(id, "family"),
      materials: { ...starterFamily.materials, wood: material.id } };
    bindings = await bindWoodMeshes(family, join(treeAssets, stem, "meshes"), material.id, id);
    await writeJson(join(treeAssets, stem + ".plantfamily.json"), family);
  }
  const folder = join(projectRoot, levelPath(name));
  const level = { schema: "forge.level/1", id: id("lvl", 100 + index),
    settings: { wind: { directionDeg: 0, strength: 0, gust: 0 } },
    actors: [sky, lights[0], plant(family.id)] };
  await mkdir(folder, { recursive: true });
  await writeJson(join(folder, "level.json"), level);
  await writeJson(join(folder, "cells.json"), {
    schema: "forge.levelCells/1", level: level.id, persistent: fileRevision(await readFile(join(folder, "level.json"))), cells: {},
  });
  return { ...variant, family: family.id, material, textureStem, textures, compression, bindings };
}

async function prepare() {
  await mkdir(treeAssets, { recursive: true });
  await mkdir(join(projectRoot, "src"), { recursive: true });
  const starter = await importJson(join(REPO_ROOT, "samples", "starter", "forge.project.json"));
  await writeJson(join(projectRoot, "forge.project.json"), { ...starter, id: "pg10treegenbark", name: "PG10.1 TreeGen Oak",
    devPort: 5510, startLevel: levelPath("treegen-1024") });
  await writeFile(join(projectRoot, "src", "game.ts"), 'import { defineGameModule } from "@forge/sdk";\nexport default defineGameModule({ id: "pg10.main" });\n');
  await copyFile(join(REPO_ROOT, "samples/starter/tsconfig.json"), join(projectRoot, "tsconfig.json"));
  await writeProjectTsconfig(projectRoot, REPO_ROOT);
  await copyFile(join(REPO_ROOT, "src/engine/procgen/texture/treegen/LICENSE"), join(projectRoot, "TREEGEN-LICENSE.txt"));
  const rawMaps = await compareSource(output);
  const family = await importJson(join(source, "Oak", "Oak.plantfamily.json"));
  const material = await importJson(join(source, "M_Bark.material.json"));
  const prepared = [];
  for (const [index, variant] of variants.entries()) {
    prepared.push(await prepareVariant(variant, index, family, material));
    console.log("PG10.1 prepared", variant.name);
  }
  const report = { pin, sourceInput, barkInput, projectRoot, rawMaps, variants: prepared, sharedPrototypes: family.prototypes };
  await writeJson(join(output, "prepared.json"), report);
  return report;
}

async function subjectSurface(seed, height) {
  await MeshoptDecoder.ready;
  const io = new NodeIO().registerExtensions([EXTMeshoptCompression, KHRMeshQuantization])
    .registerDependencies({ "meshopt.decoder": MeshoptDecoder });
  const file = "Oak_" + seed + (seed > 10 ? "_young" : "") + "_lod0.glb";
  const document = await io.read(join(source, "Oak", file));
  const node = document.getRoot().listNodes().find(node => node.getMesh()?.listPrimitives().some(p => p.getMaterial()?.getName() === "Wood"));
  const wood = node.getMesh().listPrimitives().find(p => p.getMaterial()?.getName() === "Wood");
  const positions = wood.getAttribute("POSITION"), indices = wood.getIndices().getArray(), uv = wood.getAttribute("TEXCOORD_0");
  const matrix = new Matrix4().fromArray(node.getWorldMatrix()), xyz = [0, 0, 0];
  const vertex = (index, out) => out.fromArray(positions.getElement(index, xyz)).applyMatrix4(matrix);
  const a = new Vector3(), b = new Vector3(), c = new Vector3(), point = new Vector3();
  const from = new Vector3(0, height, 0);
  function surface(direction) {
    const ray = new Ray(from.clone().addScaledVector(direction, 4), direction.clone().negate());
    let nearest = -Infinity;
    for (let i = 0; i < indices.length; i += 3) {
      if (ray.intersectTriangle(vertex(indices[i], a), vertex(indices[i + 1], b), vertex(indices[i + 2], c), false, point))
        nearest = Math.max(nearest, point.clone().sub(from).dot(direction));
    }
    assert.ok(Number.isFinite(nearest), file + " surface");
    return from.clone().addScaledVector(direction, nearest);
  }
  const front = new Vector3(0, 0, 1);
  const seamLow = new Vector3(), seamHigh = new Vector3(), trial = new Vector3(), uvValue = [0, 0];
  seamLow.y = -Infinity;
  seamHigh.y = Infinity;
  for (let i = 0; i < uv.getCount(); i++) {
    if (uv.getElement(i, uvValue)[0] !== 0) continue;
    vertex(i, trial);
    if (Math.hypot(trial.x, trial.z) > 0.8) continue;
    if (trial.y <= height && trial.y > seamLow.y) seamLow.copy(trial);
    if (trial.y >= height && trial.y < seamHigh.y) seamHigh.copy(trial);
  }
  assert.ok(Number.isFinite(seamLow.y) && Number.isFinite(seamHigh.y));
  const t = (height - seamLow.y) / (seamHigh.y - seamLow.y || 1);
  const seam = seamLow.lerp(seamHigh, t);
  const seamDirection = seam.clone().sub(from).setY(0).normalize();
  return { front: { point: surface(front), direction: front }, seam: { point: seam, direction: seamDirection } };
}

function pose(name, { point, direction }, distance, side, lod = 0, prototype = 0) {
  return { name, target: point.toArray(), position: point.clone().addScaledVector(direction, distance).toArray(),
    distance, side, lod, prototype };
}

function barkTextureUrls(urls, stem) {
  return ["basecolor", "normal", "orm"].map(slot => [...urls].find(href => {
    const url = new URL(href);
    const path = url.searchParams.get("path") ?? url.pathname;
    return path.endsWith("/" + stem + "_" + slot + ".ktx2");
  }));
}

async function verifyEditor(browser, baseURL, pose) {
  const page = await browser.newPage({ baseURL, viewport: SMOKE_VIEWPORT, deviceScaleFactor: 1 });
  const errors = watchPageErrors(page);
  const loaded = new Set();
  page.on("response", response => {
    if (response.ok()) loaded.add(response.url());
  });
  try {
    await page.addInitScript(({ position, quaternion }) => {
      const key = "forge.editor.cameraPose." + encodeURIComponent("PG10.1 TreeGen Oak/content/levels/treegen-1024");
      localStorage.setItem(key, JSON.stringify({ position, quaternion, up: [0, 1, 0] }));
    }, { position: pose.position, quaternion: quaternionOf(pose) });
    await page.goto("/?editor&level=" + encodeURIComponent(levelPath("treegen-1024")));
    await page.locator('[data-testid="forge-editor"][data-editor-ready="1"]').waitFor({ timeout: 90_000 });
    const canvas = page.locator('.editor-viewport-host canvas[data-forge-backend="webgpu"]');
    await canvas.waitFor({ timeout: 90_000 });
    await page.locator('[data-testid="outliner-row"][data-actor-id="' + id("act", 2) + '"]').waitFor();
    const urls = () => barkTextureUrls(loaded, "EnglishOak334_1024");
    await expect.poll(() => urls().every(Boolean), { timeout: 30_000 }).toBe(true);
    // Textures can finish loading while the plant pipeline is still preparing.
    const bounds = await canvas.boundingBox();
    await expect.poll(async () => {
      const pixels = await canvas.screenshot();
      const { channels } = await sharp(await sharp(pixels).extract({
        left: Math.floor(bounds.width / 2) - 48, top: Math.floor(bounds.height / 3), width: 96, height: 96,
      }).toBuffer()).stats();
      return channels[0].stdev;
    }, { timeout: 30_000 }).toBeGreaterThan(12);
    const screenshot = join(output, "editor-treegen-1024.png");
    await page.screenshot({ path: screenshot });
    assert.deepEqual(errors, []);
    return { backend: await requireWebGpu(canvas), textures: urls(), screenshot };
  } finally {
    await page.close();
  }
}

async function capture(prepared) {
  await mkdir(shots, { recursive: true });
  const mature = await subjectSurface(1, 1.65), young = await subjectSurface(11, 1.1);
  const poses = [0.5, 2, 8].flatMap(distance => [0, 1].map(side =>
    pose(distance + "m-" + (side ? "right" : "left"), mature.front, distance, side)));
  const seam = pose("seam-0.5m", mature.seam, 0.5, 0);
  const seamTurn = new Quaternion().setFromUnitVectors(new Vector3(0, 0, 1), mature.seam.direction);
  seam.lightRotation = seamTurn.multiply(new Quaternion().fromArray(lights[0].transform.r)).toArray();
  poses.push(seam, pose("young-2m", young.front, 2, 0, 0, 2));
  const fullTree = { point: new Vector3(0, 6.5, 0), direction: new Vector3(0, 0, 1) };
  poses.push(pose("far-lod2", fullTree, 38, 0, 2), pose("far-impostor", fullTree, 38, 0, 3));
  return withCaptureBrowser(output, async (browser, baseURL) => {
    const result = [];
    for (const variant of prepared.variants) {
      const page = await browser.newPage({ baseURL, viewport: SMOKE_VIEWPORT, deviceScaleFactor: 1 });
      const errors = watchPageErrors(page);
      const loaded = new Set();
      page.on("response", response => {
        if (response.ok()) loaded.add(response.url());
      });
      try {
        await openSmokeLevel(page, levelPath(variant.name), { position: [0, 1.65, 5], target: [0, 1.65, 0] });
        const canvas = page.locator("canvas[data-forge-ready='1']");
        const backend = await requireWebGpu(canvas);
        const captures = [];
        let currentPrototype = 0;
        for (const shot of poses) {
          const { position, target, lod, side, prototype } = shot;
          const changed = currentPrototype !== prototype;
          currentPrototype = prototype;
          const light = structuredClone(lights[side]);
          if (shot.lightRotation) light.transform.r = shot.lightRotation;
          await page.evaluate(async ({ position, target, lod, light, other, tree }) => {
            const dev = window.__forgeDev;
            dev.destroy([light.id, other]);
            dev.spawn([light]);
            if (tree) {
              dev.destroy([tree.id]);
              dev.spawn([tree]);
            }
            dev.moveCamera(...position, target);
            await dev.foliageLod(lod);
          }, { position, target, lod, light, other: lights[1 - side].id, tree: changed ? plant(variant.family, prototype) : null });
          await page.waitForFunction(() => {
            const host = window.__forgeDev.host();
            return host?.gpuDriven.stats().batches > 0 && host.preparingObjects().length === 0 && host.cache.stats().pending === 0;
          }, null, { timeout: 90_000 });
          await page.evaluate(() => new Promise(resolve => {
            let frames = 12;
            function tick() { if (--frames > 0) requestAnimationFrame(tick); else resolve(); }
            requestAnimationFrame(tick);
          }));
          const path = join(shots, variant.name + "-" + shot.name + ".png");
          await canvas.screenshot({ path });
          const drawing = await page.evaluate(() => {
            const host = window.__forgeDev.host();
            return { exposure: host.world.output.exposure, fov: host.camera.fov, draws: host.gpuDriven.lastDraws };
          });
          assert.ok(drawing.draws > 0, path);
          captures.push({ ...shot, ...drawing, path });
        }
        const barkTextures = barkTextureUrls(loaded, variant.textureStem);
        assert.ok(barkTextures.every(Boolean), variant.name + " did not draw with all three bark textures");
        const textureProof = await page.evaluate(async ({ baseColorTexture, normalTexture, ormTexture }) => {
          const resources = window.__forgeDev.host().resources("pg10 bark proof");
          try {
            const textures = await Promise.all([
              resources.texture(baseColorTexture, "srgb"), resources.texture(normalTexture, "linear"), resources.texture(ormTexture, "linear"),
            ]);
            return textures.map(texture => ({ colorSpace: texture.colorSpace, format: texture.format,
              compressed: texture.isCompressedTexture === true, flipY: texture.flipY, mipCount: texture.mipmaps.length }));
          } finally {
            resources.releaseAll();
          }
        }, variant.material);
        assert.deepEqual(textureProof.map(texture => texture.colorSpace), ["srgb", "", ""]);
        assert.ok(textureProof.every(texture => texture.compressed && !texture.flipY));
        assert.deepEqual(errors, []);
        result.push({ name: variant.name, label: variant.label, backend, barkTextures, textureProof, captures });
        console.log("PG10.1 captured", variant.name, backend.adapter, captures.length);
      } finally {
        await page.close();
      }
    }
    await montages(result);
    const record = { viewport: SMOKE_VIEWPORT, profile: "high", lights, sky, captures: result };
    await writeJson(join(output, "capture.json"), record);

    const editor = await verifyEditor(browser, baseURL, poses.find(shot => shot.name === "2m-left"));
    await writeJson(join(output, "capture.json"), { ...record, editor });
  });
}

async function montages(captures) {
  const comparison = join(output, "compare");
  await mkdir(comparison, { recursive: true });
  for (const [index, shot] of captures[0].captures.entries()) {
    const width = 480, height = 698, left = 570;
    const strips = await Promise.all(captures.map(async ({ label, captures }, column) => {
      const frame = captures[index];
      assert.deepEqual({ ...frame, path: "" }, { ...shot, path: "" }, "matched pose " + shot.name);
      const x = column * width;
      const panel = await sharp(frame.path).extract({ left, top: 0, width: 780, height: 1080 })
        .resize(width, height - 34, { fit: "fill" }).png().toBuffer();
      const legend = Buffer.from('<svg width="' + width + '" height="34"><text x="14" y="24" fill="white" font-family="sans-serif" font-size="18">' + label + '</text></svg>');
      return [{ input: panel, left: x, top: 34 }, { input: legend, left: x, top: 0 }];
    }));
    if (shot.name === "0.5m-left") {
      const hashes = await Promise.all(captures.map(async row => sha256(await readFile(row.captures[index].path))));
      assert.equal(new Set(hashes).size, captures.length, "all five materials must change the close view");
    }
    await sharp({ create: { width: width * strips.length, height, channels: 3, background: "#202224" } })
      .composite(strips.flat()).png().toFile(join(comparison, shot.name + ".png"));
  }
}

const mode = process.argv[2];
if (mode === "--editor-only") {
  const path = join(output, "capture.json"), record = await importJson(path);
  const pose = record.captures[0].captures.find(shot => shot.name === "2m-left");
  const editor = await withCaptureBrowser(output, (browser, baseURL) => verifyEditor(browser, baseURL, pose));
  await writeJson(path, { ...record, editor });
  console.log("PG10.1 editor WebGPU", editor.textures);
} else {
  const prepared = mode === "--capture-only" ? await importJson(join(output, "prepared.json")) : await prepare();
  if (mode !== "--prepare-only") await capture(prepared);
}
