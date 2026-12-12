// Usage: node tests/smoke/tge/scale.mjs [--prepare-only] [--reuse <run dir>] [--budget] [--shots-only]
// FORGE_TGE_SCALE_SIZE defaults to 4km. FORGE_SMOKE_PORT overrides the headed capture server's port.
import assert from "node:assert/strict";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { join, relative, resolve } from "node:path";
import { worldTerrainRenderSource } from "../../../src/engine/terrain/terrainRenderSource.ts";
import { createTerrainSurfaceQuery } from "../../../src/engine/terrain/terrainSurface.ts";
import { worldGeologySelection } from "../../../src/engine/worldbuilder/geologyProfile.ts";
import { runRandomWorld } from "../../../tools/world/randomWorldRun.ts";
import { openWorldProject } from "../../../tools/world/worldProject.ts";
import { gpuMemory, installGpuMemory } from "../gpuMemory.ts";
import { frameWindow, installLoadTiming, loadTiming } from "../measurementPage.ts";
import { RENDER_REFS, REPO_ROOT, SMOKE_VIEWPORT } from "../renderPaths.ts";
import { git, openSmokeLevel } from "../smokePage.ts";
import {
  baselineWorld, moveAndSettle, prepareStarter, requireWebGpu, settle, setCaptureEnvironment, stats, tileFingerprint,
  watchPageErrors, withCaptureBrowser, writeBareLevel, writeComparison,
} from "./shared.mjs";

const usage = "node tests/smoke/tge/scale.mjs [--prepare-only] [--reuse <run dir>] [--budget] [--shots-only]";
const levels = { covered: "content/levels/ScaleValley", bare: "content/levels/ScaleValleyBare" };
const covers = ["covered", "bare"];
const modes = ["classic", "cache", "bound"];
const viewports = { high: SMOKE_VIEWPORT, ultra: { width: 2560, height: 1440 } };
const warmupMs = 10_000;
const frameBudget = { meanMs: 14, p95Ms: 16.6 };
const clamp = (value, low, high) => Math.max(low, Math.min(high, value));
const writeJson = (path, record) => writeFile(path, JSON.stringify(record, null, 2) + "\n");

function options(args) {
  const flags = new Set();
  let reuse;
  for (let index = 0; index < args.length; index++) {
    const flag = args[index];
    assert.ok(["--prepare-only", "--reuse", "--budget", "--shots-only"].includes(flag) && !flags.has(flag), usage);
    flags.add(flag);
    if (flag === "--reuse") {
      reuse = args[++index];
      assert.ok(reuse && !reuse.startsWith("--"), usage);
    }
  }
  const prepareOnly = flags.has("--prepare-only"), shotsOnly = flags.has("--shots-only"), budget = flags.has("--budget");
  assert.ok(!(budget && (prepareOnly || shotsOnly)), "--budget requires the route measurements");
  return { prepareOnly, shotsOnly, budget, reuse };
}

function groundAt(build, [x, z]) {
  const y = build.sampleHeight(x, z);
  assert.ok(Number.isFinite(y), `No terrain height at ${x}, ${z}`);
  return [x, y, z];
}

function rockPose(build, start, min, max, rockLayer) {
  if (rockLayer < 0) return { id: "rock", skipped: "The terrain has no rock paint layer" };
  const { spacing } = build.def;
  const query = createTerrainSurfaceQuery("terrain", build.def, worldTerrainRenderSource(build.def, build.tiles));
  const centre = start.map((value, i) => Math.round((value - min[i]) / spacing));
  const last = max.map((value, i) => Math.round((value - min[i]) / spacing));
  const maxRing = Math.max(centre[0], centre[1], last[0] - centre[0], last[1] - centre[1]);
  let best;
  const check = (i, j) => {
    if (i < 0 || i > last[0] || j < 0 || j > last[1]) return;
    const x = min[0] + i * spacing, z = min[1] + j * spacing;
    const distance = Math.hypot(x - start[0], z - start[1]);
    if (best && distance >= best.distance) return;
    const ground = query("terrain", x, z);
    if (ground.status === "ready" && ground.weights[rockLayer] >= 0.6) best = { x, z, ground, distance };
  };
  check(...centre);
  // Find the nearest qualifying point on the heightfield grid. Later rings can only get farther away.
  const [cx, cz] = centre;
  for (let ring = 1; ring <= maxRing && (!best || (ring - 0.5) * spacing <= best.distance); ring++) {
    for (let offset = -ring; offset <= ring; offset++) {
      check(cx + offset, cz - ring);
      check(cx + offset, cz + ring);
      if (Math.abs(offset) < ring) {
        check(cx - ring, cz + offset);
        check(cx + ring, cz + offset);
      }
    }
  }
  if (!best) return { id: "rock", skipped: "No terrain grid point has rock weight at least 0.6" };
  const { x, z, ground, distance } = best;
  const downhill = Math.atan2(ground.normal[2], ground.normal[0]);
  const eye = [0, Math.PI / 2, -Math.PI / 2, Math.PI].map(turn => [
    x + 15 * Math.cos(downhill + turn), z + 15 * Math.sin(downhill + turn),
  ]).find(at => at.every((value, i) => value > min[i] && value < max[i]));
  assert.ok(eye, "No camera point 15 m from the rock lies inside the terrain");
  const position = groundAt(build, eye);
  position[1] += 3;
  return { id: "rock", position, target: [x, ground.height, z], rockWeight: ground.weights[rockLayer], distanceFromStart: distance };
}

function routeAndPoses(build, rockLayer) {
  const { origin: [x, , z], tileQuads, spacing, tilesX, tilesZ } = build.def;
  const min = [x, z], max = [x + tilesX * tileQuads * spacing, z + tilesZ * tileQuads * spacing];
  const centre = min.map((value, i) => (value + max[i]) / 2);
  const add = (at, axis, metres) => at.map((value, i) => i === axis ? value + metres : value);
  const mean = values => values.reduce((sum, value) => sum + value, 0) / values.length;
  // Compare mean height variance of parallel 1.5 km lines near the centre. Shorter worlds use their available span.
  const axes = [0, 1].map(axis => {
    const span = Math.min(1500, max[axis] - min[axis] - spacing * 2);
    const lines = [0, -30, 30, -60, 60].map(offset => {
      const at = add(centre, 1 - axis, offset);
      const heights = Array.from({ length: 61 }, (_, i) => groundAt(build, add(at, axis, span * (i / 60 - 0.5)))[1]);
      const average = mean(heights);
      return { at, average, variance: mean(heights.map(height => (height - average) ** 2)) };
    });
    const floor = lines.reduce((lowest, line) => line.average < lowest.average ? line : lowest);
    return { axis, span, start: floor.at, meanVariance: mean(lines.map(line => line.variance)) };
  });
  const chosen = axes[1].meanVariance < axes[0].meanVariance ? axes[1] : axes[0];
  const { axis, start } = chosen;
  const low = min[axis] + 150, high = max[axis] - 150, span = high - low;
  const along = metres => {
    // Keep speeds and durations for size overrides that cannot fit a straight 1.2 km run.
    const phase = (start[axis] - low + metres) % (2 * span);
    const at = low + Math.min(phase, 2 * span - phase);
    return { at: add(start, axis, at - start[axis]), direction: phase < span ? 1 : -1 };
  };
  const pose = (at, eye, ahead, direction = 1, smoothed = false) => {
    const position = groundAt(build, at);
    if (smoothed) {
      for (let offset = -20; offset <= 20; offset += 2) {
        position[1] = Math.max(position[1], groundAt(build, add(at, axis, offset))[1]);
      }
    }
    position[1] += eye;
    const look = add(at, axis, ahead * direction).map((value, i) => clamp(value, min[i] + spacing, max[i] - spacing));
    return { position, target: groundAt(build, look) };
  };
  const segment = (id, seconds, speed, startM, eye, ahead) => {
    const durationMs = seconds * 1000;
    const steps = Math.ceil(seconds * speed / Math.min(spacing, 2));
    const keyframes = Array.from({ length: steps + 1 }, (_, i) => {
      const share = i / steps;
      const { at, direction } = along(startM + seconds * speed * share);
      return { ms: durationMs * share, ...pose(at, eye, ahead, direction, id === "flight") };
    });
    return { id, durationMs, speed, keyframes };
  };
  const ground = segment("ground", 20, 10, 0, 1.8, 25);
  const flight = segment("flight", 40, 25, 200, 30, 120);
  const { at: from, direction } = along(1200);
  const to = add(from, 1 - axis, 1500).map((value, i) => clamp(value, min[i] + 150, max[i] - 150));
  const teleport = { id: "teleport", durationMs: 6000, targetJumpM: 1500, actualJumpM: to[1 - axis] - from[1 - axis],
    keyframes: [{ ms: 0, ...pose(to, 1.8, 25, direction) }] };
  const route = { axis: axis === 0 ? "x" : "z", varianceProbe: { x: axes[0], z: axes[1] },
    start: ground.keyframes[0], segments: [ground, flight, teleport] };
  const poses = [
    { id: "near", ...pose(start, 1.7, 6) }, { id: "mid", ...pose(start, 12, 60) },
    { id: "far", ...pose(start, 40, 250) }, { id: "overview", ...pose(start, 300, 600) },
    rockPose(build, start, min, max, rockLayer),
  ];
  return { route, poses };
}

async function prepare() {
  const { run, projectRoot } = await prepareStarter("scale-");
  const requestedWorld = { ...baselineWorld("valley", 37687), size: process.env.FORGE_TGE_SCALE_SIZE || "4km",
    settlements: ["village"], roads: "between", lakes: 1, rivers: 1, geology: worldGeologySelection("terraced", "sandstone") };
  const failures = [];
  let generation;
  for (const [lakes, rivers] of [[1, 1], [0, 1], [0, 0]]) {
    const world = { ...requestedWorld, lakes, rivers };
    // The runner takes settlement records. Keep the requested choices in the manifest.
    const input = { ...world, settlements: world.settlements.map(type => ({ type })) };
    const start = performance.now();
    let generated;
    try {
      generated = await runRandomWorld({ engineRoot: REPO_ROOT, projectRoot, out: levels.covered, world: input });
    } catch (error) {
      failures.push({ lakes, rivers, milliseconds: performance.now() - start, error: error.message });
      if (!rivers) throw new AggregateError(failures.map(({ error }) => new Error(error)), "Could not generate ScaleValley");
      continue;
    }
    const milliseconds = performance.now() - start;
    const { build, brief, notes } = generated;
    await writeBareLevel(await openWorldProject(REPO_ROOT, projectRoot), levels.bare, build);
    const layerIds = build.def.layers.map(({ id }) => id);
    const rockLayer = layerIds.indexOf("rock");
    assert.ok(layerIds.length > 0, "ScaleValley has no terrain paint layers");
    const fingerprint = tileFingerprint(build);
    generation = { requestedWorld, world, levels, brief, notes, milliseconds, failures, tileCount: fingerprint.tileCount,
      tileFingerprint: fingerprint, terrainLayerCount: layerIds.length, layerIds, brushLayer: layerIds[rockLayer] ?? layerIds[0],
      generatedWater: { lakes: build.ground.lakes.length, rivers: build.ground.courses.length },
      ...routeAndPoses(build, rockLayer) };
    break;
  }
  await writeJson(join(run, "generation.json"), generation);
  return { run, generation };
}

async function driveSegment(page, segment) {
  return page.evaluate(async ({ id, durationMs, keyframes }) => {
    const dev = window.__forgeDev;
    const samples = [];
    const teleport = id === "teleport" ? { fill: null, streaming: null } : null;
    const nextFrame = () => new Promise(requestAnimationFrame);
    const move = (position, target) => dev.moveCamera(...position, target);
    const start = await nextFrame();
    move(keyframes[0].position, keyframes[0].target);
    let key = 0, frames = 0, ms = 0, settling;

    do {
      // Sample the frame after the last camera move, including the first rendered frame after the jump.
      ms = (await nextFrame()) - start;
      frames++;
      const { pending, lastFrameDrawn, lastRenderCpuMs } = dev.terrainSurface.stats();
      if ((samples.at(-1)?.ms ?? 0) < durationMs) samples.push({ ms, pending, lastFrameDrawn, lastRenderCpuMs });
      if (teleport) {
        if (!teleport.fill && pending === 0) teleport.fill = { ms, frames };
        if (!teleport.streaming && !(dev.streaming().cache?.pending ?? 0) && !(dev.streamingFrame()?.pending ?? 0)) {
          teleport.streaming = { ms, frames };
        }
      } else {
        while (key + 1 < keyframes.length - 1 && keyframes[key + 1].ms < ms) key++;
        const a = keyframes[key], b = keyframes[key + 1];
        const t = Math.min(1, (ms - a.ms) / (b.ms - a.ms));
        const interpolate = (from, to) => from.map((value, i) => value + (to[i] - value) * t);
        move(interpolate(a.position, b.position), interpolate(a.target, b.target));
      }
      // If refill takes longer than the six-second sample, keep timing it without adding route samples.
      settling = teleport && (!teleport.fill || !teleport.streaming) && ms < 90_000;
    } while (ms < durationMs || settling);
    return { samples, teleport: teleport ? { ...teleport, observedMs: ms, observedFrames: frames } : null };
  }, segment);
}

const witnessKeys = ["gpuMs", "drawCalls", "renderSubmitMs", "jsHeapBytes"];
const finiteValues = (rows, key) => rows.map(row => row[key]).filter(Number.isFinite);

function frameStats(intervals, witnesses) {
  return {
    frameMs: stats(intervals),
    ...Object.fromEntries(witnessKeys.map(key => [key, stats(finiteValues(witnesses, key))])),
  };
}

async function measureRoute(page, route, cover, profile) {
  await page.evaluate(pose => window.__forgeDev.moveCamera(...pose.position, pose.target), route.start);
  await page.waitForTimeout(warmupMs);
  await settle(page, cover === "covered");
  const segments = [];
  for (const segment of route.segments) {
    const [activity, frames] = await Promise.all([driveSegment(page, segment), frameWindow(page, segment.durationMs)]);
    const { intervals, witnesses } = frames;
    assert.ok(frames.visible && intervals.length > 1 && witnesses.length > 1, `${segment.id}: missing visible frame samples`);
    assert.ok(witnesses.every(w => w.quality === profile && w.adaptive === false), `${segment.id}: quality changed during the route`);
    assert.ok(witnesses.some(w => Number.isFinite(w.gpuMs) && w.gpuMs > 0), `${segment.id}: missing GPU timestamps`);
    const cacheKeys = ["pending", "lastFrameDrawn", "lastRenderCpuMs"];
    segments.push({
      id: segment.id, durationMs: frames.durationMs, intervals, witnesses,
      ...frameStats(intervals, witnesses),
      cache: { samples: activity.samples, ...Object.fromEntries(cacheKeys.map(key => [key, stats(finiteValues(activity.samples, key))])) },
      ...(activity.teleport ? { teleport: activity.teleport } : {}),
    });
  }
  return { segments, routeStats: frameStats(segments.flatMap(row => row.intervals), segments.flatMap(row => row.witnesses)) };
}

const surfaceStats = page => page.evaluate(() => window.__forgeDev.terrainSurface.stats());

async function waitForSurface(page) {
  await page.waitForFunction(() => {
    const surface = window.__forgeDev.terrainSurface.stats();
    return surface?.bytesAllocated > 0 && surface.pending === 0;
  }, null, { timeout: 90_000 });
}

async function measureBrush(page, { route, brushLayer }) {
  await moveAndSettle(page, route.start);
  await waitForSurface(page);
  return page.evaluate(async ({ target: [x, , z], layer }) => {
    const surface = window.__forgeDev.terrainSurface;
    const started = performance.now();
    const dab = await surface.paintDab(x, z, layer);
    const pendingAfterDab = surface.stats().pending;
    let frames = 0, pending = pendingAfterDab;
    while (pending > 0 && frames < 120) {
      await new Promise(requestAnimationFrame);
      frames++;
      pending = surface.stats().pending;
    }
    return { dab, x, z, pendingAfterDab, pending, frames, ms: performance.now() - started, settled: pending === 0 };
  }, { target: route.start.target, layer: brushLayer });
}

async function openCase(page, row, start, report) {
  await openSmokeLevel(page, row.level, start, "&terrainSurface=" + row.mode, row.profile);
  const canvas = page.locator("canvas[data-forge-ready='1']");
  row.proof = await requireWebGpu(canvas);
  report.gpuProof ??= row.proof;
  assert.ok(row.proof.timestampQuery, "WebGPU timestamp queries are required");
  assert.equal((await surfaceStats(page)).terrainShading, row.mode, "Effective terrain shading");
  assert.equal(await page.evaluate(() => devicePixelRatio), 1);
  const environment = await setCaptureEnvironment(page);
  report.environment ??= environment;
  return canvas;
}

async function checkPage(canvas, errors, row) {
  const label = `${row.profile}/${row.cover}/${row.mode}`;
  assert.equal(await canvas.getAttribute("data-forge-resource-errors"), "0", label);
  assert.deepEqual(errors, [], label);
}

async function measureCase(browser, baseURL, report, generation, profile, cover, mode) {
  const viewport = viewports[profile];
  const page = await browser.newPage({ baseURL, viewport, deviceScaleFactor: 1 });
  const errors = watchPageErrors(page);
  const row = { profile, cover, mode, level: generation.levels[cover], viewport, errors };
  report.cases.push(row);
  console.log(`Measuring ${profile}/${cover}/${mode}`);
  try {
    await installLoadTiming(page);
    await installGpuMemory(page);
    const canvas = await openCase(page, row, generation.route.start, report);
    row.readyMs = (await loadTiming(page)).readyMs;
    assert.ok(Number.isFinite(row.readyMs), "Missing load timing");
    Object.assign(row, await measureRoute(page, generation.route, cover, profile));
    row.cacheBytes = (await surfaceStats(page)).bytesAllocated;
    assert.ok(row.cacheBytes > 0, "No terrain surface atlas was allocated");
    const memory = await gpuMemory(page);
    row.gpuPeakBytes = memory.peakBytes;
    row.gpuUnknownFormats = memory.unknownFormats;
    if (profile === "high" && cover === "bare" && mode !== "bound") {
      report.brushLatency[mode] = await measureBrush(page, generation);
    }
    await checkPage(canvas, errors, row);
  } finally {
    await page.close();
  }
}

async function measureShots(page, sources) {
  return page.evaluate(async images => {
    const read = async source => {
      const image = new Image();
      image.src = "data:image/png;base64," + source;
      await image.decode();
      const canvas = document.createElement("canvas");
      canvas.width = image.width;
      canvas.height = image.height;
      const ctx = canvas.getContext("2d");
      ctx.drawImage(image, 0, 0);
      return ctx.getImageData(0, 0, image.width, image.height);
    };
    const [classic, cache] = await Promise.all(images.map(read));
    const { width, height } = classic;
    if (width !== cache.width || height !== cache.height) throw new Error("Quality shots have different dimensions");
    let absSum = 0, sqSum = 0;
    for (let index = 0; index < classic.data.length; index += 4) {
      for (let channel = 0; channel < 3; channel++) {
        const delta = classic.data[index + channel] - cache.data[index + channel];
        absSum += Math.abs(delta);
        sqSum += delta * delta;
      }
    }
    const channels = width * height * 3;
    const laplacianVariance = ({ data }) => {
      const luminance = index => 0.2126 * data[index] + 0.7152 * data[index + 1] + 0.0722 * data[index + 2];
      const stride = width * 4;
      let sum = 0, squared = 0, samples = 0;
      // The 3×3 cross kernel stays entirely within the lower half.
      for (let y = Math.ceil(height / 2) + 1; y < height - 1; y++) {
        for (let x = 1; x < width - 1; x++) {
          const i = y * stride + x * 4;
          const laplacian = 4 * luminance(i) - luminance(i - 4) - luminance(i + 4) - luminance(i - stride) - luminance(i + stride);
          sum += laplacian;
          squared += laplacian * laplacian;
          samples++;
        }
      }
      return squared / samples - (sum / samples) ** 2;
    };
    const classicVariance = laplacianVariance(classic), cacheVariance = laplacianVariance(cache);
    return { width, height, meanAbsoluteDifference: absSum / channels,
      psnrDb: sqSum === 0 ? "Infinity" : 10 * Math.log10(255 ** 2 * channels / sqSum),
      sharpnessRatio: classicVariance > 0 ? cacheVariance / classicVariance : null,
      laplacianVariance: { classic: classicVariance, cache: cacheVariance } };
  }, sources.map(source => source.toString("base64")));
}

async function captureShots(browser, baseURL, report, generation, run, shotDir) {
  const candidates = join(RENDER_REFS, "candidates");
  await mkdir(candidates, { recursive: true });
  await mkdir(shotDir, { recursive: true });
  const viewport = viewports.high;
  for (const cover of covers) {
    const rows = generation.poses.map(pose => ({ pose: pose.id, cover, ...(pose.skipped ? { skipped: pose.skipped } : { images: {} }) }));
    report.shots.push(...rows);
    const classicImages = new Map();
    for (const mode of ["classic", "cache"]) {
      const page = await browser.newPage({ baseURL, viewport, deviceScaleFactor: 1 });
      const errors = watchPageErrors(page);
      const row = { profile: "high", cover, mode, level: generation.levels[cover], errors };
      report.shotPages.push(row);
      try {
        const canvas = await openCase(page, row, generation.poses[0], report);
        for (const [index, pose] of generation.poses.entries()) {
          if (pose.skipped) continue;
          const result = rows[index];
          const stem = `tge7-${pose.id}-${cover}`;
          const path = join(shotDir, `${stem}-${mode}.png`);
          await moveAndSettle(page, pose, cover === "covered");
          await waitForSurface(page);
          await page.evaluate(() => window.__forgeDev.pause());
          const shot = await canvas.screenshot({ path, timeout: 45_000 });
          result.images[mode] = relative(run, path);
          if (mode === "classic") {
            classicImages.set(pose.id, shot);
          } else {
            const pair = [classicImages.get(pose.id), shot];
            result.metrics = await measureShots(page, pair);
            result.comparison = join(candidates, stem + ".png");
            await writeComparison(page, result.comparison, pair, ["classic", "cache"], viewport.width, viewport.height);
          }
          await page.evaluate(() => window.__forgeDev.resume());
        }
        await checkPage(canvas, errors, row);
      } finally {
        await page.close();
      }
    }
  }
}

function decisionInputs(cases) {
  return Object.fromEntries(covers.map(cover => {
    const own = cases.filter(row => row.profile === "high" && row.cover === cover);
    const [classic, cache, bound] = modes.map(mode => own.find(row => row.mode === mode));
    const gpuMeanMs = Object.fromEntries(own.map(row => [row.mode, row.routeStats.gpuMs.mean]));
    const teleportFillMs = row => row.segments.find(segment => segment.id === "teleport").teleport.fill?.ms ?? null;
    return [cover, {
      classicFrameMs: classic.routeStats.frameMs, budget: frameBudget, gpuMeanMs,
      classicMinusCacheGpuMs: gpuMeanMs.classic - gpuMeanMs.cache,
      classicMinusBoundGpuMs: gpuMeanMs.classic - gpuMeanMs.bound,
      cacheBytes: cache.cacheBytes,
      teleportFillMs: { classic: teleportFillMs(classic), cache: teleportFillMs(cache), bound: teleportFillMs(bound) },
    }];
  }));
}

async function main(args) {
  const { prepareOnly, shotsOnly, budget, reuse } = options(args);
  const { run, generation } = reuse
    ? { run: resolve(reuse), generation: JSON.parse(await readFile(join(reuse, "generation.json"), "utf8")) }
    : await prepare();
  console.log(run);
  if (prepareOnly) return;

  const stamp = new Date().toISOString().replace(/[:.]/g, "-");
  const runs = join(RENDER_REFS, "runs");
  await mkdir(runs, { recursive: true });
  const output = join(runs, stamp + "-tge7-scale.json");
  const { route, world, ...generationDetails } = generation;
  const report = {
    commit: git(["rev-parse", "HEAD"]), browser: null, gpuProof: null, world, generation: generationDetails, route, run,
    warmupMs, gpuMethod: "frameWindow witnesses, published every 500 ms as rolling WebGPU timestamp means",
    cases: [], brushLatency: {}, shotPages: [], shots: [], decisionInputs: null,
  };
  try {
    await withCaptureBrowser(run, async (browser, baseURL) => {
      report.browser = browser.version();
      if (!shotsOnly) {
        for (const cover of covers) for (const mode of modes) {
          await measureCase(browser, baseURL, report, generation, "high", cover, mode);
        }
        for (const mode of ["classic", "cache"]) {
          await measureCase(browser, baseURL, report, generation, "ultra", "covered", mode);
        }
        report.decisionInputs = decisionInputs(report.cases);
      }
      await captureShots(browser, baseURL, report, generation, run, join(run, "scale-" + stamp));
    });
    if (budget) {
      const frame = report.decisionInputs.covered.classicFrameMs;
      assert.ok(frame.mean <= frameBudget.meanMs && frame.p95 <= frameBudget.p95Ms,
        `Covered classic 1080p high exceeds the frame budget: mean ${frame.mean} ms, p95 ${frame.p95} ms`);
    }
  } catch (error) {
    report.error = error.stack ?? String(error);
    throw error;
  } finally {
    await writeJson(output, report);
    console.log(output);
  }
}

if (import.meta.main) await main(process.argv.slice(2));
