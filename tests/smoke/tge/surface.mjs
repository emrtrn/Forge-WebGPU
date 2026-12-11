// node tests/smoke/tge/surface.mjs [--prepare-only]
import assert from "node:assert/strict";
import { writeFile } from "node:fs/promises";
import { join } from "node:path";
import { createTerrainSurfaceQuery } from "../../../src/engine/terrain/terrainSurface.ts";
import { worldTerrainRenderSource } from "../../../src/engine/terrain/terrainRenderSource.ts";
import { TerrainSurfacePages } from "../../../src/engine/terrain/terrainSurfacePages.ts";
import { worldGeologySelection } from "../../../src/engine/worldbuilder/geologyProfile.ts";
import { runRandomWorld } from "../../../tools/world/randomWorldRun.ts";
import { openWorldProject } from "../../../tools/world/worldProject.ts";
import { REPO_ROOT, SMOKE_QUALITY, SMOKE_VIEWPORT } from "../renderPaths.ts";
import { git, openSmokeLevel } from "../smokePage.ts";
import { baselinePoses } from "./poses.mjs";
import {
  baselineWorld, moveAndSettle, prepareStarter, requireWebGpu, setCaptureEnvironment, tileFingerprint,
  watchPageErrors, withCaptureBrowser, writeComparison,
} from "./shared.mjs";

const level = "content/levels/ValleySurface";
const world = { ...baselineWorld("valley", 37687), geology: worldGeologySelection("terraced", "sandstone", undefined, 3) };
const [overview, oldRock, oldRoots] = baselinePoses.Valley;
const FRAME_MS = 1000 / 60;
const ROUNDS = 4;
const FRAMES_PER_BLOCK = 30;

const horizontal = ([x, , z]) => [x, z];
const distance = ([x, z], [tx, tz]) => Math.hypot(tx - x, tz - z);
const direction = ([x, z], [tx, tz]) => Math.atan2(tz - z, tx - x);
const offset = ([x, z], angle, metres) => [x + metres * Math.cos(angle), z + metres * Math.sin(angle)];

function groundHeight(build, [x, z]) {
  const y = build.sampleHeight(x, z);
  assert.ok(Number.isFinite(y), `Terrain height missing at ${x}, ${z}`);
  return y;
}

function clearance(build, [x, y, z], [tx, ty, tz]) {
  let clearance = Infinity;
  // A base can sit in the ground. Check the line until just before the target.
  for (let index = 1; index < 12; index++) {
    const t = index / 12;
    const ground = build.sampleHeight(x + (tx - x) * t, z + (tz - z) * t);
    if (!Number.isFinite(ground)) return -Infinity;
    clearance = Math.min(clearance, y + (ty - y) * t - ground);
  }
  return clearance;
}

function eyeAt(build, at, angle, metres, eyeHeight) {
  const [x, z] = offset(at, angle, metres);
  return [x, groundHeight(build, [x, z]) + eyeHeight, z];
}

/** Horizontal reach of a generated rock's collision hull, in model metres. */
function footprintRadius(meta) {
  const points = meta.import?.collision?.convex?.[0]?.points ?? [];
  let radius = 0;
  for (let i = 0; i < points.length; i += 3) radius = Math.max(radius, Math.hypot(points[i], points[i + 2]));
  return radius;
}

function rockPose(build, project, sample, soil) {
  const anchor = horizontal(oldRock.target);
  const candidates = build.groups.flatMap(({ assetId, placements }) => {
    const meta = project.index.metas.get(assetId);
    if (meta?.generated?.generator !== "rock" || !meta.import?.materials?.some(id =>
      project.index.jsonAssets.get(id)?.groundBlend?.enabled)) return [];
    return placements.filter(placement => placement.role === "prop.rock").map(placement => ({ ...placement, assetId,
      radius: footprintRadius(meta) * (placement.scale ?? 1) }));
  }).sort((a, b) => distance(horizontal(a.position), anchor) - distance(horizontal(b.position), anchor));
  for (const rock of candidates) {
    const [x, , z] = rock.position;
    const ground = sample(x, z);
    if (ground.status !== "ready" || soil(ground) < 0.55) continue;
    const downhill = Math.atan2(ground.normal[2], ground.normal[0]);
    for (const turn of [0, Math.PI / 4, -Math.PI / 4, Math.PI / 2, -Math.PI / 2, Math.PI]) {
      const angle = downhill + turn;
      // The visible base is the rock's rim, not the ground under its middle.
      const rim = offset([x, z], angle, rock.radius);
      const target = [rim[0], groundHeight(build, rim) + 0.2, rim[1]];
      const position = eyeAt(build, [x, z], angle, rock.radius + 3, 1.65);
      if (clearance(build, position, target) > 0) return { id: "rock", position, target, rock };
    }
  }
  throw new Error(`No generated rock with an exposed ground-blended base near ${anchor.join(", ")}`);
}

function edgePoses(build, sample, rockLayer, meadow) {
  const anchor = horizontal(oldRoots.target);
  const candidates = [];
  for (let dz = -192; dz <= 192; dz += build.def.spacing * 2) {
    for (let dx = -192; dx <= 192; dx += build.def.spacing * 2) {
      const at = [anchor[0] + dx, anchor[1] + dz];
      const ground = sample(...at);
      if (ground.status !== "ready" || ground.normal[1] < 0.55 || ground.normal[1] > 0.94) continue;
      const rock = ground.weights[rockLayer];
      if (rock < 0.28 || rock > 0.72 || meadow(ground) < 0.25) continue;
      const downhill = Math.atan2(ground.normal[2], ground.normal[0]);
      const near = sample(...offset(at, downhill, 3)), far = sample(...offset(at, downhill, -3));
      if (near.status !== "ready" || far.status !== "ready") continue;
      const contrast = Math.abs(near.weights[rockLayer] - far.weights[rockLayer]);
      candidates.push({ at, ground, downhill, score: contrast - Math.abs(rock - 0.5) - Math.hypot(dx, dz) / 1000 });
    }
  }
  candidates.sort((a, b) => b.score - a.score);
  for (const { at, ground, downhill } of candidates) {
    const target = [at[0], ground.height + 0.05, at[1]];
    for (const turn of [0, Math.PI / 4, -Math.PI / 4, Math.PI / 2, -Math.PI / 2]) {
      const position = eyeAt(build, at, downhill + turn, 12, 4);
      const wide = eyeAt(build, at, downhill + turn, 60, 20);
      if (clearance(build, position, target) <= 0 || clearance(build, wide, target) <= 0) continue;
      return [{ id: "edge", position, target, weights: ground.weights }, { id: "edge-wide", position: wide, target }];
    }
  }
  throw new Error("No visible rock/meadow paint border on a Valley slope");
}

export function surfacePoses(build, project) {
  const query = createTerrainSurfaceQuery("terrain", build.def, worldTerrainRenderSource(build.def, build.tiles));
  const sample = (x, z) => query("terrain", x, z);
  const layers = build.def.layers.map(layer => layer.id);
  const rockLayer = layers.indexOf("rock");
  assert.ok(rockLayer >= 0 && build.def.layers[rockLayer].transition?.amount > 0, "Valley terrain has no rock paint transition");
  const weight = (ground, predicate) => layers.reduce((sum, layer, i) => sum + (predicate(layer) ? ground.weights[i] : 0), 0);
  const meadow = ground => weight(ground, layer => layer.startsWith("meadow"));
  const soil = ground => weight(ground, layer => layer.startsWith("meadow") || layer === "dirt" || layer === "forest");
  const rock = rockPose(build, project, sample, soil);
  const at = horizontal(oldRoots.target), angle = direction(at, horizontal(oldRoots.position));
  const target = [at[0], groundHeight(build, at) + 0.07, at[1]];
  const roots = { id: "roots", position: eyeAt(build, at, angle, 1.5, 0.65), target };
  return [rock, roots, ...edgePoses(build, sample, rockLayer, meadow)];
}

async function deadline(label, work, ms = 90_000) {
  let timer;
  try {
    return await Promise.race([work, new Promise((_, reject) => {
      timer = setTimeout(() => reject(new Error(`${label} timed out after ${ms / 1000} s`)), ms);
    })]);
  } finally {
    clearTimeout(timer);
  }
}

async function waitForSurface(page, pose) {
  await moveAndSettle(page, pose, true);
  await page.waitForFunction(() => {
    const stats = window.__forgeDev.terrainSurface.stats();
    return stats?.bytesAllocated > 0 && stats.drawn > 0 && stats.pending === 0;
  }, null, { timeout: 90_000 });
}

async function capturePair(page, canvas, path, edges) {
  const images = [];
  for (const enabled of [false, true]) {
    await deadline("Comparison frame", page.evaluate(async ({ edges, enabled }) => {
      const dev = window.__forgeDev;
      if (edges) await dev.terrainSurface.setEdges(enabled);
      else dev.terrainSurface.setEnabled(enabled);
      if (!(await dev.step(0)).ran) throw new Error("Comparison frame did not step");
    }, { edges, enabled }));
    images.push(await canvas.screenshot({ timeout: 45_000 }));
  }
  const labels = edges ? ["Edges off", "Edges on"] : ["Surface cache off", "Surface cache on"];
  await deadline("Writing " + path, writeComparison(page, path, images, labels, SMOKE_VIEWPORT.width, SMOKE_VIEWPORT.height));
}

function median(values) {
  const sorted = [...values].sort((a, b) => a - b), middle = sorted.length / 2;
  return (sorted[Math.floor(middle)] + sorted[Math.ceil(middle) - 1]) / 2;
}

async function measureGpu(page) {
  const blocks = [];
  for (let round = 0; round < ROUNDS; round++) {
    for (const enabled of [false, true]) {
      const frames = await deadline("GPU timestamp block", page.evaluate(async ({ enabled, count, dt }) => {
        const dev = window.__forgeDev;
        dev.terrainSurface.setEnabled(enabled);
        const gpu = [];
        for (let index = -5; index < count; index++) {
          const { ran, gpuMs } = await dev.step(dt);
          if (!ran || !Number.isFinite(gpuMs) || gpuMs <= 0) throw new Error("A stepped frame has no WebGPU render timestamp");
          if (index >= 0) gpu.push(gpuMs);
        }
        return gpu;
      }, { enabled, count: FRAMES_PER_BLOCK, dt: FRAME_MS }));
      blocks.push({ enabled, frames, medianGpuMs: median(frames) });
    }
  }
  const framesOf = enabled => blocks.filter(block => block.enabled === enabled).flatMap(block => block.frames);
  const off = framesOf(false), on = framesOf(true);
  return { samplesPerState: on.length, offMedianGpuMs: median(off), onMedianGpuMs: median(on), blocks };
}

function pagesTouched(resolution, [x, , z], tiles) {
  const expected = new TerrainSurfacePages(resolution);
  expected.update(x, z);
  for (const page of expected.take(Infinity)) expected.commit(page);
  for (const { bounds } of tiles) expected.markDirty(bounds);
  return expected.take(Infinity).map(({ level, x, z }) => ({ level, x, z }));
}

async function measurePages(page, pose, def) {
  const [x, , z] = pose.target;
  const size = def.tileQuads * def.spacing;
  const inside = (value, origin) => {
    const start = origin + Math.floor((value - origin) / size) * size;
    const inset = Math.min(size / 2, 5 * def.spacing);
    return Math.max(start + inset, Math.min(start + size - inset, value));
  };
  const at = [inside(x, def.origin[0]), inside(z, def.origin[2])];
  const result = await deadline("Terrain surface page test", page.evaluate(async ([x, z]) => {
    const dev = window.__forgeDev;
    const stats = () => dev.terrainSurface.stats();
    const step = async () => {
      if (!(await dev.step(0)).ran) throw new Error("Page test frame did not step");
      return stats().lastFrameDrawn;
    };
    const before = stats();
    const still = [];
    for (let frame = 0; frame < 30; frame++) still.push(await step());
    const settled = stats();
    const dab = await dev.terrainSurface.paintDab(x, z, "rock");
    const invalidated = stats();
    const redrawn = [];
    do {
      redrawn.push(await step());
    } while (stats().pending > 0 && redrawn.length < 60);
    return { before, still, settled, dab, invalidated, redrawn, after: stats() };
  }, at));
  const expected = pagesTouched(result.before.resolution, pose.position, result.dab.tiles);
  return { at, expected, ...result };
}

async function capture(run, report, def) {
  await withCaptureBrowser(run, async (browser, baseURL) => {
    const page = await browser.newPage({ baseURL, viewport: SMOKE_VIEWPORT, deviceScaleFactor: 1 });
    const errors = watchPageErrors(page);
    try {
      report.browser = browser.version();
      await openSmokeLevel(page, level, overview);
      const canvas = page.locator("canvas[data-forge-ready='1']");
      report.proof = await requireWebGpu(canvas);
      assert.ok(report.proof.timestampQuery, "WebGPU timestamp queries are required for the GPU comparison");
      report.environment = await setCaptureEnvironment(page);
      assert.equal(await page.evaluate(() => devicePixelRatio), 1);
      for (const pose of report.poses) {
        console.log(`Capturing ${pose.id}`);
        const row = { id: pose.id };
        report.cases.push(row);
        await waitForSurface(page, pose);
        await page.evaluate(() => window.__forgeDev.pause());
        const edges = pose.id.startsWith("edge");
        if (!edges) {
          row.terrain = await deadline("Terrain readback", page.evaluate(([x, , z]) => window.__forgeDev.terrainSurface.read(x, z), pose.target));
          assert.ok(row.terrain?.valid, `${pose.id}: the contact point is outside valid surface pages`);
        }
        row.image = pose.id + ".png";
        await capturePair(page, canvas, join(run, row.image), edges);
        if (!edges) row.gpu = await measureGpu(page);
        await page.evaluate(() => window.__forgeDev.resume());
      }
      const rock = report.poses[0];
      await waitForSurface(page, rock);
      await page.evaluate(() => window.__forgeDev.pause());
      const pages = report.pages = await measurePages(page, rock, def);
      assert.ok(pages.still.every(count => count === 0), "A still camera redrew terrain surface pages");
      assert.equal(pages.settled.drawn, pages.before.drawn, "The still-camera draw counter increased");
      assert.ok(pages.expected.length > 0, "The paint dab did not touch any active surface pages");
      assert.equal(pages.invalidated.invalidated - pages.settled.invalidated, pages.expected.length, "The dab invalidated unexpected pages");
      assert.equal(pages.after.drawn - pages.settled.drawn, pages.expected.length, "The dab redrew unexpected pages");
      assert.equal(pages.after.pending, 0, "Surface pages from the paint dab did not settle");
      assert.equal(await canvas.getAttribute("data-forge-resource-errors"), "0");
      assert.equal(await page.evaluate(() => window.__forgeDev.streaming().cache?.failed), 0);
      assert.deepEqual(errors, [], "Browser errors during surface capture");
    } finally {
      report.browserErrors = errors;
      await page.close();
    }
  });
}

async function main(args) {
  assert.ok(args.length === 0 || (args.length === 1 && args[0] === "--prepare-only"),
    "Usage: node tests/smoke/tge/surface.mjs [--prepare-only]");
  const { run, projectRoot } = await prepareStarter("surface-");
  console.log(run);
  const report = { commit: git(["rev-parse", "HEAD"]), world, level, quality: SMOKE_QUALITY, viewport: SMOKE_VIEWPORT,
    frameMs: FRAME_MS, gpuMethod: "Per-frame WebGPU render timestamps, alternating 30-frame blocks", cases: [] };
  try {
    const started = performance.now();
    const { build, brief } = await runRandomWorld({ engineRoot: REPO_ROOT, projectRoot, out: level, world });
    report.generation = { brief, milliseconds: performance.now() - started, ...tileFingerprint(build), foliageRules: build.foliage.length };
    assert.ok(build.foliage.length > 0, "Valley generated without plants");
    report.poses = surfacePoses(build, await openWorldProject(REPO_ROOT, projectRoot));
    if (args.length === 0) await capture(run, report, build.def);
  } catch (error) {
    report.error = error.stack ?? String(error);
    throw error;
  } finally {
    await writeFile(join(run, "surface.json"), JSON.stringify(report, null, 2) + "\n");
  }
}

if (import.meta.main) await main(process.argv.slice(2));
