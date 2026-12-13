// node tests/smoke/tge/naturalCoastCapture.mjs <run> clay,bare,rock,covered U E
import assert from "node:assert/strict";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { gpuMemory } from "../gpuMemory.ts";
import { openCase } from "./naturalCapture.mjs";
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
  const {scenes:{Coast:scene},fov}=JSON.parse(plan);
  assert.deepEqual(generation.packs,packs);
  assert.ok(["clay","bare","rock","covered"].includes(mode));
  const covered=mode==="covered";
  const level=generation.scenes[0].levels[mode];
  assert.ok(level);
  console.log("Opening",id,mode);
  await withCaptureBrowser(run,async(browser,baseURL)=>{
    const {page,canvas,info}=await openCase(browser,baseURL,level,scene,fov);
    try {
      info.cameraHash=digest(plan);
      info.shots=[];
      const cdp=await page.context().newCDPSession(page);
      const previous=new Map();
      for(const pose of scene.poses) {
        const key=JSON.stringify([pose.position,pose.target]);
        if(previous.has(key)) {
          info.shots.push({...previous.get(key),id:pose.id});
          continue;
        }
        await page.evaluate(p=>window.__forgeDev.moveCamera(...p.position,p.target),pose);
        await page.waitForTimeout(105);
        await settle(page,covered);
        await page.waitForTimeout(covered?470:120);
        const file=mode+"-"+pose.id+(id==="U"?".png":".jpg");
        const bytes=id==="U" ? await canvas.screenshot() : Buffer.from(
          (await cdp.send("Page.captureScreenshot",{format:"jpeg",quality:96,optimizeForSpeed:true})).data,"base64");
        await writeFile(join(out,file),bytes);
        const shot={file,id:pose.id,hash:digest(bytes)};
        previous.set(key,shot);
        info.shots.push(shot);
      }
      console.log(id,mode,info.shots.length,info.proof.adapter,info.readyMs);
      const {liveBytes,peakBytes,textureBytes,bufferBytes,unknownFormats}=await gpuMemory(page);
      info.memory={liveBytes,peakBytes,textureBytes,bufferBytes,unknownFormats};
      info.resourceErrors=Number(await canvas.getAttribute("data-forge-resource-errors"));
      await writeFile(join(out,mode+".json"),JSON.stringify(info,null,2));
      assert.equal(info.resourceErrors,0);
      assert.deepEqual(info.errors,[]);
    } finally {await page.close();}
  });
}
assert.deepEqual(await packHashes(),packs);
