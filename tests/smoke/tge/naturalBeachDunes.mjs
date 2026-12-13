// PG8 strips: upright shoots, arching rolled leaves, cropped basal thatch and narrow panicles.
// All LODs select from the same per-blade streams and share the same root and phase.
import { createStream } from '../../../src/engine/procgen/random.ts';
import { MeshBuilder } from '../../../src/engine/procgen/mesh.ts';
import { strip, add } from '../../../src/engine/procgen/grassHerbs.ts';
import { color, groups, propMeshes } from './naturalBeachModels.mjs';
import { deposits, install, propCameras } from './naturalBeachScatter.mjs';
import { vegetation } from '../../../src/engine/worldbuilder/beachHabitat.ts';
export { vegetation } from '../../../src/engine/worldbuilder/beachHabitat.ts';
import { ramp, read, save, level } from './naturalBeachSand.mjs';
import { join } from 'node:path';

const {sin,cos,PI}=Math,tau=2*PI;
const specs={
  shoot:[.39,.16,52,.11,0],
  marram:[.68,.4,116,.28,5],
  straw:[.56,.53,138,.64,8],
  runner:[.17,.24,33,.04,0]
};
const mix=(a,b,t)=>a.map((v,i)=>v+(b[i]-v)*t);
const unit=v=>v.map(x=>x/Math.hypot(...v));
function tuft(name,lod,bright){
  const [height,reach,count,dry,heads]=specs[name];
  const ground=name==='runner',straw=name==='straw';
  const b=new MeshBuilder(),wind=[],rng=createStream(133,name);
  const step=(bright?[1,4,12]:[1,3,9])[lod],sections=[7,4,2][lod];
  function vertex(p,n,pigment,t,phase,flex){
    wind.push(flex*t*t,.21*flex*t*t,phase,.105*flex*t**3);
    return b.addVertex(p,n,pigment);
  }
  for(let i=0;i<count;i+=step){
    const r=rng.fork('leaf'+i),a=i*2.39996+r.range(-.24,.24);
    const rho=Math.sqrt(r.next()),dead=r.next()<dry;
    const phase=r.next(),flex=(dead?.58:.98)*r.range(.76,1.14);
    const root=add([0,-.031,0],a,(ground?.052:.072)*rho);
    const length=height*r.range(.64,1.14)*(dead?.87:1);
    const arc=ground?.9:r.range(.12,.24)+rho**2*(dead?.93:.68);
    const spread=reach*(.13+rho**1.55)*r.range(.75,1.11);
    const bladeWidth=(ground?.032:bright?.012:.009)*r.range(.68,1.32)*(bright?[1,2.8,6]:[1,2.2,4.6])[lod];
    const twist=r.range(-1.8,1.8),shade=r.range(.69,1.16);
    const leaf=bright?(ground?[.31,.43,.227]:dead?[.96,.734,.396]:straw?[.77,.63,.236]:[.44,.51,.138]):ground?[.193,.317,.182]:dead?[.76,.515,.22]:straw?[.54,.44,.143]:[.336,.39,.095];
    const base=bright?(dead?[.34,.2,.064]:[.155,.169,.046]):dead?[.18,.085,.028]:[.073,.079,.017];
    const tip=ground?[.43,.54,.32]:[.93,.73,.398];
    const rows=[];
    for(let j=0;j<=sections;j++){
      const t=j/sections;
      const radial=spread*(ground?t:t**(bright?1.57:1.84));
      const point=add(root,a,radial,length*(1.33*t-(arc+.19)*t**3));
      point[0]+=height*.16*t*t;point[2]+=height*.11*t*t;
      const width=bladeWidth*(ground?Math.sin(PI*t)**.67+.08:(1-t)**.65*(.72+.9*t));
      const rgb=mix(mix(base,leaf,ramp(0,.64,t)),tip,ramp(dead?.58:.82,1,t));
      const across=a+PI/2+t*twist;
      const n=unit([cos(a)*rho,(bright?1.48:.84)+.52*t,sin(a)*rho]);
      rows.push((j===sections?[0]:[-1,1]).map(side=>
        vertex(add(point,across,side*width*.5),n,color(rgb,shade*(.64+.36*t)),t,phase,flex)));
    }
    strip(b,rows);
  }
  for(let i=0;i<heads;i++){
    const r=rng.fork('head'+i),a=tau*i/heads,phase=r.next(),height2=height*r.range(1.07,1.52);
    const at=t=>[.094*cos(a)*t+.158*t*t,height2*t-.03,.12*sin(a)*t+.105*t*t];
    const segments=lod?5:10;
    for(let k=0;k<2;k++){
      const rows=[];
      for(let j=0;j<=segments;j++){
        const t=j/segments;
        rows.push([-1,1].map(side=>vertex(add(at(t),a+k*PI/2,side*(bright?.0029:lod?.0026:.0016)),[0,1,0],
          color([.69,.522,.187],.26+.74*t),t,phase,.91)));
      }
      strip(b,rows);
    }
    // Compressed spikes with alternating awns at close range.
    const n=lod?5:14;
    for(let k=0;k<(lod===2?1:2);k++){
      const rows=[];
      for(let j=0;j<=n;j++){
        const t=j/n,u=.84+.16*t;
        const width=(.002+.009*sin(t*PI)**.55)*(lod?1.4:1);
        const point=at(u);
        rows.push([-1,1].map(side=>vertex(add(point,a+k*PI/2,width*side),[0,1,0],
          color([.94,.69,.293],.79+.17*(j%2)),u,phase,.91)));
        if(!lod&&j<n){
          const angle=j*2.4,delta=add(at(u+.021),angle,width*1.5);
          strip(b,[[-1,1].map(s=>vertex(add(point,angle+PI/2,.0035*s),[0,1,0],color([.64,.39,.12]),u,phase,.91)),
            [vertex(delta,[0,1,0],color([.99,.8,.38]),u+.021,phase,.91)]]);
        }
      }
      strip(b,rows);
    }
  }
  const mesh=b.build(),front=mesh.indices;
  mesh.indices=new Uint32Array(front.length*2);
  mesh.indices.set(front);
  for(let i=0;i<front.length;i+=3)mesh.indices.set([front[i],front[i+2],front[i+1]],front.length+i);
  mesh.wind=new Float32Array(wind);
  return mesh;
}

function close(env,id,x,z,d,dy,target,dx=0){
  return {id,position:[x+dx,env.h(x+dx,z+d)+dy,z+d],target:[x,env.h(x,z)+target,z]};
}

function views(env,plants,plan){
  const poses=plan.scenes.Coast.poses;
  if(!env.coast){
    const arc=plants.filter(p=>p.x<0&&p.z<100&&p.z> -250);
    const bay=arc.sort((a,b)=>Math.hypot(a.x+224,a.z-33)-Math.hypot(b.x+224,b.z-33))[0];
    if(bay)poses.push(close(env,'bayDune',bay.x,bay.z,3,1.65,.37,1));
    const rim=plants.filter(p=>p.x<0).sort((a,b)=>b.rock-a.rock)[0];
    if(rim)poses.push(close(env,'boundary',rim.x,rim.z,7,3,.27,5));
    return;
  }
  const candidates=plants.filter(p=>p.name==='straw'&&p.scale>.9&&p.ridge>.19&&Math.abs(p.z)<380);
  const score=p=>Math.abs(p.z+220)+Math.abs(p.sand-.72)*10;
  const {x,z}=candidates.sort((a,b)=>score(a)-score(b))[0];
  const eye=close(env,'grassEye',x,z,1.42,.51,.36,.54);
  poses.push(eye,close(env,'through',x,z,.2,.58,.43,1.23),close(env,'foredune',x,z,6,1.65,.46,-6),
    close(env,'channel',x,z,8,2.2,.25,8),close(env,'edge',x,z,4,1.65,.4,-2));
  plan.routes.wind={frames:[{...eye,s:0},{...eye,s:40}],metres:40};
}

export function dunes(project,id,env,info,plan){
  const gallery=id.startsWith('botany'),eco=id.startsWith('eco');
  const bright=id.endsWith('2')||id.endsWith('2check');
  const plants=vegetation(env);
  const props=deposits(env);
  const pp=propCameras(env,props);
  plan.scenes.Coast.poses.push(...pp);
  if(pp.route)plan.routes={near:pp.route};
  const entries=Object.fromEntries(Object.keys(specs).map(name=>[name,[0,1,2].map(lod=>tuft(name,lod,bright))]));
  let items=plants;
  if(gallery){
    const poses=plan.scenes.Coast.poses=[];
    items=[];
    for(const [i,name] of Object.keys(specs).entries()){
      for(const count of [1,6]){
        const [x,z]=env.coast.shore(11*i+(count===1?0:5),16);
        const d=specs[name][0]*(count===1?2.1:3.4);
        poses.push(close(env,name+count,x,z,d+.23,.77*d,specs[name][0]*.61));
        for(let j=0;j<count;j++)items.push({name,x:x+Math.sin(2.4*j)*Math.sqrt(j)*.28,
          z:z+Math.cos(2.4*j)*Math.sqrt(j)*.26,zone:5,seed:j+1,scale:j?.63+.32*j/6:1,yaw:sin(j)*.41});
      }
    }
  }else{
    views(env,plants,plan);
    if(eco)items=plants.filter(p=>p.seed%4!==0);
    if(!id.startsWith('plants')){
      for(const name of Object.values(groups).flat())entries[name]=propMeshes(name);
      items=items.concat(eco?deposits(env,.42):props);
    }
  }
  if(id.startsWith('light')){
    const file=join(project,level,'level.json'),doc=read(file);
    doc.settings.wind.strength=.08;
    save(file,doc);
  }
  install(project,env,entries,items,info,eco,id.startsWith('still'),bright);
}
