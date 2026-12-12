// Generate ONCE on the v5 control. Reuse cameras.json for every material/view.
import assert from "node:assert/strict";
import { readFile, readdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { createCoastSampler } from "../../../src/engine/terrain/coastSampler.ts";
import { decodeTerrainTile } from "../../../src/engine/terrain/terrainTileCodec.ts";
import { terrainHeightAt, terrainLayerWeightsAt } from "../../../src/engine/terrain/terrainHeightQuery.ts";
import { coastRoute } from "../../../src/engine/worldbuilder/coastRoute.ts";
import { baselinePoses } from "./poses.mjs";

const run = process.argv[2];
const eye = 1.65;
const camera = (id, position, target) => ({ id, position, target });
const shift = ([x,y,z], height) => [x,y + height,z];
const length = (a,b) => Math.hypot(b[0]-a[0],b[2]-a[2]);
const mix = (a,b,t) => a.map((v,i) => v + t * (b[i]-v));

async function load(name) {
  const dir = join(run,"starter/content/levels",name,"terrain");
  const def = JSON.parse(await readFile(join(dir,"terrain.terrain.json"))).data;
  const map = new Map();
  for (const f of await readdir(join(dir,"terrain.tiles"))) {
    const tile = decodeTerrainTile(await readFile(join(dir,"terrain.tiles",f)));
    map.set(tile.x+"_"+tile.z,tile);
  }
  const tiles = {tile:(x,z) => map.get(x+"_"+z)};
  const sampleHeight = (x,z) => terrainHeightAt(def,tiles,x,z);
  const forest = def.layers.findIndex(layer => layer.id === "forest");
  const ground = (x,z) => [x,sampleHeight(x,z),z];
  return {def,sampleHeight,ground,wood:(x,z) => terrainLayerWeightsAt(def,tiles,x,z)[forest]};
}

// Start beside exposed bedrock, walk through open ground towards trees.
// Exclude steep traverses, rock footprints and continuous forest on the path.
function hills({def,ground,wood}) {
  const formations = def.geology.formations;
  let best;
  for (const {center:[cx,cz]} of formations) {
    for (let angle=0; angle<360; angle+=10) for (const side of [-10,10]) {
      const dx=Math.cos(angle*Math.PI/180), dz=Math.sin(angle*Math.PI/180);
      const x=cx-16*dx-side*dz, z=cz-16*dz+side*dx;
      const at = (s,b=0) => [x+s*dx-b*dz,z+s*dz+b*dx];
      if ([...at(0),...at(190)].some(v=>Math.abs(v)>423)) continue;
      let nearby=0, blocked=false;
      for (const {center:[u,v],halfExtents} of formations) {
        const s=Math.max(0,Math.min(150,(u-x)*dx+(v-z)*dz));
        const [a,b]=at(s);
        const d=Math.hypot(u-a,v-b)-Math.hypot(...halfExtents);
        if (d<2) { blocked=true; break; }
        if (d<20) nearby++;
      }
      if (blocked || wood(x,z)>.25 || wood(...at(150))>.35) continue;
      const points=Array.from({length:51},(_,i)=>ground(...at(i*3)));
      if (points.some(([u,y,v],i)=>wood(u,v)>.5 || (i && Math.abs(y-points[i-1][1])>1.35))) continue;
      const woods = [0,75,150].map(s=>[-20,0,20].reduce((n,b)=>n+wood(...at(s+17,b)),0));
      const score=woods[2]*3+woods[1]-woods[0]+Math.min(nearby,5)*.5+
        Math.min(15,points[0][1]-points[30][1])*.1;
      if (!best || best.score<score) best={at,score,cx,cz};
    }
  }
  assert.ok(best);
  const {at,cx,cz}=best;
  const p=(s,b=0,h=0)=>shift(ground(...at(s,b)),h);
  const route=Array.from({length:301},(_,i)=>p(i/2));
  const overview=camera("overview",p(-70,10,150),p(75));
  const poses=[overview,camera("middle",p(-18,12,12),p(20)),camera("stone",p(7,0,eye),shift(ground(cx,cz),.7))];
  // Unselected controls at fixed map coordinates, independent of scoring.
  for (const [i,[x,z]] of [[-140,76],[50,-180],[165,110]].entries())
    poses.push(camera("control"+(i+1),shift(ground(x,z),7),ground(x+40,z+25)));
  return {route,poses,flight:overview};
}

function coast(build) {
  const c=build.def.geology.coast, sampler=createCoastSampler(c.shoreSeed,c);
  const point=(s,d,h=0)=>shift(build.ground(...sampler.shore(s,d)),h);
  const sea=(s,d,h)=>{const [x,z]=sampler.shore(s,d);return [x,h,z];};
  const middle=kind=>{const {from,to}=c.segments.find(v=>v.kind===kind);return (from+to)/2;};
  const cliff=middle("cliff"), shelf=middle("platform"), cove=middle("cove");
  const poses=[
    camera("overview",sea(-195,-184,157),point(-175,15)),
    camera("cliff",sea(cliff-35,-48,4),sea(cliff+15,0,6)),
    camera("ledge",point(shelf,4,eye),sea(shelf+18,-2,.2)),
    camera("cove",point(cove+22,10,eye),sea(cove-68,-6,1)),
    camera("beach",point(-460,12,eye),sea(-401,0,.3)),
    camera("headland",point(-26,27,18),point(-110,4)),
  ];
  for (const [i,s] of [52,198,371].entries())
    poses.push(camera("control"+(i+1),sea(s,-42,17),point(s+18,10)));
  return {route:coastRoute(build),poses,flight:baselinePoses.Coast[0]};
}

function freeze({route,poses,flight}) {
  const distance=[0];
  for (let i=1;i<route.length;i++) distance.push(distance[i-1]+length(route[i-1],route[i]));
  const metres=distance.at(-1);
  assert.ok(metres>=149);
  const point=s=>{
    const j=distance.findIndex(d=>d>=s);
    if (j===0) return route[0];
    if (j<0) return route.at(-1);
    return mix(route[j-1],route[j],(s-distance[j-1])/(distance[j]-distance[j-1]));
  };
  const frames=route.map((ground,i)=>{
    const s=distance[i], a=point(s-5), b=point(s+15);
    const factor=14/length(a,b);
    const position=shift(ground,eye);
    const target=position.map((v,k)=>v+(b[k]-a[k])*factor);
    target[1]-=2.2;
    return {s,position,target};
  });
  for(const [i,id] of ["start","half","end"].entries()) {
    const {position,target}=frames[Math.round(i*(frames.length-1)/2)];
    poses.push(camera(id,position,target));
  }
  for(const p of [...poses, ...frames]) assert.ok([...p.target,...p.position].every(Number.isFinite));
  return {metres,flight,poses,frames};
}
const plan={eye,fov:44,scenes:{}};
for(const [name,make] of [["Hills",hills],["Coast",coast]]) {
  const scene=freeze(make(await load(name)));
  console.log(name,scene.metres,scene.poses.map(p=>[p.id,...p.position.map(Math.round)]));
  plan.scenes[name]=scene;
}
await writeFile(join(run,"cameras.json"),JSON.stringify(plan,null,2),{flag:"wx"});
