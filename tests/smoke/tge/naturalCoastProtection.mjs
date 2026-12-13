// Check actual protected terrain samples, including the outlet. Fresh control only.
import assert from "node:assert/strict";
import { join,resolve } from "node:path";
import { readFile,writeFile } from "node:fs/promises";
import { REPO_ROOT } from "../renderPaths.ts";
import { prepareStarter } from "./shared.mjs";
import { runRandomWorld } from "../../../tools/world/randomWorldRun.ts";
import { loadCoast } from "./naturalCoastSections.mjs";
import { fingerprint } from "./naturalPrepare.mjs";
import { createClearance } from "../../../src/engine/worldbuilder/geologyLandforms.ts";
import { briefWorldBounds } from "../../../src/engine/worldbuilder/worldBrief.ts";
import { terrainTileLayerWeight as weight } from "../../../src/engine/terrain/terrainTypes.ts";
const root=resolve(process.argv[2],"Control2");
const gen=JSON.parse(await readFile(join(root,"generation.json")));
const {projectRoot,run}=await prepareStarter("sandy-control-");
const {build}=await runRandomWorld({engineRoot:REPO_ROOT,projectRoot,world:gen.scenes[0].world,out:"content/levels/Coast"});
assert.deepEqual(fingerprint(build),gen.control);
const {def,tiles}=loadCoast(root);
const brief=JSON.parse(await readFile(join(root,"starter/content/levels/Coast/Coast.worldbrief.json"))).data;
const {ocean,...land}=build.ground;
const clear=createClearance(brief,land,briefWorldBounds(brief));
const mouth=land.courses.find(k=>k.water.outlet==="ocean").points.at(-1);
const groups={};
for(const t of tiles.values()) {
  const other=build.tiles.get(t.x+"_"+t.z);
  for(let k=0;k<t.size*t.size;k++) {
    if(k%t.size===t.size-1||Math.floor(k/t.size)===t.size-1) continue;
    const x=def.origin[0]+(t.x*def.tileQuads+k%t.size)*def.spacing;
    const z=def.origin[2]+(t.z*def.tileQuads+Math.floor(k/t.size))*def.spacing;
    const query=(name,include)=>{
      if(!include) return;
      const r=groups[name]??={n:0,changedHeight:0,changedPaint:0,maxHeight:0,maxPaint:0};
      const delta=Math.abs(t.heights[k]-other.heights[k]);
      const paint=Math.max(...def.layers.map((_,l)=>Math.abs(weight(t,l,k)-weight(other,l,k))));
      r.n++; if(delta) r.changedHeight++; if(paint) r.changedPaint++;
      r.maxHeight=Math.max(delta,r.maxHeight);r.maxPaint=Math.max(paint,r.maxPaint);
    };
    query("protected",Math.max(Math.abs(x),Math.abs(z))<496 && clear(x,z)<=0);
    query("mouth",Math.hypot(x-mouth[0],z-mouth[1])<=35);
    query("settlement",brief.settlements.some(a=>Math.hypot(x-a.center[0],z+a.center[1])<a.radius*.6));
    query("lake",!!land.lake(x,z));
  }
}
console.log({run,groups});
await writeFile(join(root,"protection.json"),JSON.stringify({run,groups,mouth},null,2));
