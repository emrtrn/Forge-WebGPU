// Freeze comparison cameras from the full pass and copy the frame list to the other experimental projects.
import { resolve, join, basename } from 'node:path';
import { existsSync } from 'node:fs';
import assert from 'node:assert/strict';
import { read, save, habitat } from './naturalBeachSand.mjs';

const [root,master,...ids]=process.argv.slice(2);
assert.match(basename(resolve(root)),/^beach-[\w-]+$/);
assert.match(master,/^[a-zA-Z0-9]+$/);
const plan=read(join(root,master,'cameras.json'));
if(plan.scenes.Coast.frames){
  plan.routes??={};
  const base=join(root,'../littoral-6qMoyu/E');
  plan.routes.flight=read(join(base,'flight.json'));
  const env=habitat(base);
  const frames=Array.from({length:201},(_,i)=>{
    const z=-108-i*.2,[x]=env.coast.shore(z,19),y=env.h(x,z)+1.65;
    return {s:i*.2,position:[x,y,z],target:[x+4,y-1.6,z-12]};
  });
  plan.routes.crossing={frames,metres:40};
}
if(master.startsWith('island')&&!plan.scenes.Coast.poses.some(p=>p.id==='bayShell')){
  const env=habitat(join(root,'../littoral-6qMoyu/L'));
  const positions=read(join(root,master,'positions.json'));
  const shell=positions.find(([name,x,y,z])=>name==='scallop'&&x< -115&&x> -185&&z>120&&z<155&&y>.38);
  const [,x,y,z]=shell;
  plan.scenes.Coast.poses.push({id:'bayShell',position:[x,y+.23,z+.21],target:[x,y,z]},
    {id:'bayEye',position:[x,env.h(x,z+2)+1.65,z+2],target:[x-20,y-.71,z-1]},
    {id:'bayRock',position:[-224,env.h(-224,137)+1.65,137],target:[-265,1.1,124]});
}
for(const id of [master,...ids]){
  assert.match(id,/^[A-Za-z0-9]+$/);
  const path=join(root,id,'cameras.json');
  assert.ok(existsSync(path));
  save(path,plan);
}
