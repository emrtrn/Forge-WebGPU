import { mixRiverPaint, type RiverPaintLayers } from "../../terrain/riverGround.ts";
import { quantizeTerrainWeights } from "../../terrain/terrainEdit.ts";
import type { TerrainTileData, WorldTerrainDef } from "../../terrain/terrainTypes.ts";
import type { BriefTerrain } from "../briefTerrain.ts";
import { oceanBeachWeight } from "../island.ts";
import { riverPaintAt } from "../riverPaint.ts";
import { RIVER_LIP_MARGIN, riverShapeAt } from "../riverShape.ts";

/** A bank's soil is narrower than the grid: one reading a vertex would string it into beads. */
const TAPS = [-1 / 3, 0, 1 / 3];

/** Lays the version 2 river beds over the finished land paint, once the roads and pads are down. */
export function paintRiverBed(def: WorldTerrainDef, tiles: ReadonlyMap<string, TerrainTileData>, ground: BriefTerrain, seed: number, names: RiverPaintLayers, face: (x: number, z: number) => number = () => 0): void {
  const layers = names.map(name => def.layers.findIndex(({ id }) => id === name));
  if (!ground.riverSample || layers.slice(0, 3).some(layer => layer < 0)) return;
  const base = new Array<number>(def.layers.length);
  for (const tile of tiles.values()) {
    const at = (vertex: number, layer: number) => Math.floor(layer / 4) * tile.size * tile.size * 4 + vertex * 4 + layer % 4;
    for (let j = 0; j < tile.size; j++) for (let i = 0; i < tile.size; i++) {
      const x = def.origin[0] + (tile.x * def.tileQuads + i) * def.spacing, z = def.origin[2] + (tile.z * def.tileQuads + j) * def.spacing;
      const point = ground.riverSample(x, z), shape = point?.hit.course.shape;
      if (!point || !shape || point.hit.distance > point.hit.halfBed + point.hit.bank + RIVER_LIP_MARGIN) continue;
      // A mouth keeps the shore it opens into.
      const lake = ground.lake(x, z);
      if (lake && lake.inside > 0 || ground.ocean && oceanBeachWeight(ground.ocean, x, z) > 0) continue;
      let gravel = 0, sand = 0, earth = 0;
      for (const dz of TAPS) for (const dx of TAPS) {
        const u = x + dx * def.spacing, v = z + dz * def.spacing;
        const near = dx || dz ? ground.riverSample(u, v) : point, bed = near?.hit.course.shape;
        if (!near || !bed) continue;
        const share = riverPaintAt(riverShapeAt(bed, near.along), u, v, near.across, near.height - near.hit.surface, seed);
        const part = (1 - face(u, v)) / 9;
        gravel += share.gravel * part;
        sand += share.sand * part;
        earth += share.earth * part;
      }
      if (!(gravel + sand + earth)) continue;
      const vertex = j * tile.size + i;
      for (let layer = 0; layer < base.length; layer++) base[layer] = tile.weights[at(vertex, layer)]! / 255;
      quantizeTerrainWeights(mixRiverPaint(base, [gravel, sand, earth], layers)).forEach((weight, layer) => { tile.weights[at(vertex, layer)] = weight; });
    }
  }
}
