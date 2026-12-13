// node tests/smoke/tge/naturalBeachRun.mjs <littoral-run> <new beach-...> dry wet ...
import { cpSync, mkdirSync, existsSync } from 'node:fs';
import { join, resolve, basename } from 'node:path';
import assert from 'node:assert/strict';
import { habitat, paint, read, save, level } from './naturalBeachSand.mjs';
import { packHashes } from './naturalPrepare.mjs';
import { dunes } from './naturalBeachDunes.mjs';
import { props } from './naturalBeachScatter.mjs';

const [source,root,...ids]=process.argv.slice(2);
assert.match(basename(resolve(root)),/^beach-[\w-]+$/);
const packs=await packHashes();
for(const id of ids) {
  assert.match(id,/^[a-zA-Z0-9]+$/);
  const key=id.startsWith('island')?'L':id.startsWith('other')?'Other':id.startsWith('terraced')?'Terraced':'E';
  const src=resolve(source,key),run=resolve(root,id),project=join(run,'starter');
  const env=habitat(src);
  const start=performance.now();
  mkdirSync(run);
  cpSync(join(src,'starter'),project,{recursive:true,filter:f=>!/[\\/]\.forge(?:-[^\\/]+)?$/.test(f)&&
    !/[\\/]levels[\\/]Coast-/.test(f)});
  const manifest=join(project,'forge.project.json');
  save(manifest,{...read(manifest),startLevel:level});
  const info={key,id,packs,original:read(join(src,'generation.json')).scenes[0].generationMs};
  const base=existsSync(join(src,'cameras.json'))?src:join(source,'E');
  const plan=read(join(base,'cameras.json'));
  const poses=plan.scenes.Coast.poses;
  if(env.coast){
    if(key==='E')poses.push(...read(join(src,'extra.json')));
    for(const [id,z,d,dy,dx,dz,tilt] of [
      ['macro',-220,16,.16,.12,-.18,-.16],['low',-220,8,.48,1,-9,-1.2],
      ['land',-220,1,1.65,24,6,.15],['sea',-220,19,1.65,-22,-9,-3.5],
      ['along',-220,12,1.65,-3,-32,-4.6],['meadow',-220,44,1.65,17,12,-3],
      ['oblique',-220,-31,24,55,-15,-23]
    ]){
      const [x]=env.coast.shore(z,d),y=env.h(x,z)+dy;
      poses.push({id,position:[x,y,z],target:[x+dx,y+tilt,z+dz]});
    }
  }
  if(!['E','islandBase','objects','objects2','plants','plants2'].includes(id))info.sand=await paint(root,run,env,!id.startsWith('dry'));
  const vegetated=/^(botany|full|eco|plants|still|light|islandFull|terraced|other)/.test(id);
  (vegetated?dunes:props)(project,id,env,info,plan);
  save(join(run,'cameras.json'),plan);
  info.ms=performance.now()-start;
  save(join(run,'generation.json'),info);
  console.log(id,info.ms,info.sand);
}
