// node tests/smoke/tge/naturalCoverReport.mjs <linked> <budget> [earlier...]
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readFile, writeFile } from "node:fs/promises";
import { join, relative, resolve } from "node:path";
import { digest } from "./shared.mjs";

const [run,budget,...early]=process.argv.slice(2).map(p=>resolve(p));
const json=async (dir,file)=>JSON.parse(await readFile(join(dir,file)));
const generation=await json(run,"generation.json");
const {baseline,packs,scenes:[linked,mix]}=generation;
const match=await json(budget,"generation.json");
assert.equal(match.parent,run);
assert.deepEqual(linked.original,linked.repeated);
assert.equal(linked.original.foliage,mix.original.foliage);
assert.deepEqual(linked.warnings,mix.warnings);
const checks=await json(run,"checks.json"), contact=await json(run,"contact.json");
assert.equal(checks.change.max,0);
assert.deepEqual(checks.before.slopeDegrees,checks.after.slopeDegrees);
assert.ok(!checks.after.main.uphill && !checks.after.side.uphill);
assert.ok(!contact.after.above.length && !contact.after.buried.length);
const plants={...await json(run,"plants.json"),matched:match.matched};
const plan=await readFile(join(baseline,"cameras.json"));
assert.equal(digest(plan),generation.sourceHash);
const hills=JSON.parse(plan).scenes.Hills;
const rows=[],clips=[],variants=[];
let lights;
for(const [i,dir] of [baseline,run,budget,...early].entries()){
  const path=relative(run,dir).replaceAll("\\","/")||".";
  const meta=await json(dir,"generation.json");
  const camera=await readFile(join(dir,"cameras.json"));
  const poses=JSON.parse(camera).scenes;
  assert.deepEqual(poses.Hills,hills);
  assert.deepEqual(meta.packs,packs);
  const label=["Aşama 2","Yamaca bağlı","Dengelenmiş"][i]??"Deneme "+(i-2);
  variants.push({path,label});
  const validate=info=>{
    assert.equal(info.cameraHash,digest(camera));
    assert.equal(info.proof.isWebGPUBackend,true);
    assert.equal(info.fov,44);
    assert.deepEqual(info.packs,packs);
    assert.deepEqual(info.environment,{hour:16,season:"summer",weather:"clear",snowCoverage:0,wetness:0});
    assert.deepEqual(info.viewport,{width:1920,height:1080});
    assert.deepEqual(info.errors,[]);
    assert.equal(Number(info.resourceErrors),0);
  };
  const modes=i===0?["bare","covered"]:i===2?["covered"]:["bare","rock","covered"];
  for(const name of i===1?["Hills","Mix"]:["Hills"]) {
    const scene=meta.scenes.find(s=>s.name===name);
    assert.deepEqual(scene.world,linked.world);
    assert.deepEqual(poses[name],hills);
    for(const mode of name==="Mix"?["rock","covered"]:modes) {
      const prefix=name+"-"+mode;
      const info=await json(dir,"shots/"+prefix+".json");
      validate(info);
      assert.equal(info.level,scene.levels[mode]);
      const level=await json(dir,"starter/"+info.level+"/level.json");
      const environment=level.actors.flatMap(a=>Object.values(a.components))
        .filter(c=>/sky|directional|environment|postProcess|fog|cloud/i.test(c.type));
      lights??=environment;
      assert.ok(lights.length);
      assert.deepEqual(environment,lights);
      if(i===2) assert.equal(digest(JSON.stringify(level.actors.flatMap(a=>a.components.foliage?.rules??[]))),match.ruleHash);
      assert.equal(info.shots.length,9);
      for(const {id} of hills.poses) {
        const file=prefix+"-"+id+".png";
        assert.equal(digest(await readFile(join(dir,"shots",file))),info.shots.find(s=>s.file===file).hash);
      }
      if(i>2) continue;
      for(const key of ["flight","walk"]) {
        const m=info[key];
        if(!m) continue;
        rows.push({label:name==="Mix"?"Karışım":label,mode,key,values:[m.frameMs.mean,m.frameMs.p95,m.frameMs.p99,
          m.gpuMs.mean,m.renderSubmitMs.mean,m.drawCalls.median,m.jsHeapBytes.max/2**20,info.gpuPeakBytes/2**20]});
      }
    }
  }
  if(i>1) continue;
  const walk=await json(dir,"Hills-walk.json");
  validate(walk);
  assert.equal(walk.physics.samples,301);
  const video=JSON.parse(execFileSync("ffprobe",["-v","error","-select_streams","v:0","-show_streams",
    "-of","json",join(dir,"Hills-walk.mp4")])).streams[0];
  assert.ok(video.width===1920 && video.height===1080 && +video.duration>=37.5);
  clips.push({label,path:path+"/Hills-walk.mp4",...walk.physics});
}
const data={variants,plants,clips,rows,checks,contact:contact.after,times:[mix.generationMs,linked.generationMs,linked.rebuildMs],
  poses:hills.poses,details:linked.details};
const html=await readFile(new URL("./naturalCoverReport.html",import.meta.url),"utf8");
await writeFile(join(run,"index.html"),html.replace("/*DATA*/",()=>JSON.stringify(data)));
console.log(clips,rows.map(r=>[r.label,r.mode,r.key,...r.values.map(n=>+n.toFixed(2))]));
