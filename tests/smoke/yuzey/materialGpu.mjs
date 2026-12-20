// Yüzey.4a. Supply a prepared Yüzey.0 run. A new disposable project per run.
// node tests/smoke/yuzey/materialGpu.mjs .forge-cache/pri/yuzey0-1219 [old|1k|2k ...]
// node tests/smoke/yuzey/materialReview.mjs <old run> <1k run> <2k run>
import assert from "node:assert/strict";
import { cp, mkdir, mkdtemp, readFile, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import sharp from "sharp";
import { stringifyDocument } from "../../../src/core/index.ts";
import { createTerrainEditWorld } from "../../../src/engine/terrain/terrainEdit.ts";
import { createFlatTerrainTile, terrainGlobalMapPath, terrainTilePath } from "../../../src/engine/terrain/terrainTypes.ts";
import { createFlatWorldTerrain } from "../../../src/engine/terrain/worldTerrainCreate.ts";
import { captureWorldTerrainSave } from "../../../src/engine/terrain/worldTerrainSave.ts";
import { fileRevision } from "../../../tools/assets/revision.ts";
import { prepareStarter } from "../pri/prepare.mjs";
import { REPO_ROOT, SMOKE_QUALITY, SMOKE_VIEWPORT } from "../renderPaths.ts";
import { git, openSmokeLevel } from "../smokePage.ts";
import { digest, requireWebGpu, setCaptureEnvironment, settle, watchPageErrors, withCaptureBrowser } from "../tge/shared.mjs";

const root = join(REPO_ROOT, ".forge-cache/yuzey");
const packs = join(REPO_ROOT, "content/packs");
const surfaces = join(packs, "worldbuilder/surfaces");
const candidate = join(root, "materials/2048");
const sets = {
  road: ["PathGround", 3, "worldbuilder/roads/M_Terrain_PathGround"],
  dirt: ["Earth", 3.3, "worldbuilder/natural-hills/lt-earth"],
  forest: ["ForestFloor", 1.6, "starter/procgen/ground/M_ForestFloor"],
  meadow: ["Meadow", 3.8, "worldbuilder/natural-hills/lt-meadow"],
};
const json = async file => JSON.parse(await readFile(file, "utf8"));
const sizeOf = { old: null, "1k": 1024, "2k": 2048 };
const fov = 60;

// Only the pixels change between 1K and 2K. Keep the package index, material
// parameters and GUID bindings. Check the actual decoded layers below as well.
async function sources(key) {
  const materials = {}, hashes = {}, files = new Map();
  for (const [id, [name, meters, previous]] of Object.entries(sets)) {
    const file = key === "old" ? join(packs, previous) : join(surfaces, name);
    const m = await json(file + ".material.json");
    assert.ok(m.uvTiling.every(v => Math.abs(m.terrainMetersPerRepeat / v - meters) < 1e-5));
    materials[id] = m.id;
    hashes[name] = digest(JSON.stringify(m));
    if (key === "old") continue;
    if (key === "2k") assert.deepEqual(await json(join(candidate, name + ".material.json")), m);
    for (const suffix of ["_Color.webp", "_Normal.png", "_Roughness.png"]) {
      const texture = name + suffix;
      const bytes = await readFile(join(key === "2k" ? candidate : surfaces, texture));
      hashes[texture] = digest(bytes);
      if (key === "2k") files.set(texture, bytes);
    }
  }
  return { materials, hashes, files };
}

// Four 256 m quadrants. This control isolates each material without the
// procedural forest patch tint, grass or roads. Keep those in PriWild.
async function flat(dir, layers) {
  const level = await json(join(dir, "level.json"));
  const landscape = level.actors.find(a => a.components.terrain);
  delete landscape.components.foliage;
  const persistent = stringifyDocument(level);
  await writeFile(join(dir, "level.json"), persistent);
  const cells = await json(join(dir, "cells.json"));
  await writeFile(join(dir, "cells.json"), stringifyDocument({ ...cells, persistent: fileRevision(persistent) }));
  const path = join(dir, "terrain/SurfaceFlat.terrain.json");
  const doc = await json(path);
  const { def, tiles } = createFlatWorldTerrain({
    name: "SurfaceFlat", tilesX: 2, tilesZ: 2, spacing: 2, tileQuads: 128, baseHeight: 0,
  });
  def.layers = Object.keys(sets).map(key => {
    const layer = { ...layers.find(l => l.id === key) };
    delete layer.forestFloorPatchSeed;
    return layer;
  });
  const world = createTerrainEditWorld(def, Array.from(tiles.values(), ({ x, z }) => {
    const tile = createFlatTerrainTile(def, x, z);
    tile.weights.fill(0);
    for (let i = 0; i < tile.size ** 2; i++) {
      const east = x * def.tileQuads + i % tile.size >= def.tileQuads;
      const south = z * def.tileQuads + Math.floor(i / tile.size) >= def.tileQuads;
      tile.weights[i * 4 + Number(east) + 2 * Number(south)] = 255;
    }
    return tile;
  }));
  const saved = captureWorldTerrainSave(world, world.tiles.keys(), new Map());
  await writeFile(path, stringifyDocument({ ...doc, data: saved.def }));
  await writeFile(terrainGlobalMapPath(path), saved.global);
  for (const tile of saved.tiles) await writeFile(terrainTilePath(path, tile.key), tile.bytes);

  return Object.values(sets).flatMap(([name, repeat], i) => {
    // UV origin is local to the terrain. Centre the square on whole repeats.
    const centre = axis => Math.round((128 + 256 * axis) / repeat) * repeat - 256;
    const x = centre(i % 2), z = centre(Math.floor(i / 2));
    const y = 2 * repeat / Math.tan(fov * Math.PI / 360);
    const target = [x, 0, z];
    return [
      { id: name + "-tiles", position: [x, y, z + 0.00001], target, repeat },
      { id: name + "-walk", position: [x, 1.65, z + 1.2], target },
      { id: name + "-raking", position: [x + 0.44, 0.56, z + 0.36], target, hour: 17.25 },
      { id: name + "-far", position: [x, 30, z + 32], target },
    ];
  });
}

async function prepare(run, reference, materials) {
  const project = await prepareStarter(run);
  const surface = await json(join(reference, "surface.json"));
  assert.equal(surface.fov, fov);
  assert.equal(surface.sources.PriWild.world.seed, 4);
  assert.equal(surface.sources.PriWild.world.terrainVersion, 3);
  const wild = "content/levels/PriWild", control = "content/levels/SurfaceFlat";
  for (const level of [wild, control]) {
    await cp(join(reference, "starter", level), join(project, level), { recursive: true });
  }
  const path = join(project, wild, "terrain/terrain.terrain.json");
  const terrain = await json(path);
  const layers = terrain.data.layers;
  for (const [id, material] of Object.entries(materials)) layers.find(l => l.id === id).material = material;
  await writeFile(path, stringifyDocument(terrain));
  const poses = surface.scenes.PriWild.poses.filter(p => p.id.startsWith("trail-bend-"));
  assert.equal(poses.length, 4);
  return [
    { level: control, poses: await flat(join(project, control), layers) },
    { level: wild, poses },
  ];
}

async function witness(page, materials, size) {
  const result = await page.evaluate(async () => {
    const { taggedTerrainViews } = await import("/src/render/sync/debugTags.ts");
    const host = window.__forgeDev.host();
    const [{ view, def }] = taggedTerrainViews(host.world.scene);
    const { layers, layerTextures } = view.materialInput;
    const dims = t => t && [t.image.width, t.image.height];
    return {
      quality: host.quality.level, adaptive: host.quality.adaptive, scale: host.quality.settings.renderScale,
      pixels: [host.canvas.width, host.canvas.height], dpr: devicePixelRatio,
      layers: Object.fromEntries(def.layers.map(({ id, material }, i) => {
        const l = layers[i];
        return [id, { material, scale: l.scale, alpha: layerTextures.roughnessInAlpha[i],
          albedoSlice: layerTextures.albedoIndex[i], normalSlice: layerTextures.normalIndex[i],
          maps: [l.texture, l.normalTexture, l.roughnessTexture].map(dims) }];
      })),
    };
  });
  assert.equal(result.quality, SMOKE_QUALITY);
  assert.deepEqual([result.adaptive, result.scale, result.dpr], [false, 1, 1]);
  assert.deepEqual(result.pixels, [SMOKE_VIEWPORT.width, SMOKE_VIEWPORT.height]);
  for (const [id, material] of Object.entries(materials)) {
    const layer = result.layers[id];
    assert.equal(layer.material, material);
    assert.ok(layer.scale.every(v => Math.abs(1 / v - sets[id][1]) < 1e-5), id);
    assert.ok(layer.albedoSlice >= 0, id);
    if (size) {
      assert.ok(layer.alpha && layer.normalSlice >= 0, id);
      assert.deepEqual(layer.maps, Array(3).fill([size, size]), id);
    }
  }
  return result;
}

async function shoot(page, pose, wetness, run) {
  const hour = pose.hour ?? 16;
  const state = await page.evaluate(async ({ pose, wetness, hour }) => {
    const dev = window.__forgeDev, host = dev.host();
    dev.moveCamera(...pose.position, pose.target);
    dev.setHour(hour);
    dev.setSurface({ wetness, snowCoverage: 0, puddleFill: 0 });
    // Same temporal history budget, paused game time and fixed camera.
    for (let i = 0; i < 32; i++) await dev.step(0);
    await host.renderer.backend.device.queue.onSubmittedWorkDone();
    const lights = [];
    host.world.scene.traverse(o => {
      if (o.isDirectionalLight) lights.push({ intensity: o.intensity,
        direction: o.getWorldPosition(o.position.clone()).sub(o.target.getWorldPosition(o.position.clone())).normalize().toArray() });
    });
    return { lights, environment: dev.environmentState(), position: host.camera.position.toArray(),
      fov: host.camera.fov, quaternion: host.camera.quaternion.toArray() };
  }, { pose, wetness, hour });
  assert.equal(state.fov, fov);
  assert.equal(state.environment.hour, hour);
  assert.equal(state.environment.surface.wetness, wetness);
  assert.ok(state.position.every((v, i) => Math.abs(v - pose.position[i]) < 1e-4));
  if (pose.hour) assert.ok(state.lights.some(l => l.intensity > 0 && l.direction[1] > 0 && l.direction[1] < 0.3));
  const file = pose.id + (wetness ? "-wet.png" : "-dry.png");
  const full = await page.locator("canvas[data-forge-ready='1']").screenshot({ timeout: 45000 });
  const { width, height } = SMOKE_VIEWPORT;
  const bytes = pose.repeat
    ? await sharp(full).extract({ left: (width - height) / 2, top: 0, width: height, height }).png().toBuffer()
    : full;
  await writeFile(join(run, file), bytes);
  return { file, hash: digest(bytes), pose, state };
}

async function capture(browser, baseURL, scene, run, info, files) {
  const page = await browser.newPage({ baseURL, viewport: SMOKE_VIEWPORT, deviceScaleFactor: 1 });
  const errors = watchPageErrors(page);
  const record = { level: scene.level, errors, shots: [] };
  info.scenes.push(record);
  page.on("console", msg => {
    if (/GPUValidationError|Error while parsing WGSL|invalid shader|uncaptured error|paints with its colour|draws without its|not drawn/i.test(msg.text())) errors.push(msg.text());
  });
  try {
    const used = new Set();
    if (files.size) await page.route(url => url.pathname === "/__forge/read" &&
      url.searchParams.get("path")?.includes("/surfaces/"), async route => {
      const name = new URL(route.request().url()).searchParams.get("path").split("/").at(-1);
      if (!files.has(name)) return route.continue();
      used.add(name);
      return route.fulfill({ contentType: name.endsWith(".png") ? "image/png" : "image/webp", body: files.get(name) });
    });
    await openSmokeLevel(page, scene.level, scene.poses[0]);
    const canvas = page.locator("canvas[data-forge-ready='1']");
    record.proof = await requireWebGpu(canvas);
    assert.doesNotMatch(JSON.stringify(record.proof.adapter), /swiftshader|llvmpipe/i);
    await setCaptureEnvironment(page);
    await page.evaluate(fov => {
      const dev = window.__forgeDev;
      dev.setWeatherDrivesSurface(false);
      dev.cameraFov(fov);
    }, fov);
    await settle(page, scene.level.endsWith("/PriWild"));
    record.witness = await witness(page, info.materials, sizeOf[info.key]);
    assert.deepEqual(used, new Set(files.keys()));
    await page.evaluate(() => window.__forgeDev.pause());
    for (const pose of scene.poses) {
      const dry = await shoot(page, pose, 0, run);
      const wet = await shoot(page, pose, 1, run);
      assert.notEqual(dry.hash, wet.hash);
      record.shots.push(dry, wet);
      console.log(info.key, pose.id, dry.hash.slice(0, 10), wet.hash.slice(0, 10));
    }
    assert.equal(await canvas.getAttribute("data-forge-resource-errors"), "0");
    assert.deepEqual(errors, []);
  } finally {
    await page.close();
  }
}

async function main() {
  const [source, ...keys] = process.argv.slice(2);
  assert.ok(source, "Supply a prepared Yüzey.0 run");
  const reference = resolve(source);
  const out = join(root, "material-review");
  await mkdir(out, { recursive: true });
  for (const key of keys.length ? keys : Object.keys(sizeOf)) {
    assert.ok(Object.hasOwn(sizeOf, key), key);
    const { materials, hashes, files } = await sources(key);
    const run = await mkdtemp(join(out, key + "-"));
    console.log(run);
    const scenes = await prepare(run, reference, materials);
    const info = { key, materials, hashes, commit: git(["rev-parse", "HEAD"]),
      reference: digest(await readFile(join(reference, "surface.json"))), scenes: [] };
    try {
      await withCaptureBrowser(run, async (browser, baseURL) => {
        info.browser = browser.version();
        for (const scene of scenes) await capture(browser, baseURL, scene, run, info, files);
      });
      // The 2K route uses one in-memory snapshot. The 1K captures read the
      // actual package twice, so flag concurrent texture regeneration.
      if (key === "1k") assert.deepEqual((await sources(key)).hashes, hashes, "Package changed during capture");
    } catch (e) {
      info.failure = e.stack ?? String(e);
      throw e;
    } finally {
      await writeFile(join(run, "capture.json"), JSON.stringify(info, null, 2));
    }
  }
}

if (import.meta.main) await main();
