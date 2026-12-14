// node tests/smoke/psl/relief.mjs <natural-run> <town-run> [reference-run]
// Validate the baked mountain terrain, then pair identical elevated cameras
// in the two new run folders. The original reference stays read-only.
import assert from "node:assert/strict";
import { readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { SplineCorridorIndex, splineToPolyline } from "../../../src/engine/terrain/landscape.ts";
import { padBakeFalloff, padWeight } from "../../../src/engine/terrain/terrainPads.ts";
import { PAD_FALLOFF } from "../../../src/engine/worldbuilder/buildings.ts";
import { REPO_ROOT } from "../renderPaths.ts";
import { loadTerrain } from "../pri/prepare.mjs";

const [natural, town, old = "psl1"] = process.argv.slice(2);
const runs = [natural, town, old];
for (const run of runs) assert.match(run, /^[a-z0-9_-]+$/i);
assert.equal(new Set(runs).size, 3);
const root = join(REPO_ROOT, ".forge-cache", "psl");
const json = async (...path) => JSON.parse(await readFile(join(root, ...path), "utf8"));
const save = (run, file, data) => writeFile(join(root, run, file), JSON.stringify(data, null, 2));
const id = "PslMountainTowns", level = "content/levels/" + id;
const [a, b, c] = await Promise.all(runs.map(run => json(run, "generation.json")));
assert.deepEqual(a.packs, b.packs);
assert.deepEqual(b.packs, c.packs);
assert.deepEqual(b.scenes[id].world, c.scenes[id].world);
assert.deepEqual(a.scenes[id].world, { ...b.scenes[id].world, settlements: [] });
const [bare, built] = await Promise.all([natural, town].map(run => loadTerrain(join(root, run, "starter"), level)));
const [before, after] = await Promise.all([natural, town].map(async run =>
  (await json(run, "starter", level, id + ".worldbrief.json")).data));
assert.deepEqual(before, { ...after, settlements: [], roads: { nodes: [], edges: [] } });
assert.deepEqual(before.water, []);
assert.deepEqual(before.landmarks, []);
assert.deepEqual(before.frame, { east: 0, north: 0, elevation: 0 });
const { spacing, splines } = built.def;
const corridor = new SplineCorridorIndex(splines.flatMap(s => splineToPolyline(s)), 16);
const recipe = (await json(town, "starter", level, id + ".worldrecipe.json")).data;
const pads = recipe.generated.pads.map(p => ({ ...p,
  falloff: padBakeFalloff({ ...p, falloff: p.falloff ?? PAD_FALLOFF }, spacing),
}));
const { west, east, south, north } = before.area;
const report = { vertices: 0, changed: 0, outside: 0, maxCutM: 0, maxFillM: 0 };
for (let x = west; x <= east; x += spacing) for (let z = -north; z <= -south; z += spacing) {
  const from = bare.sampleHeight(x, z), to = built.sampleHeight(x, z);
  assert.ok(Number.isFinite(from) && Number.isFinite(to));
  report.vertices++;
  if (from === to) continue;
  report.changed++;
  report.maxCutM = Math.max(report.maxCutM, from - to);
  report.maxFillM = Math.max(report.maxFillM, to - from);
  if (!corridor.sample(x, z) && !pads.some(p => padWeight(p, x, z) > 0)) report.outside++;
}
console.log(report);
await save(town, "relief.json", report);
assert.ok(report.changed > 0);
assert.equal(report.outside, 0, "changed vertices beyond road and pad falloffs");

const [emptyCamera, newCamera, reference] = await Promise.all(runs.map(run => json(run, "cameras.json")));
const elevated = scene => scene.poses.filter(p => /^settlement-\d+-(overview|near)$/.test(p.id));
const oldPoses = elevated(reference.scenes[id]), current = elevated(newCamera.scenes[id]);
assert.equal(current.length, 4);
assert.equal(oldPoses.length, 4);
for (const [run, cameras, extra, prefix] of [[natural, emptyCamera, current, "current"], [town, newCamera, oldPoses, "previous"]]) {
  assert.equal(cameras.fov, reference.fov);
  const scene = cameras.scenes[id];
  scene.poses = [...scene.poses.filter(p => !p.id.startsWith(prefix + "-")), ...extra.map(p => ({ ...p, id: prefix + "-" + p.id }))];
  await save(run, "cameras.json", cameras);
}
