import assert from "node:assert/strict";
import { test } from "vitest";
import { createRegionalLod, regionalLodLevels } from "./regionalLod.ts";
import { ROAD_RENDER_DETAIL } from "./roadRenderQuality.ts";
import { createBrushRegion, createPolygonRegion } from "./surfaceRegions.ts";
import { TerrainLodSelector, terrainMorphFactor, terrainSkirtEdges, type TerrainLodNode, type TerrainLodWorld } from "./terrainLod.ts";
import { parseTileKey } from "./terrainTypes.ts";
import { terrainVisualVertex, type TerrainDrawnNode, type TerrainVisualSurface } from "./terrainVisualHeight.ts";

const world: TerrainLodWorld = { tileQuads: 64, spacing: 2, tilesX: 4, tilesZ: 2, origin: [0, 0, 0] };
const selector = new TerrainLodSelector(world, () => ({ min: 0, max: 0 }));
const brush = { id: "brush", source: "brush", version: 1, priority: 0, x: 128, z: 64,
  radius: 5, falloff: 2, operation: "raise", geometrySpacing: 0.25, strength: 0.5 } as const;
const at = (nodes: TerrainLodNode[], x: number, z: number) =>
  nodes.find(({ box }) => box.minX <= x && x < box.maxX && box.minZ <= z && z < box.maxZ)!;

test("regional LOD: only geometry below the base spacing requests subdivision", () => {
  assert.deepEqual([4, 2, 1, 0.7, 0.5, 0.25, 0.01].map(s => regionalLodLevels(2, s)), [0, 0, 1, 2, 2, 3, 3]);
  assert.throws(() => regionalLodLevels(2, 0));
  const paint = createBrushRegion({ ...brush, operation: "paint", layer: 0, paintSpacing: 0.125 });
  const base = createBrushRegion({ ...brush, geometrySpacing: 2 });
  assert.equal(createRegionalLod([paint, base], 2), null);
});

test("regional LOD: exact footprints, separate depths and conservative displaced visibility across placements", () => {
  const a = createBrushRegion({ ...brush, x: 228, z: 114 });
  const b = createBrushRegion({ ...brush, id: "other", x: 454, z: 114, geometrySpacing: 1 });
  const shape = createRegionalLod([a, b], 2, 100, 50)!;
  // Inside the bounds but outside the disc, and halfway between the two sources.
  assert.equal(shape.query({ minX: 132, maxX: 133, minZ: 68, maxZ: 69 }), null);
  assert.equal(shape.query({ minX: 205, maxX: 209, minZ: 60, maxZ: 67 }), null);
  assert.equal(at(selector.select([128, 2, 64], undefined, null, shape), 128, 64).level, -3);
  const right = selector.select([354, 2, 64], undefined, null, shape);
  assert.equal(at(right, 354, 64).level, -1);
  assert.equal(at(right, 207, 63).level, 0);

  const target = createPolygonRegion({ id: "bank", source: "bank", priority: 0, version: 1, transition: 1,
    geometrySpacing: 1, height: 148, polygon: [[226, 112], [230, 112], [230, 116], [226, 116]] });
  const cut = createBrushRegion({ ...brush, id: "cut", operation: "lower", strength: 3, x: 228, z: 114 });
  const run = (sources: typeof a[]) => selector.select([128, 8, 64], box => box.maxY >= 8.75, {
    minX: 100, minZ: 55, maxX: 150, maxZ: 72, levels: 1, margin: 0.25,
  }, createRegionalLod(sources, 2, 100, 50, 140, 0.5));
  const visible = run([target, cut, a]);
  assert.deepEqual(visible, run([a, cut, target]));
  const node = at(visible, 128, 64);
  assert.deepEqual([node.level, node.box.minY, node.box.maxY], [-3, -3.75, 9.25]);
});

test("regional LOD: stay on the fine grid through displacement fade, then morph before release and return exactly", () => {
  const lod = createRegionalLod([createBrushRegion(brush)], 2);
  const select = (distance: number) => selector.select([128, 0, 64 + distance], undefined, null, lod);
  const start = select(0);
  const fine = at(select(48), 127.99, 63.99);
  assert.equal(fine.level, -3);
  assert.equal(terrainMorphFactor(48, fine.morphRange), 0);
  assert.equal(terrainMorphFactor(52, fine.morphRange), 1);
  assert.equal(at(select(52.001), 127.99, 63.99).level, -2);
  assert.equal(at(select(140), 127.99, 63.99).level, 0);
  assert.deepEqual(select(0), start);
});

test("regional LOD: wheel support keeps its 25 cm grid through each road quality's displacement range", () => {
  const lod = createRegionalLod([createBrushRegion(brush)], world.spacing)!;
  for (const { geometryRange } of Object.values(ROAD_RENDER_DETAIL)) {
    const regional = { ...lod, range: geometryRange + 2 * world.spacing };
    const fine = at(selector.select([128, 6, 64], undefined, null, regional), 128, 64);
    assert.equal(fine.size / selector.settings.patchQuads, .25);
    const [start, end] = fine.morphRange;
    assert.ok(start >= geometryRange && start < end);
    assert.equal(terrainMorphFactor(8, fine.morphRange), 0);
    assert.equal(terrainMorphFactor(Math.max(regional.range, selector.ranges[0]! / 8), fine.morphRange), 1);
  }
});

test("regional LOD: fixed water triangles survive finer neighbours and a distant camera", () => {
  const lod = createRegionalLod([createBrushRegion({ ...brush, radius: 48 })], 2);
  const fixed = [{ minX: 125, maxX: 127, minZ: 61, maxZ: 63, levels: 1 }];
  const detail = { ...fixed[0]!, fixed, levels: 0 };
  for (const camera of [[128, 2, 64], [5000, 700, 5000]] as const) {
    const nodes = selector.select(camera, undefined, detail, lod);
    const bed = at(nodes, 126, 62);
    assert.deepEqual([bed.level, bed.offsetX, bed.offsetZ, bed.size, bed.tileKey], [-1, 96, 32, 32, "0_0"]);
    assert.equal(terrainMorphFactor(10000, bed.morphRange), 0);
    assert.ok(!bed.edgeMorph?.includes(1));
    assert.ok(at(nodes, 129, 62).level <= -1);
  }
});

test("regional LOD: every shared edge has the same displaced vertices with snow and tracks across a tile seam", () => {
  const lod = createRegionalLod([createBrushRegion(brush)], 2);
  const q = selector.settings.patchQuads;
  const data = { size: 65, heights: new Float32Array(65 ** 2), layerCount: 1, weights: new Uint8Array(65 ** 2 * 4) };
  const counts = [0, 0];
  for (const camera of [[128, 2, 64], [166, 8, 67], [179, 0, 64], [197, 5, 75]] as const) {
    const surface: TerrainVisualSurface = {
      ...world, patchQuads: q, camera, extent: [512, 256], tiles: { tile: (x, z) => ({ x, z, ...data }) },
      global: { width: 2, height: 2, spacing: 512, heights: new Float32Array(4) },
      regionalOffset: (x, z) => Math.sin(x + z) * 0.4,
      snowOffset: (_node, x, _y, z) => Math.cos(x - z) * 0.1,
      trackOffset: (x, z) => Math.sin(x - 3 * z) * 0.05,
    };
    const nodes = selector.select(camera, undefined,
      { minX: 120, maxX: 172, minZ: 63, maxZ: 165, levels: 2, range0: 48 }, lod);
    assert.equal(nodes.reduce((total, n) => total + (n.box.maxX - n.box.minX) * (n.box.maxZ - n.box.minZ), 0), 512 * 256);
    const vertices = (node: TerrainLodNode, vertical: boolean, side: number, lo: number, hi: number) => {
      const drawn: TerrainDrawnNode = {
        x0: node.offsetX, z0: node.offsetZ, size: node.size, tile: node.tileKey ? parseTileKey(node.tileKey) : null,
        morph: node.morphRange, ...(node.edgeMorph && { edgeMorph: node.edgeMorph }),
      };
      const points = new Map<number, number>();
      for (let i = 0; i <= q; i++) {
        const v = terrainVisualVertex(surface, drawn, vertical ? side : i, vertical ? i : side);
        const t = vertical ? v.z : v.x;
        if (lo <= t && t <= hi) points.set(t, v.y);
      }
      return points;
    };
    for (const a of nodes) for (const b of nodes) for (const vertical of [true, false]) {
      if (vertical ? a.box.maxX !== b.box.minX : a.box.maxZ !== b.box.minZ) continue;
      const lo = vertical ? Math.max(a.box.minZ, b.box.minZ) : Math.max(a.box.minX, b.box.minX);
      const hi = vertical ? Math.min(a.box.maxZ, b.box.maxZ) : Math.min(a.box.maxX, b.box.maxX);
      if (lo >= hi) continue;
      assert.ok(Math.abs(a.level - b.level) <= 1);
      if (a.level !== b.level) counts[vertical ? 0 : 1]!++;
      assert.deepEqual(vertices(a, vertical, q, lo, hi), vertices(b, vertical, 0, lo, hi));
    }
  }
  assert.ok(counts.every(n => n > 0));
});

test("regional LOD: skirts hang on both sides of a loose edge or a stand-in's, never on a stitched one", () => {
  const detail = { minX: 100, maxX: 160, minZ: 40, maxZ: 90, levels: 2, range0: 48 }, eye = [128, 2, 64] as const;
  const none = new Set<TerrainLodNode>();
  assert.equal(terrainSkirtEdges(selector.select(eye, undefined, detail, createRegionalLod([createBrushRegion(brush)], 2)), none).size, 0);
  const loose = selector.select(eye, undefined, detail);
  const skirts = terrainSkirtEdges(loose, none);
  for (const a of loose) for (const b of loose) {
    if (a.box.maxX !== b.box.minX || Math.min(a.box.maxZ, b.box.maxZ) <= Math.max(a.box.minZ, b.box.minZ)) continue;
    if (a.level === b.level || Math.min(a.level, b.level) >= 0) continue;
    assert.ok(skirts.get(a)! & 2 && skirts.get(b)! & 1);
  }
  const level = selector.select(eye), node = at(level, 128, 64), left = at(level, 127, 64);
  const only = terrainSkirtEdges(level, new Set([node]));
  assert.deepEqual([only.get(node), only.get(left)], [15, 2]);
});
