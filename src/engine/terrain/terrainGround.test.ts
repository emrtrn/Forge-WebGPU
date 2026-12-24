import { expect, test } from "vitest";
import { createServices } from "../../core/index.ts";
import { actorId } from "../../core/level/testKit.ts";
import { groundTile, type GroundPatch } from "./terrainGround.ts";
import { createTerrainResidency } from "./terrainResidency.ts";
import { terrainHeightAt } from "./terrainHeightQuery.ts";
import { tileKey, terrainTileLayerWeight, type TerrainTileData } from "./terrainTypes.ts";
import { createFlatWorldTerrain } from "./worldTerrainCreate.ts";

/** Two by two tiles over ground that rises a quarter metre each metre along X; the middle is where all four meet. */
function slope() {
  const terrain = createFlatWorldTerrain({ name: "Slope", tilesX: 2, tilesZ: 2, tileQuads: 64, spacing: 1, baseHeight: 0 });
  for (const tile of terrain.tiles.values()) {
    tile.heights.forEach((_, index) => { tile.heights[index] = (tile.x * 64 + index % tile.size) / 4; });
  }
  const [x, datum, z] = terrain.def.origin;
  return { ...terrain, middle: [x + 64, z + 64] as const, height: (at: number) => datum + (at - x) / 4 };
}

const box = ([x, z]: readonly [number, number], half: number): GroundPatch["outline"] =>
  [[x - half, z - half], [x + half, z - half], [x + half, z + half], [x - half, z + half]];

const LOT = actorId("1"), OTHER = actorId("2");

test("a level lot across four tiles is flat inside, meets at the seams, and leaves the authored tiles alone", () => {
  const { def, tiles, middle, height } = slope();
  const before = new Map([...tiles].map(([key, tile]) => [key, tile.heights.slice()]));
  const level = height(middle[0]) + 1;
  const patches = [{ outline: box(middle, 4), height: level, layer: def.layers[1]!.id }];
  const made = new Map([...tiles].map(([key, tile]) => [key, groundTile(def, tile, patches)!.tile]));
  const lookup = { tile: (x: number, z: number) => made.get(tileKey(x, z)) };
  for (const [x, z] of [[0, 0], [-4, -4], [3.5, -2.2], [4, 4]]) {
    expect(terrainHeightAt(def, lookup, middle[0] + x!, middle[1] + z!)).toBeCloseTo(level, 4);
  }
  expect(terrainHeightAt(def, lookup, middle[0] + 7, middle[1])).toBeCloseTo(height(middle[0] + 7), 4);
  const [west, east] = [made.get("0_0")!, made.get("1_0")!];
  for (let z = 0; z <= 64; z += 1) expect(west.heights[z * 65 + 64]).toBe(east.heights[z * 65]);
  const corner = 64 * 65 + 64;
  expect(terrainTileLayerWeight(west, 1, corner)).toBe(1);
  expect(terrainTileLayerWeight(west, 0, corner)).toBe(0);
  expect(terrainTileLayerWeight(west, 0, 0)).toBe(1);
  for (const [key, tile] of tiles) expect(tile.heights).toEqual(before.get(key));
});

test("ground given back is the authored ground, also under what another actor changed there", () => {
  const { middle, height, ...document } = slope();
  const residency = createTerrainResidency(createServices());
  const dirty: string[][] = [];
  const authored = new Map(document.tiles);
  const place = residency.place({ actor: actorId("9"), component: "terrain", document, groundChanged: (tiles) => dirty.push([...tiles.keys()].sort()) });
  const at = (x: number) => residency.terrainHeightAt(middle[0] + x, middle[1])!;
  residency.ground.change(LOT, [{ outline: box(middle, 4), height: 30 }]);
  residency.ground.change(OTHER, [{ outline: box([middle[0] + 12, middle[1]], 4), height: 10 }]);
  expect([at(0), at(12)]).toEqual([30, 10]);
  expect(dirty).toEqual([["0_0", "0_1", "1_0", "1_1"], ["1_0", "1_1"]]);
  residency.ground.change(LOT, []);
  expect([at(0), at(12)]).toEqual([height(middle[0]), 10]);
  expect(document.tiles.get("0_0")).toBe(authored.get("0_0"));
  // A document can be shown by another World after this one.
  place.dispose();
  expect([...document.tiles.values()]).toEqual([...authored.values()]);
});

test("a streamed tile arrives with the changed ground, and with the authored one after it was given back", async () => {
  const { middle, height, ...full } = slope();
  const files = new Map(full.tiles);
  const document = { ...full, tiles: new Map<string, TerrainTileData>() };
  const residency = createTerrainResidency(createServices());
  const dirty: string[] = [];
  const place = residency.place({
    actor: actorId("9"), component: "terrain", document, clock: () => 0,
    fetch: async (key) => files.get(key)!, groundChanged: (tiles) => dirty.push(...tiles.keys()),
  });
  residency.ground.change(LOT, [{ outline: box(middle, 4), height: 30 }]);
  expect(dirty).toEqual([]);
  const stream = async (x: number) => {
    for (let i = 0; i < 12; i += 1) {
      place.update([{ position: [middle[0] + x, middle[1]] }], []);
      await new Promise((resolve) => setTimeout(resolve, 0));
    }
  };
  await stream(0);
  expect(residency.terrainHeightAt(middle[0], middle[1])).toBe(30);
  expect([...dirty].sort()).toEqual(["0_0", "0_1", "1_0", "1_1"]);
  await stream(2000);
  expect(document.tiles.size).toBe(0);
  residency.ground.change(LOT, []);
  dirty.length = 0;
  await stream(0);
  expect(residency.terrainHeightAt(middle[0], middle[1])).toBe(height(middle[0]));
  // The far map still shows the lot: whoever draws hears where.
  expect([...dirty].sort()).toEqual(["0_0", "0_1", "1_0", "1_1"]);
});
