// node tests/smoke/tge/naturalCoverRun.mjs <approved-slope-run>
import assert from "node:assert/strict";
import { readFile, writeFile, copyFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { createId } from "../../../src/core/index.ts";
import { worldLevel } from "../../../src/engine/worldbuilder/build/worldLevel.ts";
import { decodeTerrainTile } from "../../../src/engine/terrain/terrainTileCodec.ts";
import { runRandomWorld } from "../../../tools/world/randomWorldRun.ts";
import { runWorldBrief } from "../../../tools/world/worldBriefRun.ts";
import { openWorldProject } from "../../../tools/world/worldProject.ts";
import { writeWorld } from "../../../tools/world/worldWrite.ts";
import { REPO_ROOT } from "../renderPaths.ts";
import { digest, prepareStarter } from "./shared.mjs";
import { fingerprint, packHashes, writeViews } from "./naturalPrepare.mjs";
import { createNaturalHills } from "../../../src/engine/worldbuilder/naturalCover.ts";

const baseline=resolve(process.argv[2]);
const reference=JSON.parse(await readFile(join(baseline,"generation.json")));
const source=reference.scenes[0];
assert.equal(source.original.tiles,"7bf67bf2175ba06c6a0eec6ec26b21a79dd06badfbc515f81e116424f9af88e8");
const plan=await readFile(join(baseline,"cameras.json"));
assert.equal(digest(plan),JSON.parse(await readFile(join(baseline,"shots/Hills-covered.json"))).cameraHash);
const packs=await packHashes();
assert.deepEqual(packs,reference.packs);
const {run,projectRoot}=await prepareStarter("cover-");
console.log(run);
const opts={engineRoot:REPO_ROOT,projectRoot};
const {world,brief,levels:{covered}}=source;
await runRandomWorld({...opts,world,out:covered});
const scenes=[];
async function generate(linked,name) {
  const details={};
  const start=performance.now();
  const {build,level}=await runWorldBrief({...opts,brief,force:true,terrainExperiment:createNaturalHills(linked,details)});
  const generationMs=performance.now()-start;
  const original=fingerprint(build);
  assert.equal(level.counts.placeholders,0);
  assert.deepEqual(build.deferred,[]);
  assert.equal(build.def.spacing,2);
  for (const [key,tile] of build.tiles) {
    const old=decodeTerrainTile(await readFile(join(baseline,"starter",covered,"terrain/terrain.tiles",key+".tile.bin")));
    assert.deepEqual(tile.heights,old.heights);
  }
  const scene={name,world,brief,levels:{covered:linked?covered:"content/levels/Mix"},generationMs,original,
    counts:level.counts,modules:build.def.geology.formations.length,rules:build.foliage.length,details,warnings:build.warnings};
  console.log(name,{generationMs,modules:scene.modules,meshes:level.counts.meshes,details});
  return {scene,build};
}
const control=await generate(false,"Mix");
assert.deepEqual({...control.scene.original,foliage:source.original.foliage},source.original);
const project=await openWorldProject(REPO_ROOT,projectRoot);
async function variant(folder,build,groups,foliage) {
  const level=worldLevel({...build,groups,foliage},{levelId:createId("level"),terrainId:"terrain"});
  await writeWorld(project,{folder,level,tileBytes:build.tileBytes,globalBytes:build.globalBytes,geologyAnalysisBytes:build.geologyAnalysisBytes});
}
await variant(control.scene.levels.covered,control.build,control.build.groups,control.build.foliage);
control.scene.levels.rock="content/levels/Mix-rock";
await variant(control.scene.levels.rock,control.build,control.build.groups.map(g=>({...g,
  placements:g.placements.filter(p=>/^geology\.(cliff|outcrop|ledge|shelf)$/.test(p.role))})).filter(g=>g.placements.length),[]);
const first=await generate(true,"Hills");
const {scene,build}=await generate(true,"Hills");
assert.deepEqual(first.scene.original,scene.original);
assert.deepEqual(control.build.foliage,build.foliage);
assert.deepEqual(control.build.def.layers,build.def.layers);
assert.equal(control.scene.modules,scene.modules);
scene.rebuildMs=scene.generationMs;
scene.generationMs=first.scene.generationMs;
scene.repeated=first.scene.original;
await writeViews(projectRoot,scene,build);
scenes.push(scene,control.scene);
await copyFile(new URL("../../../src/engine/worldbuilder/naturalCover.ts",import.meta.url),join(run,"algorithm.ts"));
const cameras=JSON.parse(plan);
cameras.scenes.Mix=cameras.scenes.Hills;
await writeFile(join(run,"cameras.json"),JSON.stringify(cameras,null,2));
await writeFile(join(run,"generation.json"),JSON.stringify({baseline,packs,sourceHash:digest(plan),experiment:reference.experiment,scenes},null,2));
