// node tests/smoke/yuzey/roadBudgetPrepare.mjs <run> [Valley1 PriWild PriVillage PriMountains Valley4]
import assert from "node:assert/strict";
import { cp, mkdir, readFile, readdir, stat, writeFile } from "node:fs/promises";
import { basename, join, resolve } from "node:path";
import { createId } from "../../../src/core/index.ts";
import { randomWorldBrief } from "../../../src/engine/worldbuilder/randomWorld.ts";
import { openWorldProject } from "../../../tools/world/worldProject.ts";
import { readGeologyProfile, runWorldBrief } from "../../../tools/world/worldBriefRun.ts";
import { roadPoses } from "../pri/poses.mjs";
import { loadTerrain, prepareStarter } from "../pri/prepare.mjs";
import { REPO_ROOT } from "../renderPaths.ts";
import { routeDeltaX } from "../tge/poses.mjs";
import { tileFingerprint } from "../tge/shared.mjs";

const [directory, ...only] = process.argv.slice(2);
assert.ok(directory, "Supply a run directory under .forge-cache");
const run = resolve(directory);
const projectRoot = join(run, "starter");
const json = async path => JSON.parse(await readFile(path, "utf8"));
const write = (path, value) => writeFile(path, JSON.stringify(value, null, 2) + "\n");
const pri = join(REPO_ROOT, ".forge-cache/pri/yuzey0-1219");
const tge = join(REPO_ROOT, ".forge-cache/tge/baseline-Q60mKw");
const scale = join(REPO_ROOT, ".forge-cache/tge/scale-z71X0f");
const [surface, cameras, baseline, valley] = await Promise.all([
  json(join(pri, "surface.json")), json(join(pri, "cameras.json")),
  json(join(tge, "generation.json")), json(join(scale, "generation.json")),
]);
await mkdir(run, { recursive: true });
const reportPath = join(run, "generation.json");
const report = await json(reportPath).catch(error => {
  if (error.code !== "ENOENT") throw error;
  return {};
});
if (!Object.keys(report).length) await prepareStarter(run);

for (const scene of baseline.scenes) {
  const name = `TGE-${scene.name}`;
  if (report[name]) continue;
  const level = `content/levels/${name}`;
  await cp(join(tge, "starter", scene.level), join(projectRoot, level), { recursive: true });
  const start = scene.poses[0];
  const shift = point => [point[0] + routeDeltaX, point[1], point[2]];
  report[name] = { levels: { control: level }, start, route: [{ id: "tge", durationMs: 15000, keyframes: [
    { ...start, ms: 0 }, { ms: 15000, position: shift(start.position), target: shift(start.target) },
  ] }] };
}
await write(reportPath, report);

if (!report.ValleyHistorical) {
  const level = "content/levels/ValleyHistorical";
  await cp(join(scale, "starter", valley.levels.covered), join(projectRoot, level), { recursive: true });
  report.ValleyHistorical = { levels: { control: level }, start: valley.route.start, route: valley.route.segments };
  await write(reportPath, report);
}

const cuts = { PriWild: "trail-bend", PriVillage: "field-road", PriMountains: "slope-bend" };
for (const name of only.length ? only : ["Valley1", ...Object.keys(cuts), "Valley4"]) {
  const small = name === "Valley1";
  const isValley = name === "Valley4";
  assert.ok(small || isValley || Object.hasOwn(cuts, name), `Unknown scene ${name}`);
  const source = isValley ? valley : surface.sources[name];
  const data = small ? await smallValleyBrief() : (await json(join(isValley ? scale : pri, "starter", source.brief))).data;
  if (isValley) {
    // The historical brief predates the v3 relief-field schema. Preserve the
    // route, seed, geology, water and graph while adapting both arms equally.
    for (const field of ["settlements", "roads", "water"]) delete data.terrain.relief.clear[field];
  }
  const route = isValley ? [...valley.route.segments] : small ? [] : priRoute(name, cuts[name]);
  const result = report[name] ??= { levels: {}, start: route[0]?.keyframes[0], route, runs: {} };
  for (const variant of ["legacy", "regional"]) {
    if (result.runs[variant]) continue;
    const level = `content/levels/${name}-${variant}`;
    const brief = { ...data, terrainVersion: 3 };
    delete brief.regionalRoads;
    if (variant === "regional") brief.regionalRoads = 1;
    const stages = {};
    const began = performance.now();
    const { build } = await runWorldBrief({ engineRoot: REPO_ROOT, projectRoot, brief: `${level}/${basename(level)}.worldbrief.json`,
      sourceBrief: { data: brief, id: createId("asset"), base: null },
      onProgress(step) {
        stages[step] = performance.now() - began;
        console.log(name, variant, step, Math.round(stages[step]));
      },
    });
    const ms = performance.now() - began;
    const files = await readdir(join(projectRoot, level), { recursive: true, withFileTypes: true });
    let levelBytes = 0, roadBytes = 0;
    for (const file of files.filter(file => file.isFile())) {
      const { size } = await stat(join(file.parentPath, file.name));
      levelBytes += size;
      if (file.name.endsWith(".roads.bin")) roadBytes += size;
    }
    assert.equal(roadBytes > 0, variant === "regional");
    result.levels[variant] = level;
    result.runs[variant] = { ms, stages, levelBytes, roadBytes, roads: build.def.splines.length, terrain: tileFingerprint(build) };
    if (variant === "regional") assert.deepEqual(result.runs.regional.terrain, result.runs.legacy.terrain);
    await write(reportPath, report);
    console.log(name, variant, { ms, levelBytes, roadBytes });
  }
  if ((small || isValley) && !result.route.some(segment => segment.id === "drive")) {
    const { def, sampleHeight } = await loadTerrain(projectRoot, result.levels.legacy);
    const { poses, drive } = roadPoses({ splines: def.splines, sampleHeight, classOf: () => null,
      isWater: spline => !spline.segments.some(segment => segment.paint?.enabled || segment.deform?.enabled) });
    assert.ok(drive, `${name} has no road for the chase-camera route`);
    if (small) {
      const walk = poses.find(pose => pose.id === "walk");
      const [x, y, z] = walk.position;
      const dx = walk.target[0] - x, dz = walk.target[2] - z;
      const length = Math.hypot(dx, dz);
      const moved = [x + dx / length * 10, y, z + dz / length * 10];
      moved[1] += (sampleHeight(moved[0], moved[2]) ?? 0) - (sampleHeight(x, z) ?? 0);
      result.start = walk;
      result.route.push({ id: "walk", durationMs: 6000, keyframes: [{ ...walk, ms: 0 }, { ...walk, ms: 6000, position: moved }] });
    }
    result.route.push(driveRoute(drive));
    if (small) result.route.push({ id: "jump", durationMs: 4000, keyframes: [{ ...result.start, ms: 0 }] });
    await write(reportPath, report);
  }
}

async function smallValleyBrief() {
  const { world } = valley;
  const project = await openWorldProject(REPO_ROOT, projectRoot);
  const { brief } = randomWorldBrief({ ...world, id: "Valley1", name: "Valley1", size: "1km", terrainVersion: 3,
    settlements: world.settlements.map(type => ({ type })), lakes: 0, rivers: 0 }, readGeologyProfile(project, world.geology));
  return brief;
}

function driveRoute(drive) {
  return { id: "drive", durationMs: drive.durationMs, keyframes: drive.frames.map(frame => ({ ...frame, ms: frame.s / drive.metres * drive.durationMs })) };
}

function priRoute(name, cut) {
  const scene = surface.scenes[name];
  const section = scene.sections.find(entry => entry.id === cut);
  const [x, y, z] = scene.poses.find(pose => pose.id === `${cut}-top`).target;
  const [dx, dz] = section.dir;
  const walk = (offset, ms) => ({ ms, position: [x + dx * offset, y + 2.2, z + dz * offset],
    target: [x + dx * (offset + 12), y + 0.5, z + dz * (offset + 12)] });
  const { drive } = cameras.scenes[name];
  return [
    { id: "walk", durationMs: 6000, keyframes: [walk(-5, 0), walk(5, 6000)] },
    driveRoute(drive),
    { id: "jump", durationMs: 4000, keyframes: [walk(2, 0)] },
  ];
}
