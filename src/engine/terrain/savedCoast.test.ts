/** Worlds no longer generate a rocky shoreline (2026-12-28), but a level saved with one keeps it. */
import assert from "node:assert/strict";
import { test } from "vitest";
import { foliageFormationRegion } from "../foliage/foliageCellGenerator.ts";
import { normalizeFoliageTypeParams } from "../foliage/foliageTypeParams.ts";
import { generateFoliageBlock, generateFoliageCell, worldTerrainFoliageSurface } from "../foliage/proceduralFoliage.ts";
import { createCoastSampler } from "./coastSampler.ts";
import { normalizeTerrainGeology, type TerrainGeology } from "./terrainGeology.ts";
import { createTerrainSurfaceQuery } from "./terrainSurface.ts";
import { createFlatWorldTerrain } from "./worldTerrainCreate.ts";
import { moveWorldTerrain } from "./worldTerrainMove.ts";

const coast: NonNullable<TerrainGeology["coast"]> = {
  seaSide: "west", origin: [-60, 0], shoreSeed: 1203, blend: 36,
  cliff: { faceWidth: 7, face: 8.5, crest: 3, crestWidth: 24, apron: 5 },
  platform: { width: 28, height: 0.8, tilt: 1.2, lip: 1.6, bluff: 5.5, bluffWidth: 9 },
  segments: [
    { kind: "beach", from: -500, to: -150 }, { kind: "cliff", from: -150, to: -40 },
    { kind: "cove", from: -40, to: 60, indent: 30, horn: 8 }, { kind: "platform", from: 60, to: 500 },
  ],
};
const saved: TerrainGeology = {
  selection: { character: "rugged", profile: "granite.geology.json", profileVersion: 5, generatorVersion: 5 },
  seed: 7, cellSize: 64, candidates: [], coast,
};
const spots = [[-95, 3, "cliff"], [10, 12, "cove"], [160, 15, "platform"]] as const;

function flat() {
  const { def, tiles } = createFlatWorldTerrain({ name: "Shore", tilesX: 2, tilesZ: 4, tileQuads: 64, spacing: 2, baseHeight: 1 });
  return { def: { ...def, geology: saved }, tiles: { tile: (x: number, z: number) => tiles.get(`${x}_${z}`) } };
}

test("a saved shoreline loads unchanged and a broken one is refused", () => {
  assert.deepEqual(normalizeTerrainGeology(JSON.parse(JSON.stringify(saved))), saved);
  assert.throws(() => normalizeTerrainGeology({ ...saved, selection: { ...saved.selection, generatorVersion: 4 } }), /coast/);
  assert.throws(() => normalizeTerrainGeology({ ...saved, coast: { ...coast, segments: [{ kind: "cove", from: 0, to: 100 }] } }), /coast/);
});

test("the terrain query names the shoreline's parts, before and after the terrain is moved", () => {
  const { def, tiles } = flat();
  const move = moveWorldTerrain(def, [17, 0, -23]);
  for (const at of [def, { ...def, origin: move.origin, geology: move.geology! }]) {
    const query = createTerrainSurfaceQuery("terrain", at, tiles);
    const shore = createCoastSampler(coast.shoreSeed, coast, at.geology.offset);
    for (const [s, d, kind] of spots) {
      const result = query("terrain", ...shore.shore(s, d));
      assert.ok(result.status === "ready", kind);
      assert.deepEqual(result.coast, { kind, rocky: kind !== "cove" });
      assert.equal(result.excludesPlacement, kind !== "cove");
    }
  }
});

test("plants stay off the saved shoreline's rock", () => {
  const { def, tiles } = flat();
  const [px, pz] = createCoastSampler(coast.shoreSeed, coast).shore(160, 15);
  const cellX = Math.floor(px / 4), cellZ = Math.floor(pz / 4);
  const rule = { layerId: "grass", density: 4, seed: 1, minWeight: 0 };
  const grass = normalizeFoliageTypeParams({ name: "Grass", meshAssetId: "grass" });
  // Every other gate is open, so only the shoreline can hold the plants back.
  const surface = { ...worldTerrainFoliageSurface(def, tiles), layerWeightAt: () => 1 };
  const request = { cellSize: 4, keepFraction: 1, cellX, cellZ };
  const region = foliageFormationRegion(saved, rule, cellX * 4, cellZ * 4, 4);
  assert.ok(generateFoliageCell(rule, grass, surface, request).count > 0);
  assert.equal(generateFoliageCell(rule, grass, surface, { ...request, ...region }).count, 0);
  assert.equal(generateFoliageBlock(rule, grass, surface, { ...request, ...region, blockX: cellX, blockZ: cellZ, cellsPerSide: 1 }).count, 0);
});
