// node tests/smoke/tge/naturalSurface.mjs <cover-run> <new-surface-dir> U A B1 B2
// Each variant owns a project. Only the material references in the three terrain definitions change.
import assert from "node:assert/strict";
import { cp, mkdir, readFile, readdir, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { decodeTerrainTile } from "../../../src/engine/terrain/terrainTileCodec.ts";
import { terrainHeightAt, terrainLayerWeightsAt } from "../../../src/engine/terrain/terrainHeightQuery.ts";
import { TERRAIN_MAX_LAYERS } from "../../../src/engine/terrain/terrainTypes.ts";
import { terrainLayerScale } from "../../../src/render/resources/terrains.ts";
import { packHashes } from "./naturalPrepare.mjs";
import { digest } from "./shared.mjs";

const read = async path => JSON.parse(await readFile(path));
const save = (path, data) => writeFile(path, JSON.stringify(data, null, 2));
const guid = name => "ast_" + digest("hills-surface/" + name).slice(0,32);
const [source, root, ...variants] = process.argv.slice(2).map((v,i)=>i<2?resolve(v):v);
const { packs, scenes } = await read(join(source,"generation.json"));
assert.deepEqual(await packHashes(), packs);
const scene = scenes.find(s => s.name === "Hills");
const {covered, bare, rock} = scene.levels;
const levels = {bare, rock, covered};
const plan = await read(join(source,"cameras.json"));
const cameras = { ...plan, scenes: {Hills:plan.scenes.Hills} };
const folder = join(source,"starter",bare,"terrain");
const def = (await read(join(folder,"terrain.terrain.json"))).data;
assert.deepEqual([def.spacing,def.tilesX,def.tilesZ,def.tileQuads,TERRAIN_MAX_LAYERS],[2,8,8,64,8]);
const tiles = new Map();
for(const {key} of def.tiles) tiles.set(key,decodeTerrainTile(await readFile(join(folder,"terrain.tiles",key+".tile.bin"))));
const lookup = {tile:(x,z)=>tiles.get(x+"_"+z)};
const h = (x,z)=>terrainHeightAt(def,lookup,x,z);
const weights = (x,z)=>terrainLayerWeightsAt(def,lookup,x,z);
// Find painted examples near the route without moving any models or changing weights.
const samples = [];
for(let z=314;z<427;z+=2) for(let x=-50;x<55;x+=2) {
  const [meadow,forest,rock,dirt] = weights(x,z);
  const dx=(h(x+1,z)-h(x-1,z))/2, dz=(h(x,z+1)-h(x,z-1))/2;
  const slope=Math.hypot(dx,dz);
  samples.push({x,z,meadow,forest,rock,dirt,slope,dx,dz});
}
const best = score => samples.reduce((a,b)=>score(b)>score(a)?b:a);
const picks = {
  meadow:best(p=>p.meadow-p.slope*.3-.002*Math.hypot(p.x-20,p.z-390)),
  earth:best(p=>p.dirt-.15*p.slope),
  basalt:best(p=>p.rock-.12*p.slope),
  steep:best(p=>Math.min(p.slope,1.35)+p.rock*.45+p.dirt*.35-p.forest)
};
for (const [id,{x,z,dx,dz,slope}] of Object.entries(picks)) {
  const steep=id==="steep";
  const a=steep?x-3*dx/slope:x, b=steep?z-3*dz/slope:z+1.4;
  cameras.scenes.Hills.poses.push({id,position:[a,h(a,b)+1.65,b],target:[x,h(x,z),z]});
}
// A second view of the original first stop, looking down at the roots.
const start=cameras.scenes.Hills.poses.find(p=>p.id==="start").position;
cameras.scenes.Hills.poses.push({id:"roots",position:start,target:[start[0]-.6,start[1]-1.45,start[2]-1.45]});
const specs = {U:null,A:[8,8,8],B1:[3.8,3.3,7.5],B2:[2.3,2.15,4.6]};
const names=["meadow","earth","rock"];
for(const variant of variants) {
  assert.match(variant,/^[A-Z][0-9]?$/);
  const run=join(root,variant);
  const spec=variant in specs?specs[variant]:await read(join(root,variant+".json"));
  await mkdir(run);
  const project=join(run,"starter");
  await cp(join(source,"starter"),project,{recursive:true,filter:file=>!/[\\/]\.forge(?:-[^\\/]+)?$/.test(file)
    && !/[\\/]levels[\\/](Mix|Hills-clay)/.test(file)});
  const manifest=join(project,"forge.project.json");
  await save(manifest,{...await read(manifest),startLevel:covered});
  const materials=join(project,"content","Surface");
  await mkdir(materials);
  const remap=new Map(), scales={};
  for(const [i,name] of names.entries()) {
    const file="lt-"+name+".material.json";
    const mat=await read(join("content/packs/starter/starter-content/Materials",file));
    if(spec) {
      remap.set(mat.id,guid(file));
      mat.id=guid(file);
      mat.terrainMetersPerRepeat=variant==="A"?8:(spec.periods??spec)[i]*mat.uvTiling[0];
      const baseId=mat.baseColorTexture;
      for(const slot of spec.maps??[]) {
        const asset=name+"-"+slot+".png";
        await cp(join(root,spec.source,asset),join(materials,asset));
        await save(join(materials,asset+".meta.json"),{schema:"forge.assetMeta/1",id:guid(asset),type:"forge.texture@2",
          license:name==="rock"?"LicenseRef-forge-unverified":"LicenseRef-forge-project",
          source:{origin:"Hills 91 surface study from starter "+baseId,author:"",url:""},import:{anisotropy:8,mipmaps:true}});
        mat[slot]=guid(asset);
      }
      await save(join(materials,file),mat);
    }
    scales[name]=[1024,4096].map(width=>1/terrainLayerScale(width,mat.terrainMetersPerRepeat,mat.uvTiling)[0]);
    if(spec) assert.equal(...scales[name]);
  }
  const hashes={};
  for(const level of Object.values(levels)){
    const file=join(level,"terrain/terrain.terrain.json");
    const terrain=await read(join(project,file));
    for(const layer of terrain.data.layers) if(remap.has(layer.material)) layer.material=remap.get(layer.material);
    if(spec) await save(join(project,file),terrain);
    const entries=[];
    for(const f of await readdir(join(project,level),{recursive:true,withFileTypes:true})){
      if(!f.isFile() || f.name==="terrain.terrain.json") continue;
      const path=join(f.parentPath,f.name).slice(project.length+1);
      const hash=digest(await readFile(join(project,path)));
      assert.equal(hash,digest(await readFile(join(source,"starter",path))));
      entries.push([path,hash]);
    }
    hashes[level]=digest(JSON.stringify(entries.sort()));
  }
  await save(join(run,"cameras.json"),cameras);
  await save(join(run,"generation.json"),{baseline:source,packs,scenes:[{name:"Hills",levels}],spec,scales,picks,hashes});
  console.log(variant,scales);
}
console.log(picks);
