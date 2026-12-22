import { expect, test } from "vitest";
import { createRegionalLod } from "./regionalLod.ts";
import { mixRiverPaint, packRiverPaint, riverGroundAt, riverGroundSignature, riverRegions, RIVER_BLOCK_CELLS, RIVER_BLOCK_SAMPLES, type RiverPaintLayers } from "./riverGround.ts";
import { decodeRiverSurfaceFile, encodeRiverSurfaceFile } from "./riverSurfaceFile.ts";
import { terrainHeightAt } from "./terrainHeightQuery.ts";
import { createFlatWorldTerrain } from "./worldTerrainCreate.ts";

test("signed millimetres round-trip with closed seams and the terrain triangle diagonal", () => {
  const { def } = createFlatWorldTerrain({ name: "Bed", tilesX: 1, tilesZ: 1, tileQuads: 64, spacing: 2, baseHeight: 0 });
  const a = new Int16Array(RIVER_BLOCK_SAMPLES), b = a.slice(), stride = RIVER_BLOCK_CELLS + 1;
  a[stride + 1] = -200;
  a[stride + 2] = 50;
  a[2 * stride + 1] = 90;
  a[2 * stride + 2] = 400;
  b[stride] = a[2 * stride - 1] = 125;
  const ground = { signature: riverGroundSignature(def), spacing: 0.5, blocks: new Map([[0, a], [1, b]]) };
  const revision = "abc0123456789def";
  const save = () => encodeRiverSurfaceFile({ version: 1, ground, globalRevision: revision, tileRevisions: { "0_0": revision } });
  const bytes = save();
  const loaded = decodeRiverSurfaceFile(bytes, def).ground;
  expect(loaded).toEqual(ground);
  const at = riverGroundAt(loaded), [x, , z] = def.origin;
  expect(at(x + 8, z + 0.5)).toBe(0.125);
  expect(at(x + 16, z + 0.5)).toBe(0);
  const tile = { heights: Float32Array.from(a), size: stride, x: 0, z: 0, weights: new Uint8Array(), layerCount: 0 };
  for (const [u, v] of [[0.6, 0.7], [0.75, 0.75], [0.9, 0.8]] as const) {
    const mm = terrainHeightAt({ ...def, spacing: 0.5, tileQuads: stride - 1 }, { tile: () => tile }, x + u, z + v)!;
    expect(at(x + u, z + v)).toBeCloseTo(mm / 1000, 10);
  }
  const regions = riverRegions(def, loaded);
  expect(createRegionalLod(regions, 2)!.query(regions[0]!.bounds)).toMatchObject({ levels: 2, lower: -0.2, raise: 0.4 });
  const moved = { ...def, spacing: 1 };
  expect(riverRegions(moved, loaded)).toEqual([]);
  expect(() => decodeRiverSurfaceFile(bytes, moved)).toThrow();
  expect(() => decodeRiverSurfaceFile(bytes.slice(0, -1), def)).toThrow();
  b[stride] = 0;
  b[stride + 1] = 1;
  expect(() => decodeRiverSurfaceFile(save(), def)).toThrow();
  b[stride] = 125;
  b[stride - 1] = 1;
  expect(() => decodeRiverSurfaceFile(save(), def)).toThrow();
  b[stride - 1] = 0;
  b[stride + 1] = 2000;
  expect(() => decodeRiverSurfaceFile(save(), def)).toThrow();
});

test("the bed's own paint round-trips and mixes over the land, under the road", () => {
  const { def: flat } = createFlatWorldTerrain({ name: "Bed", tilesX: 1, tilesZ: 1, tileQuads: 64, spacing: 2, baseHeight: 0 });
  const layers = ["grass", "road", "sand", "dirt", "gravel"], names: RiverPaintLayers = ["gravel", "sand", "dirt", "road"];
  const def = { ...flat, layers: layers.map((id) => ({ ...flat.layers[0]!, id })) };
  const stride = RIVER_BLOCK_CELLS + 1, heights = new Int16Array(RIVER_BLOCK_SAMPLES), paint = new Uint16Array(RIVER_BLOCK_SAMPLES);
  heights[10 * stride + 10] = 100;
  paint[stride + 1] = packRiverPaint(1, 0, 0);
  paint[stride + 2] = packRiverPaint(0, 1, 0);
  paint[2 * stride + 1] = packRiverPaint(0, 0, 0);
  const ground = { signature: riverGroundSignature(def), spacing: 0.5, blocks: new Map([[0, heights]]), paint: { layers: names, blocks: new Map([[0, paint]]) } };
  const revision = "abc0123456789def";
  const loaded = decodeRiverSurfaceFile(encodeRiverSurfaceFile({ version: 1, ground, globalRevision: revision, tileRevisions: { "0_0": revision } }), def).ground;
  expect(loaded).toEqual(ground);

  const [region] = riverRegions(def, loaded), [x, , z] = def.origin;
  const at = (u: number, v: number, weights: number[]) => region!.sample(x + u, z + v, { height: 0, weights, geometrySpacing: 2, paintSpacing: 2 })?.targetWeights;
  expect(at(0.5, 0.5, [1, 0, 0, 0, 0])).toEqual([0, 0, 0, 0, 1]);
  expect(at(0.75, 0.5, [1, 0, 0, 0, 0])).toEqual([0, 0, 0.5, 0, 0.5]);
  // The road stays on top; the turf outside the edge loses the coarse paint's gravel; unpainted ground is left alone.
  expect(at(0.5, 0.5, [0.75, 0.25, 0, 0, 0])).toEqual([0, 0.25, 0, 0, 0.75]);
  expect(at(0.5, 1, [0.5, 0, 0, 0, 0.5])).toEqual([1, 0, 0, 0, 0]);
  expect(at(4, 4, [1, 0, 0, 0, 0])).toBeUndefined();
  // A palette without the gravel keeps the terrain's own paint.
  expect(riverRegions({ ...def, layers: def.layers.slice(0, 4) }, loaded)[0]!.paintSpacing).toBeUndefined();
});

test("shares that round to just over one leave nothing of the land", () => {
  const third = 1 / 3 + Number.EPSILON;
  const mixed = mixRiverPaint([.7, 0, 0, .3, 0], [third, third, third], [1, 2, 3, 4]);
  expect(Math.min(...mixed)).toBeGreaterThanOrEqual(0);
  expect(mixed[0]).toBe(0);
});
