// node tests/smoke/tge/naturalCoastMotion.mjs <run> E U
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readFile, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { checkPath, record } from "./naturalWalk.mjs";
import { measure, openCase } from "./naturalCapture.mjs";
import { packHashes } from "./naturalPrepare.mjs";
import { digest, moveAndSettle, withCaptureBrowser } from "./shared.mjs";
import { loadCoast,sampler } from "./naturalCoastSections.mjs";
import { terrainHeightAt } from "../../../src/engine/terrain/terrainHeightQuery.ts";
import { gpuMemory } from "../gpuMemory.ts";

// Cubic Bézier with a steady turn from an offshore approach to a coastwise pass.
function approach() {
  const at=(a,b,c,d,t)=>a*(1-t)**3+3*b*t*(1-t)**2+3*c*t*t*(1-t)+d*t**3;
  const frames=Array.from({length:301},(_,i)=>{
    const t=i/300;
    return {s:i/3,position:[at(-503,-358,-391,-312,t),at(90,45,23,16,t),at(-440,-395,-207,82,t)],
      target:[at(-295,-276,-282,-219,t),at(1,4,1,6,t),at(-336,-260,-118,148,t)]};
  });
  return {frames,metres:100};
}
const [root,...ids]=process.argv.slice(2);
const packs=await packHashes();
for(const id of ids) {
  assert.ok(["U","E"].includes(id));
  const run=resolve(root,id);
  const plan=await readFile(join(run,"cameras.json"));
  const {scenes:{Coast:scene},eye,fov}=JSON.parse(plan);
  const generation=JSON.parse(await readFile(join(run,"generation.json")));
  assert.deepEqual(generation.packs,packs);
  const save=(name,data)=>writeFile(join(run,name+".json"),JSON.stringify(data,null,2));
  const clips=[];
  await withCaptureBrowser(run,async(browser,baseURL)=>{
    const level=generation.scenes[0].levels.covered;
    const {page,canvas,info}=await openCase(browser,baseURL,level,scene,fov);
    try {
      info.cameraHash=digest(plan);
      const b=loadCoast(run),shore=sampler(b), extra=[];
      // Additional matched looks along the backshore, at equal relative height.
      for(const [id,z,d,dx,dz,dy] of [
        ["hollow",-340,36,-16,-23,-2],["crest",-220,46,-20,38,-5],
        ["wind",80,40,-14,32,-3],["foreshore",200,21,14,34,-1.7],
        ["swell",-160,32,-21,23,-3],["line",360,28,-7,-32,-3.2],
      ]) {
        const [x]=shore.shore(z,d);
        const y=terrainHeightAt(b.def,{tile:(i,j)=>b.tiles.get(i+"_"+j)},x,z)+eye;
        const pose={id,position:[x,y,z],target:[x+dx,y+dy,z+dz]};
        await moveAndSettle(page,pose,true);
        const file="covered-"+id+".png";
        const bytes=await canvas.screenshot({path:join(run,"shots",file)});
        extra.push({...pose,file,hash:digest(bytes)});
      }
      await save("extra",extra);
      const p=scene.flight,plus=([x,y,z])=>[x+60,y,z];
      info.flight=await measure(page,[{...p,s:0},{s:60,position:plus(p.position),target:plus(p.target)}],15000,true);
      console.log(id,"flight",info.flight.frameMs);
      info.walk=await measure(page,scene.frames,Math.round(scene.metres/4*1000),true);
      const {liveBytes,peakBytes,textureBytes,bufferBytes,unknownFormats}=await gpuMemory(page);
      info.memory={liveBytes,peakBytes,textureBytes,bufferBytes,unknownFormats};
      await save("timing",info);
      console.log(id,"walk",info.walk.frameMs);
      info.physics=await checkPath(page,scene.frames,eye);
      await save("motion",info);
      console.log(id,"capsule",info.physics.samples,info.physics.blocked.length,info.physics.missing.length);
      const flight=approach();
      await save("flight",flight);
      // Record the walk in a fresh page with naturalWalk.mjs.
      const path=join(run,"Coast-flight");
      await record(page,canvas,flight,path);
      clips.push(path);
      info.resourceErrors=Number(await canvas.getAttribute("data-forge-resource-errors"));
      await save("motion",info);
      assert.equal(info.resourceErrors,0);
      assert.deepEqual(info.errors,[]);
    } finally {await page.close();}
  });
  for(const path of clips) {
    execFileSync("ffmpeg",["-v","error","-y","-i",path+".webm","-vf","fps=30","-c:v","libx264","-preset","veryfast",
      "-crf","17","-pix_fmt","yuv420p","-movflags","+faststart",path+".mp4"]);
    console.log(path+".mp4");
  }
}
