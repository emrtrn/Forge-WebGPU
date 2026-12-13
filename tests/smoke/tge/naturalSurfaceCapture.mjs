// node tests/smoke/tge/naturalSurfaceCapture.mjs <surface-dir> bare,rock,covered U A B1 B2 C
import assert from "node:assert/strict";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { gpuMemory } from "../gpuMemory.ts";
import { measure, openCase } from "./naturalCapture.mjs";
import { packHashes } from "./naturalPrepare.mjs";
import { digest, settle, withCaptureBrowser } from "./shared.mjs";

const [root,modes,...ids]=process.argv.slice(2);
const packs=await packHashes();
for(const mode of modes.split(",")) for(const id of ids) {
  assert.match(id,/^[A-Z][0-9]?$/);
  const run=resolve(root,id), out=join(run,"shots");
  await mkdir(out,{recursive:true});
  const generation=JSON.parse(await readFile(join(run,"generation.json")));
  const plan=await readFile(join(run,"cameras.json"));
  const {scenes:{Hills:scene},fov}=JSON.parse(plan);
  assert.deepEqual(generation.packs,packs);
  const meter=mode==="meter", hold=mode==="hold", covered=mode==="covered" || hold;
  const level=generation.scenes[0].levels[meter?"bare":hold?"covered":mode];
  assert.ok(level);
  if(meter) scene.poses=scene.poses.filter(p=>["meadow","earth","basalt"].includes(p.id));
  if(hold) scene.poses=scene.poses.filter(p=>p.id==="half");
  console.log("Opening",id,mode);
  await withCaptureBrowser(run,async(browser,baseURL)=>{
    const {page,canvas,info}=await openCase(browser,baseURL,level,scene,fov);
    try {
      info.cameraHash=digest(plan);
      info.shots=[];
      for(const pose of scene.poses) {
        await page.evaluate(p=>window.__forgeDev.moveCamera(...p.position,p.target),pose);
        await page.waitForTimeout(300);
        await settle(page,covered);
        await page.waitForTimeout(hold?6000:covered?650:280);
        const file=mode+"-"+pose.id+".png";
        const png=await canvas.screenshot({path:join(out,file),timeout:45000});
        assert.deepEqual([png.readUInt32BE(16),png.readUInt32BE(20)],[1920,1080]);
        info.shots.push({file,hash:digest(png)});
      }
      console.log(id,mode,info.shots.length,info.proof.adapter,info.readyMs);
      const memory=async()=>{
        const {liveBytes,peakBytes,textureBytes,bufferBytes,unknownFormats}=await gpuMemory(page);
        return {liveBytes,peakBytes,textureBytes,bufferBytes,unknownFormats};
      };
      info.afterShots=await memory();
      if(mode==="bare") {
        const p=scene.flight, plus=([x,y,z])=>[x+60,y,z];
        info.flight=await measure(page,[{...p,s:0},{s:60,position:plus(p.position),target:plus(p.target)}],15000,false);
      }
      if(mode==="covered") info.walk=await measure(page,scene.frames,Math.round(scene.metres/4*1000),true);
      info.memory=await memory();
      info.resourceErrors=Number(await canvas.getAttribute("data-forge-resource-errors"));
      await writeFile(join(out,mode+".json"),JSON.stringify(info,null,2));
      assert.equal(info.resourceErrors,0);
      assert.deepEqual(info.errors,[]);
      console.log(id,mode,(info.flight??info.walk)?.frameMs);
    } finally {await page.close();}
  });
}
assert.deepEqual(await packHashes(),packs);
