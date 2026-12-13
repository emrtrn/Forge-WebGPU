// Reconstruct main-view candidates with the renderer's CPU cull. This is a
// geometric estimate before staggered fade, depth, depth prepass or shadows.
import { join, resolve, basename } from 'node:path';
import { readFileSync, existsSync } from 'node:fs';
import assert from 'node:assert/strict';
import { PerspectiveCamera } from 'three';
import { frustumPlanesOf, cullInstanceCounts, lodStartsOfScreenSizes } from '../../../src/engine/world/instanceCulling.ts';
import { decodeFoliageCell } from '../../../src/core/level/foliageCells.ts';
import { paintedMatrices } from '../../../src/render/foliage/paintedFoliageView.ts';
import { readGlb, glbAccessor } from '../../../src/engine/procgen/glb.ts';
import { digest } from './shared.mjs';
import { asset, habitat, level, read, save } from './naturalBeachSand.mjs';
import { terrainLayerWeightsAt,terrainHeightAt,terrainFaceNormalAt } from '../../../src/engine/terrain/terrainHeightQuery.ts';
import { loadCoast, seams } from './naturalCoastSections.mjs';
import { packHashes } from './naturalPrepare.mjs';

const [source,root,...ids]=process.argv.slice(2);
assert.match(basename(resolve(root)),/^beach-[\w-]+$/);
assert.throws(()=>habitat(join(source,'Control2')),/Reserved coast/);
const packs=await packHashes();
// Check the exported meshes at both near and reduced detail, with the
// renderer's actual cell transforms. A patch counts as a single object.
function inspectContact(v,m,j,ground,row){
  let low=Infinity,high=-Infinity;
  for(let i=0;i<v.length;i+=3){
    const world=k=>m[j+k]*v[i]+m[j+k+4]*v[i+1]+m[j+k+8]*v[i+2]+m[j+k+12];
    const height=ground(world(0),world(2));
    assert.ok(Number.isFinite(height));
    const dy=world(1)-height;
    low=Math.min(low,dy); high=Math.max(high,dy);
  }
  row.checked++;
  if(low>.0004)row.floating++;
  if(high<.0008||high<.24*(high-low))row.buried++;
  row.maxGap=Math.max(row.maxGap,low);
}
for(const id of ids){
  assert.match(id,/^[a-zA-Z0-9]+$/);
  const run=join(root,id),project=join(run,'starter'),dir=join(project,level);
  const g=read(join(run,'generation.json'));
  assert.deepEqual(g.packs,packs);
  const orig=loadCoast(join(source,g.key)),current=loadCoast(run);
  assert.deepEqual(orig.def.collision,current.def.collision);
  for(const [key,t] of current.tiles){
    const other=orig.tiles.get(key);
    assert.deepEqual(other.heights,t.heights);
    const count=t.size*t.size;
    for(let j=count*4;j<count*8;j+=4){
      assert.equal(t.weights[j]+t.weights[j+1]+t.weights[j+3],other.weights[j+3]);
      assert.equal(t.weights[j+2],other.weights[j+2]);
    }
    assert.deepEqual(t.weights.subarray(0,count*4),other.weights.subarray(0,count*4));
  }
  assert.deepEqual(readFileSync(join(dir,'terrain/terrain.global.bin')),
    readFileSync(join(source,g.key,'starter',level,'terrain/terrain.global.bin')));
  const lookup={tile:(x,z)=>current.tiles.get(x+'_'+z)};
  const roots={checked:0,maxOffset:0,maxWet:0,maxRock:0,minY:Infinity};
  const result={seams:seams(current),models:{},views:{},instances:0,border:0,roots,tilted:0};
  assert.equal(result.seams.height+result.seams.paint,0);
  if(existsSync(join(dir,'foliage.json'))){
    const index=read(join(dir,'foliage.json'));
    const cells=index.cells.map(({key,counts})=>{
      const data=decodeFoliageCell(readFileSync(join(dir,'foliage',key+'.bin')),counts);
      return {key,counts,data};
    });
    const plan=read(join(run,'cameras.json'));
    const views=plan.scenes.Coast.poses.map(({id,position,target})=>{
      const camera=new PerspectiveCamera(plan.fov,16/9,.05,6000);
      camera.position.fromArray(position);camera.lookAt(...target);camera.updateMatrixWorld();
      const planes=frustumPlanesOf(camera.projectionMatrix.multiply(camera.matrixWorldInverse).elements,'minusOneToOne');
      return {id,planes,origin:position};
    });
    for(const [name,{bounds,lods,end}] of Object.entries(g.models)){
      const plant=['shoot','straw','marram','runner'].includes(name);
      const levels=lods.map((lod,k)=>{
        const bytes=readFileSync(join(project,'content/Beach',name+k+'.glb'));
        assert.equal(digest(bytes),lod.hash);
        const glb=readGlb(bytes);
        return glbAccessor(glb,glb.json.meshes[0].primitives[0].attributes.POSITION);
      });
      const contacts=plant?[]:levels.map(()=>({checked:0,floating:0,buried:0,maxGap:0}));
      const i=index.types.indexOf(asset(name));
      if(i<0){assert.equal(g.counts[name],0);continue}
      const center=bounds.max.map((v,k)=>(v+bounds.min[k])/2);
      const radius=Math.hypot(...center.map((v,k)=>v-bounds.min[k]));
      const batch={center,radius,cullEnd:end*.85,distanceMode:'origin',
        lodStarts:lodStartsOfScreenSizes(radius,lods.slice(1).map(l=>l.screenSize),plan.fov)};
      let count=0;
      for(const {key,counts,data} of cells){
        const part=data[i],m=paintedMatrices(part);
        assert.equal(m.length/16,counts[i]);
        count+=m.length/16;
        for(let j=0;j<m.length;j+=16){
          const x=m[j+12],z=m[j+14];
          const cell=v=>Math.floor(v/index.cellSize);
          const up=terrainFaceNormalAt(current.def,lookup,x,z),scale=Math.hypot(...m.subarray(j+4,j+7));
          if(up.some((value,k)=>Math.abs(value-m[j+4+k]/scale)>.001))result.tilted++;
          if(plant){
            const y=m[j+13],weights=terrainLayerWeightsAt(current.def,lookup,x,z);
            const h=terrainHeightAt(current.def,lookup,x,z);
            roots.checked++;
            roots.maxOffset=Math.max(roots.maxOffset,Math.abs(h-y));
            roots.minY=Math.min(roots.minY,y);
            roots.maxRock=Math.max(roots.maxRock,weights[2]);
            roots.maxWet=Math.max(roots.maxWet,weights[4]);
          }else for(const [k,v] of levels.entries())inspectContact(v,m,j,(x,z)=>terrainHeightAt(current.def,lookup,x,z),contacts[k]);
          assert.equal(cell(x)+'_'+cell(z),key);
          if([x,z].some(v=>Math.abs(v/index.cellSize-Math.round(v/index.cellSize))*index.cellSize<1))result.border++;
        }
        for(const view of views){
          const visible=cullInstanceCounts(m,m.length/16,batch,view).counts;
          const row=result.views[view.id]??={count:0,triangles:0,lods:[0,0,0],byType:{}};
          visible.forEach((v,k)=>{
            row.count+=v;row.triangles+=v*lods[k].triangles;row.lods[k]+=v;
            if(v)(row.byType[name]??=[0,0,0])[k]+=v;
          });
        }
      }
      assert.equal(count,g.counts[name]);
      result.instances+=count;
      result.models[name]={count,...batch,contacts};
    }
    assert.equal(result.instances,g.total);
  }
  assert.ok(roots.maxOffset<.0001&&roots.minY>0&&roots.maxRock<.18&&roots.maxWet<.25,JSON.stringify(roots));
  save(join(run,'audit.json'),result);
  console.log(id,result.instances,result.border,result.views.strandline?.count,result.views.grassEye?.count);
}
