// One shared deposition field. Partition only after distribution and contact checks.
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { FoliagePaintSession } from '../../../src/engine/foliage/foliagePaintSession.ts';
import { deposits, rotation } from '../../../src/engine/worldbuilder/beachHabitat.ts';
export { deposits } from '../../../src/engine/worldbuilder/beachHabitat.ts';
import { meshBounds } from '../../../src/engine/procgen/mesh.ts';
import { groups, propMeshes, writeModels } from './naturalBeachModels.mjs';
import { read, save, asset, level } from './naturalBeachSand.mjs';
import { digest } from './shared.mjs';

const kinds=Object.values(groups).flat();

function poseAt(env,id,x,z,height,dx,dz,dy){
  const y=env.h(x,z)+height;
  return {id,position:[x,y,z],target:[x+dx,y+dy,z+dz]};
}

export function propCameras(env,items) {
  // Choose subject-rich examples after scattering. All layers use the same cameras.
  const poses=[], {coast}=env;
  const points=items.filter(p=>p.zone===3&&Math.abs(p.z)<435&&p.name==='scallop');
  if(!points.length)return poses;
  const around=p=>items.filter(q=>Math.hypot(q.x-p.x,q.z-p.z)<.59);
  const ranks=points.map(p=>{
    const names=new Set(around(p).map(q=>q.name));
    return {p,score:names.size+Number(names.has('snail'))+Number(names.has('oval'))};
  }).sort((a,b)=>b.score-a.score);
  const {x,z}=ranks[0].p;
  poses.push(poseAt(env,'shells',x,z+.29,.30,0,-.29,env.h(x,z)-env.h(x,z+.29)-.296));
  poses.push(poseAt(env,'strandline',x+.25,z+1.3,.54,-.22,-1.4,-.53));
  poses.push(poseAt(env,'wrackEye',x+1,z+4,1.65,-2,-7,-2));
  if(coast) {
    const frames=[];
    for(let i=0;i<=160;i++){
      const t=i/160,s=z+5-10*t;
      const [a]=coast.shore(s,coast.distance(x,z));
      frames.push({...poseAt(env,'near',a,s,.26,0,-.72,-.24),s:40*t});
    }
    return Object.assign(poses,{route:{frames,metres:40}});
  }
  return poses;
}

function exhibit(env,names,poses){
  // Isolated catalogue, using the same terrain, water, light and scale.
  const items=[];
  for(const [i,name] of names.entries()){
    const [x,z]=env.coast.shore(2*i,16);
    const d=['wood'].includes(name)?.73:['wrack','twigs','minerals','washed','leaves'].includes(name)?.34:.144;
    items.push({name,x,z,zone:4,scale:1,yaw:-.16,seed:i+1});
    poses.push(poseAt(env,name,x,z+d,d*.78,0,-d,env.h(x,z)-env.h(x,z+d)-d*.76));
  }
  return items;
}

export function install(project,env,entries,items,info,eco,still,bright=false){
  const folder=join(project,level),doc=read(join(folder,'level.json'));
  assert.ok(!existsSync(join(folder,'foliage.json')));
  info.models=writeModels(project,entries,eco,still,bright);
  const session=new FoliagePaintSession({level:doc.id,cellSize:doc.settings.cellSize,index:null});
  const counts={},zones={},records=[],contacts={reject:0,float:0,buried:0,wetRoots:0,tilt:0};
  for(const [name,meshes] of Object.entries(entries)){
    const instances=[],mesh=meshes[0],min=meshBounds(mesh).min[1],plant=!!mesh.wind;
    for(const p of items) {
      if(p.name!==name)continue;
      // A Float32 cell coordinate can land on the adjacent terrain face.
      const {yaw,scale,seed}=p,x=Math.fround(p.x),z=Math.fround(p.z),up=env.normal(x,z);
      const shift=plant?0:-Math.max(0,min+.0012);
      const y=env.h(x,z)+shift*scale;
      const q=rotation(up,yaw);
      const [a,b,c,w]=q;
      if(Math.abs(1-2*a*a-2*c*c-up[1])>.0001)contacts.tilt++;
      if(plant){
        const site=env.sample(x,z);
        if(!site||site.wet>.02||site.y<=0||site.rock>.18)contacts.wetRoots++;
      } else {
        // Check every near mesh against the actual piecewise linear surface.
        let lo=Infinity,hi=-Infinity;
        const v=mesh.positions;
        for(let j=0;j<v.length;j+=3){
          const u=v[j]*scale,t=v[j+1]*scale,r=v[j+2]*scale;
          const dx=2*(b*r-c*t),dy=2*(c*u-a*r),dz=2*(a*t-b*u);
          const h=env.h(x+u+w*dx+b*dz-c*dy,z+r+w*dz+a*dy-b*dx);
          const diff=y+t+w*dy+c*dx-a*dz-h;
          lo=Math.min(lo,diff);hi=Math.max(hi,diff);
        }
        if(lo>.0004||hi<.0008||hi<.24*(hi-lo)){contacts.reject++;continue}
        if(lo>.0004)contacts.float++;
        if(hi<.0008)contacts.buried++;
      }
      const row={position:[x,y,z],rotation:q,scale,seed};
      instances.push(row);
      records.push([name,x,y,z,scale,p.zone]);
      (zones[p.zone]??={})[name]=(zones[p.zone][name]??0)+1;
    }
    counts[name]=instances.length;
    session.apply(session.adding(asset(name),instances),'after');
  }
  assert.equal(contacts.wetRoots+contacts.tilt,0);
  const {index,cells}=session.capture();
  save(join(folder,'foliage.json'),index);
  mkdirSync(join(folder,'foliage'));
  for(const [key,data] of cells)writeFileSync(join(folder,'foliage',key+'.bin'),data);
  save(join(project,'..','positions.json'),records);
  Object.assign(info,{counts,zones,contacts,cells:cells.size,total:records.length,
    cellHash:digest(Buffer.concat([...cells.values()])),meshCount:Object.values(entries).flat().length});
}

export function props(project,id,env,info,plan){
  const density=id.startsWith('sparse')?.42:id.startsWith('dense')?1.85:1;
  const raw=deposits(env,density);
  const poses=propCameras(env,density===1?raw:deposits(env));
  plan.scenes.Coast.poses.push(...poses);
  if(poses.route)plan.routes={near:poses.route};
  if(['E','dry2','wet2','islandBase'].includes(id))return;
  const names=id.startsWith('stone')?groups.stone:id.startsWith('shell')?[...groups.stone,...groups.shell]:id.startsWith('wrack')?groups.debris:kinds;
  const entries=Object.fromEntries(names.map(name=>[name,propMeshes(name)]));
  const items=id.startsWith('catalogue')?exhibit(env,names,plan.scenes.Coast.poses=[]):raw;
  install(project,env,entries,items,info,false,false);
}
