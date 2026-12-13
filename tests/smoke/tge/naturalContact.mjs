// Diagnostic for the Hills static meshes. Check both sides of the saved
// terrain triangles at each transformed LOD0 vertex. No runtime LOD or collider inference.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {join,resolve} from 'node:path';
import {decodeTerrainTile} from '../../../src/engine/terrain/terrainTileCodec.ts';
import {terrainHeightAt} from '../../../src/engine/terrain/terrainHeightQuery.ts';
const read=p=>JSON.parse(fs.readFileSync(p));
const base='content/packs/starter';
const files=new Map(fs.readdirSync(base,{recursive:true}).filter(p=>p.endsWith('.glb.meta.json')).map(p=>[read(join(base,p)).id,join(base,p.slice(0,-10))]));
const asset=new Map();
function geometry(id){
 if(asset.has(id)) return asset.get(id);
 const b=fs.readFileSync(files.get(id)), end=20+b.readUInt32LE(12);
 const gltf=JSON.parse(b.subarray(20,end));
 assert.equal(gltf.nodes.length,1);
 assert.ok(!['rotation','matrix','translation','scale'].some(k=>gltf.nodes[0][k]));
 const verts=[];
 for (const p of gltf.meshes[0].primitives){
  const acc=gltf.accessors[p.attributes.POSITION],view=gltf.bufferViews[acc.bufferView];
  assert.equal(acc.componentType,5126);
  assert.equal(acc.type,'VEC3');
  const start=end+8+(view.byteOffset??0)+(acc.byteOffset??0);
  for(let i=0;i<acc.count;i++)verts.push([0,4,8].map(d=>b.readFloatLE(start+i*(view.byteStride??12)+d)));
 }
 asset.set(id,verts);
 return verts;
}
export function check(root,name="Hills"){
 const dir=join(root,'starter/content/levels',name);
 const def=read(join(dir,'terrain/terrain.terrain.json')).data;
 const map=new Map();
 for (const f of fs.readdirSync(join(dir,'terrain/terrain.tiles'))){
 const tile=decodeTerrainTile(fs.readFileSync(join(dir,'terrain/terrain.tiles',f)));
 map.set(tile.x+'_'+tile.z,tile);
 }
 const tiles={tile:(x,z)=>map.get(x+'_'+z)};
 const actors=fs.readdirSync(join(dir,'cells')).flatMap(f=>read(join(dir,'cells',f)).actors).filter(a=>a.components.mesh);
 const out=actors.map(a=>{
 const {mesh,local,collision}=a.components.mesh;
 assert.deepEqual(local,{p:[0,0,0],r:[0,0,0,1],s:[1,1,1]});
 assert.equal(a.parent,null);
 const {p:[x,y,z],r:[rx,ry,rz,rw],s:[sx,sy,sz]}=a.transform;
 assert.ok(rx===0&&rz===0);
 let low=Infinity,high=-Infinity;
 for(const [u,h,v] of geometry(mesh)){
 const wx=x+(1-2*ry*ry)*u*sx+2*ry*rw*v*sz;
 const wz=z+(1-2*ry*ry)*v*sz-2*ry*rw*u*sx;
 const floor=terrainHeightAt(def,tiles,wx,wz);
 assert.ok(Number.isFinite(floor));
 const d=y+h*sy-floor;
 low=Math.min(low,d);high=Math.max(high,d);
 }
 return {name:a.name,id:a.id,low,high,collision};
 });
 const result={meshes:out.length,collisionEnabled:out.filter(a=>a.collision).length,above:out.filter(a=>a.low>0),buried:out.filter(a=>a.high<0),
   shallowExposure:out.filter(a=>a.high>=0 && a.high<.15),stone:out.find(a=>a.name==='rock-outcrop-7')};
 console.log(result);
 return result;
}
if (import.meta.main) {
const dir=resolve(process.argv[2]);
const baseline=read(join(dir,'generation.json')).baseline;
assert.ok(baseline && resolve(baseline)!==dir);
fs.writeFileSync(join(dir,'contact.json'),JSON.stringify({before:check(baseline),after:check(dir)},null,2));
}
