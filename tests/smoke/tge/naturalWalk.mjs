// node tests/smoke/tge/naturalWalk.mjs <prepared-run> [Hills|Coast] [--bare]
// Real-time clips are recorded separately from frame timing. Requires ffmpeg on PATH.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readFile, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { drive, openCase } from "./naturalCapture.mjs";
import { packHashes } from "./naturalPrepare.mjs";
import { digest, moveAndSettle, withCaptureBrowser } from "./shared.mjs";

const bare=process.argv.includes("--bare");
export async function checkPath(page, frames, eye) {
  const checks=[];
  for (let i=0;i<frames.length;i+=160) {
    const batch=frames.slice(i,i+161);
    await moveAndSettle(page,batch[Math.floor(batch.length/2)],!bare);
    const result=await page.evaluate(async({batch,eye})=>{
      const physics=await window.__forgeDev.physics();
      return batch.map(({s,position:[x,y,z]},i)=>{
        const h=y-eye;
        const hit=physics.capsule([x,h+3,z],[0,-1,0],10,.3,.6);
        if (!hit) return {s,missing:true};
        const floor=h+3-hit.distance-.9;
        const [u,,v]=batch[i+1]?.position??[x,0,z];
        const distance=Math.hypot(u-x,v-z);
        const obstacle=distance && physics.capsule([x,floor+1.3,z],[(u-x)/distance,0,(v-z)/distance],distance,.3,.6);
        return {s,offset:floor-h,floor,blocked:obstacle?.component};
      });
    },{batch,eye});
    checks.push(...result.slice(0,160));
  }
  const missing=checks.filter(p=>p.missing), blocked=checks.filter(p=>p.blocked);
  const maxFloorDelta=Math.max(...checks.map(p=>Math.abs(p.offset??0)));
  const maxStep=Math.max(...checks.slice(1).map((p,i)=>Math.abs(p.floor-checks[i].floor)).filter(Number.isFinite));
  return {samples:checks.length,missing,blocked,maxFloorDelta,maxStep};
}

export async function record(page,canvas,route,path) {
  await moveAndSettle(page,route.frames[0],!bare);
  const chunks=[];
  const binding=await page.exposeFunction("saveVideoChunk",data=>{chunks.push(Buffer.from(data,"base64"));});
  await canvas.evaluate(canvas=>{
    const stream=canvas.captureStream(30);
    const recorder=new MediaRecorder(stream,{mimeType:"video/webm;codecs=vp8",videoBitsPerSecond:18000000});
    const chunks=[];
    recorder.ondataavailable=event=>{
      if (!event.data.size) return;
      const read=new FileReader();
      chunks.push(new Promise((resolve,reject)=>{
        read.onload=()=>window.saveVideoChunk(read.result.split(",")[1]).then(resolve,reject);
        read.onerror=reject;
        read.readAsDataURL(event.data);
      }));
    };
    window.finishWalk=()=>new Promise((resolve,reject)=>{
      recorder.onstop=()=>{
        for (const track of stream.getTracks()) track.stop();
        Promise.all(chunks).then(()=>resolve(chunks.length),reject);
      };
      recorder.stop();
    });
    recorder.start(1000);
  });
  await page.waitForTimeout(750);
  await drive(page,route.frames,Math.round(route.metres/4*1000));
  await page.waitForTimeout(750);
  const count=await page.evaluate(()=>window.finishWalk());
  // Release the recorder callback before the next route on the same page.
  await binding.dispose();
  assert.ok(count>0 && count===chunks.length);
  await writeFile(path+".webm",Buffer.concat(chunks));
}

if (import.meta.main) {
const run=resolve(process.argv[2]);
const plan=await readFile(join(run,"cameras.json"));
const cameras=JSON.parse(plan);
const generation=JSON.parse(await readFile(join(run,"generation.json")));
assert.deepEqual(await packHashes(),generation.packs);
const selected=generation.scenes.filter(s=>!process.argv[3] || process.argv[3]==="--bare" || s.name===process.argv[3]);
const suffix=bare?"-bare-walk":"-walk";
assert.ok(selected.length, "Expected Hills or Coast");
await withCaptureBrowser(run,async(browser,baseURL)=>{
  for (const {name,levels} of selected) {
    const scene=cameras.scenes[name];
    const {page,canvas,info}=await openCase(browser,baseURL,bare?levels.bare:levels.covered,scene,cameras.fov);
    const path=join(run,name+suffix);
    try {
      info.cameraHash=digest(plan);
      info.packs=generation.packs;
      info.physics=await checkPath(page,scene.frames,cameras.eye);
      console.log(name,info.physics.samples,"samples",info.physics.missing.length,"missing",info.physics.blocked.length,"blocked");
      await record(page,canvas,scene,path);
      info.resourceErrors=await canvas.getAttribute("data-forge-resource-errors");
      await writeFile(path+".json",JSON.stringify(info,null,2));
      assert.equal(info.resourceErrors,"0");
      assert.deepEqual(info.errors,[]);
    } finally {await page.close();}
  }
});
assert.deepEqual(await packHashes(),generation.packs,"Pack content changed during recording");
for (const {name} of selected) {
  const path=join(run,name+suffix);
  execFileSync("ffmpeg",["-v","error","-y","-i",path+".webm","-vf","fps=30","-c:v","libx264","-preset","veryfast",
    "-crf","17","-pix_fmt","yuv420p","-movflags","+faststart",path+".mp4"]);
  console.log(path+".mp4");
}
}
