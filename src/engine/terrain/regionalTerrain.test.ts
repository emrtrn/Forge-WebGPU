import assert from "node:assert/strict";
import { test } from "vitest";
import { createRegionalTerrain } from "./regionalTerrain.ts";
import { createBrushRegion, createPolygonRegion, createSplineRegion } from "./surfaceRegions.ts";
import { TerrainSurfacePages } from "./terrainSurfacePages.ts";
import { tileKey } from "./terrainTypes.ts";
import { createFlatWorldTerrain } from "./worldTerrainCreate.ts";

function terrain() {
  return createFlatWorldTerrain({ name: "Seam", tilesX: 2, tilesZ: 1, tileQuads: 64, spacing: 2, baseHeight: 12 });
}

test("both resident copies of a seam see the same spline, polygon and brush, even after streaming", () => {
  const { def, tiles } = terrain();
  let side = 0;
  const world = createRegionalTerrain(def, { tile: (x, z) => x === side ? tiles.get(tileKey(x, z)) : undefined });
  const shape = { source: "sample", version: 1, priority: 1, transition: 2, geometrySpacing: 0.5 };
  const examples = [
    createSplineRegion({ ...shape, id: "s", points: [
      { x: -5, z: -1, height: 7, width: 1 }, { x: 5, z: 1, height: 9, width: 3 },
    ] }),
    createPolygonRegion({ ...shape, id: "p", polygon: [[-2, -2], [2, -2], [0, 2]], height: 5 }),
    createBrushRegion({ ...shape, id: "b", x: 0, z: 0, radius: 4, strength: 1, falloff: 1,
      operation: "paint", layer: 1, paintSpacing: 0.25 }),
  ];
  for (const source of examples) {
    side = 0;
    const original = world.sample(0, 0);
    world.upsert(source);
    const left = world.sample(0, 0);
    assert.equal(left?.effects[0]?.id, source.id);
    side = 1;
    assert.deepEqual(world.sample(0, 0), left);
    world.remove(source.id);
    assert.deepEqual(world.sample(0, 0), original);
  }
  side = -1;
  assert.equal(world.sample(0, 0), null);
});

test("moving a source refreshes cached tile queries and both page footprints, leaving the gap valid", () => {
  const { def, tiles } = terrain();
  const pages = new TerrainSurfacePages(512);
  pages.update(0, 0);
  const world = createRegionalTerrain(def, { tile: (x, z) => tiles.get(tileKey(x, z)) }, { pages });
  const lift = (x: number) => createBrushRegion({
    id: "lift", source: "hand", version: 1, priority: 2, x, z: 4,
    radius: 1, strength: 1, falloff: 2, operation: "raise", geometrySpacing: 0.5,
  });
  world.upsert(lift(-20));
  assert.equal(world.sample(-20, 4)?.height, 13);
  assert.equal(world.sample(20, 4)?.height, 12);
  for (const page of pages.take(128)) assert.ok(pages.commit(page));
  world.upsert(lift(20));
  assert.equal(world.sample(-20, 4)?.height, 12);
  assert.equal(world.sample(20, 4)?.height, 13);
  assert.deepEqual(pages.take(128).filter(p => p.level === 0).map(p => p.x).sort((a, b) => a - b), [-3, 2]);
});
