// node tests/smoke/yuzey/riverWaterPrepare.mjs <run directory under .forge-cache> [River37687 PriWild]
// Three levels per world for roadBudget.mjs and riverShots.mjs: `before` (plain channel),
// `macro` (Yuzey.8.1 sections, no saved detail) and `fine` (with the .rivers.bin part).
import assert from "node:assert/strict";
import { mkdir, readFile, readdir, rm, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { createId } from "../../../src/core/index.ts";
import { randomWorldBrief } from "../../../src/engine/worldbuilder/randomWorld.ts";
import { DEFAULT_RANDOM_WORLD_CHOICES, randomWorldRequest } from "../../../src/engine/worldbuilder/randomWorldChoices.ts";
import { riverBedAt, riverDistances } from "../../../src/engine/worldbuilder/riverBed.ts";
import { openWorldProject } from "../../../tools/world/worldProject.ts";
import { readGeologyProfile, runWorldBrief } from "../../../tools/world/worldBriefRun.ts";
import { loadTerrain, prepareStarter, referenceWorlds } from "../pri/prepare.mjs";
import { REPO_ROOT } from "../renderPaths.ts";

const [directory, ...only] = process.argv.slice(2);
assert.ok(directory, "Supply a run directory under .forge-cache");
const run = resolve(directory), projectRoot = join(run, "starter"), reportPath = join(run, "generation.json");
const worlds = {
  River37687: randomWorldRequest({ ...DEFAULT_RANDOM_WORLD_CHOICES, seed: 37687, landform: "valley", cover: "meadow", size: "1km",
    mountainHeight: "high", rivers: 1, lakes: 0, settlements: [], rocks: "high" }),
  PriWild: referenceWorlds().PriWild,
};
await mkdir(run, { recursive: true });
const report = JSON.parse(await readFile(reportPath, "utf8").catch(() => "{}"));
if (!Object.keys(report).length) await prepareStarter(run);
const project = await openWorldProject(REPO_ROOT, projectRoot);

for (const name of only.length ? only : Object.keys(worlds)) {
  const { brief } = randomWorldBrief({ ...worlds[name], id: name, name }, readGeologyProfile(project, worlds[name].geology));
  const result = report[name] = { levels: {} };
  let course;
  for (const variant of ["before", "macro", "fine"]) {
    const level = `content/levels/${name}-${variant}`;
    const data = { ...brief };
    if (variant === "before") delete data.riverBeds;
    await rm(join(projectRoot, level), { recursive: true, force: true });
    const { build } = await runWorldBrief({ engineRoot: REPO_ROOT, projectRoot, brief: `${level}/${name}-${variant}.worldbrief.json`,
      sourceBrief: { data, id: createId("asset"), base: null } });
    if (variant === "macro") {
      const folder = join(projectRoot, level, "terrain");
      const file = (await readdir(folder)).find(f => f.endsWith(".terrain.json"));
      const document = JSON.parse(await readFile(join(folder, file), "utf8"));
      delete document.data.regionalRivers;
      await writeFile(join(folder, file), JSON.stringify(document));
      await rm(join(folder, file.replace(".terrain.json", ".rivers.bin")));
    }
    course = build.ground.courses[0];
    result.levels[variant] = level;
    console.log(name, variant);
  }
  const { sampleHeight } = await loadTerrain(projectRoot, result.levels.fine);
  Object.assign(result, cameras(course, sampleHeight));
  await writeFile(reportPath, JSON.stringify(report, null, 2) + "\n");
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
