// node tests/smoke/tge/coast.mjs [--prepare-only] [--shots|--checks] [--budget] [--only=CoastRugged,CoastTerraced,Control]
// TGE.6: the rocky coast (geology generator 5) against TGE.5 (generator 4) on the same worlds.
// Levels: before (generator 4, full), bare (generator 5, terrain + geology rock only) and covered (generator 5, full).
// Shots at the coast poses in all three, before | covered comparisons and a bare | covered contact sheet per scene;
// the coast route walked with the real colliders; TGE.5's piece checks on the coastal parts; frame cost;
// and TGE.0's 60 m route timing (asserted against the budget with --budget).
import assert from "node:assert/strict";
import { readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { createId } from "../../../src/core/index.ts";
import { createCoastSampler } from "../../../src/engine/terrain/coastSampler.ts";
import { worldLevel } from "../../../src/engine/worldbuilder/build/worldLevel.ts";
import { coastRoute } from "../../../src/engine/worldbuilder/coastRoute.ts";
import { generatedSources } from "../../../src/engine/worldbuilder/generatedModels.ts";
import { worldGeologySelection } from "../../../src/engine/worldbuilder/geologyProfile.ts";
import { openWorldProject } from "../../../tools/world/worldProject.ts";
import { writeWorld } from "../../../tools/world/worldWrite.ts";
import { frameWindow } from "../measurementPage.ts";
import { REPO_ROOT, SMOKE_VIEWPORT } from "../renderPaths.ts";
import { git, openSmokeLevel } from "../smokePage.ts";
import { checkPieces, formationsOf, frameCost, physicsCost, place, waitForPieces } from "./formations.mjs";
import { buildBareTerrain } from "./landforms.mjs";
import { baselinePoses, routeDeltaX } from "./poses.mjs";
import {
  baselineWorld, moveAndSettle, prepareStarter, requireWebGpu, settle, setCaptureEnvironment, tileFingerprint,
  watchPageErrors, withCaptureBrowser, writeComparison,
} from "./shared.mjs";

const control = { ...baselineWorld("coast", 91), mountainHeight: "high", settlements: [{ type: "village" }], roads: "exits", lakes: 1, rivers: 1 };
const scenes = [
  { name: "CoastRugged", world: baselineWorld("coast", 1203), geology: worldGeologySelection("rugged", "granite"), timing: true },
  { name: "CoastTerraced", world: baselineWorld("coast", 1203), geology: worldGeologySelection("terraced", "sandstone") },
  { name: "Control", world: control, geology: worldGeologySelection("rugged", "granite") },
];
const variants = [
  { id: "before", label: "TGE.5 (v4)", generator: 4, keep: "all" },
  { id: "bare", label: "Çıplak (v5)", generator: 5, keep: "geology" },
  { id: "covered", label: "Örtülü (v5)", generator: 5, keep: "all" },
];
const atVersion = (geology, version) => ({ ...geology, profile: geology.profile.replace(/-v\d+\./, `-v${version}.`),
  profileVersion: version, generatorVersion: version });
const EYE = 1.7, WALK = { slopeDeg: 35, stepM: 0.4, spacing: 0.5 };

/** The level as written: `geology` keeps the terrain and the generated rock (placements `geo-*`) and drops the rest. */
function levelOf(build, keep) {
  if (keep === "all") return worldLevel(build, { levelId: createId("level"), terrainId: "terrain" });
  const groups = build.groups.map(group => ({ ...group, placements: group.placements.filter(({ id }) => id?.startsWith("geo-")) }))
    .filter(({ placements }) => placements.length);
  return worldLevel({ ...build, groups, foliage: [] }, { levelId: createId("level"), terrainId: "terrain" });
}

/** The first complete cliff → platform → cove run, as along-shore positions, with the cliff on side `dir` of the platform. */
function coastRun(coast) {
  const { segments } = coast;
  for (const [i, shelf] of segments.entries()) {
    if (shelf.kind !== "platform") continue;
    for (const dir of [-1, 1]) {
      const wall = segments[i + dir], bay = segments[i - dir];
      if (wall?.kind === "cliff" && bay?.kind === "cove") {
        const mid = ({ from, to }) => (from + to) / 2;
        return { dir, cliff: mid(wall), platform: mid(shelf), cove: mid(bay), join: dir === 1 ? shelf.to : shelf.from };
      }
    }
  }
  return null;
}

function coastPoses(build) {
  const coast = build.def.geology?.coast;
  assert.ok(coast, "generator 5 world without a coast plan");
  const sampler = createCoastSampler(coast.shoreSeed, coast, build.def.geology.offset);
  const run = coastRun(coast);
  assert.ok(run, "no complete cliff → platform → cove run");
  const sea = build.ground.ocean.surfaceLevel;
  const ground = (s, d) => {
    const [x, z] = sampler.shore(s, d);
    return [x, build.sampleHeight(x, z) ?? sea, z];
  };
  const eye = (s, d) => { const p = ground(s, d); return [p[0], Math.max(p[1], sea) + EYE, p[2]]; };
  const water = (s, d, y = sea) => { const [x, z] = sampler.shore(s, d); return [x, y, z]; };
  const { dir, cliff, platform, cove, join } = run;
  const { faceWidth } = coast.cliff;
  const poses = [
    { id: "overview", position: water(platform, -230, sea + 120), target: ground(platform, 25) },
    { id: "cliff-sea", position: water(cliff, -40, sea + 2), target: water(cliff, 2, sea + 5) },
    { id: "cliff-top", position: eye(cliff - 12 * dir, faceWidth + 3), target: water(cliff + 50 * dir, -6, sea + 1) },
    { id: "descent", position: eye(join + 14 * dir, 24), target: ground(platform, 10) },
    { id: "platform-walk", position: eye(join - 8 * dir, 15), target: ground(platform - 20 * dir, 12) },
    { id: "platform-edge", position: eye(platform, 3), target: water(platform + 8 * dir, -4) },
    // From the beach across the cove to the horn on the platform's side.
    { id: "cove", position: eye(cove - 25 * dir, 12), target: water(cove + 75 * dir, -12, sea + 2) },
  ];
  // A coastal cliff run's end, where the rock meets the heightfield.
  // Coastal parts reach ~40 m inland (platform bluff); inland formations keep 70 m off the shore.
  const coastal = formationsOf(build).filter(({ pieces }) => pieces.every(({ at }) => Math.abs(sampler.distance(at[0], at[2])) < 50));
  const end = coastal.find(({ kind }) => kind === "cliff")?.pieces[0];
  if (end) {
    // Beside the run's first module and a little inland, at eye height on the final ground.
    const [x, , z] = place(end, -9, 0, -9);
    poses.push({ id: "seam", position: [x, Math.max(build.sampleHeight(x, z) ?? sea, sea) + EYE, z], target: place(end, -2, -1, 0) });
  }
  // A tile edge across the rocky shore (tiles are 125 m; along-shore s is world z on a west/east coast).
  const rockyAt = s => ["cliff", "platform"].includes(sampler.at(s).kind);
  const edge = [cliff, platform].map(s => Math.round(s / 125) * 125).find(rockyAt);
  if (edge !== undefined) poses.push({ id: "tile-edge", position: eye(edge + 10, 20), target: ground(edge - 4, 2) });
  return { poses, coastal: coastal.flatMap(({ pieces }) => pieces), sampler };
}

function controlPoses(build, sampler) {
  const poses = [];
  const sea = build.ground.ocean.surfaceLevel;
  const mouth = build.ground.courses.find(({ water }) => water.outlet === "ocean")?.points.at(-1);
  const at = (x, z, lift) => [x, (build.sampleHeight(x, z) ?? sea) + lift, z];
  if (mouth) {
    const s = sampler.frame.along(...mouth);
    const [x, z] = sampler.shore(s, 45);
    poses.push({ id: "river-mouth", position: at(x, z, 6), target: at(...mouth, 0) });
  }
  const lake = build.ground.lakes[0];
  if (lake) {
    const [cx, cz] = [(lake.min[0] + lake.max[0]) / 2, (lake.min[1] + lake.max[1]) / 2];
    const [x, z] = lake.polygon[0];
    const out = Math.hypot(x - cx, z - cz) || 1;
    poses.push({ id: "lake-shore", position: at(x + (x - cx) / out * 18, z + (z - cz) / out * 18, EYE + 1), target: [cx, lake.surface, cz] });
  }
  let best = null;
  for (const spline of build.def.splines ?? []) {
    if (spline.coordinateSpace !== "world" || build.ground.courses.some(({ id }) => id === spline.id)) continue;
    for (const { position: [x, , z] } of spline.points ?? []) {
      const d = sampler.distance(x, z);
      if (d > 0 && (!best || d < best.d)) best = { x, z, d };
    }
  }
  if (best) poses.push({ id: "road-coast", position: at(best.x, best.z, 12), target: at(...sampler.shore(sampler.frame.along(best.x, best.z), 0), 0) });
  return poses;
}

/** The route every 0.5 m against the real colliders: a capsule cast down finds the floor, one cast along it the blockers. */
async function walkRoute(page, route) {
  const points = route.filter((_, i) => i % Math.round(WALK.spacing / 0.2) === 0);
  const result = { points: points.length, missing: 0, maxStep: 0, maxSlopeDeg: 0, blocked: [], worst: null };
  for (let first = 0; first < points.length; first += 100) {
    const chunk = points.slice(first, first + 101);
    const mid = chunk[Math.floor(chunk.length / 2)];
    await moveAndSettle(page, { position: [mid[0] - 25, mid[1] + 30, mid[2]], target: mid });
    const floors = await page.evaluate(async ({ chunk, step }) => {
      const physics = await window.__forgeDev.physics();
      const floor = ([x, y, z]) => {
        const hit = physics.capsule([x, y + 3, z], [0, -1, 0], 10, 0.3, 0.6);
        return hit ? y + 3 - hit.distance - 0.9 : null;
      };
      const ys = chunk.map(floor);
      const blocked = [];
      for (let i = 1; i < chunk.length; i++) {
        if (ys[i - 1] === null) continue;
        const [ax, , az] = chunk[i - 1], [bx, , bz] = chunk[i];
        const length = Math.hypot(bx - ax, bz - az);
        // Capsule bottom at the step height: anything it meets before the next point is a wall the walker cannot take.
        const hit = physics.capsule([ax, ys[i - 1] + step + 0.9, az], [(bx - ax) / length, 0, (bz - az) / length], length, 0.3, 0.6);
        if (hit) blocked.push({ at: [ax, ys[i - 1], az], component: hit.component, distance: hit.distance });
      }
      return { ys, blocked };
    }, { chunk, step: WALK.stepM });
    result.blocked.push(...floors.blocked);
    for (let i = 0; i < chunk.length; i++) {
      const y = floors.ys[i];
      if (y === null) { result.missing++; continue; }
      const previous = floors.ys[i - 1];
      if (i > 0 && previous !== null) result.maxStep = Math.max(result.maxStep, Math.abs(y - previous));
      // Slope over 2 m, so a single step does not read as a cliff.
      const back = floors.ys[i - 4];
      if (i >= 4 && back !== null) {
        const run = Math.hypot(chunk[i][0] - chunk[i - 4][0], chunk[i][2] - chunk[i - 4][2]);
        const slope = Math.atan2(Math.abs(y - back), run) * 180 / Math.PI;
        if (slope > result.maxSlopeDeg) { result.maxSlopeDeg = slope; result.worst = chunk[i]; }
      }
    }
  }
  return result;
}

function stats(values) {
  if (!values.length) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const at = p => sorted[Math.ceil(sorted.length * p) - 1];
  return { samples: sorted.length, mean: values.reduce((a, b) => a + b, 0) / values.length, median: at(0.5), p95: at(0.95), p99: at(0.99), max: sorted.at(-1) };
}

/** TGE.0's protocol: 10 s warm-up at the Coast overview, then 15 s moving 60 m along X. */
async function routeTiming(page, covered) {
  const start = baselinePoses.Coast[0];
  await page.evaluate(p => window.__forgeDev.moveCamera(...p.position, p.target), start);
  await page.waitForTimeout(10000);
  await settle(page, covered);
  const route = page.evaluate(({ start, dx, duration }) => new Promise(resolve => {
    const t0 = performance.now();
    const move = now => {
      const t = Math.min(1, Math.max(0, (now - t0) / duration));
      const [x, y, z] = start.position, [tx, ty, tz] = start.target;
      window.__forgeDev.moveCamera(x + dx * t, y, z, [tx + dx * t, ty, tz]);
      if (t < 1) requestAnimationFrame(move); else resolve();
    };
    requestAnimationFrame(move);
  }), { start, dx: routeDeltaX, duration: 15000 });
  const [frames] = await Promise.all([frameWindow(page, 15000), route]);
  const values = key => frames.witnesses.map(w => w[key]).filter(Number.isFinite);
  return { frameMs: stats(frames.intervals), gpuMs: stats(values("gpuMs")), drawCalls: stats(values("drawCalls")) };
}

/** Poses down, bare | covered across, for the user's acceptance. */
async function contactSheet(page, path, rows) {
  const encoded = await page.evaluate(async rows => {
    const width = 640, height = 360, label = 30;
    const canvas = document.createElement("canvas");
    canvas.width = 2 * width;
    canvas.height = rows.length * (height + label);
    const ctx = canvas.getContext("2d");
    ctx.fillStyle = "#111";
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.font = "bold 18px sans-serif";
    for (const [row, { id, images }] of rows.entries()) {
      for (const [column, source] of images.entries()) {
        const img = new Image();
        img.src = "data:image/png;base64," + source;
        await img.decode();
        ctx.drawImage(img, column * width, row * (height + label) + label, width, height);
      }
      ctx.fillStyle = "white";
      ctx.fillText(`${id} — çıplak | örtülü`, 12, row * (height + label) + 22);
    }
    return canvas.toDataURL("image/jpeg", 0.9).split(",")[1];
  }, rows);
  await writeFile(path, Buffer.from(encoded, "base64"));
}

async function captureScene(run, browser, baseURL, scene, { shots, checks, budget }) {
  const { name, poses, levels } = scene;
  const ids = checks ? ["covered"] : shots ? ["bare", "covered"] : variants.map(({ id }) => id);
  for (const id of ids) {
    const { level } = levels[id];
    const page = await browser.newPage({ baseURL, viewport: SMOKE_VIEWPORT, deviceScaleFactor: 1 });
    const errors = watchPageErrors(page);
    try {
      await openSmokeLevel(page, level, poses[0]);
      const canvas = page.locator("canvas[data-forge-ready='1']");
      levels[id].proof = await requireWebGpu(canvas);
      await setCaptureEnvironment(page);
      const covered = id !== "bare";
      levels[id].cost = {};
      for (const pose of checks ? [] : poses) {
        await moveAndSettle(page, pose, covered);
        const stem = join(run, `${name}-${pose.id}`);
        const shot = await canvas.screenshot({ path: `${stem}-${id}.png`, timeout: 45000 });
        if (id === "covered" && ids.includes("before")) {
          await writeComparison(page, `${stem}.png`, [await readFile(`${stem}-before.png`), shot], ["TGE.5 (v4)", "TGE.6 (v5)"], 960, 540);
        }
        if (!shots && /overview|walk/.test(pose.id)) levels[id].cost[pose.id] = await frameCost(page);
      }
      if (id === "covered" && !checks) {
        await contactSheet(page, join(run, `kabul-${name}.jpg`), await Promise.all(poses.map(async ({ id: pose }) => ({
          id: pose, images: await Promise.all(["bare", "covered"].map(async v => (await readFile(join(run, `${name}-${pose}-${v}.png`))).toString("base64"))),
        }))));
      }
      if (id === "covered" && !shots) {
        if (scene.route.length) scene.walk = await walkRoute(page, scene.route);
        const pieces = scene.coastal;
        scene.edges = [];
        for (const kind of ["cliff", "ledge", "outcrop"]) {
          const own = pieces.filter(piece => piece.kind === kind);
          for (const stop of own.filter((_, index) => index % Math.max(1, Math.ceil(own.length / 3)) === 0)) {
            await moveAndSettle(page, { position: place(stop, 0, 12, 16), target: stop.at }, true);
            const around = pieces.filter(({ at }) => Math.hypot(at[0] - stop.at[0], at[2] - stop.at[2]) < 25);
            await waitForPieces(page, around);
            const seen = new Set(scene.edges.map(({ id }) => id));
            scene.edges.push(...(await checkPieces(page, around, pieces.map(({ assetId }) => assetId))).filter(({ id }) => !seen.has(id)));
          }
        }
      }
      if (scene.timing && id !== "bare" && !shots && !checks) levels[id].timing = await routeTiming(page, true);
      assert.equal(await canvas.getAttribute("data-forge-resource-errors"), "0", level);
      assert.deepEqual(errors, [], level);
    } finally {
      await page.close();
    }
  }
  if (scene.walk) {
    const { missing, maxStep, maxSlopeDeg, blocked } = scene.walk;
    assert.equal(missing, 0, `${name}: route without floor`);
    assert.ok(maxStep <= WALK.stepM, `${name}: step ${maxStep.toFixed(2)} m`);
    assert.ok(maxSlopeDeg <= WALK.slopeDeg, `${name}: slope ${maxSlopeDeg.toFixed(1)}°`);
    assert.deepEqual(blocked, [], `${name}: route blocked`);
  }
  const timing = levels.covered?.timing;
  if (budget && timing) assert.ok(timing.frameMs.mean <= 14 && timing.frameMs.p95 <= 16.6, `${name}: frame ${JSON.stringify(timing.frameMs)}`);
}

async function main(args) {
  const only = args.find(arg => arg.startsWith("--only="))?.slice(7).split(",");
  const { run, projectRoot } = await prepareStarter("coast-");
  const project = await openWorldProject(REPO_ROOT, projectRoot);
  const generated = generatedSources(project.index, []);
  const prepared = [];
  for (const scene of scenes.filter(({ name }) => !only || only.includes(name))) {
    const builds = {}, levels = {};
    for (const { id, generator, keep } of variants) {
      const start = performance.now();
      const build = buildBareTerrain(project, scene.name, { ...scene.world, geology: atVersion(scene.geology, generator) }, { generated });
      const generationMs = performance.now() - start;
      const folder = `content/levels/${scene.name}-${id}`;
      await writeWorld(project, { folder, level: levelOf(build, keep), tileBytes: build.tileBytes, globalBytes: build.globalBytes,
        ...(build.geologyAnalysisBytes ? { geologyAnalysisBytes: build.geologyAnalysisBytes } : {}) });
      builds[id] = build;
      levels[id] = { level: folder, generationMs, warnings: build.warnings, fingerprint: tileFingerprint(build) };
    }
    const after = builds.covered;
    const { poses, coastal, sampler } = coastPoses(after);
    if (scene.name === "Control") poses.push(...controlPoses(after, sampler));
    const count = pieces => Object.fromEntries(["cliff", "ledge", "shelf", "outcrop"].map(kind => [kind, pieces.filter(p => p.kind === kind).length]));
    prepared.push({ ...scene, levels, poses, coastal, route: coastRoute(after),
      segments: after.def.geology.coast.segments, pieces: { all: count(formationsOf(after).flatMap(({ pieces }) => pieces)), coastal: count(coastal) },
      physics: { before: await physicsCost(builds.before), after: await physicsCost(after) } });
    console.log(scene.name, poses.map(({ id }) => id).join(" "), JSON.stringify(prepared.at(-1).pieces));
  }
  const record = { commit: git(["rev-parse", "HEAD"]), dirty: git(["status", "--porcelain"]).length > 0, scenes: prepared.map(({ route, coastal, ...rest }) => ({ ...rest, routePoints: route.length, coastalPieces: coastal.length })) };
  const save = () => writeFile(join(run, "coast.json"), JSON.stringify({ ...record, scenes: prepared.map(({ route, coastal, ...rest }) => ({ ...rest, routePoints: route.length, coastalPieces: coastal.length })) }, null, 2));
  await save();
  console.log(run);
  if (args.includes("--prepare-only")) return;
  await withCaptureBrowser(run, async (browser, baseURL) => {
    for (const scene of prepared) {
      await captureScene(run, browser, baseURL, scene, { shots: args.includes("--shots"), checks: args.includes("--checks"), budget: args.includes("--budget") });
      await save();
    }
  });
}

if (import.meta.main) await main(process.argv.slice(2));
