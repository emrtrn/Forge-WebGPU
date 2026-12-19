import assert from "node:assert/strict";
import { test } from "vitest";
import { SurfaceRegionIndex } from "./surfaceRegionIndex.ts";
import type { SurfaceBounds } from "./terrainSurfacePages.ts";
import type { WorldTerrainDef } from "./terrainTypes.ts";

function region(id: string, minX: number, minZ: number, maxX = minX, maxZ = minZ) {
  return { id, bounds: { minX, minZ, maxX, maxZ } satisfies SurfaceBounds };
}

function index() {
  const def: Pick<WorldTerrainDef, "origin" | "spacing" | "tileQuads" | "tiles"> = {
    origin: [-48, 0, -16], spacing: 1, tileQuads: 16,
    tiles: Array.from({ length: 20 }, (_, i) => ({ key: `${i % 10}_${Math.floor(i / 10)}`, minHeight: 0, maxHeight: 0 }))
      .filter(({ key }) => key !== "2_0"),
  };
  return new SurfaceRegionIndex<ReturnType<typeof region>>(def);
}

test("exact tile and page seams share candidates with all four copies, including negative world coordinates", () => {
  const regions = index();
  const source = region("seam", -32, 0);
  const change = regions.upsert(source);
  assert.deepEqual(change.tiles, ["0_0", "1_0", "0_1", "1_1"]);
  for (const [x, z] of [[0, 0], [1, 0], [0, 1], [1, 1]] as const) {
    assert.deepEqual(regions.forTile(x, z), [source]);
  }
  assert.deepEqual([...change.pages], [
    { level: 0, x: -5, z: -1 }, { level: 0, x: -4, z: -1 }, { level: 0, x: -5, z: 0 }, { level: 0, x: -4, z: 0 },
    { level: 1, x: -2, z: -1 }, { level: 1, x: -1, z: -1 }, { level: 1, x: -2, z: 0 }, { level: 1, x: -1, z: 0 },
  ]);
  for (const page of change.pages) assert.deepEqual(regions.forPage(page), [source]);
  assert.deepEqual(regions.forPage({ level: 0, x: -6, z: 0 }), []);
  assert.deepEqual(regions.at(-32, 0), [source]);
  assert.deepEqual(regions.at(-31.999, 0), []);
});

test("point and page candidates are ordered by stable id across insertion orders and missing tiles", () => {
  const sources = [region("z", -9, -6), region("a", -9, -6), region("m", -9, -6)];
  for (const order of [sources, [...sources].reverse()]) {
    const regions = index();
    for (const source of order) regions.upsert(source);
    const expected = [sources[1], sources[2], sources[0]];
    assert.deepEqual(regions.at(-9, -6), expected);
    assert.deepEqual(regions.forPage({ level: 0, x: -2, z: -1 }), expected);
    assert.deepEqual(regions.forTile(2, 0), []);
    const onTile = region("b", -9, -1, -9, 1);
    regions.upsert(onTile);
    assert.deepEqual(regions.forTile(2, 1), [onTile]);
    assert.deepEqual(regions.forTile(2, 0), []);
  }
});

test("moving a source invalidates the disjoint old and new transition bounds only", () => {
  const regions = index();
  const first = region("brush", 12, 2, 19, 3);
  const second = region("brush", 72.5, 2, 74, 3);
  regions.upsert(first);
  const change = regions.upsert(second);
  assert.deepEqual(change.bounds, [first.bounds, second.bounds]);
  assert.deepEqual(change.tiles, ["3_1", "4_1", "7_1"]);
  assert.deepEqual([...change.pages], [
    { level: 0, x: 1, z: 0 }, { level: 0, x: 2, z: 0 }, { level: 0, x: 9, z: 0 },
    { level: 1, x: 0, z: 0 }, { level: 1, x: 2, z: 0 },
  ]);
  assert.deepEqual(regions.at(18, 2), []);
  assert.deepEqual(regions.forTile(4, 1), []);
  assert.deepEqual(regions.forPage({ level: 0, x: 2, z: 0 }), []);
  assert.deepEqual(regions.at(73, 2), [second]);
  assert.deepEqual(regions.forTile(7, 1), [second]);
});

test("narrowing and deleting a source retain the previous transition in each dirty result", () => {
  const regions = index();
  const wide = region("polygon", 31.75, 1, 32.25, 2);
  const narrow = region("polygon", 31.75, 1, 31.875, 2);
  const original = regions.upsert(wide);
  const changed = regions.upsert(narrow);
  assert.deepEqual(changed.bounds, [wide.bounds, narrow.bounds]);
  assert.deepEqual(changed.tiles, ["4_1", "5_1"]);
  assert.deepEqual([...changed.pages], [...original.pages]);
  assert.deepEqual(regions.forPage({ level: 1, x: 1, z: 0 }), []);
  assert.deepEqual(regions.forTile(5, 1), []);
  assert.deepEqual(regions.upsert({ ...narrow }).bounds, [narrow.bounds]);

  const removed = regions.remove(narrow.id);
  assert.deepEqual(removed.bounds, [narrow.bounds]);
  assert.deepEqual(removed.tiles, ["4_1"]);
  assert.deepEqual([...removed.pages], [{ level: 0, x: 3, z: 0 }, { level: 1, x: 0, z: 0 }]);
  assert.deepEqual(regions.at(31.8, 1.5), []);
  assert.deepEqual([...regions.remove(narrow.id).pages], []);
});

test("world-scale coverage can be indexed and invalidated without expanding every fine page", () => {
  const regions = index();
  const source = region("large", -100_000, -100_000, 100_000, 100_000);
  const change = regions.upsert(source);
  assert.deepEqual(change.pages[Symbol.iterator]().next().value, { level: 0, x: -12_501, z: -12_501 });
  assert.deepEqual(regions.at(99_999, -99_999), [source]);
  assert.deepEqual(regions.forPage({ level: 1, x: 3125, z: 0 }), [source]);
  assert.deepEqual(regions.forPage({ level: 1, x: 3126, z: 0 }), []);
  assert.throws(() => regions.upsert(region(source.id, Infinity, 0)), RangeError);
  assert.deepEqual(regions.at(99_999, -99_999), [source]);
  regions.remove(source.id);
  assert.deepEqual(regions.at(99_999, -99_999), []);
});
