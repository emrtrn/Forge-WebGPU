import { expect, test } from "vitest";
import { editedRiverGround, editedRoadGround, EDITED_HEIGHT, EDITED_PAINT } from "./editedGround.ts";
import { packRiverPaint, riverGroundSignature, RIVER_BLOCK_CELLS, RIVER_BLOCK_SAMPLES } from "./riverGround.ts";
import { roadGroundSignature, type RoadGround } from "./roadGround.ts";
import { roadRegions } from "./roadRegions.ts";
import { decodeRoadSurfaceFile, encodeRoadSurfaceFile } from "./roadSurfaceFile.ts";
import { createSurfaceQuery } from "./surfaceRegions.ts";
import type { WorldTerrainDef } from "./terrainTypes.ts";
import { createFlatWorldTerrain } from "./worldTerrainCreate.ts";

function mask(vertices: readonly (readonly [number, number])[], bits: number) {
  const out = new Uint8Array(65 ** 2);
  for (const [x, z] of vertices) out[z * 65 + x] = bits;
  return new Map([["0_0", out]]);
}

test("the river gives up height and paint separately", () => {
  const { def } = createFlatWorldTerrain({ name: "Bed", tilesX: 1, tilesZ: 1, tileQuads: 64, spacing: 2, baseHeight: 0 });
  const stride = RIVER_BLOCK_CELLS + 1, block = new Int16Array(RIVER_BLOCK_SAMPLES), colour = new Uint16Array(RIVER_BLOCK_SAMPLES);
  for (let z = 1; z < RIVER_BLOCK_CELLS; z++) for (let x = 1; x < RIVER_BLOCK_CELLS; x++) {
    block[z * stride + x] = 200;
    colour[z * stride + x] = packRiverPaint(1, 0, 0);
  }
  const ground = { signature: riverGroundSignature(def), spacing: 0.5, blocks: new Map([[0, block]]),
    paint: { layers: ["gravel", "sand", "earth", "road"] as const, blocks: new Map([[0, colour]]) } };
  const at = (x: number, z: number) => z * 4 * stride + x * 4;
  const raised = editedRiverGround(ground, mask([[2, 2]], EDITED_HEIGHT))!;
  expect([2, 2.25, 2.5, 3].map(x => raised.blocks.get(0)![at(x, 2)])).toEqual([0, 50, 100, 200]);
  expect(raised.paint!.blocks.get(0)).toEqual(colour);
  const painted = editedRiverGround(ground, mask([[2, 2]], EDITED_PAINT))!;
  expect(painted.blocks.get(0)).toEqual(block);
  expect([2, 2.25, 2.75, 3].map(x => painted.paint!.blocks.get(0)![at(x, 2)])).toEqual([0, 0, colour[at(3, 2)], colour[at(3, 2)]]);
  expect(editedRiverGround(ground, mask([[20, 20]], EDITED_HEIGHT))).toBe(ground);
  const all = Array.from({ length: 65 ** 2 }, (_, i) => [i % 65, Math.floor(i / 65)] as const);
  expect(editedRiverGround(ground, mask(all, EDITED_HEIGHT))).toBeUndefined();
});

test("a road shows the saved ground where it was edited, and stays elsewhere", () => {
  const { def: flat } = createFlatWorldTerrain({ name: "Road", tilesX: 1, tilesZ: 1, tileQuads: 64, spacing: 2, baseHeight: 0 });
  const [ox, , oz] = flat.origin;
  const point = (id: string, x: number) => ({ id, position: [ox + x, 1, oz + 40] as [number, number, number], width: 4, falloff: 2 });
  const def: WorldTerrainDef = { ...flat, splines: [{ id: "path", coordinateSpace: "world", points: [point("a", 20), point("b", 100)],
    segments: [{ id: "s", startPointId: "a", endPointId: "b",
      deform: { enabled: true, flatten: true, raiseTerrain: true, lowerTerrain: true } }] }] } as unknown as WorldTerrainDef;
  const ground: RoadGround = { signature: roadGroundSignature(def), order: ["path"], changes: [] };
  const height = (g: RoadGround, x: number, base: number) => createSurfaceQuery(roadRegions(def, g))(ox + x, oz + 40,
    { height: base, weights: [1], geometrySpacing: 2, paintSpacing: 2 }).height;
  const edited = editedRoadGround(def, ground, mask([[30, 20]], EDITED_HEIGHT));
  expect(height(ground, 60, 3)).toBeLessThan(1.2);
  expect(height(edited, 60, 3)).toBe(3);
  expect(height(edited, 64, 3)).toBe(height(ground, 64, 3));
  // Off every road nothing is stored.
  expect(editedRoadGround(def, ground, mask([[30, 50]], EDITED_HEIGHT))).toBe(ground);
  const revision = "0".repeat(16), file = { version: 1 as const, ground: edited, layer: def.layers[0]!.id, bridges: [], globalRevision: revision, tileRevisions: { "0_0": revision } };
  expect(decodeRoadSurfaceFile(encodeRoadSurfaceFile(file), def).ground).toEqual(edited);
});
