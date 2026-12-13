// Small shore props in metres. Use Forge's procedural mesh, GLB and foliage formats.
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import assert from 'node:assert/strict';
import { MeshBuilder, validateMesh, meshBounds } from '../../../src/engine/procgen/mesh.ts';
import { writeGlb } from '../../../src/engine/procgen/glb.ts';
import { generatePebblePatch } from '../../../src/engine/procgen/rock/pebblePatch.ts';
import { generateLitter } from '../../../src/engine/procgen/litter/litterGenerator.ts';
import { createStream } from '../../../src/engine/procgen/random.ts';
import { asset, save, clamp } from './naturalBeachSand.mjs';
import { digest } from './shared.mjs';

const {sin,cos,PI}=Math, tau=PI*2;
export const color=(rgb,k=1)=>[...rgb.map(c=>clamp(c*k)),1];
export function grid(b,n,m,point,reverse=false){
  for(let j=0;j<=m;j++)for(let i=0;i<=n;i++){
    const [p,c,normal]=point(i/n,j/m);
    const a=b.addVertex(p,normal,c);
    if(i&&j){
      const l=a-1,top=a-n-1,prev=top-1;
      if(reverse){b.addTriangle(prev,l,a);b.addTriangle(prev,a,top)}
      else {b.addTriangle(prev,top,a);b.addTriangle(prev,a,l)}
    }
  }
}

function valve(kind,lod){
  const b=new MeshBuilder(),clam=kind==='cockle',broken=kind==='chips';
  const r=clam?.032:broken?.022:.055;
  const inner=clam||broken;
  const rng=createStream(81,kind);
  for(let piece=0;piece<(broken?6:1);piece++){
    const a=piece*2.4,off=broken?.017*Math.sqrt(piece):0;
    const turn=rng.range(-2,2);
    const n=lod?10:broken?12:60,m=lod?4:10;
    const rim=Array.from({length:n+1},()=>rng.range(broken?.52:.96,1.02));
    const point=(u,v,back)=>{
      const angle=(u-.5)*(broken?.87:clam?2.9:2.12);
      const t=.085+v*.915;
      const ribs=cos((u+.04)*tau*(broken?4:clam?20:14));
      const rad=r*t*(1+.011*ribs+(rim[Math.round(u*n)]-1)*t**5);
      const x=rad*sin(angle)*(clam?1.15:1),z=rad*cos(angle)-r*.44;
      const belly=sin(PI*t)*cos(angle*.9)*.225+.017*ribs*t;
      const y=r*((inner?.146:-.018)+(inner?-1:1)*(belly-(back?.024:0))+.034*cos(angle));
      const stain=.85+.11*ribs+.042*cos(t*55)+.08*sin(t*16+u*2);
      const tint=back?[1,.86,.74]:clam?[.76,.49,.31]:[.95,.52+.26*t,.42+.23*t];
      return [[x*cos(turn)-z*sin(turn)+off*cos(a),y,x*sin(turn)+z*cos(turn)+off*sin(a)],
        color(tint,stain*(.74+.26*t))];
    };
    for(const back of [false,true])grid(b,n,m,(u,v)=>point(u,v,back),inner===back);
    grid(b,n,1,(u,v)=>point(u,1,!!v));
  }
  return b.build();
}

function snail(lod) {
  const b=new MeshBuilder();
  // Expanding whorl, banded lip and a dark recessed aperture.
  grid(b,lod?9:26,lod?26:88,(u,t)=>{
    const a=t*tau*2.65,phi=u*tau,scale=Math.exp(3.55*(t-1));
    const lip=.0135*scale*(1+.075*t**100);
    const r=.013*scale+lip*cos(phi);
    return [[r*cos(a),.024-.021*t*t+lip*1.08*sin(phi),r*sin(a)],
      color([.91,.62,.36],.86+.115*cos(6*phi+2*t)+.04*cos(a*23)+.15*t**36)];
  });
  grid(b,lod?9:26,3,(u,v)=>{
    const r=.0135*(1-v*.98),a=tau*2.65,phi=tau*u;
    return [[(.013+r*cos(phi))*cos(a)+.004*v*sin(a),.003+1.08*r*sin(phi),(.013+r*cos(phi))*sin(a)-.004*v*cos(a)],
      color([.77,.48,.32],(1-v)**2)];
  });
  return b.build();
}

function wrack(kind,lod){
  const b=new MeshBuilder(),rng=createStream(37,kind);
  if(kind==='fibre'){
    grid(b,lod?9:21,lod?6:13,(u,v)=>{
      const phi=PI*(.01+.98*v),r=.032*(1+.044*sin(21*u+13*v));
      return [[r*cos(tau*u)*sin(phi),.016+r*cos(phi)*.86,r*sin(tau*u)*sin(phi)*1.16],
        color([.29,.145,.055],rng.range(.46,1.17))];
    });
    if(!lod)for(let i=0;i<53;i++){
      const a=rng.range(0,tau),h=rng.range(.43,1.92);
      grid(b,1,4,(u,v)=>{
        const phi=h+.5*v,q=a+.48*v+.025*u;
        return [[.034*cos(q)*sin(phi),.016+.029*cos(phi),.039*sin(q)*sin(phi)],color([.42,.235,.095])];
      });
    }
  } else if(kind==='wood'){
    for(const [x,z,start,yaw,len,r] of [[0,-.26,0,0,.58,.032],[0,.018,.014,-.96,.225,.013],[0,.09,.01,.66,.135,.01]]){
      grid(b,lod?6:15,lod?6:23,(u,v)=>{
        const a=tau*u,rad=r*(1-.63*v)*(.93+.11*sin(a*5+v*2)+.07*sin(a*3-v*7))*(1-.93*v**36);
        const s=len*(v+.018*sin(a*4)*v**12),w=rad*cos(a)+.017*sin(v*8);
        return [[x+w*cos(yaw)+s*sin(yaw),start+rad*sin(a)+.009+.014*sin(v*9)+.033*v*v,z+s*cos(yaw)-w*sin(yaw)],
          color([.49,.34,.22],(.81+.16*sin(a*5+v*2)+.09*cos(a*8+v*3))*(.84+.16*sin(a)))];
      });
    }
  } else {
    for(let i=0;i<(lod?6:15);i++){
      const a=rng.range(0,tau),len=rng.range(.045,.135),w=rng.range(.003,.011);
      const x=rng.range(-.037,.037),z=rng.range(-.031,.031);
      grid(b,lod?1:2,lod?4:10,(u,v)=>{
        const d=(u-.5)*w*(1-v**5*.9)+.011*sin(v*9+i);
        return [[x+v*len*sin(a)+d*cos(a),-.002+.015*sin(v*PI)+.005*sin(v*14+i)+.003*u,z+v*len*cos(a)-d*sin(a)],
          color(i%3?[.19,.107,.043]:[.24,.19,.069],.61+.36*v+.21*cos(u*6+i))];
      });
    }
  }
  return b.build();
}

function stones(kind){
  const one=kind==='oval',wet=kind==='washed';
  const patch=generatePebblePatch({seed:one?87:wet?14:17,count:one?1:5,radius:one?.02:.105,
    sizeMin:one?.068:.015,sizeMax:one?.068:.055,embed:.36,flatness:one?.63:wet?.39:.52,lods:[2,0]});
  const palette=[[.4,.30,.19],[.24,.222,.207],[.51,.428,.34],[.224,.12,.074],[.54,.49,.411]];
  for(const mesh of patch.lods) {
    for(let i=0;i<mesh.colors.length;i+=4){
      const k=Math.floor(i*patch.pebbles/mesh.colors.length);
      const tint=palette[one?1:k];
      const lum=(wet?.61:1)*(.66+.35*mesh.colors[i+2]+.075*sin(mesh.positions[i/4*3]*460));
      mesh.colors.set(color(tint,lum),i);
    }
  }
  return patch.lods;
}
export const groups={stone:['oval','minerals','washed'],shell:['scallop','snail','cockle','chips'],
  debris:['twigs','wood','wrack','leaves','fibre']};

export function propMeshes(name){
  if(groups.stone.includes(name))return stones(name);
  if(name==='twigs'||name==='leaves'){
    const g=generateLitter({kind:name,seed:73,spread:.108,count:4,leafLength:.053,leafWidth:.39,lods:[1,0],
      primaryColor:'#b19062',secondaryColor:'#846039'});
    assert.ok(g.ok);
    // Leaf normals point up, but these litter strips wind down. Match the GLB front face.
    if(name==='leaves')for(const m of g.lods){
      for(let i=0;i<m.indices.length;i+=3){
        const t=m.indices[i];m.indices[i]=m.indices[i+1];m.indices[i+1]=t;
      }
      for(let i=1;i<m.positions.length;i+=3)m.positions[i]=(m.positions[i]-.011)*.67;
      // Coarser litter drops the curled centre vertices. Keep the same
      // contact plane as LOD 0 when the silhouette becomes a quad.
      const delta=meshBounds(g.lods[0]).min[1]-meshBounds(m).min[1];
      for(let i=1;i<m.positions.length;i+=3)m.positions[i]+=delta;
    }
    return g.lods;
  }
  return [0,1].map(lod=>name==='snail'?snail(lod):groups.shell.includes(name)?valve(name,lod):wrack(name,lod));
}

export function writeModels(project,entries,economy=false,still=false,bright=false){
  const folder=join(project,'content/Beach');
  mkdirSync(folder);
  const result={};
  for(const [name,meshes] of Object.entries(entries)){
    const moving=!!meshes[0].wind,large=name==='wood';
    const end=(moving?105:large?52:23)*(economy?.7:1);
    const roughness=name==='washed'?.31:groups.shell.includes(name)?.48:.84;
    const bounds=meshBounds(meshes[0]);
    const lods=meshes.map((mesh,i)=>{
      assert.deepEqual(validateMesh(mesh),[],name);
      const primitive={mesh,material:0};
      if(mesh.wind)primitive.attributes={_WIND:{data:mesh.wind,size:4}};
      const file=name+i+'.glb',id=asset(file);
      const bytes=writeGlb({nodes:[{name,primitives:[primitive]}],materials:[{name,roughness,doubleSided:!moving}]});
      writeFileSync(join(folder,file),bytes);
      save(join(folder,file+'.meta.json'),{schema:'forge.assetMeta/1',id,type:'forge.model@2',
        license:'LicenseRef-forge-project',source:{origin:'generated',author:'',url:''},
        import:{optimize:{enabled:false,keepNormals:true},collision:{enabled:false,convex:[]}}});
      return {mesh:id,screenSize:i===0?1:(moving?(bright?(i===1?.111:.041):(i===1?.051:.018)):large?.042:.018)*(economy?1.45:1),
        triangles:mesh.indices.length/3,vertices:mesh.positions.length/3,hash:digest(bytes)};
    });
    const radius=Math.max(...[0,2].map(i=>bounds.max[i]-bounds.min[i]))*.5;
    const type={schema:'forge.foliageType/1',id:asset(name),mesh:lods[0].mesh,
      lods:lods.slice(1).map(({mesh,screenSize})=>({mesh,screenSize})),radius,scaleMin:.6,scaleMax:1.2,
      alignToNormal:true,castShadow:!economy&&(moving||large||name==='oval'||name==='scallop'||name==='snail'),
      collision:false,cullStart:end*.65,cullEnd:end,fadeSpread:end*.17};
    if(moving)type.sway={enabled:!still,source:'vertex',amplitude:bounds.max[1]*.32,frequency:.69,height:bounds.max[1],instancePhase:.64};
    save(join(folder,name+'.foliagetype.json'),type);
    result[name]={bounds,lods,end,roughness};
  }
  return result;
}
