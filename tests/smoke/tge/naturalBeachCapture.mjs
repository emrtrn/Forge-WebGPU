// Run in a new beach-* directory. The approved projects are never served directly.
import assert from 'node:assert/strict';
import { existsSync, readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { execFileSync } from 'node:child_process';
import { gpuMemory } from '../gpuMemory.ts';
import { withCaptureBrowser, settle, digest } from './shared.mjs';
import { measure, openCase } from './naturalCapture.mjs';
import { checkPath, record } from './naturalWalk.mjs';

const [root,actions,...ids]=process.argv.slice(2);
assert.match(resolve(root),/[\\/]beach-[\w-]+$/);
for(const id of ids) {
  assert.match(id,/^[a-zA-Z0-9]+$/);
  const run=resolve(root,id);
  const read=name=>JSON.parse(readFileSync(join(run,name+'.json')));
  const save=(name,data)=>writeFileSync(join(run,name+'.json'),JSON.stringify(data,null,2));
  const plan=read('cameras'), scene=plan.scenes.Coast;
  // A comparison series can require a common set in addition to individual close-ups.
  const manifest=join(root,'comparisonCameras.json');
  const required=existsSync(manifest)?JSON.parse(readFileSync(manifest))[id]??[]:[];
  for(const pose of required)assert.deepEqual(scene.poses.find(p=>p.id===pose.id),pose);
  const modes=actions.split('+');
  for(const mode of modes){
    if(mode.startsWith('movie-')){
      const route=mode.slice(6);
      assert.ok(['walk','wind','flight','near'].includes(route));
      assert.ok((route==='walk'?scene:plan.routes[route])?.frames);
    }else if(!['shots','timing','crossing','probe'].includes(mode)){
      for(const key of mode.split(','))assert.ok(scene.poses.some(p=>p.id===key),'Unknown camera '+key);
    }
  }
  console.log('Opening',id,modes);
  const clips=[];
  await withCaptureBrowser(run,async(browser,url)=>{
    const {page,canvas,info}=await openCase(browser,url,'content/levels/Coast',scene,plan.fov);
    try {
      for(const mode of modes){
        const movie=mode.startsWith('movie-'), clip=movie && mode.slice(6);
        info.cameraHash=digest(JSON.stringify(plan));
        if(mode==='crossing'){
          // Walk through a real partition boundary while sampling frame and streaming work together.
          const frames=plan.routes.crossing.frames;
          await page.evaluate(p=>window.__forgeDev.moveCamera(...p.position,p.target),frames[0]);
          await page.waitForTimeout(3000);
          await settle(page,true);
          info.crossing=await page.evaluate(async frames=>{
            const samples=[],dev=window.__forgeDev,start=performance.now();
            let elapsed=0,prev=start;
            while(elapsed<10000){
              const time=await new Promise(requestAnimationFrame);
              elapsed=time-start;
              const i=Math.max(0,Math.min(1,elapsed/10000))*(frames.length-1);
              const a=frames[Math.floor(i)],b=frames[Math.ceil(i)];
              const mix=k=>a[k].map((v,j)=>v+(b[k][j]-v)*(i%1));
              dev.moveCamera(...mix('position'),mix('target'));
              samples.push({ms:time-prev,z:mix('position')[2],stream:dev.streamingFrame()});
              prev=time;
            }
            return samples;
          },frames);
        } else if(mode==='probe'){
          info.probes={};
          for(const key of ['strandline','grassEye']){
            const pose=scene.poses.find(p=>p.id===key);
            const frames=[{...pose,s:0},{...pose,s:1}];
            info.probes[key]=await measure(page,frames,6500,true);
          }
        } else if(mode==='timing') {
          const p=scene.flight,plus=([x,y,z])=>[x+60,y,z];
          info.flight=await measure(page,[{...p,s:0},{s:60,position:plus(p.position),target:plus(p.target)}],15000,true);
          console.log(id,'flight',info.flight.frameMs);
          info.walk=await measure(page,scene.frames,Math.round(scene.metres/4*1000),true);
          console.log(id,'walk',info.walk.frameMs);
          save(mode,info);
          info.physics=await checkPath(page,scene.frames,plan.eye);
        } else if(movie) {
          const route=clip==='walk'?scene:plan.routes[clip];
          await record(page,canvas,route,join(run,clip));
          clips.push(clip);
        } else {
          mkdirSync(join(run,'shots'),{recursive:true});
          const cdp=await page.context().newCDPSession(page);
          info.shots=[];
          const seen=new Map();
          for(const pose of scene.poses) {
            if(mode!=='shots'&&!mode.split(',').includes(pose.id)&&!required.some(p=>p.id===pose.id))continue;
            const key=JSON.stringify([pose.position,pose.target]);
            if(!seen.has(key)) {
              await page.evaluate(p=>window.__forgeDev.moveCamera(...p.position,p.target),pose);
              await page.waitForTimeout(150);
              await settle(page,true);
              await page.waitForTimeout(450);
              await settle(page,true);
              const bytes=Buffer.from((await cdp.send('Page.captureScreenshot',{format:'jpeg',quality:96,optimizeForSpeed:true})).data,'base64');
              const stats=await page.evaluate(async()=>{const d=window.__forgeDev;return {ring:await d.gpuDriven.level(),frame:d.streamingFrame(),gpu:d.gpuDriven.stats(),perf:JSON.parse(document.querySelector('canvas').dataset.forgePerf??'null')}});
              seen.set(key,{bytes,stats});
            }
            const {bytes,stats}=seen.get(key);
            writeFileSync(join(run,'shots',pose.id+'.jpg'),bytes);
            info.shots.push({id:pose.id,...stats,hash:digest(bytes)});
          }
        }
        const {liveBytes,peakBytes,textureBytes,bufferBytes,unknownFormats}=await gpuMemory(page);
        info.memory={liveBytes,peakBytes,textureBytes,bufferBytes,unknownFormats};
        info.resourceErrors=Number(await canvas.getAttribute('data-forge-resource-errors'));
        save(mode.includes(',')?'sample-'+digest(mode).slice(0,6):mode,info);
        console.log(id,info.proof.adapter,info.resourceErrors,info.errors.slice(0,3));
        assert.equal(info.resourceErrors,0);
        assert.deepEqual(info.errors,[]);
      }
    } finally {await page.close()}
  });
  for(const clip of clips) execFileSync('ffmpeg',['-n','-v','error','-i',join(run,clip+'.webm'),'-vf','fps=30','-c:v','libx264','-preset','veryfast','-crf','17','-pix_fmt','yuv420p','-movflags','+faststart',join(run,clip+'.mp4')]);
}
