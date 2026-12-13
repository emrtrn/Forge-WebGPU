// Extend the domain only. Keep the local UV origin and every original height and paint sample.
// node tests/smoke/tge/naturalSurfaceMeters.mjs <surface-dir> U A
import assert from "node:assert/strict";
import { cp, mkdir, readFile, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { decodeTerrainTile, encodeTerrainTile } from "../../../src/engine/terrain/terrainTileCodec.ts";
import { buildTerrainGlobalAttributes, worldTerrainRenderSource } from "../../../src/engine/terrain/terrainRenderSource.ts";
import { encodeTerrainGlobalMap } from "../../../src/engine/terrain/terrainGlobalMapFile.ts";
import { terrainHeightAt } from "../../../src/engine/terrain/terrainHeightQuery.ts";

const root=resolve(process.argv[2]);
for(const id of process.argv.slice(3)) {
  assert.ok(["U","A"].includes(id));
  const source=join(root,id), run=source+"4";
  await mkdir(run);
  for(const file of ["starter","generation.json","cameras.json"]) {
    await cp(join(source,file),join(run,file),{recursive:true,filter:f=>!/[\\/]\.forge$/.test(f)});
  }
  const dir=join(run,"starter/content/levels/Hills-bare/terrain");
  const file=join(dir,"terrain.terrain.json");
  const terrain=JSON.parse(await readFile(file)), def=terrain.data;
  const tiles=new Map();
  const path=key=>join(dir,"terrain.tiles",key+".tile.bin");
  for(const {key} of def.tiles) tiles.set(key,decodeTerrainTile(await readFile(path(key))));
  assert.equal(tiles.size,64);
  def.tilesX=def.tilesZ=32;
  for(let z=0;z<32;z++) for(let x=0;x<32;x++) {
    if(x<8 && z<8) continue;
    const key=x+"_"+z;
    const base=tiles.get(Math.min(x,7)+"_"+Math.min(z,7));
    const t={...base,x,z,heights:base.heights.slice(),weights:base.weights.slice()};
    const n=t.size, count=n*n;
    for(let i=0;i<count;i++) {
      const k=(x<8?i%n:n-1)+(z<8?Math.floor(i/n):n-1)*n;
      t.heights[i]=base.heights[k];
      for(let offset=0;offset<t.weights.length;offset+=count*4) {
        for(let c=0;c<4;c++) t.weights[offset+i*4+c]=base.weights[offset+k*4+c];
      }
    }
    def.tiles.push({key,minHeight:Math.min(...t.heights),maxHeight:Math.max(...t.heights)});
    tiles.set(key,t);
    await writeFile(path(key),encodeTerrainTile(t,t));
  }
  await writeFile(file,JSON.stringify(terrain,null,2));
  await writeFile(join(dir,"terrain.global.bin"),encodeTerrainGlobalMap(def,buildTerrainGlobalAttributes(worldTerrainRenderSource(def,tiles))));
  // Horizontal 1 m, nine points draped on the terrain, projected in the HTML panel.
  const scene=JSON.parse(await readFile(join(run,"cameras.json"))).scenes.Hills;
  const marks={};
  for(const {id,target:[x,,z]} of scene.poses.filter(p=>["meadow","earth","basalt"].includes(p.id))) {
    marks[id]=Array.from({length:9},(_,i)=>{
      const u=x-.5+i/8;
      return [u,terrainHeightAt(def,{tile:(a,b)=>tiles.get(a+"_"+b)},u,z),z];
    });
  }
  await writeFile(join(run,"marks.json"),JSON.stringify(marks));
  console.log(id,tiles.size,def.tilesX*def.tileQuads*def.spacing);
}
