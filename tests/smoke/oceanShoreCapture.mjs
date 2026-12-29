// The source is a saved Coast level. World Builder makes none since 2026-12-28; for a new one run tge/prepare.mjs at commit 696d04f9.
// node tests/smoke/oceanShoreCapture.mjs <CoastBare folder> [--poses=sand-oblique,sand-side]
// [--no-foam] [--depth] [--strong] [--profile=high|medium|low] [--editor] [--engine-root=<checkout>]
// Headed WebGPU and local ffmpeg. The copied level and captures live in a fresh cache folder.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { cp, mkdir, readFile, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { WORLD_ENVIRONMENT_TAG } from "../../src/engine/forgeImport/environment.ts";
import { encodeTerrainGlobalMap } from "../../src/engine/terrain/terrainGlobalMapFile.ts";
import { buildTerrainGlobalAttributes, worldTerrainRenderSource } from "../../src/engine/terrain/terrainRenderSource.ts";
import { decodeTerrainTile, encodeTerrainTile } from "../../src/engine/terrain/terrainTileCodec.ts";
import { terrainGlobalMapPath, terrainTileHeightRange, terrainTilePath } from "../../src/engine/terrain/terrainTypes.ts";
import { gpuMemory, installGpuMemory, resetGpuPeak } from "./gpuMemory.ts";
import { git, openSmokeLevel, quaternionOf } from "./smokePage.ts";
import { moveAndSettle, prepareStarter, requireWebGpu, setCaptureEnvironment, watchPageErrors, withCaptureBrowser } from "./tge/shared.mjs";

const [levelSource, ...flags] = process.argv.slice(2);
assert.ok(levelSource, "Supply the seed 1203 west CoastBare level folder tge/prepare.mjs wrote at commit 696d04f9.");
const source = resolve(levelSource);
const option = key => flags.find(flag => flag.startsWith(key + "="))?.slice(key.length + 1);
const noFoam = flags.includes("--no-foam");
const depthPass = flags.includes("--depth");
const strong = flags.includes("--strong");
const editor = flags.includes("--editor");
const profile = option("--profile") ?? "high";
const engineRoot = option("--engine-root") ? resolve(option("--engine-root")) : undefined;
const poseIds = option("--poses")?.split(",");
assert.ok(["high", "medium", "low"].includes(profile));
assert.ok(flags.every(flag => ["--no-foam", "--depth", "--strong", "--editor", "--poses", "--profile", "--engine-root"]
  .includes(flag.split("=")[0])), "Unrecognized capture option.");
const level = "content/levels/SurfCoast";
const fps = 30;
const frames = 10 * fps;
const viewport = { width: 1280, height: 720 };
const overhead = { position: [-268, 7.8, 9], target: [-278, 0, 0] };
const pier = { position: [-269.8, 1.7, 24], target: [-272.5, 0.25, 37] };
const allPoses = [
  { id: "sand-oblique", ...overhead, hour: 12 },
  { id: "sand-side", position: [-279.6, 0.72, 8], target: [-282, 0.18, -7], hour: 12 },
  { id: "sand-sunset", ...overhead, hour: 17.75 },
  { id: "rock-pier", ...pier, hour: 12 },
  { id: "shore-walk", position: [-273, 1.7, -5], target: [-273.8, 0.2, 9], hour: 12, travel: [4.5, 0, 15] },
];
const contactPoses = [
  { id: "rock-sunset", ...pier, hour: 17.75 },
  { id: "rock-turn", ...pier, hour: 12, aimTravel: [-17, 0, -8] },
];
if (poseIds?.some(id => contactPoses.some(pose => pose.id === id))) allPoses.push(...contactPoses);
const inletPoses = [
  { id: "river-mouth", ...overhead, hour: 12, travel: [4, 0, -18], fixedTarget: true },
  { id: "lod-crossing", ...overhead, hour: 12, travel: [36, 3, 0], fixedTarget: true },
];
const relief = { id: "bank-relief", position: [-254, 12, -12], target: [-277, 0, -22], hour: 12, travel: [-2, 0, -16], fixedTarget: true };
if (poseIds?.includes(relief.id)) allPoses.push(relief);
if (poseIds?.some(id => inletPoses.some(pose => pose.id === id))) allPoses.push(...inletPoses);
assert.ok(!poseIds || poseIds.every(id => allPoses.some(pose => pose.id === id)), "Unknown capture pose.");
const poses = poseIds ? allPoses.filter(pose => poseIds.includes(pose.id)) : allPoses;
assert.ok(!editor || poses.every(pose => !pose.travel && !pose.aimTravel), "Editor video uses fixed camera poses.");
const { run, projectRoot } = await prepareStarter("ocean-surf-");
const folder = join(projectRoot, level);
await cp(source, folder, { recursive: true });
const levelFile = join(folder, "level.json");
const scene = JSON.parse(await readFile(levelFile, "utf8"));
const terrainFile = join(folder, "terrain", "terrain.terrain.json");
if (poses.includes(relief)) {
  const terrain = JSON.parse(await readFile(terrainFile, "utf8"));
  const { data } = terrain;
  const rockLayer = data.layers.findIndex(layer => layer.id === "rock");
  assert.ok(rockLayer >= 0);
  const tiles = new Map();
  const bump = (x, z, cx, cz, radiusX, radiusZ) => Math.max(0, 1 - ((x - cx) / radiusX) ** 2 - ((z - cz) / radiusZ) ** 2) ** 2;
  for (const summary of data.tiles) {
    const file = terrainTilePath(terrainFile, summary.key);
    const tile = decodeTerrainTile(await readFile(file));
    tiles.set(summary.key, tile);
    let changed = false;
    for (let v = 0; v < tile.heights.length; v++) {
      const x = data.origin[0] + (tile.x * data.tileQuads + v % tile.size) * data.spacing;
      const z = data.origin[2] + (tile.z * data.tileQuads + Math.floor(v / tile.size)) * data.spacing;
      const bank = bump(x, z, -282, -22, 8, 8);
      const delta = 1.75 * bank - 0.62 * bump(x, z, -264, -22, 5, 5);
      if (delta === 0) continue;
      tile.heights[v] += delta;
      const stone = Math.min(1, bank * 3);
      for (let layer = 0; layer < tile.layerCount; layer++) {
        const slot = (Math.floor(layer / 4) * tile.heights.length + v) * 4 + layer % 4;
        tile.weights[slot] = Math.round(tile.weights[slot] * (1 - stone) + (layer === rockLayer ? 255 * stone : 0));
      }
      changed = true;
    }
    if (changed) {
      const { min, max } = terrainTileHeightRange(tile);
      Object.assign(summary, { minHeight: min, maxHeight: max });
      await writeFile(file, encodeTerrainTile(tile, tile));
    }
  }
  await writeFile(terrainFile, JSON.stringify(terrain));
  const global = buildTerrainGlobalAttributes(worldTerrainRenderSource(data, tiles));
  await writeFile(terrainGlobalMapPath(terrainFile), encodeTerrainGlobalMap(data, global));
}
const ocean = scene.actors.find(a => a.components.water?.type === "forge.ocean@1");
const water = ocean?.components.water;
assert.equal(water?.waves.seed, 1203);
assert.deepEqual(water.openEdges, ["west"]);
// The source predates the schema limit. Keep its effective value without
// putting a clamp notification over the editor's comparison video.
water.shoreWaves.foamFade = Math.min(1, water.shoreWaves.foamFade);
if (strong) {
  Object.assign(water.waves, { windSpeed: 6.5, swellStrength: 0.55 });
  water.foamStrength = 0.42;
}
if (noFoam) {
  water.foamStrength = 0;
  water.shoreWaves.foam = 0;
}
const rockMesh = "ast_a5d7ef70605a40d1fadbaad315fc2e3f"; // starter CoastalLimestone_1
function prop(index, name, p, s, component) {
  return { id: "act_5af0" + index.toString(16).padStart(28, "0"), name, spatiallyLoaded: false,
    transform: { p, r: [0, 0, 0, 1], s }, components: component };
}
const props = [
  prop(1, "Limestone outcrop", [-269.8, -0.22, 32], [1.15, 1.15, 1], { mesh: { type: "forge.staticMesh@2", mesh: rockMesh } }),
  prop(2, "Limestone outcrop 2", [-271.9, -0.28, 34], [0.68, 0.68, 0.75], { mesh: { type: "forge.staticMesh@2", mesh: rockMesh } }),
];
for (const x of [-268.5, -271, -273.5]) for (const z of [37, 39]) {
  props.push(prop(props.length + 1, "Pier pile", [x, 0.55, z], [0.44, 4.8, 0.44], {
    shape: { type: "forge.shape@2", primitive: "cube", color: "#675448", castShadow: true, collision: false },
  }));
}
let river;
if (poses.some(pose => inletPoses.includes(pose))) {
  // A flat mouth on the same shelf exercises the live overlap and fade.
  const spline = "surf-mouth";
  const terrain = JSON.parse(await readFile(terrainFile, "utf8"));
  (terrain.data.splines ??= []).push({
    id: spline, name: "Surf mouth", coordinateSpace: "world", smooth: false,
    points: [
      { id: "bank", position: [-272, 0.1, 0], width: 3.5, falloff: 2 },
      { id: "mouth", position: [-292, 0, 0], width: 3.5, falloff: 2 },
    ],
    segments: [{ id: "channel", startPointId: "bank", endPointId: "mouth" }],
  });
  await writeFile(terrainFile, JSON.stringify(terrain));
  ocean.components.water.inlets = [spline];
  river = prop(props.length + 1, "Surf River", [-272, 0.1, 0], [1, 1, 1], {
    water: { type: "forge.river@1", terrain: ocean.components.water.terrain, spline, foamStrength: noFoam ? 0 : 0.22 },
  });
  props.push(river);
}
if (depthPass) {
  const post = scene.actors.flatMap(actor => Object.values(actor.components)).find(component => component.type === "forge.postProcess@1");
  if (post) post.antialias = "smaa";
  else props.push(prop(props.length + 1, "Surf Post Process", [0, 0, 0], [1, 1, 1], {
    post: { type: "forge.postProcess@1", antialias: "smaa" },
  }));
}
scene.actors.push(...props);
await writeFile(levelFile, JSON.stringify(scene));
const output = join(run, "clips");
await mkdir(output);
console.log(output);
const revision = git([...(engineRoot ? ["-C", engineRoot] : []), "rev-parse", "HEAD"]);
const report = { revision, source, level, ocean, props, viewport, dpr: 1, profile,
  fps, frames, dtMs: 1000 / fps, noFoam, depthPass, strong, editor, poses, results: [] };
if (editor) {
  const manifest = JSON.parse(await readFile(join(projectRoot, "forge.project.json"), "utf8"));
  let environment = scene.actors.flatMap(actor => Object.values(actor.components)).find(component => component.type === WORLD_ENVIRONMENT_TAG);
  if (!environment) {
    environment = { type: WORLD_ENVIRONMENT_TAG };
    scene.actors.push(prop(props.length + 1, "Surf World Environment", [0, 0, 0], [1, 1, 1], { environment }));
  }
  await withCaptureBrowser(run, async (browser, baseURL) => {
    for (const pose of poses) {
      environment.hour = pose.hour;
      await writeFile(levelFile, JSON.stringify(scene));
      const context = await browser.newContext({ baseURL, viewport, deviceScaleFactor: 1, recordVideo: { dir: output, size: viewport } });
      const page = await context.newPage();
      const errors = watchPageErrors(page);
      const video = page.video();
      try {
        await page.addInitScript(({ key, camera }) => localStorage.setItem(key, JSON.stringify(camera)), {
          key: "forge.editor.cameraPose." + encodeURIComponent(manifest.name + "/" + level),
          camera: { position: pose.position, quaternion: quaternionOf(pose), up: [0, 1, 0] },
        });
        await page.goto(`/?editor&level=${encodeURIComponent(level)}`);
        await page.locator('[data-editor-ready="1"] canvas[data-forge-ready="1"]').waitFor({ timeout: 90000 });
        report.backend = await requireWebGpu(page.getByTestId("forge-canvas"));
        await page.getByTestId("quality-button").hover();
        await page.locator(`[data-quality-choice="${profile}"]`).click();
        await page.getByTestId("outliner-row").getByText("Ocean", { exact: true }).click();
        await page.getByTestId("water-status").filter({ hasText: /^Hazır\.$/ }).waitFor({ timeout: 60000 });
        await page.waitForTimeout(11200);
        assert.deepEqual(errors, []);
      } finally {
        await context.close();
      }
      const raw = join(output, pose.id + ".webm");
      await video.saveAs(raw);
      execFileSync("ffmpeg", ["-v", "error", "-sseof", "-10.2", "-i", raw, "-t", "10",
        "-c:v", "libx264", "-crf", "17", "-pix_fmt", "yuv420p", "-movflags", "+faststart", join(output, pose.id + ".mp4")]);
      report.results.push({ id: pose.id, errors });
      await writeFile(join(output, "capture.json"), JSON.stringify(report, null, 2));
      console.log(pose.id, "editor");
    }
  }, { engineRoot });
} else
await withCaptureBrowser(run, async (browser, baseURL) => {
  const page = await browser.newPage({ baseURL, viewport, deviceScaleFactor: 1 });
  const errors = watchPageErrors(page);
  page.on("console", message => {
    if (message.type() !== "error" && /GPUValidationError|Error while parsing WGSL|is invalid\b.*pipeline/i.test(message.text())) {
      errors.push(message.text());
    }
  });
  await installGpuMemory(page);
  await openSmokeLevel(page, level, poses[0], "", profile);
  const canvas = page.locator("canvas[data-forge-ready='1']");
  report.backend = await requireWebGpu(canvas);
  report.browser = browser.version();
  if (depthPass) {
    await page.waitForFunction(() => JSON.parse(document.querySelector("canvas[data-forge-perf]")?.dataset.forgePerf ?? "{}").pipeline?.includes("smaa"));
    report.pipeline = JSON.parse(await canvas.getAttribute("data-forge-perf")).pipeline;
  }
  for (const actor of [ocean, river].filter(Boolean)) {
    await page.waitForFunction(async id => (await window.__forgeDev.waterResult(id)) === "Hazır.", actor.id, { timeout: 60000 });
  }
  report.environment = await setCaptureEnvironment(page);
  const xz = Array.from({ length: 33 }, (_, i) => [-287 + 0.5 * i, 0]);
  for (const pose of poses) {
    await page.evaluate(hour => window.__forgeDev.setHour(hour), pose.hour);
    await moveAndSettle(page, pose);
    await page.evaluate(() => window.__forgeDev.pause());
    const samples = await page.evaluate(async hour => {
      const d = window.__forgeDev;
      const values = [];
      for (let i = 0; i < 90; i++) {
        const frame = await d.step(1000 / 60, true);
        if (i >= 30 && frame.ran && frame.gpuMs !== null && frame.computeMs !== null)
          values.push(frame.gpuMs + frame.computeMs);
      }
      if (d.environmentState()?.hour !== hour) throw new Error("Unexpected sun hour");
      return values;
    }, pose.hour);
    assert.equal(samples.length, 60);
    if (pose.id === "sand-oblique") {
      report.transect = await page.evaluate(async xz => {
        const dev = window.__forgeDev;
        const heights = await dev.terrainHeights(xz);
        const points = xz.map(([x,z], i) => [x, Math.max(0, heights[i]), z]);
        const pixels = dev.project(points);
        return xz.map(([x,z], i) => ({ x, z, ground: heights[i], pixel: pixels[i] }));
      }, xz);
    }
    if (pose === relief) {
      report.bankHeights = await page.evaluate(points => window.__forgeDev.terrainHeights(points),
        [[-290, -22], [-284, -22], [-282, -22], [-270, -22], [-264, -22], [-258, -22]]);
      assert.ok(report.bankHeights.every(Number.isFinite));
      const [sea, flank, top, westBank, pit, eastBank] = report.bankHeights;
      assert.ok(sea < 0 && flank > 0.35 && top > flank && westBank > 0 && pit < 0 && eastBank > 0);
    }
    await resetGpuPeak(page);
    const sequence = join(output, pose.id);
    await mkdir(sequence);
    for (let i = 0; i < frames; i++) {
      const ran = await page.evaluate(async ({ pose, i, frames, fps }) => {
        const dev = window.__forgeDev;
        if (pose.travel || pose.aimTravel) {
          const offset = (v, delta) => delta ? v.map((n, axis) => n + delta[axis] * i / (frames - 1)) : v;
          const target = offset(pose.target, pose.aimTravel ?? (pose.fixedTarget ? null : pose.travel));
          dev.moveCamera(...offset(pose.position, pose.travel), target);
        }
        return (await dev.step(1000 / fps)).ran;
      }, { pose, i, frames, fps });
      assert.ok(ran);
      await page.screenshot({ path: join(sequence, String(i).padStart(3, "0") + ".jpg"), quality: 92 });
    }
    execFileSync("ffmpeg", ["-v", "error", "-framerate", String(fps), "-i", join(sequence, "%03d.jpg"), "-frames:v", String(frames),
      "-c:v", "libx264", "-crf", "17", "-pix_fmt", "yuv420p", "-movflags", "+faststart", join(output, pose.id + ".mp4")]);
    const { liveBytes, peakBytes, unknownFormats } = await gpuMemory(page);
    samples.sort((a,b) => a-b);
    report.results.push({ id: pose.id, samples: samples.length, sceneGpuP95Ms: samples[Math.ceil(samples.length * 0.95)-1],
      liveBytes, peakBytes, unknownFormats });
    report.errors = [...errors];
    await writeFile(join(output, "capture.json"), JSON.stringify(report, null, 2));
    console.log(pose.id, report.results.at(-1));
    assert.deepEqual(errors, []);
    await page.evaluate(() => window.__forgeDev.resume());
  }
}, { engineRoot });
