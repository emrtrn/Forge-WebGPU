// Check the actual saved tiles, including both copies of every internal edge.
import assert from "node:assert/strict";
import { readFile, readdir, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { decodeTerrainTile } from "../../../src/engine/terrain/terrainTileCodec.ts";
import { terrainHeightAt } from "../../../src/engine/terrain/terrainHeightQuery.ts";
import { terrainTileLayerWeight, TERRAIN_MAX_LAYERS } from "../../../src/engine/terrain/terrainTypes.ts";
import { stats } from "./shared.mjs";

const run=resolve(process.argv[2]);
const {baseline,experiment}=JSON.parse(await readFile(join(run,"generation.json")));
assert.ok(experiment && baseline && resolve(baseline)!==run);
function drainage(lines,h) {
  let samples=0, uphill=0, worst=0, risingPaths=0;
  for (const points of lines) {
    let rise=0;
    for (let i=1; i<points.length; i++) {
      const [x,z]=points[i-1],[u,v]=points[i];
      let y=h(x,z);
      const count=Math.ceil(Math.hypot(u-x,v-z)/2);
      for (let j=1; j<=count; j++) {
        const next=h(x+(u-x)*j/count,z+(v-z)*j/count);
        samples++;
        if (next-y>.15) uphill++;
        rise=Math.max(rise,next-y);
        y=next;
      }
    }
    if (rise>.15) risingPaths++;
    worst=Math.max(worst,rise);
  }
  return {paths:lines.length,samples,uphill,risingPaths,worst};
}
async function inspect(folder) {
  const dir=join(folder,"starter/content/levels/Hills/terrain");
  const def=JSON.parse(await readFile(join(dir,"terrain.terrain.json"))).data;
  assert.equal(def.spacing,2);
  assert.equal(TERRAIN_MAX_LAYERS,8);
  const map=new Map();
  for (const file of await readdir(join(dir,"terrain.tiles"))) {
    const t=decodeTerrainTile(await readFile(join(dir,"terrain.tiles",file)));
    map.set(t.x+"_"+t.z,t);
  }
  assert.equal(map.size,64);
  const tile=(x,z)=>map.get(x+"_"+z);
  const h=(x,z)=>terrainHeightAt(def,{tile},x,z);
  let seams=0,forest=0;
  const heights=[],slopes=[];
  for (const t of map.values()) {
    const last=t.size-1;
    const edge=(s,i,j)=>{
      if (!s) return;
      assert.equal(t.heights[i],s.heights[j]);
      for (let l=0;l<TERRAIN_MAX_LAYERS;l++) assert.equal(terrainTileLayerWeight(t,l,i),terrainTileLayerWeight(s,l,j));
      seams++;
    };
    for (let i=0;i<=last;i++) {
      edge(tile(t.x+1,t.z),i*t.size+last,i*t.size);
      edge(tile(t.x,t.z+1),last*t.size+i,i);
    }
    for (let j=0;j<last;j++) for(let i=0;i<last;i++) {
      const k=j*t.size+i,a=t.heights[k];
      assert.ok(a>=def.heightMin && a<=def.heightMax);
      heights.push(a);
      slopes.push(Math.atan(Math.hypot(a-t.heights[k+1],a-t.heights[k+t.size])/def.spacing)*180/Math.PI);
      if (terrainTileLayerWeight(t,def.layers.findIndex(l=>l.id==="forest"),k)>.5) forest++;
    }
  }
  assert.equal(seams,112*65);
  const camera=JSON.parse(await readFile(join(folder,"cameras.json"))).scenes.Hills;
  const frames=camera.frames;
  for (const {id,position:[x,y,z]} of camera.poses) {
    if (["stone","start","half","end"].includes(id)) assert.ok(Math.abs(h(x,z)+1.65-y)<1e-6);
  }
  const blocked=[];
  for(const {position:[x,y,z],target:[u,,v]} of frames) {
    assert.ok(Math.abs(h(x,z)+1.65-y)<1e-6);
    const len=Math.hypot(u-x,v-z);
    // Can we see the head of a walker on this bearing at 15/30/60 metres?
    blocked.push([15,30,60].map(d=>{
      const at=s=>h(x+(u-x)*s/len,z+(v-z)*s/len);
      const end=at(d)+1.65;
      for(let s=1;s<d;s++) if(at(s)>y+(end-y)*s/d) return true;
      return false;
    }));
  }
  const main=def.geology.landforms.filter(f=>f.kind==="gully").map(f=>f.points.map(p=>p.at));
  const data={seams,layers:def.layers.map(l=>l.id),forest:forest/heights.length,slopeDegrees:stats(slopes),
    occluded:[0,1,2].map(i=>blocked.filter(b=>b[i]).length),main:drainage(main,h),
    side:drainage(experiment.branches.map(b=>b.path.toReversed()),h)};
  return {data,heights,camera};
}
const a=await inspect(baseline), b=await inspect(run);
assert.deepEqual(a.data.layers,b.data.layers);
assert.deepEqual(a.data.main,b.data.main);
assert.deepEqual(a.camera.flight,b.camera.flight);
for (const key of ["frames","poses"]) for(const [i,p] of a.camera[key].entries()) {
  const q=b.camera[key][i];
  if (key==="poses" && !["stone","start","half","end"].includes(p.id)) assert.deepEqual(q,p);
  for(const k of [0,2]) {
    assert.equal(q.position[k],p.position[k]);
    assert.equal(q.target[k],p.target[k]);
  }
  assert.ok(Math.abs(q.position[1]-p.position[1]-q.target[1]+p.target[1])<1e-6);
}
const change=a.heights.map((h,i)=>Math.abs(h-b.heights[i]));
const checks={before:a.data,after:b.data,change:stats(change),fraction25cm:change.filter(x=>x>=.25).length/change.length};
console.log(JSON.stringify(checks));
await writeFile(join(run,"checks.json"),JSON.stringify(checks,null,2));
