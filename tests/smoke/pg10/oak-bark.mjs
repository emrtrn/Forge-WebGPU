// node tests/smoke/pg10/oak-bark.mjs [--prepare-only | --capture-only]
// Prepare isolated copies of the starter oak, then capture them on headed WebGPU.
import assert from "node:assert/strict";
import { cp, mkdir, readFile, readdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { NodeIO } from "@gltf-transform/core";
import { EXTMeshoptCompression, KHRMeshQuantization } from "@gltf-transform/extensions";
import { MeshoptDecoder } from "meshoptimizer";
import sharp from "sharp";
import { Matrix4, Quaternion, Ray, Vector3 } from "three";
import { normalizeJsonAsset } from "../../../src/core/index.ts";
import { generatedOutputId } from "../../../src/engine/procgen/recipeOutput.ts";
import { SurfaceTextureRecipeAssetType } from "../../../src/features/procgen/schema.ts";
import { fileRevision } from "../../../tools/assets/revision.ts";
import { generateFromRecipe, GENERATOR_VERSIONS } from "../../../tools/procgen/generate.ts";
import { decodeKtx2Rgba } from "../../../tools/procgen/ktx2.ts";
import { REPO_ROOT, SMOKE_VIEWPORT } from "../renderPaths.ts";
import { openSmokeLevel } from "../smokePage.ts";
import { requireWebGpu, watchPageErrors, withCaptureBrowser } from "../tge/shared.mjs";

const output = join(REPO_ROOT, ".forge-cache", "pg10", "oak-bark");
const source = join(REPO_ROOT, "content", "packs", "starter", "procgen", "trees");
const level = "content/levels/oak-bark";
const recipeId = "ast_b093a1b35008429abe5944ca88ef87c5";
const materialId = generatedOutputId(recipeId, "material");
const variants = [{ name: "current" }, { name: "oak-512", size: 512 }, { name: "oak-1024", size: 1024 }];
const readJson = async (path) => JSON.parse(await readFile(path, "utf8"));
const writeJson = (path, doc) => writeFile(path, `${JSON.stringify(doc, null, 2)}\n`);

function actor(key, components, rotation = [0, 0, 0, 1]) {
  return { id: `act_${key.toString(16).padStart(32, "0")}`, name: `PG10 oak bark ${key}`,
    class: null, parent: null, spatiallyLoaded: false, transform: { p: [0, 0, 0], r: rotation, s: [1, 1, 1] },
    components };
}

async function prepare(variant, baseline) {
  const run = join(output, variant.name), projectRoot = join(run, "starter");
  const content = join(projectRoot, "content"), target = join(content, "trees"), oak = join(target, "Oak");
  await mkdir(target, { recursive: true });
  await mkdir(join(projectRoot, level), { recursive: true });
  await mkdir(join(projectRoot, "src"), { recursive: true });
  const starter = await readJson(join(REPO_ROOT, "samples", "starter", "forge.project.json"));
  await writeJson(join(projectRoot, "forge.project.json"), { ...starter, contentPacks: [], startLevel: level });
  await writeFile(join(projectRoot, "src", "game.ts"), 'import { defineGameModule } from "@forge/sdk";\nexport default defineGameModule({ id: "pg10.main" });\n');
  const levelPath = join(projectRoot, level, "level.json");
  const levelId = "lvl_367e04c7be7167bcccf382b722f7a1c6";
  await writeJson(levelPath, { schema: "forge.level/1", id: levelId,
    settings: { wind: { directionDeg: 0, strength: 0, gust: 0 } },
    actors: [actor(1, { light: { type: "forge.skyLight@1", intensity: 0, ambientIntensity: 0.45, backgroundColor: "#777979" } })] });
  await writeJson(join(projectRoot, level, "cells.json"), {
    schema: "forge.levelCells/1", level: levelId, persistent: fileRevision(await readFile(levelPath)), cells: {},
  });
  for (const name of ["Oak", "Bark", "Oak.treerecipe.json", "Bark.surfacetexturerecipe.json", "M_Bark.material.json"]) {
    await cp(join(source, name), join(target, name), { recursive: true });
  }
  const material = await readJson(join(target, "M_Bark.material.json"));
  if (!variant.size) return { run, oak, material };

  const bark = {
    schema: "forge.surfaceTextureRecipe/1", id: recipeId, generatorVersion: GENERATOR_VERSIONS.surfaceTexture,
    seed: 53, size: String(variant.size), profile: "oakBark",
    oakBark: { grooveWidth: 0.13, grooveDepth: 0.62, fiberDensity: 62, wear: 0.48, scarFrequency: 3, lichenCoverage: 0.28 },
    colorRamp: [{ at: 0.15, color: "#302620" }, { at: 0.53, color: "#665746" }, { at: 0.88, color: "#8f8170" }],
    normalStrength: 2.4, roughness: [0.94, 0.81], aoStrength: 0.7, metalness: 0, format: "ktx2",
  };
  const barkPath = join(target, "BarkOak.surfacetexturerecipe.json");
  const normalized = normalizeJsonAsset(SurfaceTextureRecipeAssetType, bark, { strict: true });
  assert.ok(normalized.ok && normalized.value);
  await writeJson(barkPath, normalized.value);
  const saved = normalizeJsonAsset(SurfaceTextureRecipeAssetType, await readJson(barkPath), { strict: true });
  assert.ok(saved.ok);
  assert.equal(saved.value.profile, bark.profile);
  assert.deepEqual(saved.value.oakBark, bark.oakBark);
  const options = { engineRoot: REPO_ROOT, projectRoot, recipe: "content/trees/BarkOak.surfacetexturerecipe.json", force: true };
  const textures = await generateFromRecipe(options);
  const repeated = await generateFromRecipe({ ...options, dryRun: true });
  assert.equal(repeated.files.length, 6);
  assert.ok(repeated.files.every(({ status }) => status === "unchanged"));
  const maps = {};
  for (const slot of ["basecolor", "normal", "orm"]) {
    const binary = join(target, "BarkOak", `BarkOak_${slot}.ktx2`);
    const bytes = await readFile(binary);
    const meta = await readJson(`${binary}.meta.json`);
    assert.equal(meta.id, generatedOutputId(recipeId, `surface/${slot}`));
    assert.equal(bytes.readUInt32LE(20), variant.size);
    assert.equal(bytes.readUInt32LE(24), variant.size);
    const mips = bytes.readUInt32LE(40);
    assert.equal(mips, 1 + Math.log2(variant.size));
    maps[slot] = { id: meta.id, bytes: bytes.length, mips, hash: meta.generated.contentHash };
    if (slot === "basecolor") {
      const { width, height, data } = await decodeKtx2Rgba(bytes);
      const positions = Array.from({ length: 9 }, (_, index) => ({ input: data, raw: { width, height, channels: 4 },
        left: (index % 3) * width, top: Math.floor(index / 3) * height }));
      await sharp({ create: { width: 3 * width, height: 3 * height, channels: 4, background: "#000" } })
        .composite(positions).png().toFile(join(output, `${variant.name}-tiles.png`));
    }
  }
  const candidate = { ...material, id: materialId, uvTiling: [2, 1.5],
    baseColorTexture: maps.basecolor.id, normalTexture: maps.normal.id, ormTexture: maps.orm.id };
  await writeJson(join(target, "M_BarkOak.material.json"), candidate);
  const oakRecipePath = join(target, "Oak.treerecipe.json");
  const oakRecipe = await readJson(oakRecipePath);
  oakRecipe.materials.wood = materialId;
  await writeJson(oakRecipePath, oakRecipe);
  const tree = await generateFromRecipe({ ...options, recipe: "content/trees/Oak.treerecipe.json" });
  assert.deepEqual(tree.warnings, []);
  const stable = await readdir(baseline.oak);
  for (const name of stable.filter(name => name.endsWith(".glb") || /_leaf(?:_normal)?\.ktx2$/.test(name))) {
    assert.deepEqual(await readFile(join(oak, name)), await readFile(join(baseline.oak, name)), name);
  }
  return { run, oak, material: candidate, textures, maps, tree };
}

async function surfacePoint(oak, file, height) {
  await MeshoptDecoder.ready;
  const io = new NodeIO().registerExtensions([EXTMeshoptCompression, KHRMeshQuantization])
    .registerDependencies({ "meshopt.decoder": MeshoptDecoder });
  const document = await io.read(join(oak, `${file}_lod0.glb`));
  const node = document.getRoot().listNodes().find(node => node.getMesh()?.listPrimitives().some(p => p.getMaterial()?.getName() === "Wood"));
  const wood = node.getMesh().listPrimitives().find(p => p.getMaterial()?.getName() === "Wood");
  const positions = wood.getAttribute("POSITION"), indices = wood.getIndices().getArray();
  const matrix = new Matrix4().fromArray(node.getWorldMatrix()), xyz = [0, 0, 0];
  const vertex = (index, out) => out.fromArray(positions.getElement(indices[index], xyz)).applyMatrix4(matrix);
  const ray = new Ray(new Vector3(0, height, 4), new Vector3(0, 0, -1));
  const a = new Vector3(), b = new Vector3(), c = new Vector3(), point = new Vector3();
  let nearest = -Infinity;
  for (let i = 0; i < indices.length; i += 3) {
    if (ray.intersectTriangle(vertex(i, a), vertex(i + 1, b), vertex(i + 2, c), false, point)) nearest = Math.max(nearest, point.z);
  }
  assert.ok(Number.isFinite(nearest), `no trunk at ${file} height ${height}`);
  return nearest;
}

async function capture(variant, data, subjects) {
  return withCaptureBrowser(data.run, async (browser, baseURL) => {
    const page = await browser.newPage({ baseURL, viewport: SMOKE_VIEWPORT, deviceScaleFactor: 1 });
    page.setDefaultTimeout(30_000);
    const errors = watchPageErrors(page);
    const failedRequests = [];
    page.on("pageerror", error => console.error(`PG10 ${variant.name}: ${error.message}`));
    page.on("response", response => {
      if (response.status() >= 400) failedRequests.push(`${response.status()} ${response.url()}`);
    });
    const family = await readJson(join(data.oak, "Oak.plantfamily.json"));
    const lights = [-1, 1].map((side, index) => {
      const from = new Vector3(side * 0.88, 0.30, 0.36);
      const rotation = new Quaternion().setFromRotationMatrix(new Matrix4().lookAt(from, new Vector3(), new Vector3(0, 1, 0)));
      return actor(10 + index, { sun: { type: "forge.directionalLight@1", color: "#fff6e8", intensity: 2.5, castShadow: false } }, rotation.toArray());
    });
    try {
      await openSmokeLevel(page, level, { position: [0, 1.65, 5], target: [0, 1.65, 0] });
    } catch (error) {
      const status = await page.locator("body").innerText().catch(() => "");
      throw new Error(`PG10 ${variant.name} could not open: ${[status, ...errors].filter(Boolean).join(" | ")}`, { cause: error });
    }
    const canvas = page.locator("canvas[data-forge-ready='1']");
    const backend = await requireWebGpu(canvas);
    console.log(`PG10 ${variant.name} ${backend.adapter?.description || backend.adapter?.device || "WebGPU ready"}`);
    const shots = [];
    for (const subject of subjects) {
      const plant = actor(2, { plant: { type: "forge.plant@1", family: family.id, prototype: subject.prototype, seed: 7 } });
      await page.evaluate(async ({ plant }) => {
        const dev = window.__forgeDev;
        dev.destroy([plant.id]);
        dev.spawn([plant]);
        await dev.foliageLod(0);
      }, { plant });
      await page.waitForFunction(() => {
        const host = window.__forgeDev.host();
        return host?.gpuDriven.stats().batches > 0 && host.preparingObjects().length === 0 && host.cache.stats().pending === 0;
      }, null, { timeout: 90_000 });
      for (const pose of subject.poses) {
        const light = lights[pose.side];
        const position = [0, subject.height, subject.surface + pose.distance];
        const target = [0, subject.height, subject.surface];
        await page.evaluate(({ light, ids, position, target }) => {
          const dev = window.__forgeDev;
          dev.destroy(ids);
          dev.spawn([light]);
          dev.moveCamera(...position, target);
        }, { light, ids: lights.map(light => light.id), position, target });
        await page.evaluate(() => new Promise(resolve => {
          let frames = 12;
          function tick() { if (--frames > 0) requestAnimationFrame(tick); else resolve(); }
          requestAnimationFrame(tick);
        }));
        const path = join(output, `${variant.name}-seed${subject.seed}-${pose.distance}m-${pose.side ? "right" : "left"}.png`);
        await canvas.screenshot({ path, timeout: 30_000 });
        const drawing = await page.evaluate(() => {
          const host = window.__forgeDev.host();
          return { exposure: host.world.output.exposure, fov: host.camera.fov, draws: host.gpuDriven.lastDraws };
        });
        assert.ok(drawing.draws > 0, `no plant draws for ${path}`);
        shots.push({ path, seed: subject.seed, ...pose, position, target, ...drawing });
      }
    }
    assert.deepEqual(errors, [], failedRequests.join("\n"));
    return { backend, shots, lights };
  });
}

async function compare(reports) {
  for (const [index, pose] of reports[0].capture.shots.entries()) {
    for (const { capture } of reports.slice(1)) {
      const { path: _candidate, ...frame } = capture.shots[index];
      const { path: _reference, ...reference } = pose;
      assert.deepEqual(frame, reference, `the camera, exposure and draw count must match at seed ${pose.seed}`);
    }
    const crops = await Promise.all(reports.map(async (report, column) => ({
      input: await sharp(report.capture.shots[index].path).extract({ left: 480, top: 0, width: 960, height: 1080 }).resize(480, 540).toBuffer(),
      left: column * 480, top: 0,
    })));
    await sharp({ create: { width: 1440, height: 540, channels: 3, background: "#777979" } }).composite(crops).png()
      .toFile(join(output, `compare-seed${pose.seed}-${pose.distance}m-${pose.side ? "right" : "left"}.png`));
  }
}

const reports = [];
const mode = process.argv[2];
const readPrepared = (variant) => readJson(join(output, variant.name, "prepared.json"));
const baseline = mode === "--capture-only" ? await readPrepared(variants[0]) : await prepare(variants[0]);
const subjects = await Promise.all([1, 2, 11, 12].map(async (seed, prototype) => {
  const height = seed < 10 ? 1.65 : 1.1;
  const name = `Oak_${seed}${seed >= 10 ? "_young" : ""}`;
  const surface = await surfacePoint(baseline.oak, name, height);
  const poses = (seed === 1 ? [0.5, 2, 8] : [2]).flatMap(distance => (seed === 1 ? [0, 1] : [0]).map(side => ({ distance, side })));
  return { seed, prototype, height, surface, poses };
}));
for (const variant of variants) {
  const prepared = !variant.size ? baseline : mode === "--capture-only" ? await readPrepared(variant) : await prepare(variant, baseline);
  if (mode !== "--capture-only") await writeJson(join(prepared.run, "prepared.json"), prepared);
  const captured = mode === "--prepare-only" ? null : await capture(variant, prepared, subjects);
  if (captured) await writeJson(join(prepared.run, "capture.json"), captured);
  reports.push({ variant, prepared, capture: captured });
  console.log(`PG10 ${variant.name} ${captured ? `${captured.shots.length} WebGPU shots` : "prepared"}`);
}
if (reports[0].capture) await compare(reports);
await writeJson(join(output, "report.json"), { viewport: SMOKE_VIEWPORT, profile: "high", reports });
