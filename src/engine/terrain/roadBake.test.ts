import assert from "node:assert/strict";
import { test } from "vitest";
import { ROAD_BAKE_PARTS, roadBakeOrder } from "./roadBake.ts";
import { applyTerrainUndoPatches, createTerrainEditWorld, type TerrainEditWorld } from "./terrainEdit.ts";
import { terrainHeightAt } from "./terrainHeightQuery.ts";
import { createTerrainPadPatches } from "./terrainPads.ts";
import { createTerrainSplinePatches, type WorldTerrainSpline } from "./terrainSplines.ts";
import { createFlatTerrainTile, tileKey, type TerrainTileData, type WorldTerrainDef } from "./terrainTypes.ts";

function flatWorld(): TerrainEditWorld {
  const def: WorldTerrainDef = {
    schema: 1, type: "worldTerrain", name: "Roads", tileQuads: 32, spacing: 2, tilesX: 2, tilesZ: 2, origin: [0, 0, 0], heightMin: -256, heightMax: 256,
    layers: [{ id: "ground", name: "Ground", color: "#ffffff" }], tiles: [], collision: true,
  };
  const tiles: TerrainTileData[] = [];
  for (let z = 0; z < 2; z++) for (let x = 0; x < 2; x++) {
    tiles.push(createFlatTerrainTile(def, x, z));
    def.tiles.push({ key: tileKey(x, z), minHeight: 0, maxHeight: 0 });
  }
  return createTerrainEditWorld(def, tiles);
}

function road(id: string, points: [number, number, number][]): WorldTerrainSpline {
  return {
    coordinateSpace: "world", id, name: id,
    points: points.map((position, i) => ({ id: `p${i}`, position, width: 9, falloff: 3 })),
    segments: points.slice(1).map((_, i) => ({ id: `s${i}`, startPointId: `p${i}`, endPointId: `p${i + 1}`, deform: { enabled: true, flatten: true, raiseTerrain: true, lowerTerrain: true } })),
  };
}

// A road climbing 1 in 10, and a level branch that ends at its edge, on the road's own height there.
const main = road("main", [[10, 1, 64], [64, 6.4, 64], [118, 11.8, 64]]);
const branch = road("branch", [[64, 6.4, 68.5], [64, 6.4, 110]]);

function bake(splines: readonly WorldTerrainSpline[]): TerrainEditWorld {
  const world = flatWorld();
  for (const part of ROAD_BAKE_PARTS) for (const spline of splines) {
    applyTerrainUndoPatches(world, createTerrainSplinePatches(world, spline, part === "ends" ? "deform" : "both", { part }));
  }
  return world;
}
const heightAt = (world: TerrainEditWorld, x: number, z: number): number => terrainHeightAt(world.def, { tile: (tx, tz) => world.tiles.get(tileKey(tx, tz)) }, x, z)!;

test("a road keeps its slope past the end of a branch, whichever of them is written first", () => {
  for (const splines of [[main, branch], [branch, main]]) {
    const order = roadBakeOrder(splines, ({ id }) => (id === "main" ? 1 : 0));
    assert.deepEqual(order.map(({ id }) => id), ["branch", "main"]);
    const world = bake(order);
    for (let x = 52; x <= 76; x += 2) for (const z of [60, 64, 68]) assert.ok(Math.abs(heightAt(world, x, z) - x / 10) < 1e-3, `${x},${z}`);
    assert.ok(Math.abs(heightAt(world, 64, 90) - 6.4) < 1e-3);
    // The cap past the road's loose end is still there.
    assert.ok(Math.abs(heightAt(world, 64, 112) - 6.4) < 1e-3);
  }
});

test("a road that ends at another's side is baked before it, also when it ranks higher", () => {
  assert.deepEqual(roadBakeOrder([main, branch], ({ id }) => (id === "main" ? 0 : 1)).map(({ id }) => id), ["branch", "main"]);
  // Two ends at one node go on as one road: the rank decides.
  const on = road("on", [[118, 11.8, 64], [118, 11.8, 110]]);
  assert.deepEqual(roadBakeOrder([on, main], ({ id }) => (id === "on" ? 1 : 0)).map(({ id }) => id), ["main", "on"]);
});

test("a pad leaves held ground alone and blends into what is left", () => {
  const pad = { polygon: [[20, 20], [40, 20], [40, 40], [20, 40]] as [number, number][], height: 5, falloff: 4 };
  const bakePad = (hold?: (x: number, z: number) => number): TerrainEditWorld => {
    const world = flatWorld();
    applyTerrainUndoPatches(world, createTerrainPadPatches(world, [pad], hold ? { hold } : {}));
    return world;
  };
  const free = bakePad(), held = bakePad((x) => (x >= 42 ? 1 : x >= 38 ? 0.5 : 0));
  assert.ok(heightAt(free, 42, 30) > 1);
  assert.equal(heightAt(held, 42, 30), 0);
  assert.equal(heightAt(held, 40, 30), 5);
  assert.equal(heightAt(held, 18, 30), heightAt(free, 18, 30));
});
