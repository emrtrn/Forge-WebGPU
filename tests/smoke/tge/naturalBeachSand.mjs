// Temporary 2 m terrain tiles. Split only the existing beach coverage.
// The macro mask and the placement pass both sample the untouched ground.
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync, mkdirSync, existsSync, cpSync } from 'node:fs';
import { join } from 'node:path';
import sharp from 'sharp';
import { createStream } from '../../../src/engine/procgen/random.ts';
import { beachHabitat, clamp, ramp, sandWeights } from '../../../src/engine/worldbuilder/beachHabitat.ts';
export { clamp, ramp };
import { encodeTerrainTile } from '../../../src/engine/terrain/terrainTileCodec.ts';
import { loadCoast, seams } from './naturalCoastSections.mjs';
import { digest } from './shared.mjs';

export const asset=name=>'ast_'+digest('beach-study/'+name).slice(0,32);
export const read=file=>JSON.parse(readFileSync(file));
export const save=(file,value)=>writeFileSync(file,JSON.stringify(value,null,2));
export const level='content/levels/Coast';
export function habitat(run) {
  const build=loadCoast(run),{def,tiles}=build;
  const brief=read(join(run,'starter',level,'Coast.worldbrief.json')).data;
  const {seed}=brief;
  assert.equal(def.spacing,2);
  assert.equal(def.layers.length,8);
  assert.deepEqual(def.layers.slice(4).map(l=>l.id),['riverbed','asphalt','meadow-islands','seabed']);
  // Do not repurpose any occupied slot or process worlds with reservations.
  const occupied=[...tiles.values()].some(t=>t.weights.subarray(t.size*t.size*4).some((v,i)=>i%4<2&&v));
  if(occupied||brief.settlements.length||brief.roads.nodes.length||brief.water.length||brief.landmarks.length)
    throw Error('Reserved coast or paint channel in use');
  return {...beachHabitat(def,tiles,seed,0,()=>false),build};
}

// A small grain tile, a separate wind-formed surface and a smoother swash tile.
// All height derivatives use wrapped neighbours. No external pixels.
async function maps(folder,kind,period) {
  const size=kind==='wet'?512:1024, count=size**2;
  const rng=createStream(732,kind), rand=()=>rng.next();
  const rgb=Buffer.alloc(3*count),rough=Buffer.alloc(count),norm=Buffer.alloc(3*count);
  const heights=new Float32Array(count);
  const byte=v=>Math.round(255*clamp(v/255));
  const wet=kind==='wet', dune=kind==='drift';
  const tau=2*Math.PI;
  const base=wet?[167,137,104]:dune?[225,190,147]:[249,218,174];
  const at=(x,y)=>(y&(size-1))*size+(x&(size-1));
  for(let i=0;i<count;i++) {
    const x=i%size,y=i>>Math.log2(size),u=x/size*tau,v=y/size*tau;
    const cloud=.55*Math.sin(2*u+v+Math.sin(v*3))+.32*Math.sin(3*v-u)+.13*Math.cos(13*u+7*v);
    const phase=24*u+6*v+1.6*Math.sin(3*v+u)+.55*Math.sin(8*v-2*u)+.19*Math.cos(13*v+u);
    const ripple=(Math.sin(phase)+.24*Math.sin(2*phase))*ramp(-.44,.54,cloud);
    const mineral=rand(),grain=(rand()+rand()-1)*(wet?19:dune?22:39);
    const fleck=mineral<.011?-64:mineral>.988?35:0;
    const lum=cloud*(dune?7:3)+grain+fleck+(dune?12*ripple:0);
    for(let k=0;k<3;k++)rgb[3*i+k]=byte(base[k]+lum+k*cloud*2);
    heights[i]=(grain+fleck*.5)*(wet?.0011:.0033)+(dune?.62*ripple:0);
    rough[i]=byte((wet?91:dune?221:209)+grain*.77+cloud*11);
  }
  for(let i=0;i<count;i++){
    const x=i%size,y=Math.floor(i/size);
    const dx=heights[at(x-1,y)]-heights[at(x+1,y)],dy=heights[at(x,y-1)]-heights[at(x,y+1)];
    const scale=127/Math.hypot(1,dx,dy);
    norm.set([128+dx*scale,128+dy*scale,128+scale],i*3);
  }
  const mat=read('content/packs/starter/starter-content/Materials/M_SeabedSand.material.json');
  Object.assign(mat,{id:asset(kind),terrainMetersPerRepeat:period,roughness:1});
  for(const [slot,data] of Object.entries({baseColorTexture:rgb,normalTexture:norm,roughnessTexture:rough})){
    const path=join(folder,kind+'-'+slot+'.png');
    await sharp(data,{raw:{width:size,height:size,channels:data.length/count}}).png().toFile(path);
    mat[slot]=asset(kind+slot);
    save(path+'.meta.json',{schema:'forge.assetMeta/1',id:mat[slot],type:'forge.texture@2',
      license:'LicenseRef-forge-project',source:{origin:'generated',author:'',url:''},import:{anisotropy:8,mipmaps:true}});
  }
  save(join(folder,kind+'.material.json'),mat);
}

export async function paint(root,run,env,withWet) {
  const folder=join(run,'starter',level,'terrain'),cache=join(root,'sand2');
  if(!existsSync(cache)){
    mkdirSync(cache);
    for(const [name,m] of [['grain',.72],['drift',3.36],['wet',1.17]])await maps(cache,name,m);
  }
  cpSync(cache,join(run,'starter/content/BeachSand'),{recursive:true});
  const file=join(folder,'terrain.terrain.json'),doc=read(file);
  const {layers,origin}=doc.data;
  layers[7].material=asset('grain');
  layers[5]={...layers[7],id:'drift',name:'Wind ripples',material:asset('drift')};
  if(withWet)layers[4]={...layers[7],id:'swash',name:'Wet sand',material:asset('wet')};
  save(file,doc);
  const {tiles}=loadCoast(run);
  let painted=0;
  for(const [key,t] of tiles) {
    const count=t.size**2;
    for(let i=0;i<count;i++) {
      const j=4*(count+i),w=t.weights[j+3];
      if(!w)continue;
      const x=origin[0]+2*(64*t.x+i%65),z=origin[2]+2*(64*t.z+Math.floor(i/65));
      const {wet,drift}=sandWeights(env,x,z,t.heights[i],w,withWet,true);
      t.weights[j]=wet;t.weights[j+1]=drift;t.weights[j+3]=w-wet-drift;
      if(drift+wet)painted++;
    }
    writeFileSync(join(folder,'terrain.tiles',key+'.tile.bin'),encodeTerrainTile(t,t));
  }
  const final=loadCoast(run);
  for(const [key,t] of final.tiles)assert.deepEqual(t.heights,env.build.tiles.get(key).heights);
  return {painted,seams:seams(final),hash:digest(Buffer.concat([...final.tiles.values()].map(t=>t.weights)))};
}
