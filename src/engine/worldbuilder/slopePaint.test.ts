import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "vitest";
import type { TerrainSpline, WorldTerrainDef } from "../terrain/terrainTypes.ts";
import { createFlatWorldTerrain } from "../terrain/worldTerrainCreate.ts";
import { normalizeGroundCover } from "./groundCover.ts";
import { COVERS } from "./randomWorld.ts";
import type { DitchRequest } from "./roadDitches.ts";
import { planRoadSlopes } from "./slopePaint.ts";

const cover = normalizeGroundCover(JSON.parse(readFileSync(COVERS.forest.slice(7), "utf8")).data).cover!;
const { open, forest, rock, pad, bed } = cover.roles;
const LAYERS = cover.layers.map(({ id }) => id);

/** A road along X on ground that climbs to +z: the cut is there, the fill on the other side. */
function painted({ rise = 0.5, paint = forest, bridge = false, parcel = false } = {}) {
  const flat = createFlatWorldTerrain({ name: "t", tilesX: 2, tilesZ: 2, tileQuads: 64, spacing: 2, baseHeight: 0, heightMin: -50, heightMax: 50 });
  const def = { ...flat.def, layers: LAYERS.map((id) => ({ ...flat.def.layers[0]!, id, name: id })) } as WorldTerrainDef;
  for (const tile of flat.tiles.values()) {
    tile.weights = new Uint8Array(2 * tile.size * tile.size * 4) as typeof tile.weights;
    const layer = LAYERS.indexOf(paint), at = Math.floor(layer / 4) * tile.size * tile.size * 4 + layer % 4;
    for (let i = 0; i < tile.size * tile.size; i++) tile.weights[at + 4 * i] = 255;
  }
  const road = { id: "a", coordinateSpace: "world", points: [-80, 80].map((x, i) => ({ id: `p${i}`, position: [x, 0, 0], width: 8, falloff: 4 })),
    segments: [{ id: "s", startPointId: "p0", endPointId: "p1", deform: { enabled: !bridge, flatten: true, raiseTerrain: true, lowerTerrain: true } }] } as unknown as TerrainSpline;
  const recipe = { plan: { roadGraph: { nodes: [], edges: [{ id: "e", roadClass: "collector" }] }, settlements: [], water: [] }, protectedRegions: [],
    generated: { parcels: parcel ? [{ polygon: [[-100, -100], [100, -100], [100, 100], [-100, 100]] }] : [], pads: [] }, generatedBy: { splines: { a: { stage: "roads", edge: "e" } }, placements: {} } };
  const input = { recipe, natural: (_: number, z: number) => rise * z, terrains: [{ id: "t", splines: [road] }] } as unknown as DitchRequest;
  const before = [...flat.tiles.values()].map(({ weights }) => weights.slice());
  const slopes = planRoadSlopes(def, flat.tiles, input, [road], cover, () => false, 3);
  slopes();
  const once = [...flat.tiles.values()].map(({ weights }) => weights.slice());
  // Nothing painted over it in between, so the second pass is a no-op.
  slopes();
  [...flat.tiles.values()].forEach(({ weights }, i) => assert.deepEqual(weights, once[i]));
  const share = (id: string, from: number, to: number): number => {
    const layer = LAYERS.indexOf(id);
    let sum = 0, count = 0;
    for (const tile of flat.tiles.values()) for (let j = 0; j < tile.size; j++) for (let i = 0; i < tile.size; i++) {
      const x = def.origin[0] + (tile.x * 64 + i) * 2, z = def.origin[2] + (tile.z * 64 + j) * 2, v = j * tile.size + i;
      let all = 0;
      for (let k = 0; k < LAYERS.length; k++) all += tile.weights[Math.floor(k / 4) * tile.size * tile.size * 4 + 4 * v + k % 4]!;
      assert.equal(all, 255);
      if (Math.abs(x) > 60 || z < from || z > to) continue;
      sum += tile.weights[Math.floor(layer / 4) * tile.size * tile.size * 4 + 4 * v + layer % 4]!; count++;
    }
    return sum / count / 255;
  };
  return { share, untouched: () => [...flat.tiles.values()].every(({ weights }, i) => weights.every((w, k) => w === before[i]![k])) };
}

test("a deep cut into a hillside shows rock, its fill earth and grass, and the forest goes on past them", () => {
  const { share } = painted();
  assert.ok(share(rock, 5, 8) > 0.6);
  assert.ok(share(rock, -8, -5) === 0 && share(pad, -8, -5) > 0.2 && share(open, -8, -5) > 0.1);
  assert.equal(share(forest, 14, 60), 1);
  assert.equal(share(forest, -60, -14), 1);
});

test("a low bank, a bridge, a parcel and a bed keep their paint", () => {
  for (const options of [{ rise: 0.1 }, { bridge: true }, { parcel: true }, { paint: bed }]) assert.ok(painted(options).untouched(), JSON.stringify(options));
});
