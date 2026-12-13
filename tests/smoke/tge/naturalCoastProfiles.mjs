import { loadCoast, sampler,range } from "./naturalCoastSections.mjs";
import { terrainHeightAtSmooth, terrainHeightAt, terrainLayerWeightsAt } from "../../../src/engine/terrain/terrainHeightQuery.ts";
import { join } from "node:path";
import { readFileSync,writeFileSync } from "node:fs";
const root=process.argv[2];
const json=p=>JSON.parse(readFileSync(join(root,p)));
const round=x=>Math.round(x*1000)/1000;
function surface(id) {
  const b=loadCoast(join(root,id)), {def,tiles}=b;
  const lookup={tile:(x,z)=>tiles.get(x+"_"+z)};
  const sand=def.layers.findIndex(l=>l.id==="seabed"),rock=def.layers.findIndex(l=>l.id==="rock");
  const h=(x,z)=>terrainHeightAt(def,lookup,x,z);
  function scan(point) {
    const height=[],beach=[],stone=[];
    for(let i=-60;i<=180;i++) {
      const p=point(i/2);
      const w=terrainLayerWeightsAt(def,lookup,...p);
      if(!w) throw Error("sample outside "+id);
      height.push(round(terrainHeightAtSmooth(def,lookup,...p)));
      beach.push(round(w[sand]));stone.push(round(w[rock]));
    }
    return {height,sand:beach,rock:stone};
  }
  return {h,scan,shore:def.geology.coast && sampler(b)};
}
const result={};
const orig=surface("U").shore;
const sites=json("U/sections.json").profiles;
for(const id of ["U","C","D","E"]) {
  const {scan,shore}=surface(id);
  result[id]=sites.map(({s,kind})=>({s,kind,shift:round(shore.at(s).shift-orig.at(s).shift),
    matched:scan(d=>shore.shore(s,d)),fixed:scan(d=>orig.shore(s,d))}));
}
const [x,north]=json("I/starter/content/levels/Coast/Coast.worldbrief.json").data.terrain.island.headland.center;
const heights={},initial=[];
for(const id of ["I","J","K","L"]) {
  const {h,scan}=surface(id);
  result[id]=[];
  const rows=[];
  for(let angle=0;angle<360;angle+=3) {
    const u=Math.cos(angle*Math.PI/180),v=Math.sin(angle*Math.PI/180);
    const p=r=>[x+u*r,-north+v*r];
    let r=0;
    while(r<145 && h(...p(r))>0) r+=.5;
    if(r>=145 || r<10) continue;
    const a=h(...p(r-.5)),b=h(...p(r));
    const shore=r-.5+.5*a/(a-b);
    if(id==="I") initial[angle]=shore;
    if(!initial[angle]) continue;
    const matched=scan(d=>p(shore-d)),fixed=scan(d=>p(initial[angle]-d));
    const top=Math.max(...matched.height.slice(60,151));
    const setback=(matched.height.findIndex((h,i)=>i>=60 && h>=top*.9)-60)/2;
    const platform=matched.height.slice(60).findIndex(h=>h>=2)/2;
    const shift=round(initial[angle]-shore);
    rows.push({angle,shift,top,setback,platform,h30:matched.height[120],depth:-matched.height[0],
      sand:matched.sand[70],rock:matched.rock[70]});
    if(angle%30===0) result[id].push({s:angle,kind:"cape",shift,matched,fixed});
  }
  heights[id]={n:rows.length,...Object.fromEntries(Object.keys(rows[0]).slice(1).map(k=>[k,range(rows.map(r=>r[k]))]))};
  console.log(id,heights[id]);
}
const common=result.I.filter(p=>["J","K","L"].every(id=>result[id].some(q=>q.s===p.s)));
for(const id of ["I","J","K","L"]) result[id]=result[id].filter(p=>common.some(q=>q.s===p.s));
writeFileSync(join(root,"profiles.json"),JSON.stringify({result,heights}));
