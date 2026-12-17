import assert from "node:assert/strict";
import { test } from "vitest";
import { applyTerrainUndoPatches, createTerrainEditWorld } from "../terrain/terrainEdit.ts";
import { terrainHeightAt } from "../terrain/terrainHeightQuery.ts";
import { createFlatTerrainTile, tileKey, type WorldTerrainDef } from "../terrain/terrainTypes.ts";
import { createStairCutPatches } from "./stairCuts.ts";

test("the ground comes down to a flight of steps and stays where it is already lower or a road holds it", () => {
  const def: WorldTerrainDef = {
    schema: 1, type: "worldTerrain", name: "Steps", tileQuads: 32, spacing: 2, tilesX: 1, tilesZ: 1, origin: [0, 10, 0], heightMin: -64, heightMax: 64,
    layers: [{ id: "grass", name: "Grass", color: "#ffffff" }], tiles: [{ key: tileKey(0, 0), minHeight: 0, maxHeight: 0 }], collision: true,
  };
  const at = (world: ReturnType<typeof createTerrainEditWorld>, x: number, z: number): number => terrainHeightAt(def, { tile: () => world.tiles.get(tileKey(0, 0)) }, x, z)!;
  const cut = (low: number, high: number, hold?: (x: number, z: number) => number) => {
    const world = createTerrainEditWorld(def, [createFlatTerrainTile(def, 0, 0)]);
    applyTerrainUndoPatches(world, createStairCutPatches(world, [{ foot: [21, 31], head: [33, 37], width: 3, low, high }], hold ? { hold } : {}));
    return world;
  };
  // Land at 10, steps from 7 to 10: no tread's ground is above the flight's line.
  const world = cut(7, 10), run = Math.hypot(12, 6), along = [12 / run, 6 / run] as const;
  for (let s = 0.1; s < run; s += 0.5) for (const aside of [-1.4, 0, 1.4]) {
    const [x, z] = [21 + along[0] * s - along[1] * aside, 31 + along[1] * s + along[0] * aside];
    assert.ok(at(world, x, z) <= 7 + (3 * s) / run + 0.35, `${s.toFixed(1)}, ${aside}: ${at(world, x, z)}`);
  }
  assert.equal(at(world, 48, 50), 10);
  // A flight above the land leaves it alone; held ground stays.
  assert.equal(at(cut(10, 13), 27, 34), 10);
  assert.equal(at(cut(7, 10, () => 1), 22, 32), 10);
});
