import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { createCoastSampler } from "../../../src/engine/terrain/coastSampler.ts";
import { decodeTerrainTile } from "../../../src/engine/terrain/terrainTileCodec.ts";
import { terrainHeightAt, terrainHeightAtSmooth, terrainLayerWeightsAt } from "../../../src/engine/terrain/terrainHeightQuery.ts";
import { terrainTileLayerWeight } from "../../../src/engine/terrain/terrainTypes.ts";

export function loadCoast(run) {
  const dir=join(run,"starter/content/levels/Coast/terrain");
  const def=JSON.parse(readFileSync(join(dir,"terrain.terrain.json"))).data;
  const tiles=new Map();
  for(const f of readdirSync(join(dir,"terrain.tiles"))) {
    const t=decodeTerrainTile(readFileSync(join(dir,"terrain.tiles",f)));
    tiles.set(t.x+"_"+t.z,t);
  }
  return {def,tiles};
}
export function seams({tiles,def}) {
  let count=0,height=0,paint=0;
  for(const t of tiles.values()) {
    for(const [dx,dz] of [[1,0],[0,1]]) {
      const other=tiles.get((t.x+dx)+"_"+(t.z+dz));
      if(!other) continue;
      for(let k=0;k<t.size;k++) {
        const j=dx?k*t.size:k,i=j+(t.size-1)*(dx||t.size);
        height=Math.max(height,Math.abs(t.heights[i]-other.heights[j]));
        for(let l=0;l<def.layers.length;l++)
          paint=Math.max(paint,Math.abs(terrainTileLayerWeight(t,l,i)-terrainTileLayerWeight(other,l,j)));
        count++;
      }
    }
  }
  assert.equal(height+paint,0);
  return {count,height,paint};
}
export const range=values=>[Math.min(...values),values.reduce((a,b)=>a+b,0)/values.length,Math.max(...values)].map(round);
const round=x=>Math.round(x*1000)/1000;
export function sampler({def}) {
  const c=def.geology.coast;
  return createCoastSampler(c.shoreSeed,c,def.geology.offset);
}
export function sections(build,old=sampler(build)) {
  const {def,tiles}=build, lookup={tile:(x,z)=>tiles.get(x+"_"+z)};
  const shore=sampler(build),groups={},profiles=[],line=[];
  const sand=def.layers.findIndex(l=>l.id==="seabed"),rock=def.layers.findIndex(l=>l.id==="rock");
  assert.ok(sand>=0 && rock>=0);
  for(let s=-510;s<=510;s+=2) {
    const at=d=>terrainHeightAt(def,lookup,...shore.shore(s,d));
    let cross=[],prev=at(-30);
    for(let j=-59;j<=180;j++) {
      const h=at(j/2);
      if((prev<0)!==(h<0)) cross.push(round(j/2-.5*h/(h-prev)));
      prev=h;
    }
    line.push({s,shift:round(shore.at(s).shift-old.at(s).shift),cross});
  }
  for(const {from,to,kind} of def.geology.coast.segments) {
    const a=Math.max(-510,from),b=Math.min(510,to);
    if(b-a<=40) continue;
    const group=groups[kind]??=[];
    function scan(s,origin,graph) {
      const height=[],sandPct=[],rockPct=[];
      let width=0,platform=0;
      for(let j=-60;j<=180;j++) {
        const p=origin.shore(s,j/2);
        const h=terrainHeightAtSmooth(def,lookup,...p);
        const w=terrainLayerWeightsAt(def,lookup,...p);
        if(j>=0 && w[sand]>=.5) width=j/2;
        if(j>=0 && h<2 && platform===j/2-.5) platform=j/2;
        height.push(h);
        sandPct.push(w[sand]); rockPct.push(w[rock]);
      }
      if(graph) return {height:height.map(round),sand:sandPct.map(round),rock:rockPct.map(round)};
      const top=Math.max(...height.slice(60,151));
      const mean=arr=>arr.slice(60).reduce((a,b)=>a+b,0)/181;
      return {h30:height[120],top,setback:(height.findIndex((h,i)=>i>=60 && h>=top*.9)-60)/2,
        width,platform,frontPct:10*(height[80]-height[60]),bedPct:(height[60]-height[0])*100/30,
        sand:100*mean(sandPct),rock:100*mean(rockPct)};
    }
    for(let s=a+20;s<=b-20;s+=2) group.push(scan(s,shore,false));
    const s=(a+b)/2;
    profiles.push({kind,s:round(s),matched:scan(s,shore,true),fixed:scan(s,old,true)});
  }
  const summary=Object.fromEntries(Object.entries(groups).map(([kind,rows])=>[kind,{n:rows.length,
    ...Object.fromEntries(Object.keys(rows[0]).map(key=>[key,range(rows.map(r=>r[key]))]))}]));
  return {summary,profiles,line,seams:seams(build),shift:range(line.map(r=>r.shift)),
    crossing:range(line.flatMap(r=>r.cross)),anomalies:line.filter(r=>r.cross.length!==1)};
}
if(import.meta.main) console.log(sections(loadCoast(process.argv[2])).summary);
