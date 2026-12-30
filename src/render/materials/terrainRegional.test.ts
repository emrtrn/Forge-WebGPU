import { expect, test } from "vitest";
import assert from "node:assert/strict";
import { TerrainRegional } from "./terrainRegional.ts";
import { emptySnowUse } from "../../engine/terrain/snowUse.ts";

test("use interpolates in a frame, takes the nearest side of a seam, fades and clears both pages together", () => {
  let active = true;
  const grid = new TerrainRegional({
    spacing: .25, range: 12, roads: true, intersects: () => active,
    sampleDelta(x, z, out) {
      out.height = 0;
      out.use = { across: x, along: z < 0 ? 100 + z : z, framed: true, churn: x < 0 ? 1 : 0, profile: x < 0 ? 1 : 2, traffic: Math.max(0, 1 - Math.abs(x)) };
      return 0;
    },
  });
  grid.update(0, 0, 0);
  const sample = grid.capture(), use = emptySnowUse();
  sample(.125, .125, 0, undefined, use);
  expect(use).toEqual({ ...emptySnowUse(), across: .125, along: .125, framed: true, profile: 2, traffic: .875 });
  sample(-.2, 0, 0, undefined, use);
  expect([use.profile, use.across]).toEqual([1, -.25]);
  expect(use.traffic).toBeCloseTo(.8, 10);
  expect(use.churn).toBeCloseTo(.8, 10);
  sample(.125, -.1, 0, undefined, use);
  expect(use.along).toBe(0);
  sample(.125, -.2, 0, undefined, use);
  expect(use.along).toBe(99.75);
  sample(0, 0, 10, undefined, use);
  expect(use.traffic).toBeCloseTo(.5);
  expect(use.fade).toBeCloseTo(.5);
  active = false;
  grid.update(32, 0, 0);
  grid.capture()(32, 0, 0, undefined, use);
  expect(use).toEqual(emptySnowUse());
  sample(0, 0, 0, undefined, use);
  expect(use.traffic).toBe(1);
  grid.dispose();
});

test("road-only samples interpolate and fade with the delta and are cleared on invalidation", () => {
  let active = true;
  const grid = new TerrainRegional({
    spacing: .25, range: 12, intersects: () => active,
    sampleDelta(x, _z, out) {
      out.height = 0;
      if (x >= 0) { out.lift = .125; out.mask = 1; }
      return 0;
    },
  });
  grid.update(0, 0, 0);
  const capture = grid.capture(), road = { lift: 0, mask: 0, bank: 0 };
  assert.equal(capture(-.125, 0, 0, road), 0);
  assert.deepEqual(road, { lift: .0625, mask: .5, bank: 0 });
  capture(0, 0, 10, road);
  assert.ok(Math.abs(road.mask - .5) < 1e-8 && Math.abs(road.lift - .0625) < 1e-8);
  active = false;
  grid.invalidate();
  grid.update(0, 0, 0);
  grid.capture()(0, 0, 0, road);
  assert.deepEqual(road, { lift: 0, mask: 0, bank: 0 });
  capture(0, 0, 0, road);
  assert.deepEqual(road, { lift: .125, mask: 1, bank: 0 });
  grid.dispose();
});

test("a predicted strip is CPU-only, survives a correct move and expires on a neighbouring tile change", () => {
  let version = 0, reads = 0;
  const grid = new TerrainRegional({
    spacing: 0.25, range: 12, intersects: () => true,
    sampleDelta(x, z, surface) { reads++; surface.height = x + z + version; return surface.height; },
  });
  grid.update(0, 0, 0);
  const texture = grid["texture"], initial = grid["data"].slice();
  texture.clearLayerUpdates();
  reads = 0;
  for (let i = 1; i <= 8; i++) grid.update(i / 5, 0, 0);
  expect(reads).toBe(8 * 16 * 16);
  expect(grid["data"]).toEqual(initial);
  expect(texture.layerUpdates.size).toBe(0);
  grid.update(2, 0, 0);
  expect(reads).toBe(8 * 16 * 16);
  expect(texture.layerUpdates.size).toBe(4);
  for (let i = 1; i <= 8; i++) grid.update(2 + i / 5, 0, 0);
  version = 10;
  grid.invalidateTile(1, 0, 20);
  reads = 0;
  grid.update(6, 0, 0);
  expect(reads).toBe(8 * 16 * 16);
  // The new far corner at (23.75, 15.75) must reflect the changed source.
  expect(Math.max(...grid["data"])).toBe(23.75 + 15.75 + version);
  grid.dispose();
});

test("High reuses overlapping pages and refreshes a shared border only for intersecting tiles", () => {
  let version = 0, reads = 0;
  const grid = new TerrainRegional({
    spacing: 0.25, range: 32,
    sampleDelta(x, z) { reads++; return x + 2 * z + version; },
  });
  grid.update(36, 0, 36);
  const initial = reads;
  const texture = grid["texture"];
  texture.clearLayerUpdates();
  grid.invalidateTile(1, 0, 128);
  grid.update(36, 0, 36);
  expect(reads).toBe(initial);
  expect(texture.layerUpdates.size).toBe(0);
  // Move one block along each axis. Both strips share one corner page.
  grid.update(40, 0, 40);
  expect(texture.layerUpdates.size).toBe(17);
  expect(grid.capture()(39.875, 39.875, 0)).toBe(119.625);
  grid.update(92, 0, 36);
  version++;
  grid.invalidateTile(0, 1, 64);
  grid.update(92, 0, 36);
  expect(grid.capture()(92, 36, 0)).toBe(165);
  grid.dispose();
});

test("regional samples stay on the same lattice through moves, edits and a teleport", () => {
  let reads = 0, version = 1;
  const grid = new TerrainRegional({
    spacing: 0.25, range: 12,
    sampleDelta(x, z) { reads++; return version + x - z; },
  });
  grid.update(0, 0, 0);
  const initial = reads;
  const before = grid.capture();
  expect(before(1.125, -1.5, 0)).toBe(3.625);
  expect(before(0, 0, 10)).toBeCloseTo(0.5);
  expect(before(0, 0, 12)).toBe(0);
  grid.update(0, 12, 0);
  expect(grid.capture()(0, 0, 0)).toBe(0);
  expect(reads).toBe(initial);
  grid.update(4, 0, -4);
  expect(reads).toBeGreaterThan(initial);
  expect(reads).toBeLessThan(2 * initial);
  expect(grid.capture()(1.125, -1.5, 0)).toBe(3.625);
  version++;
  grid.invalidate();
  grid.update(4, 0, -4);
  expect(grid.capture()(1.125, -1.5, 0)).toBe(4.625);
  const oldReads = reads;
  grid.update(-6000, 0, 7000);
  expect(reads - oldReads).toBe(initial);
  expect(grid.capture()(-6000, 7000, 0)).toBe(-12998);
  expect(before(1.125, -1.5, 0)).toBe(3.625);
  grid.dispose();
});

test("disjoint sources skip empty blocks and leave no stale texels in a reused window", () => {
  let reads = 0;
  const grid = new TerrainRegional({
    spacing: 0.25, range: 48,
    intersects: (x0, z0, x1, z1) => z0 <= 0 && z1 >= 0 && [-30, 30].some(x => x0 <= x && x1 >= x),
    sampleDelta(x, z) { reads++; return Math.abs(x) === 30 && z === 0 ? Math.sign(x) : 0; },
  });
  grid.update(0, 0, 0);
  const sample = grid.capture();
  expect(sample(-30, 0, 0)).toBe(-1);
  expect(sample(30, 0, 0)).toBe(1);
  expect(sample(30.125, 0, 0)).toBe(0.5);
  expect(sample(0, 0, 0)).toBe(0);
  expect(reads).toBeLessThan(1000);
  grid.update(120, 0, 0);
  grid.update(240, 0, 0);
  expect(grid.capture()(270, 0, 0)).toBe(0);
  grid.dispose();
});
