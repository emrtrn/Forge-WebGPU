// node tests/smoke/yuzey/riverWaterPrepare.mjs <run directory under .forge-cache> [RiverValley River37687 PriWild]
// Two levels per world for roadBudget.mjs, riverShots.mjs and riverTarget.mjs: `before` (river beds version 1)
// and `after` (the version new worlds get). FORGE_RIVER_VARIANTS=after,bare picks them; `bare` is `after` without
// the river ecosystem. Each world builds in its
// own process and project copy; the cameras come from the version 1 course, so they stay put between runs.
import assert from "node:assert/strict";
import { fork } from "node:child_process";
import { cp, mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { createId } from "../../../src/core/index.ts";
import { createBriefTerrain, naturalLandscape } from "../../../src/engine/worldbuilder/briefTerrain.ts";
import { randomWorldBrief } from "../../../src/engine/worldbuilder/randomWorld.ts";
import { DEFAULT_RANDOM_WORLD_CHOICES, randomWorldRequest } from "../../../src/engine/worldbuilder/randomWorldChoices.ts";
import { riverBedAt, riverDistances } from "../../../src/engine/worldbuilder/riverBed.ts";
import { normalizeWorldBrief } from "../../../src/engine/worldbuilder/worldBrief.ts";
import { openWorldProject } from "../../../tools/world/worldProject.ts";
import { readGeologyProfile, runWorldBrief } from "../../../tools/world/worldBriefRun.ts";
import { loadTerrain, prepareStarter, referenceWorlds } from "../pri/prepare.mjs";
import { REPO_ROOT } from "../renderPaths.ts";

const valley = { ...DEFAULT_RANDOM_WORLD_CHOICES, landform: "valley", cover: "meadow", mountainHeight: "high", rivers: 1, lakes: 0,
  settlements: [], rocks: "high" };
const worlds = {
  // The frame compared with the visual target (Y8-K9): a winding river between rocky slopes.
  RiverValley: randomWorldRequest({ ...valley, seed: 10, size: "2km" }),
  River37687: randomWorldRequest({ ...valley, seed: 37687, size: "1km" }),
  PriWild: referenceWorlds().PriWild,
};
const VARIANTS = { before: brief => ({ ...brief, riverBeds: 1 }), after: brief => brief,
  bare: brief => ({ ...brief, cover: { ...brief.cover, riverEcosystem: "none" } }) };

const [directory, ...only] = process.argv.slice(2);
assert.ok(directory, "Supply a run directory under .forge-cache");
const run = resolve(directory), projectRoot = join(run, "starter"), reportPath = join(run, "generation.json");
if (process.send) await buildWorld(only[0], only[1].split(","));
else await prepare(only.length ? only : Object.keys(worlds));

async function prepare(names) {
  await mkdir(run, { recursive: true });
  const variants = process.env.FORGE_RIVER_VARIANTS ?? "before,after";
  const report = JSON.parse(await readFile(reportPath, "utf8").catch(() => "{}"));
  if (!Object.keys(report).length) await prepareStarter(run);
  await Promise.all(names.map(name => new Promise((done, fail) => {
    const child = fork(import.meta.filename, [run, name, variants]);
    child.on("message", ({ levels, ...cameras }) => {
      // Rebuilding `after` alone keeps the frames the `before` shots were taken from.
      report[name] = { ...(levels.before ? cameras : { ...cameras, ...report[name] }), levels: { ...report[name]?.levels, ...levels } };
    });
    child.on("exit", code => code ? fail(new Error(`${name} failed`)) : done());
  })));
  await writeFile(reportPath, JSON.stringify(report, null, 2) + "\n");
}

async function buildWorld(name, variants) {
  const own = join(run, "build", name);
  await rm(own, { recursive: true, force: true });
  await mkdir(own, { recursive: true });
  const ownProject = await prepareStarter(own);
  const project = await openWorldProject(REPO_ROOT, ownProject);
  const { brief } = randomWorldBrief({ ...worlds[name], id: name, name }, readGeologyProfile(project, worlds[name].geology));
  const levels = {};
  for (const variant of variants) {
    const started = performance.now(), level = `content/levels/${name}-${variant}`, target = join(projectRoot, level);
    await runWorldBrief({ engineRoot: REPO_ROOT, projectRoot: ownProject, brief: `${level}/${name}-${variant}.worldbrief.json`,
      sourceBrief: { data: VARIANTS[variant](brief), id: createId("asset"), base: null } });
    await rm(target, { recursive: true, force: true });
    await cp(join(ownProject, level), target, { recursive: true });
    levels[variant] = level;
    console.log(name, variant, Math.round((performance.now() - started) / 1000) + " s");
  }
  const { sampleHeight } = await loadTerrain(ownProject, Object.values(levels)[0]);
  const { brief: plain } = normalizeWorldBrief({ ...brief, riverBeds: 1 });
  const [course] = createBriefTerrain(naturalLandscape(plain)).courses;
  await new Promise(sent => process.send({ levels, ...cameras(course, sampleHeight) }, sent));
  process.disconnect();
}

function cameras({ points, surface, sections }, sampleHeight) {
  const arc = riverDistances(points), length = arc.at(-1);
  const at = d => {
    let i = 0;
    d = Math.max(0, Math.min(length, d));
    while (i + 2 < arc.length && arc[i + 1] < d) i++;
    const t = (d - arc[i]) / (arc[i + 1] - arc[i]), a = points[i], b = points[i + 1];
    const dx = (b[0] - a[0]) / (arc[i + 1] - arc[i]), dz = (b[1] - a[1]) / (arc[i + 1] - arc[i]);
    return { x: a[0] + (b[0] - a[0]) * t, z: a[1] + (b[1] - a[1]) * t, dx, dz,
      water: surface[i] + (surface[i + 1] - surface[i]) * t, section: riverBedAt(sections, d) };
  };
  const place = (s, side) => [s.x - s.dz * side, s.z + s.dx * side];
  const stand = (d, extra, eye) => {
    const s = at(d);
    // The inner shelf and the outer cut are both seen from the gentler bank.
    const sign = s.section.axis > 0 ? -1 : 1;
    const reach = sign > 0 ? s.section.right + s.section.rightBank : s.section.left + s.section.leftBank;
    const [x, z] = place(s, sign * (reach + extra));
    return [x, Math.max(sampleHeight(x, z) ?? s.water, s.water) + eye, z];
  };
  const look = d => {
    const s = at(d), [x, z] = place(s, s.section.axis);
    return [x, s.water, z];
  };
  let riffle = null, pool = null, bend = null;
  for (let d = 60; d < length - 80; d += 2) {
    const { deep, axis, hold } = at(d).section;
    if (hold > 0) continue;
    if (!riffle || deep < riffle.v) riffle = { d, v: deep };
    if (!pool || deep > pool.v) pool = { d, v: deep };
    if (!bend || Math.abs(axis) > bend.v) bend = { d, v: Math.abs(axis) };
  }
  const poses = Object.entries({ riffle, pool, bend }).map(([id, { d }]) => ({ id, along: d,
    position: stand(d - 6, 0.5, 1.7), target: look(d + 6) }));
  const high = stand(bend.d - 45, 4, 24);
  poses.push({ id: "overview", along: bend.d, position: high, target: look(bend.d + 10) });
  // Along the bank, then up the channel at drone height.
  const from = Math.max(60, Math.min(length - 260, bend.d - 60));
  const frames = (seconds, speed, extra, eye, ahead) => Array.from({ length: seconds * 2 + 1 }, (_, i) => {
    const d = from + speed * i / 2;
    return { ms: i * 500, position: stand(d, extra, eye), target: look(d + ahead) };
  });
  const walk = frames(12, 4, 1.5, 2, 16), drone = frames(10, 14, 0, 12, 40);
  return { start: { position: walk[0].position, target: walk[0].target }, poses,
    route: [{ id: "walk", durationMs: 12000, keyframes: walk }, { id: "drone", durationMs: 10000, keyframes: drone }] };
}
