// node tests/smoke/tge/naturalSlopeReport.mjs <slope-run> [earlier-clay-runs...]
import assert from "node:assert/strict";
import { readFile, writeFile } from "node:fs/promises";
import { join, relative, resolve } from "node:path";
import { execFileSync } from "node:child_process";
import { digest } from "./shared.mjs";

const [run,...earlier]=process.argv.slice(2).map(p=>resolve(p));
const json=async (dir,file)=>JSON.parse(await readFile(join(dir,file)));
const generation=await json(run,"generation.json");
const checks=await json(run,"checks.json");
assert.ok(generation.experiment && generation.baseline!==run);
assert.ok(!checks.after.main.uphill && !checks.after.side.uphill);
const rows=[], walks=[], variants=[];
let lighting;
for (const [i,dir] of [generation.baseline,run,...earlier].entries()) {
  const label=i===0?"Başlangıç":i===1?"Aday":"Deneme "+(i-1);
  const path=relative(run,dir).replaceAll("\\","/")||".";
  const camera=await readFile(join(dir,"cameras.json"));
  const data=await json(dir,"generation.json");
  const scene=data.scenes.find(s=>s.name==="Hills");
  assert.deepEqual(data.packs,generation.packs);
  assert.deepEqual(scene.world,generation.scenes[0].world);
  const poses=JSON.parse(camera).scenes.Hills.poses;
  variants.push({path,label,poses});
  const validate=info=>{
    assert.equal(info.cameraHash,digest(camera));
    assert.equal(info.proof.isWebGPUBackend,true);
    assert.equal(info.fov,44);
    assert.deepEqual(info.packs,generation.packs);
    assert.deepEqual(info.environment,{hour:16,season:"summer",weather:"clear",snowCoverage:0,wetness:0});
    assert.deepEqual(info.viewport,{width:1920,height:1080});
    assert.deepEqual(info.errors,[]);
    assert.equal(Number(info.resourceErrors),0);
  };
  for (const mode of i<2?["clay","bare","covered"]:["clay"]) {
    const info=await json(dir,"shots/Hills-"+mode+".json");
    const level=await json(dir,"starter/"+scene.levels[mode]+"/level.json");
    const lights=level.actors.flatMap(a=>Object.values(a.components)).filter(c=>/sky|directional|environment|postProcess|fog|cloud/i.test(c.type));
    assert.ok(lights.length);
    lighting??=lights;
    assert.deepEqual(lights,lighting);
    assert.equal(info.level,scene.levels[mode]);
    validate(info);
    assert.equal(info.shots.length,9);
    for (const {id} of poses) {
      const file="Hills-"+mode+"-"+id+".png";
      assert.equal(digest(await readFile(join(dir,"shots",file))),info.shots.find(s=>s.file===file).hash);
    }
    for (const key of ["flight","walk"]) {
      const m=info[key];
      if (!m) continue;
      rows.push({label,mode,key,values:[m.frameMs.mean,m.frameMs.p95,m.frameMs.p99,m.gpuMs.mean,
        m.renderSubmitMs.mean,m.drawCalls.median,m.jsHeapBytes.max/2**20,info.gpuPeakBytes/2**20]});
    }
  }
  if (i>1) continue;
  for (const kind of i===0?[""]:["-bare",""]) {
    const file="Hills"+kind+"-walk";
    const info=await json(dir,file+".json");
    validate(info);
    const {streams:[video]}=JSON.parse(execFileSync("ffprobe",["-v","error","-select_streams","v:0","-show_streams",
      "-of","json",join(dir,file+".mp4")]));
    assert.ok(video.width===1920 && video.height===1080 && +video.duration>=37.5);
    walks.push({label:label+(kind?" · Çıplak":" · Tam"),src:path+"/"+file+".mp4",duration:+video.duration,...info.physics});
  }
}
const terrain=(await json(run,"starter/content/levels/Hills/terrain/terrain.terrain.json")).data;
const route=(await json(run,"cameras.json")).scenes.Hills.frames.map(({position:[x,,z]})=>[x,z]);
const lines=terrain.geology.landforms.filter(f=>f.kind==="gully").map(f=>f.points.map(p=>p.at));
const summary={rows,walks,checks,variants,lines,route,fans:generation.experiment.fans,
  branches:generation.experiment.branches.map(b=>b.path),control:generation.controlMs,first:generation.scenes[0].generationMs,
  replay:generation.scenes[0].rebuildMs,modules:generation.scenes[0].modules,meshes:generation.scenes[0].counts.meshes};
const template=await readFile(new URL("./naturalSlopeReport.html",import.meta.url),"utf8");
await writeFile(join(run,"index.html"),template.replace("/*DATA*/",()=>JSON.stringify(summary)));
console.log({walks,rows:rows.map(r=>[r.label,r.mode,r.key,...r.values.map(n=>+n.toFixed(2))])});
