// Full-density instance counts, before streaming, LOD and camera culling.
import assert from "node:assert/strict";
import { cp, readFile, readdir, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { decodeTerrainTile } from "../../../src/engine/terrain/terrainTileCodec.ts";
import { TerrainTileMap } from "../../../src/engine/terrain/terrainHeightQuery.ts";
import { terrainTileLayerWeight } from "../../../src/engine/terrain/terrainTypes.ts";
import { foliageRuleParamsOf, foliageStandReach, foliageTypeParamsOf } from "../../../src/engine/foliage/foliageAsset.ts";
import { foliageFormationRegion } from "../../../src/engine/foliage/foliageCellGenerator.ts";
import { generateFoliageCell, foliageRuleDensity, worldTerrainFoliageSurface } from "../../../src/engine/foliage/proceduralFoliage.ts";
import { foliageFullCellSize, foliageRingCellSize } from "../../../src/engine/world/foliageRing.ts";
import { REPO_ROOT } from "../renderPaths.ts";
import { digest, prepareStarter } from "./shared.mjs";
import { treeCover } from "./naturalCanopy.mjs";

const run=import.meta.main?resolve(process.argv[2]):null;
const json=async file=>JSON.parse(await readFile(file));
const {baseline,scenes,packs}=run?await json(join(run,"generation.json")):{};
if(run) assert.equal(scenes[1].name,"Mix");
const pack=join(REPO_ROOT,"content/packs/starter");
const types=new Map();
for(const file of await readdir(pack,{recursive:true})) if (file.endsWith(".foliagetype.json")) {
  const type=await json(join(pack,file));
  types.set(type.id,type);
}
export async function inspect(dir,name) {
  const root=join(dir,"starter/content/levels",name);
  const def=(await json(join(root,"terrain/terrain.terrain.json"))).data;
  const rules=(await json(join(root,"level.json"))).actors.flatMap(a=>a.components.foliage?.rules??[]);
  assert.equal(rules.length,74);
  const tiles=new TerrainTileMap();
  let forest=0,rock=0,soil=0,samples=0;
  for(const {key} of def.tiles) {
    const tile=decodeTerrainTile(await readFile(join(root,"terrain/terrain.tiles",key+".tile.bin")));
    tiles.set(tile);
    for(let j=0;j<tile.size;j++) for(let i=0;i<tile.size;i++) {
      const k=j*tile.size+i;
      let sum=0;
      for(let l=0;l<tile.layerCount;l++) sum+=terrainTileLayerWeight(tile,l,k);
      assert.ok(Math.abs(sum-1)<1e-6);
      if(i===tile.size-1 || j===tile.size-1) continue;
      samples++;
      forest+=Number(terrainTileLayerWeight(tile,1,k)>=.5);
      rock+=terrainTileLayerWeight(tile,2,k);
      soil+=terrainTileLayerWeight(tile,3,k);
    }
  }
  const surface=worldTerrainFoliageSurface(def,tiles);
  const totals={adult:0,young:0,bush:0,herb:0}, edge={...totals}, perRule={};
  const canopy=treeCover(pack);
  for(const entry of rules) {
    const rule=foliageRuleParamsOf(entry), data=types.get(entry.foliageType);
    assert.ok(data,entry.id);
    const type=foliageTypeParamsOf(data), reach=foliageStandReach(entry.stand);
    const size=reach ? foliageFullCellSize(reach.cullEnd) : foliageRingCellSize(data.cullEnd,foliageRuleDensity(rule));
    const tree=entry.id.startsWith("grove-")&&!entry.id.includes("bush")&&!entry.id.includes("grass");
    if(tree) await canopy.load(data);
    const group=tree?(entry.id.includes("young")?"young":"adult"):entry.id.includes("bush")?"bush":"herb";
    let count=0;
    for(let z=Math.floor(-512/size);z*size<512;z++) for(let x=Math.floor(-512/size);x*size<512;x++){
      const batch=generateFoliageCell(rule,type,surface,{cellX:x,cellZ:z,cellSize:size,keepFraction:1,
        ...foliageFormationRegion(def.geology,rule,x*size,z*size,size)});
      count+=batch.count;
      if(group==="herb") continue;
      for(let i=0;i<batch.count*16;i+=16) {
        const m=batch.matrices, u=m[i+12], v=m[i+14];
        const w=surface.layerWeightAt("forest",u,v);
        if(w>.08 && w<.5) edge[group]++;
        if(!tree) continue;
        canopy.add(data,m,i);
      }
    }
    totals[group]+=count;
    perRule[entry.id]=count;
  }
  const summary={forest:forest/samples,rock:rock/samples,soil:soil/samples,canopy:canopy.fraction(),
    totals,margin:{adult:edge.adult,young:edge.young,bush:edge.bush},modules:def.geology.formations.length};
  console.log(name,summary);
  return {...summary,perRule};
}
// A separate copy keeps the linked paint, models and seeds. Scale the
// densities of whole stands together so their non-overlapping slots survive.
async function matchBudget() {
  const {mix,linked}=await json(join(run,"plants.json"));
  const {run:out,projectRoot}=await prepareStarter("budget-");
  console.log(out);
  const scene=structuredClone(scenes[0]);
  const folder=scene.levels.covered;
  const path=join(projectRoot,folder);
  await cp(join(run,"starter",folder),path,{recursive:true,errorOnExist:true,force:false});
  const level=await json(join(path,"level.json"));
  const rules=level.actors.flatMap(a=>a.components.foliage?.rules??[]);
  const trees=t=>t.adult+t.young;
  const bush=mix.totals.bush/linked.totals.bush;
  const tree=trees(mix.totals)/trees(linked.totals);
  for(const r of rules) {
    if(r.id.includes("bush")) r.density*=bush;
    else if(r.id.startsWith("grove-") && !r.id.includes("grass")) r.density*=tree;
  }
  await writeFile(join(path,"level.json"),JSON.stringify(level,null,2));
  const matched=await inspect(out,"Hills");
  const meta={parent:run,packs,scenes:[{name:"Hills",levels:{covered:folder},world:scene.world}],
    factors:{bush,tree},ruleHash:digest(JSON.stringify(rules)),matched};
  await writeFile(join(out,"generation.json"),JSON.stringify(meta,null,2));
  await cp(join(run,"cameras.json"),join(out,"cameras.json"));
}
if (run && process.argv[3]==="--match") {
  await matchBudget();
} else if(run) {
  const before=await inspect(baseline,"Hills");
  const mix=await inspect(run,"Mix");
  const linked=await inspect(run,"Hills");
  await writeFile(join(run,"plants.json"),JSON.stringify({before,mix,linked},null,2));
}
