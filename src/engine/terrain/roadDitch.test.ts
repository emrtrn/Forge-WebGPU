import assert from "node:assert/strict";
import { test } from "vitest";
import { applyTerrainUndoPatches, createTerrainEditWorld } from "./terrainEdit.ts";
import { terrainHeightAt, terrainLayerWeightsAt } from "./terrainHeightQuery.ts";
import { normalizeTerrainSplines } from "./terrainSplineData.ts";
import { createTerrainSplinePatches } from "./terrainSplines.ts";
import { createFlatTerrainTile, tileKey, type WorldTerrainDef, type WorldTerrainSpline } from "./terrainTypes.ts";

test("a ditch lies beside the road on its own side, runs out at its ends and digs the same again", () => {
  const def: WorldTerrainDef = {
    schema: 1, type: "worldTerrain", name: "Ditch", tileQuads: 64, spacing: 1, tilesX: 1, tilesZ: 1, origin: [0, 10, 0], heightMin: -64, heightMax: 64,
    layers: [{ id: "grass", name: "Grass", color: "#ffffff" }], tiles: [{ key: tileKey(0, 0), minHeight: 0, maxHeight: 0 }], collision: true,
  };
  const world = createTerrainEditWorld(def, [createFlatTerrainTile(def, 0, 0)]);
  const deform = { enabled: true, flatten: true, raiseTerrain: true, lowerTerrain: true };
  // Along +x, 2 m below the land; the mesh's +X there is -z.
  const road: WorldTerrainSpline = {
    coordinateSpace: "world", id: "road",
    points: [8, 24, 40, 56].map((x, i) => ({ id: `p${i}`, position: [x, 8, 32], width: 6, falloff: 3 })),
    segments: [[0, 1], [1, 1], [1, 0]].map(([a, b], i) => ({
      id: `s${i}`, startPointId: `p${i}`, endPointId: `p${i + 1}`,
      deform: { ...deform, ditches: [{ side: 1, width: [4 * a!, 4 * b!], depth: [0.4 * a!, 0.4 * b!] }] },
    })),
  };
  assert.deepEqual(normalizeTerrainSplines([road]), [road]);
  const bake = (): void => { applyTerrainUndoPatches(world, createTerrainSplinePatches(world, road, "deform", { part: "body" })); };
  const at = (x: number, z: number): number => terrainHeightAt(def, { tile: () => world.tiles.get(tileKey(0, 0)) }, x, z)!;
  bake();
  assert.ok(Math.abs(at(32, 32) - 8) < 1e-3 && Math.abs(at(32, 29) - 8) < 1e-3, "the road keeps its level");
  assert.ok(Math.abs(at(32, 27) - 7.6) < 1e-3, `the trough: ${at(32, 27)}`);
  assert.ok(Math.abs(at(32, 25) - 8) < 1e-3 && at(32, 23) > 8.5 && Math.abs(at(32, 21) - 10) < 1e-3, "the bank starts past it");
  assert.ok(at(32, 37) > 8.5 && Math.abs(at(32, 39) - 10) < 1e-3, "the other side has only the road's bank");
  assert.ok(Math.abs(at(8, 27) - at(8, 37)) < 1e-3, "it has run out at the road's end");
  bake();
  for (let x = 9; x < 56; x += 1) for (const z of [29, 35]) assert.ok(Math.abs(at(x, z) - 8) < 1e-3, `the road's own ground at ${x}, ${z}: ${at(x, z)}`);
  // A second bake moves only the banks, as it does without a ditch.
  assert.ok(Math.abs(at(32, 27) - 7.6) < 1e-3);
  assert.throws(() => normalizeTerrainSplines([{ ...road, segments: [{ ...road.segments[0]!, deform: { ...deform, ditches: [{ side: 0, width: [1, 1], depth: [1, 1] }] } }] }]), /side must be/);
});

test("a ditch's end leaves the road's ground alone where the road turns there", () => {
  const def: WorldTerrainDef = {
    schema: 1, type: "worldTerrain", name: "Ditch", tileQuads: 64, spacing: 1, tilesX: 1, tilesZ: 1, origin: [0, 10, 0], heightMin: -64, heightMax: 64,
    layers: [{ id: "grass", name: "Grass", color: "#ffffff" }], tiles: [{ key: tileKey(0, 0), minHeight: 0, maxHeight: 0 }], collision: true,
  };
  const world = createTerrainEditWorld(def, [createFlatTerrainTile(def, 0, 0)]);
  const deform = { enabled: true, flatten: true, raiseTerrain: true, lowerTerrain: true };
  // It turns towards the ditch's side where the ditch runs out.
  const path: [number, number][] = [[8, 40], [24, 40], [32, 40], [40, 30], [44, 16]];
  const road: WorldTerrainSpline = {
    coordinateSpace: "world", id: "road", points: path.map(([x, z], i) => ({ id: `p${i}`, position: [x, 8, z], width: 6, falloff: 3 })),
    segments: path.slice(1).map((_, i) => ({ id: `s${i}`, startPointId: `p${i}`, endPointId: `p${i + 1}`,
      deform: i === 0 ? { ...deform, ditches: [{ side: 1, width: [4, 4], depth: [0.4, 0.4] }] } : i === 1 ? { ...deform, ditches: [{ side: 1, width: [4, 0], depth: [0.4, 0] }] } : deform })),
  };
  applyTerrainUndoPatches(world, createTerrainSplinePatches(world, road, "deform", { part: "body" }));
  for (const [x, z] of [[34, 34], [36, 31], [35, 33], [38, 29]] as const) {
    const height = terrainHeightAt(def, { tile: () => world.tiles.get(tileKey(0, 0)) }, x, z)!;
    const gap = Math.min(...path.slice(1).map(([bx, bz], i) => { const [ax, az] = path[i]!, dx = bx - ax, dz = bz - az, t = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz))); return Math.hypot(x - ax - dx * t, z - az - dz * t); }));
    if (gap < 3) assert.ok(Math.abs(height - 8) < 1e-3, `${x}, ${z}: ${height}`);
  }
});

test("the road's paint covers the ditch's floor, so trees that keep off the road keep out of it", () => {
  const def: WorldTerrainDef = {
    schema: 1, type: "worldTerrain", name: "Ditch", tileQuads: 64, spacing: 1, tilesX: 1, tilesZ: 1, origin: [0, 10, 0], heightMin: -64, heightMax: 64,
    layers: [{ id: "grass", name: "Grass", color: "#ffffff" }, { id: "gravel", name: "Gravel", color: "#888888" }],
    tiles: [{ key: tileKey(0, 0), minHeight: 0, maxHeight: 0 }], collision: true,
  };
  const road: WorldTerrainSpline = {
    coordinateSpace: "world", id: "road", points: [8, 56].map((x, i) => ({ id: `p${i}`, position: [x, 8, 32], width: 6, falloff: 1 })),
    segments: [{ id: "s0", startPointId: "p0", endPointId: "p1", paint: { enabled: true, layerId: "gravel", strength: 1 },
      deform: { enabled: true, flatten: true, raiseTerrain: true, lowerTerrain: true, ditches: [{ side: 1, width: [4, 4], depth: [0.4, 0.4] }] } }],
  };
  for (const effect of ["both", "paint"] as const) {
    const world = createTerrainEditWorld(def, [createFlatTerrainTile(def, 0, 0)]);
    const bake = (): void => { applyTerrainUndoPatches(world, createTerrainSplinePatches(world, road, effect)); };
    const gravel = (z: number): number => terrainLayerWeightsAt(def, { tile: () => world.tiles.get(tileKey(0, 0)) }, 32, z)![1]!;
    bake();
    assert.ok(gravel(27) > 0.3 && gravel(27) < 0.5, `${effect}: ${gravel(27)}`);
    assert.ok(gravel(28) > 0.15 && gravel(26) > 0.15 && gravel(24) === 0 && gravel(37) === 0);
    bake();
    assert.ok(gravel(27) < 0.5, "a second bake does not darken it");
  }
});

test("a ditch that opens quickly on a climbing road leaves the ground before it as the other side has it", () => {
  const def: WorldTerrainDef = {
    schema: 1, type: "worldTerrain", name: "Ditch", tileQuads: 64, spacing: 1, tilesX: 1, tilesZ: 1, origin: [0, 10, 0], heightMin: -64, heightMax: 64,
    layers: [{ id: "grass", name: "Grass", color: "#ffffff" }], tiles: [{ key: tileKey(0, 0), minHeight: 0, maxHeight: 0 }], collision: true,
  };
  const world = createTerrainEditWorld(def, [createFlatTerrainTile(def, 0, 0)]);
  const deform = { enabled: true, flatten: true, raiseTerrain: true, lowerTerrain: true }, xs = [8, 32, 35, 56];
  const road: WorldTerrainSpline = {
    coordinateSpace: "world", id: "road", points: xs.map((x, i) => ({ id: `p${i}`, position: [x, 4 + x / 10, 32], width: 6, falloff: 3 })),
    segments: [undefined, [0, 4], [4, 4]].map((width, i) => ({ id: `s${i}`, startPointId: `p${i}`, endPointId: `p${i + 1}`,
      deform: width ? { ...deform, ditches: [{ side: 1, width: width as [number, number], depth: [width[0]! / 10, width[1]! / 10] }] } : deform })),
  };
  applyTerrainUndoPatches(world, createTerrainSplinePatches(world, road, "deform", { part: "body" }));
  const at = (x: number, z: number): number => terrainHeightAt(def, { tile: () => world.tiles.get(tileKey(0, 0)) }, x, z)!;
  for (let x = 24; x <= 32; x += 1) for (let out = 0; out <= 8; out += 1) assert.ok(Math.abs(at(x, 32 - out) - at(x, 32 + out)) < 1e-3, `${x}, ${out} m out: ${at(x, 32 - out)} / ${at(x, 32 + out)}`);
  assert.ok(at(45, 27) < at(45, 32) - 0.3, "it still digs its trough");
});

test("the ground keeps the road's level up to a wall and under a barrier", () => {
  const def: WorldTerrainDef = {
    schema: 1, type: "worldTerrain", name: "Shelf", tileQuads: 64, spacing: 2, tilesX: 1, tilesZ: 1, origin: [0, 0, 0], heightMin: -64, heightMax: 64,
    layers: [{ id: "grass", name: "Grass", color: "#ffffff" }], tiles: [{ key: tileKey(0, 0), minHeight: 0, maxHeight: 0 }], collision: true,
  };
  const tile = createFlatTerrainTile(def, 0, 0);
  // A hillside: ten metres up on one side of the road, ten down on the other.
  for (let j = 0; j < tile.size; j += 1) for (let i = 0; i < tile.size; i += 1) tile.heights[j * tile.size + i] = (j * 2 - 64) / 2;
  const world = createTerrainEditWorld(def, [tile]);
  const deform = { enabled: true, flatten: true, raiseTerrain: true, lowerTerrain: true };
  // Askew to the grid, so its triangles meet the road's edge every way.
  const a = [20, 0, 50] as const, b = [100, 0, 78] as const, length = Math.hypot(80, 28);
  const road: WorldTerrainSpline = {
    coordinateSpace: "world", id: "road", points: [a, b].map((position, i) => ({ id: `p${i}`, position: [...position], width: 7.3, falloff: 3 })),
    segments: [{ id: "s0", startPointId: "p0", endPointId: "p1", deform, structures: [
      { kind: "wall", style: "stone", side: -1, span: [0, 1], offset: [3.65, 3.65], height: [2, 2] },
      { kind: "barrier", style: "steel", side: 1, span: [0, 1], offset: [3.3, 3.3] },
    ] }],
  };
  assert.deepEqual(normalizeTerrainSplines([road]), [road]);
  applyTerrainUndoPatches(world, createTerrainSplinePatches(world, road, "deform", { part: "body" }));
  const at = (along: number, out: number): number =>
    terrainHeightAt(def, { tile: () => world.tiles.get(tileKey(0, 0)) }, a[0] + (80 * along + 28 * out) / length, a[2] + (28 * along - 80 * out) / length)!;
  for (let along = 6; along < length - 6; along += 0.7) {
    for (const out of [-3.6, -2, 0, 2, 3.3]) assert.ok(Math.abs(at(along, out)) < 0.05, `${along}, ${out}: ${at(along, out)}`);
    for (const out of [-11.5, 11.5]) assert.ok(Math.abs(at(along, out) - (a[2] + (28 * along - 80 * out) / length - 64) / 2) < 1e-3, "past the bank the hill is as it was");
  }
});
