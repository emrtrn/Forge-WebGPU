import assert from "node:assert/strict";
import { test } from "vitest";
import { TerrainSurfacePages, surfacePageIndex } from "./terrainSurfacePages.ts";

function filled(x = 0, z = 0) {
  const planner = new TerrainSurfacePages(512);
  planner.update(x, z);
  for (const page of planner.take(128)) assert.ok(planner.commit(page));
  return planner;
}

test("surface page indices wrap negative coordinates and keep the levels separate", () => {
  assert.equal(surfacePageIndex({ level: 0, x: -1, z: -1 }), 63);
  assert.equal(surfacePageIndex({ level: 0, x: 7, z: -9 }), 63);
  assert.equal(surfacePageIndex({ level: 1, x: -8, z: 0 }), 64);
});

test("crossing one page boundary retains the rest of the window", () => {
  const planner = filled();
  const retained = planner.validPage(surfacePageIndex({ level: 0, x: -2, z: 1 }));
  assert.equal(planner.update(7.9, 0), false);
  assert.equal(planner.update(8, 0), true);
  const entering = planner.take(128);
  assert.equal(entering.length, 8);
  assert.ok(entering.every(({ level, x }) => level === 0 && x === 4));
  assert.equal(planner.validPage(surfacePageIndex(entering[0]!)), undefined);
  assert.equal(planner.validPage(surfacePageIndex(retained!)), retained);
  assert.deepEqual(planner.stats, { drawn: 128, pending: 8, invalidated: 8, missing: 8 });
});

test("teleport invalidates both windows and an old submission cannot republish a slot", () => {
  const planner = filled();
  planner.markDirty(null);
  const old = planner.take(1)[0]!;
  planner.update(512, -512);
  assert.equal(planner.take(128).length, 128);
  assert.equal(planner.validPage(surfacePageIndex(old)), undefined);
  assert.equal(planner.commit(old), false);
});

test("edits after take invalidate the outstanding revision", () => {
  const planner = new TerrainSurfacePages(512);
  planner.update(4, 4);
  const page = planner.take(1)[0]!;
  planner.markDirty({ minX: 3, minZ: 3, maxX: 5, maxZ: 5 });
  assert.equal(planner.commit(page), false);
  const next = planner.take(1)[0]!;
  assert.ok(next.revision > page.revision);
  assert.ok(planner.commit(next));
  assert.equal(planner.validPage(surfacePageIndex(next)), next);
});

test("brush bounds grow by one texel in each level and dirty only the intersected pages", () => {
  const planner = filled(8, 0);
  planner.markDirty({ minX: 31.65, minZ: 2, maxX: 31.75, maxZ: 3 });
  const changed = planner.take(128);
  assert.deepEqual(changed.map(({ level, x, z }) => [level, x, z]).sort(), [[0, 3, 0], [1, 0, 0], [1, 1, 0]]);
  assert.ok(changed.every((page) => planner.validPage(surfacePageIndex(page)) === undefined));
});

test("a page whose content changed stays on show until it is drawn again; one that entered the window is not", () => {
  const planner = filled();
  const index = surfacePageIndex({ level: 0, x: 0, z: 0 });
  planner.markDirty({ minX: 3, minZ: 3, maxX: 5, maxZ: 5 });
  assert.equal(planner.validPage(index), undefined);
  assert.deepEqual([planner.shownPage(index)!.x, planner.shownPage(index)!.z], [0, 0]);
  planner.update(8, 0);
  for (const page of planner.take(128)) assert.equal(!!planner.shownPage(surfacePageIndex(page)), page.x !== 4 || page.level !== 0);
});

test("take respects the budget, distance and the near-level tie break", () => {
  const planner = new TerrainSurfacePages(512);
  planner.update(10, 10);
  assert.deepEqual(planner.take(0), []);
  assert.equal(planner.take(4).length, 4);
  const pages = planner.take(128);
  const distances = pages.map(({ level, x, z }) => {
    const size = level === 0 ? 8 : 32;
    return ((x + 0.5) * size - 10) ** 2 + ((z + 0.5) * size - 10) ** 2;
  });
  assert.deepEqual(distances, [...distances].sort((a, b) => a - b));
  assert.ok(pages.findIndex(({ level, x, z }) => level === 0 && x === 0 && z === 0)
    < pages.findIndex(({ level, x, z }) => level === 1 && x === 0 && z === 0));
});

test("partial pages publish their covered texels and park until intersecting content changes", () => {
  const planner = filled();
  const rect = { minX: 1, minZ: 1, maxX: 2, maxZ: 2 };
  planner.markDirty(rect);
  const pages = planner.take(128);
  assert.equal(pages.length, 2);
  for (const page of pages) assert.ok(planner.commit(page, true));
  assert.equal(planner.stats.pending, 2);
  assert.deepEqual(planner.take(128), []);
  for (const page of pages) assert.equal(planner.validPage(surfacePageIndex(page)), page);
  planner.markDirty(rect);
  assert.equal(planner.take(128).length, 2);
});
