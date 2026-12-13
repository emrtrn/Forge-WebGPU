// node tests/smoke/tge/naturalSlopeRun.mjs <baseline-run>
// Rebuild in a new starter. Never run a writer or dev server on the reference.
import assert from "node:assert/strict";
import { readFile, writeFile, copyFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { runRandomWorld } from "../../../tools/world/randomWorldRun.ts";
import { runWorldBrief } from "../../../tools/world/worldBriefRun.ts";
import { terrainHeightAt } from "../../../src/engine/terrain/terrainHeightQuery.ts";
import { REPO_ROOT } from "../renderPaths.ts";
import { digest, prepareStarter } from "./shared.mjs";
import { fingerprint, packHashes, writeViews } from "./naturalPrepare.mjs";
import { shapeHills } from "../../../src/engine/worldbuilder/naturalSlope.ts";

const baseline = resolve(process.argv[2]);
const reference = JSON.parse(await readFile(join(baseline,"generation.json")));
const source = reference.scenes.find(s=>s.name==="Hills");
const plan = await readFile(join(baseline,"cameras.json"));
assert.equal(digest(plan),"895fba2635fe4ad6f6b85f096e64f6935ca3bff3c5f1d8e11caf4d5fb2d31c3b");
const packs = await packHashes();
assert.deepEqual(packs,reference.packs);
const {run,projectRoot} = await prepareStarter("slope-");
console.log(run);
const save = (file,data)=>writeFile(join(run,file),JSON.stringify(data,null,2),{flag:"wx"});
const opts = {engineRoot:REPO_ROOT,projectRoot};
const {name,world,brief,levels:{covered}} = source;
const initial = await runRandomWorld({...opts,world,out:covered});
assert.deepEqual(fingerprint(initial.build),source.original);
const experiment = {};
const shapeExperiment = (brief,ground,geology)=>shapeHills(brief,ground,geology,experiment);
const times = [];
async function generate(shapeExperiment) {
  const start=performance.now();
  const result=await runWorldBrief({...opts,brief,force:true,terrainExperiment:shapeExperiment && {shape:shapeExperiment}});
  times.push(performance.now()-start);
  return result;
}
const {build,level}=await generate(shapeExperiment);
const original=fingerprint(build);
const control=await generate();
assert.deepEqual(fingerprint(control.build),source.original);
const repeated=fingerprint((await generate(shapeExperiment)).build);
assert.deepEqual(original,repeated);
assert.deepEqual(build.def.layers,control.build.def.layers);
assert.equal(build.def.spacing,2);
assert.equal(level.counts.placeholders,0);
assert.ok(!build.deferred.some(s=>/placeholder|foliage:/.test(s)));
const scene={name,world,brief,levels:{covered},original,repeated,generationMs:times[0],rebuildMs:times[2],
  modules:build.def.geology.formations.length,counts:level.counts,rules:build.foliage.length,
  warnings:build.warnings,deferred:build.deferred,review:build.review};
console.log({times,branches:experiment.branches.length,shoulders:experiment.shoulders,fans:experiment.fans.length,
  modules:scene.modules,counts:scene.counts});
await writeViews(projectRoot,scene,build);
const cameras=JSON.parse(plan);
const hills=cameras.scenes.Hills;
cameras.scenes={Hills:hills};
const tiles={tile:(x,z)=>build.tiles.get(x+"_"+z)};
for (const pose of [...hills.frames,...hills.poses.filter(p=>["stone","start","half","end"].includes(p.id))]) {
  const [x,y,z]=pose.position;
  const h=terrainHeightAt(build.def,tiles,x,z);
  assert.ok(Number.isFinite(h));
  const dy=h+cameras.eye-y;
  pose.position[1]+=dy;
  pose.target[1]+=dy;
}
await save("cameras.json",cameras);
await copyFile(new URL("../../../src/engine/worldbuilder/naturalSlope.ts",import.meta.url),join(run,"algorithm.ts"));
await save("generation.json",{packs,baseline,sourceHash:digest(plan),controlMs:times[1],experiment,scenes:[scene]});
