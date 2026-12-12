import assert from "node:assert/strict";
import { test } from "vitest";
import { createCoastSampler } from "./coastSampler.ts";
import { createGeologyAnalysisSampler, decodeGeologyAnalysis, encodeGeologyAnalysis } from "./geologyAnalysis.ts";
import { geologyOverlaySize, geologyPaintColor, rasterizeGeologyOverlay } from "./geologyOverlay.ts";
import type { TerrainGeology } from "./terrainGeology.ts";
import { createFlatWorldTerrain } from "./worldTerrainCreate.ts";
import { moveWorldTerrain } from "./worldTerrainMove.ts";

const raster = { origin: [-2, 6] as [number, number], width: 2, height: 2, data: new Uint8Array([0, 255, 128, 0, 148, 0, 255, 255]) };
const bytes = encodeGeologyAnalysis(raster);
const geology: TerrainGeology = {
  selection: { character: "rugged", profile: "granite.geology.json", profileVersion: 5, generatorVersion: 5 },
  seed: 7, cellSize: 64, candidates: [],
};

test("FGEA v1 has little-endian fields and validates the exact interleaved payload", () => {
  assert.deepEqual([...bytes.slice(0, 28)], [
    70, 71, 69, 65, 1, 0, 2, 0, 0, 0, 0, 192, 0, 0, 192, 64,
    0, 0, 128, 64, 2, 0, 0, 0, 2, 0, 0, 0,
  ]);
  const wrapped = new Uint8Array([99, ...bytes, 99]);
  assert.deepEqual(decodeGeologyAnalysis(wrapped.subarray(1, -1)), raster);
  for (const invalid of [bytes.slice(0, 27), bytes.slice(0, -1), wrapped.slice(1)]) {
    assert.throws(() => decodeGeologyAnalysis(invalid));
  }
  for (const offset of [0, 4, 6, 16, 20, 24]) {
    const bad = bytes.slice();
    bad[offset] = 19;
    assert.throws(() => decodeGeologyAnalysis(bad));
  }
  assert.throws(() => encodeGeologyAnalysis({ ...raster, width: 3 }));
  assert.throws(() => encodeGeologyAnalysis({ ...raster, origin: [Infinity, 1] }));
});

test("analysis samples both channels bilinearly, follows a terrain move and stops at the recorded extent", () => {
  const def = { origin: [-4, 0, 4] as [number, number, number], geology };
  const sampler = createGeologyAnalysisSampler(def, bytes);
  assert.equal(sampler.erosion(-2, 6), -6.4);
  assert.equal(sampler.erosion(2, 10), 6.35);
  assert.equal(sampler.erosion(-2, 10), 1);
  assert.equal(sampler.erosion(0, 6), -3.2);
  assert.equal(sampler.protection(0, 8), 0.5);
  assert.equal(sampler.protection(-4, 4), 1);
  assert.equal(sampler.protection(-4.1, 4), null);
  assert.equal(sampler.erosion(0, 12.1), null);
  const moved = moveWorldTerrain(def, [24, 2, -17]);
  const shifted = createGeologyAnalysisSampler({ geology: moved.geology! }, bytes);
  assert.equal(shifted.erosion(24, -11), -3.2);
  assert.equal(shifted.protection(24, -9), 0.5);
  assert.equal(shifted.erosion(0, 6), null);
});

test("analysis colours are signed, neutral and absent data are transparent, footprints use the moved frame", () => {
  const { def } = createFlatWorldTerrain({ name: "View", tilesX: 1, tilesZ: 1, tileQuads: 64, spacing: 0.5, baseHeight: 0 });
  def.origin = [8.5, 0, -9.5];
  def.geology = { ...geology, offset: [11, -15],
    formations: [{ center: [6, 15], kind: "ledge", yaw: Math.PI / 2, halfExtents: [5, 1] }],
    landforms: [{ kind: "gully", priority: 1, points: [
      { at: [15, 6], depth: 1, halfWidth: 1 }, { at: [20, 6], depth: 1, halfWidth: 1 },
    ] }],
  };
  const at = (pixels: Uint8Array, x: number, z: number) => [...pixels.slice(4 * (z * 32 + x), 4 * (z * 32 + x + 1))];
  assert.deepEqual(geologyOverlaySize({ ...def, tilesX: 32, spacing: 2 }), [1024, 128]);
  const protection = rasterizeGeologyOverlay(def, "protection", bytes);
  assert.deepEqual(at(protection, 0, 0), [255, 12, 8, 255]);
  assert.equal(at(protection, 2, 2)[3], 128);
  assert.equal(at(protection, 10, 10)[3], 0);
  const deposition = rasterizeGeologyOverlay(def, "deposition", bytes);
  assert.deepEqual(at(deposition, 0, 0), [255, 65, 6, 255]);
  assert.deepEqual(at(deposition, 0, 4), [4, 165, 255, 255]);
  assert.equal(at(deposition, 4, 0)[3], 0);
  assert.ok(!rasterizeGeologyOverlay(def, "deposition", undefined, deposition).some(Boolean));
  assert.ok(!rasterizeGeologyOverlay(def, "protection").some(Boolean));
  const footprints = rasterizeGeologyOverlay(def, "footprint");
  assert.deepEqual(at(footprints, 8, 11), [60, 230, 105, 255]);
  assert.equal(at(footprints, 11, 8)[3], 0);
  assert.deepEqual(at(footprints, 20, 0), [25, 150, 255, 255]);
});

test("footprints follow the shifted shore and keep bench contours perpendicular to downhill", () => {
  const { def } = createFlatWorldTerrain({ name: "Shore", tilesX: 1, tilesZ: 1, tileQuads: 128, spacing: 1, baseHeight: 0 });
  const coast: NonNullable<TerrainGeology["coast"]> = {
    seaSide: "west", origin: [-10, 0], shoreSeed: 0, blend: 36,
    cliff: { faceWidth: 7, face: 8.5, crest: 3, crestWidth: 24, apron: 5 },
    platform: { width: 28, height: 0.8, tilt: 1.2, lip: 1.6, bluff: 5.5, bluffWidth: 9 },
    segments: [{ kind: "cliff", from: -64, to: 0 }, { kind: "platform", from: 0, to: 64 }],
  };
  def.geology = { ...geology, coast, offset: [10, 4], landforms: [{
    kind: "bench", center: [30, 0], radii: [12, 4], downhill: 0, priority: 1, transition: 1,
    step: 2, phase: 0, dip: [0, 0], riser: 0.2, warp: 0, smooth: 1, slope: [1, 40],
  }] };
  const pixels = rasterizeGeologyOverlay(def, "footprint");
  const sample = (x: number, z: number) => {
    const at = (Math.floor(z - def.origin[2]) * 128 + Math.floor(x - def.origin[0])) * 4;
    return [...pixels.subarray(at, at + 4)];
  };
  const shore = createCoastSampler(coast.shoreSeed, coast, def.geology.offset);
  assert.deepEqual(sample(...shore.shore(-20, 4)), [200, 65, 25, 155]);
  assert.deepEqual(sample(...shore.shore(20, 4)), [40, 210, 195, 155]);
  assert.deepEqual(sample(40, 12), [190, 105, 255, 125]);
  assert.equal(sample(48, 4)[3], 0);
});

test("paint roles use id, name and physical material with a green fallback", () => {
  const color = (id: string, name = "", physicalMaterial = "") => geologyPaintColor({ id, name, physicalMaterial });
  assert.deepEqual(color("rockFace", "sand"), color("stone"));
  assert.deepEqual(color("base", "Wet Earth"), color("dirt"));
  assert.deepEqual(color("base", "Silt", "sand"), color("beach"));
  assert.deepEqual(color("unclassified"), [0.08, 0.54, 0.12]);
});
