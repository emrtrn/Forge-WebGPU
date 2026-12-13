// node tests/smoke/tge/naturalCoastRun.mjs <baseline> <new-run> U C D E I J ...
import assert from "node:assert/strict";
import { readFile, writeFile, mkdir, copyFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { runRandomWorld } from "../../../tools/world/randomWorldRun.ts";
import { runWorldBrief } from "../../../tools/world/worldBriefRun.ts";
import { worldGeologySelection } from "../../../src/engine/worldbuilder/geologyProfile.ts";
import { REPO_ROOT } from "../renderPaths.ts";
import { digest, prepareStarter } from "./shared.mjs";
import { fingerprint, packHashes, writeViews } from "./naturalPrepare.mjs";
import { sections, loadCoast, sampler, seams } from "./naturalCoastSections.mjs";
import { coastCameras } from "./naturalCoastCameras.mjs";

const [base,output,...ids]=process.argv.slice(2);
const baseline=resolve(base),root=resolve(output);
assert.equal(resolve(root,".."),resolve(REPO_ROOT,".forge-cache/tge"));
assert.match(root.split(/[\\/]/).at(-1),/^littoral-\w+$/);
const reference=JSON.parse(await readFile(join(baseline,"generation.json")));
const source=reference.scenes.find(s=>s.name==="Coast");
const plan=await readFile(join(baseline,"cameras.json"));
assert.equal(digest(plan),"895fba2635fe4ad6f6b85f096e64f6935ca3bff3c5f1d8e11caf4d5fb2d31c3b");
const packs=await packHashes();
assert.deepEqual(packs,reference.packs);
const old=sampler(loadCoast(baseline));
for(const id of ids) {
  assert.match(id,/^(U|I|J|K|L|[C-E]\d?|Terraced|Control2?|Island|Other)$/);
  const run=join(root,id);
  await mkdir(run);
  const save=(file,data)=>writeFile(join(run,file),JSON.stringify(data,null,2),{flag:"wx"});
  const {projectRoot}=await prepareStarter(root.split(/[\\/]/).at(-1)+"/"+id+"/scratch-");
  const {rename}=await import("node:fs/promises");
  await rename(projectRoot,join(run,"starter"));
  const opts={engineRoot:REPO_ROOT,projectRoot:join(run,"starter")};
  const {name,brief,levels:{covered}}=source;
  const world=structuredClone(source.world);
  if(id.startsWith("Control")) Object.assign(world,{seed:91,mountainHeight:"high",settlements:[{type:"village"}],roads:"exits",lakes:1,rivers:1});
  if(id==="Other") world.seed=91;
  const bay=["I","J","K","L"].includes(id);
  if(id==="Island" || bay) { world.landform="island"; delete world.seaSide; }
  if(bay) world.islandForm="shelteredBay";
  if(id==="Terraced") world.geology=worldGeologySelection("terraced","sandstone");
  const main=/^[UCDE]\d?$/.test(id);
  const start=performance.now();
  const initial=await runRandomWorld({...opts,world,out:covered});
  const initialMs=performance.now()-start;
  const control=fingerprint(initial.build);
  if(main) assert.deepEqual(control,source.original);
  const profile=JSON.parse(await readFile(join(REPO_ROOT,world.geology.profile.slice(7)))).data;
  const variant=main?id:process.env.COAST_VARIANT??"C";
  const experiment={id,variant};
  async function generate() {
    const terrainExperiment=id==="U" || id==="I"?undefined:bay?(await import("./naturalIslandCape.mjs")).cape(profile,experiment):(await import("./naturalCoast.mjs")).naturalCoast(variant,profile,experiment);
    const t=performance.now();
    const result=await runWorldBrief({...opts,brief,force:true,terrainExperiment});
    return {...result,ms:performance.now()-t};
  }
  const {build,level,ms}=await generate();
  const original=fingerprint(build);
  const repeat=await generate(),repeated=fingerprint(repeat.build);
  assert.deepEqual(original,repeated);
  if(["U","Island","I"].includes(id)) assert.deepEqual(original,control);
  assert.deepEqual(build.def.layers,initial.build.def.layers);
  assert.equal(build.def.spacing,2);
  assert.equal(level.counts.placeholders,initial.level.counts.placeholders);
  if(!id.startsWith("Control")) assert.equal(level.counts.placeholders,0);
  experiment.initialCounts=initial.level.counts;
  const scene={name,world,brief,levels:{covered},original,repeated,generationMs:ms,rebuildMs:repeat.ms,
    modules:build.def.geology.formations.length,counts:level.counts,rules:build.foliage.length,
    warnings:build.warnings,deferred:build.deferred,review:build.review};
  console.log(id,ms,scene.modules,level.counts);
  const check=seams(build);
  if(main || bay) await writeViews(opts.projectRoot,scene,build);
  if(bay) await save("cameras.json",(await import("./naturalIslandCape.mjs")).islandCameras());
  if(!bay && id!=="Island") {
    const before=main?old:sampler(initial.build);
    const report=sections(build,before);
    await save("sections.json",report);
    console.log(id,report.shift,report.crossing,report.anomalies.length,report.summary.cliff?.h30,report.summary.cove?.width);
    if(main) await save("cameras.json",coastCameras(JSON.parse(plan),before,build));
  }
  if(!main && !bay) {
    const b=initial.build;
    const water=g=>g.ground.courses.map(c=>[c.points,c.bed,c.surface]);
    experiment.waterSame=JSON.stringify(water(b))===JSON.stringify(water(build));
    experiment.lakesSame=JSON.stringify(b.ground.lakes)===JSON.stringify(build.ground.lakes);
    experiment.roadsSame=JSON.stringify(build.def.splines)===JSON.stringify(b.def.splines);
    experiment.padsSame=JSON.stringify(build.recipe.generated.pads)===JSON.stringify(b.recipe.generated.pads);
    if(id!=="Island") await save("prior.json",sections(b));
  }
  if(id!=="U") await copyFile(new URL(bay?"./naturalIslandCape.mjs":"./naturalCoast.mjs",import.meta.url),join(run,"algorithm.mjs"));
  await save("generation.json",{packs,baseline,control,initialMs,sourceHash:digest(plan),experiment,check,scenes:[scene]});
}
