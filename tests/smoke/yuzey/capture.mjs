// node tests/smoke/yuzey/capture.mjs <prepared-run> [--only=PriWild,PriVillage]
// Headed Chrome, real WebGPU, High 1920 x 1080 DPR 1. Yüzey.0 colour pairs
// and a separate wireframe of the first pose, on the run's disposable project.
import assert from "node:assert/strict";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { gpuMemory, installGpuMemory } from "../gpuMemory.ts";
import { installLoadTiming, loadTiming } from "../measurementPage.ts";
import { SMOKE_QUALITY, SMOKE_VIEWPORT } from "../renderPaths.ts";
import { git, openSmokeLevel } from "../smokePage.ts";
import { packHashes } from "../pri/prepare.mjs";
import { digest, moveAndSettle, requireWebGpu, setCaptureEnvironment, settle, watchPageErrors, withCaptureBrowser } from "../tge/shared.mjs";

/** A level can have procedural, painted, or no foliage at all. */
async function settleVegetation(page) {
  await page.waitForFunction(async () => {
    const dev = window.__forgeDev;
    const { cache, cells } = dev.streaming();
    const ring = await dev.gpuDriven.level();
    const foliage = dev.host().world.scene.getObjectByName("foliage");
    const painted = foliage?.userData.forgeDebugFoliage?.painted();
    return !cache?.pending && !cells?.fetching && !cells?.queued &&
      (!ring || (!ring.pending && (!ring.rings || ring.cells > 0))) && !painted?.fetching;
  }, null, { timeout: 90000 });
}

/** Covers the foliage binding (including far billboards) and the separate
 * forge.plant binding. Detaching excludes their GPU-driven batches and shadows. */
async function vegetationState(page) {
  return page.evaluate(async () => {
    const dev = window.__forgeDev;
    const scene = dev.host().world.scene;
    const rootInfo = name => {
      const root = scene.getObjectByName(name);
      let meshes = 0;
      root?.traverse(object => { if (object.isMesh) meshes++; });
      return { attached: !!root, visible: root?.visible ?? false, meshes };
    };
    const foliage = rootInfo("foliage");
    const plants = rootInfo("plants");
    const painted = scene.getObjectByName("foliage")?.userData.forgeDebugFoliage?.painted() ?? null;
    return { foliage, plants, ring: await dev.gpuDriven.level(), far: await dev.gpuDriven.levelFar(), painted };
  });
}

async function setVegetation(page, visible) {
  await page.evaluate(async visible => {
    const dev = window.__forgeDev;
    if (visible) {
      await dev.gpuDriven.levelVisible(true);
      await dev.gpuDriven.levelActive(true);
      const saved = window.__yuzeyDetachedPlants;
      if (saved) {
        saved.parent.add(saved.object);
        delete window.__yuzeyDetachedPlants;
      }
    } else {
      await dev.gpuDriven.levelActive(false);
      await dev.gpuDriven.levelVisible(false);
      const plants = dev.host().world.scene.getObjectByName("plants");
      if (plants?.parent) {
        window.__yuzeyDetachedPlants = { object: plants, parent: plants.parent };
        plants.removeFromParent();
      }
    }
  }, visible);
}

/** In the play view the terrain is a GPU-displaced instanced mesh. Use its
 * actual draw material, just as the editor's wireframe view does. */
async function setWireframe(page, enabled) {
  return page.evaluate(enabled => {
    const scene = window.__forgeDev.host().world.scene;
    if (enabled) {
      const materials = new Map();
      scene.traverse(object => {
        if (!object.isMesh || !object.userData.forgeDebugTerrainView) return;
        for (const material of [object.material].flat()) {
          if (typeof material.wireframe !== "boolean") continue;
          materials.set(material, material.wireframe);
          material.wireframe = true;
          material.needsUpdate = true;
        }
      });
      window.__yuzeyWireframe = materials;
      return { materials: materials.size, enabled: [...materials.keys()].every(m => m.wireframe) };
    }
    const materials = window.__yuzeyWireframe;
    for (const [material, original] of materials ?? []) {
      material.wireframe = original;
      material.needsUpdate = true;
    }
    delete window.__yuzeyWireframe;
    return { materials: materials?.size ?? 0, enabled: false };
  }, enabled);
}

async function witness(page, pose, fov, environment) {
  const state = await page.evaluate(() => {
    const dev = window.__forgeDev;
    const host = dev.host();
    const camera = host.camera;
    const lights = [];
    host.world.scene.traverse(object => {
      if (!object.isDirectionalLight) return;
      const direction = object.getWorldPosition(object.position.clone())
        .sub(object.target.getWorldPosition(object.position.clone())).normalize().toArray();
      lights.push({ name: object.name, color: object.color.getHexString(), intensity: object.intensity, direction });
    });
    return {
      camera: { position: camera.position.toArray(), quaternion: camera.quaternion.toArray(), fov: camera.fov },
      quality: { level: host.quality.level, adaptive: host.quality.adaptive, renderScale: host.quality.settings.renderScale },
      dpr: devicePixelRatio, renderPixelRatio: host.renderer.getPixelRatio(),
      pixels: [host.canvas.width, host.canvas.height], environment: dev.environmentState(), lights,
      perf: JSON.parse(host.canvas.dataset.forgePerf ?? "{}"),
    };
  });
  assert.deepEqual(state.quality, { level: SMOKE_QUALITY, adaptive: false, renderScale: 1 });
  assert.equal(state.dpr, 1);
  assert.equal(state.renderPixelRatio, 1);
  assert.deepEqual(state.pixels, [SMOKE_VIEWPORT.width, SMOKE_VIEWPORT.height]);
  assert.equal(state.camera.fov, fov);
  assert.ok(state.camera.position.every((value, i) => Math.abs(value - pose.position[i]) < 1e-4), "camera moved from its pose");
  assert.deepEqual({
    hour: state.environment?.hour, season: state.environment?.season, weather: state.environment?.weather.preset,
    snowCoverage: state.environment?.surface.snowCoverage, wetness: state.environment?.surface.wetness,
  }, environment);
  return state;
}

async function waitForDraw(page) {
  // Present the changed scene and allow temporal AA to settle before the shot.
  await page.waitForTimeout(1200);
  await page.evaluate(() => window.__forgeDev.host().renderer.backend.device.queue.onSubmittedWorkDone());
}

async function captureLevel(browser, baseURL, name, scene, fov, output, source) {
  const page = await browser.newPage({ baseURL, viewport: SMOKE_VIEWPORT, deviceScaleFactor: 1 });
  const errors = watchPageErrors(page);
  const warnings = [];
  page.on("response", res => {
    if (res.status() >= 400) console.log(name, res.status(), res.url());
  });
  page.on("console", msg => {
    if (msg.type() !== "warning") return;
    warnings.push(msg.text());
    if (/paints with its colour|missing asset|failed to load|foliage worker failed|not drawn|could not read a texture/i.test(msg.text())) errors.push(msg.text());
  });
  const info = { schema: 1, date: new Date().toISOString(), scene: name, level: scene.level,
    ...source, browser: browser.version(), viewport: SMOKE_VIEWPORT, fov, shots: [], errors, warnings };
  const canvas = page.locator("canvas[data-forge-ready='1']");
  console.log("Opening", name);
  try {
    await installLoadTiming(page);
    await installGpuMemory(page);
    await openSmokeLevel(page, scene.level, scene.poses[0]);
    info.proof = await requireWebGpu(canvas);
    info.readyMs = (await loadTiming(page)).readyMs;
    await page.evaluate(fov => window.__forgeDev.cameraFov(fov), fov);
    info.environment = await setCaptureEnvironment(page);

    const shot = async (pose, kind, vegetation, wireframe) => {
      const state = await witness(page, pose, fov, info.environment);
      const file = `${name}-${pose.id}-${kind}.png`;
      const png = await canvas.screenshot({ path: join(output, file), timeout: 45000 });
      assert.equal(png.readUInt32BE(16), SMOKE_VIEWPORT.width);
      assert.equal(png.readUInt32BE(20), SMOKE_VIEWPORT.height);
      const row = { file, pose: pose.id, kind, position: pose.position, target: pose.target,
        hash: digest(png), vegetation, wireframe, state };
      info.shots.push(row);
      console.log(name, pose.id, kind, row.hash.slice(0, 12));
      return row;
    };

    for (const [index, pose] of scene.poses.entries()) {
      await moveAndSettle(page, pose);
      await settleVegetation(page);
      await waitForDraw(page);
      const planted = await vegetationState(page);
      const plants = await shot(pose, "plants", planted, false);
      // Hide at the very same camera pose, then restore before moving.
      try {
        await setVegetation(page, false);
        await settle(page, false);
        await waitForDraw(page);
        const bare = await vegetationState(page);
        assert.equal(bare.foliage.attached, false, "foliage root was not detached");
        assert.equal(bare.plants.attached, false, "plants root was not detached");
        assert.equal(bare.ring, null);
        const colour = await shot(pose, "bare", bare, false);
        colour.differsFromPlants = colour.hash !== plants.hash;
        if (index === 0) {
          try {
            const wire = await setWireframe(page, true);
            assert.ok(wire.materials > 0 && wire.enabled, "No terrain material was set to wireframe");
            await waitForDraw(page);
            const diagnostic = await shot(pose, "wire", bare, wire);
            assert.notEqual(diagnostic.hash, colour.hash, "Wireframe and bare colour images are identical");
          } finally {
            await setWireframe(page, false);
          }
        }
      } finally {
        await setVegetation(page, true);
        const restored = await vegetationState(page);
        assert.equal(restored.foliage.attached, planted.foliage.attached, "foliage root was not restored");
        assert.equal(restored.plants.attached, planted.plants.attached, "plants root was not restored");
      }
    }
    info.resourceErrors = Number(await canvas.getAttribute("data-forge-resource-errors"));
    assert.equal(info.resourceErrors, 0);
    assert.deepEqual(errors, []);
  } catch (error) {
    info.failure = error.stack ?? String(error);
    throw error;
  } finally {
    // Preserve partial evidence on a failure, including a failed level open.
    info.memory = await gpuMemory(page).catch(() => null);
    info.gpuPeakBytes = info.memory?.peakBytes ?? null;
    info.loadTiming = await loadTiming(page).catch(() => null);
    await writeFile(join(output, name + ".json"), JSON.stringify(info, null, 2) + "\n");
    await page.close();
  }
  console.log(name, info.shots.length, "shots");
}

export async function capture() {
  assert.ok(process.argv[2], "Supply the prepared run directory");
  const run = resolve(process.argv[2]);
  const only = process.argv.find(arg => arg.startsWith("--only="))?.slice(7).split(",");
  const bytes = await readFile(join(run, "surface.json"));
  const config = JSON.parse(bytes);
  assert.ok(Number.isFinite(config.fov) && config.fov > 0 && config.fov < 180);
  const names = Object.keys(config.scenes);
  if (only) for (const name of only) assert.ok(names.includes(name), `Unknown scene: ${name}`);
  const selected = names.filter(name => !only || only.includes(name));
  assert.ok(selected.length, "No scenes selected");
  const generated = await readFile(join(run, "generation.json"), "utf8").catch(error => {
    if (error.code !== "ENOENT") throw error;
    return null;
  });
  const packs = await packHashes();
  if (generated) {
    const generation = JSON.parse(generated);
    if (generation.packs) assert.deepEqual(packs, generation.packs, "Pack content changed since prepare");
  }
  const source = { surfaceHash: digest(bytes), packs, commit: git(["rev-parse", "HEAD"]),
    trackedDiff: digest(git(["diff", "HEAD", "--", "src", "tools/world", "content/packs"])) };
  const output = join(run, "surface-shots");
  await mkdir(output, { recursive: true });
  for (const name of selected) {
    const previous = await readFile(join(output, name + ".json"), "utf8").catch(error => {
      if (error.code !== "ENOENT") throw error;
    });
    if (previous) assert.ok(only && JSON.parse(previous).failure,
      name + ": keep completed captures in a separate run. Retry failures with --only.");
  }
  await withCaptureBrowser(run, async (browser, baseURL) => {
    for (const name of selected) {
      const scene = config.scenes[name];
      assert.ok(scene.poses.length, name + ": no poses");
      await captureLevel(browser, baseURL, name, scene, config.fov, output, source);
    }
  }, { cache: "vite-surface" });
}

if (import.meta.main) await capture();
