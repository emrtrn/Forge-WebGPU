// node tests/smoke/tge/naturalCapture.mjs <prepared-run> [--only=Hills-covered,...]
import assert from "node:assert/strict";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { frameWindow, installLoadTiming, loadTiming } from "../measurementPage.ts";
import { gpuMemory, installGpuMemory } from "../gpuMemory.ts";
import { SMOKE_VIEWPORT } from "../renderPaths.ts";
import { openSmokeLevel } from "../smokePage.ts";
import { digest, moveAndSettle, requireWebGpu, setCaptureEnvironment, settle, stats, watchPageErrors, withCaptureBrowser } from "./shared.mjs";
import { packHashes } from "./naturalPrepare.mjs";

export async function drive(page, frames, duration) {
  return page.evaluate(async ({frames,duration}) => {
    const start = performance.now();
    let i=0, t=0;
    do {
      const now = await new Promise(requestAnimationFrame);
      t=Math.max(0,Math.min(1,(now-start)/duration));
      const s=frames.at(-1).s*t;
      while (i+2<frames.length && frames[i+1].s<s) i++;
      const a=frames[i], b=frames[i+1], f=(s-a.s)/(b.s-a.s);
      const mix=key=>a[key].map((v,k)=>v+(b[key][k]-v)*f);
      window.__forgeDev.moveCamera(...mix("position"),mix("target"));
    } while(t<1);
  }, {frames,duration});
}

export async function measure(page, frames, duration, covered) {
  await moveAndSettle(page, frames[0], covered);
  await page.waitForTimeout(10000);
  await settle(page, covered);
  const [,sample]=await Promise.all([drive(page,frames,duration),frameWindow(page,duration)]);
  assert.ok(sample.visible && sample.intervals.length>1 && sample.witnesses.length>1);
  assert.ok(sample.witnesses.every(w=>w.quality==="high" && w.adaptive===false));
  assert.ok(sample.witnesses.some(w=>w.gpuMs>0));
  const frameMs=stats(sample.intervals);
  const counters=["gpuMs","drawCalls","renderSubmitMs","jsHeapBytes"];
  return {durationMs:sample.durationMs, frameMs, ...Object.fromEntries(counters.map(key=>
    [key,stats(sample.witnesses.map(w=>w[key]).filter(Number.isFinite))]))};
}

export async function openCase(browser, baseURL, level, scene, fov) {
  const page=await browser.newPage({baseURL,viewport:SMOKE_VIEWPORT,deviceScaleFactor:1});
  const errors=watchPageErrors(page);
  page.on("console",msg=>{
    if (msg.type()==="warning" && /paints with its colour|missing asset|failed to load/i.test(msg.text())) errors.push(msg.text());
  });
  await installLoadTiming(page);
  await installGpuMemory(page);
  await openSmokeLevel(page,level,scene.poses[0]);
  const canvas=page.locator("canvas[data-forge-ready='1']");
  const proof=await requireWebGpu(canvas);
  assert.ok(proof.timestampQuery);
  assert.equal(await page.evaluate(()=>devicePixelRatio),1);
  await page.evaluate(v=>window.__forgeDev.cameraFov(v),fov);
  const environment=await setCaptureEnvironment(page);
  const info={level,proof,environment,readyMs:(await loadTiming(page)).readyMs,browser:browser.version(),viewport:SMOKE_VIEWPORT,fov,errors};
  return {page,canvas,info};
}

async function capture() {
  const run=resolve(process.argv[2]);
  const only=process.argv.find(s=>s.startsWith("--only="))?.slice(7).split(",");
  const plan=await readFile(join(run,"cameras.json"));
  const cameras=JSON.parse(plan);
  const generation=JSON.parse(await readFile(join(run,"generation.json")));
  const out=join(run,"shots");
  await mkdir(out,{recursive:true});
  const packs=await packHashes();
  assert.deepEqual(packs,generation.packs,"Pack content changed before capture");
  await withCaptureBrowser(run,async(browser,baseURL)=>{
    const modes=generation.experiment ? ["clay","bare","covered","rock"] : ["covered","rock","bare","clay"];
    for (const mode of modes) for (const {name,levels} of generation.scenes) {
      const id=name+"-"+mode;
      if (!levels[mode] || (only && !only.includes(id))) continue;
      console.log("Opening",id);
      const scene=cameras.scenes[name];
      const {page,canvas,info}=await openCase(browser,baseURL,levels[mode],scene,cameras.fov);
      try {
        info.cameraHash=digest(plan);
        info.packs=packs;
        info.shots=[];
        const covered=mode==="covered";
        for(const pose of scene.poses) {
          await moveAndSettle(page,pose,covered);
          const file=id+"-"+pose.id+".png";
          const png=await canvas.screenshot({path:join(out,file),timeout:45000});
          assert.equal(png.readUInt32BE(16),SMOKE_VIEWPORT.width);
          assert.equal(png.readUInt32BE(20),SMOKE_VIEWPORT.height);
          info.shots.push({file,hash:digest(png)});
        }
        console.log(id,info.shots.length,"frames");
        if (covered || mode==="bare") {
          const p=scene.flight, plus=([x,y,z])=>[x+60,y,z];
          info.flight=await measure(page,[{...p,s:0},{s:60,position:plus(p.position),target:plus(p.target)}],15000,covered);
          console.log(id,"flight p95",info.flight.frameMs.p95);
          if (covered) {
            info.walk=await measure(page,scene.frames,Math.round(scene.metres/4*1000),true);
            console.log(id,"walk p95",info.walk.frameMs.p95);
          }
        }
        const memory=await gpuMemory(page);
        info.gpuPeakBytes=memory.peakBytes;
        info.unknownFormats=memory.unknownFormats;
        info.resourceErrors=Number(await canvas.getAttribute("data-forge-resource-errors"));
        await writeFile(join(out,id+".json"),JSON.stringify(info,null,2));
        assert.equal(info.resourceErrors,0);
        assert.deepEqual(info.errors,[]);
      } finally {await page.close();}
    }
  });
  assert.deepEqual(await packHashes(),packs,"Pack content changed during capture");
}
if (import.meta.main) await capture();
