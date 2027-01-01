// Rewritten from Forge WebGL tests/engine/proceduralFoliage.test.ts @ forge-webgl-final (04b5fb23).
// Pure generation assertions retained; old asset serialization and two three checks omitted.
import { test } from "vitest";
import assert from "node:assert/strict";
import { normalizeFoliageTypeParams } from "./foliageTypeParams.ts";
import type { FoliageRuleParams } from "./proceduralFoliage.ts";
import {
  foliageCellSeed, foliageClearance, foliageClearanceKey, foliageClearSplines, foliageFarTintMap,
  generateFoliageBlock, generateFoliageCell, globalFoliageSurface, MAX_FOLIAGE_CELL_INSTANCES,
  worldTerrainFoliageSurface, FoliageTerrainStore, type FoliageCellRequest, type FoliageGlobalMap, type FoliageSurface, type GeneratedFoliageCell,
} from "./proceduralFoliage.ts";
import { TerrainTileMap, terrainHeightAt, terrainSmoothNormalAt } from "../terrain/terrainHeightQuery.ts";
import { createFlatTerrainTile, type TerrainTileData, type WorldTerrainSpline } from "../terrain/terrainTypes.ts";
import { resolveLandscapeSplineMeshChains } from "../terrain/landscape.ts";
import { roundedRoadChain } from "../terrain/roadCentreline.ts";
import { deformRoadPart } from "../terrain/roadMesh.ts";
import { buildTerrainGlobalMap } from "../terrain/terrainGlobalMap.ts";
import { createFlatWorldTerrain } from "../terrain/worldTerrainCreate.ts";
import type { GroundArea } from "../terrain/groundAreas.ts";
import { roadGroundSignature } from "../terrain/roadGround.ts";
import { foliageGeneratorTerrain } from "./foliageCellGenerator.ts";
import { forEachBridgeSpan } from "./riverCrossings.ts";
const RULE: FoliageRuleParams = {
  layerId: "grass",
  density: 2, minWeight: 0.5, seed: 17,
};
const TYPE = normalizeFoliageTypeParams({ name: "Grass", meshAssetId: "grass" });
const REQUEST: FoliageCellRequest = { cellX: 0, cellZ: 0, cellSize: 16, keepFraction: 1 };
const FLAT: FoliageSurface = {
  heightAt: () => 2, normalAt: () => [0, 1, 0], layerWeightAt: () => 1,
  bounds: { minX: -100, maxX: 100, minZ: -100, maxZ: 100 },
};

function translations(cell: GeneratedFoliageCell): string[] {
  return Array.from({ length: cell.count }, (_, i) => Array.from(cell.matrices.slice(i * 16 + 12, i * 16 + 15)).join(","));
}

function near(actual: number | null, expected: number, epsilon = 1e-5): void {
  assert.ok(actual !== null && Math.abs(actual - expected) <= epsilon, `${actual} != ${expected}`);
}

const check = test;
  check("formation footprints exclude plants from both the model ring and far blocks", () => {
    const formationGeology = {
      formations: [{ kind: "cliff" as const, center: [1, 3.5] as [number, number], halfExtents: [4, 3.5] as [number, number], yaw: 0 }],
      offset: [3, 0] as [number, number],
    };
    const original = generateFoliageCell(RULE, TYPE, FLAT, REQUEST);
    const cell = generateFoliageCell(RULE, TYPE, FLAT, { ...REQUEST, formationGeology });
    const block = generateFoliageBlock(RULE, TYPE, FLAT, {
      blockX: 0, blockZ: 0, cellsPerSide: 1, cellSize: REQUEST.cellSize, keepFraction: 1, formationGeology,
    });
    assert.ok(cell.count > 0 && cell.count < original.count);
    assert.deepEqual(cell, block);
    assert.deepEqual(translations(cell), translations(original).filter((translation) => {
      const [x, , z] = translation.split(",").map(Number);
      return x! > 8 || z! > 7;
    }));
  });

  check("procedural foliage: deterministic matrices and nested density subsets keep exact translations", () => {
    assert.deepEqual(generateFoliageCell(RULE, TYPE, FLAT, REQUEST), generateFoliageCell(RULE, TYPE, FLAT, REQUEST));
    const results = [0.25, 0.5, 1].map((keepFraction) => generateFoliageCell(RULE, TYPE, FLAT, { ...REQUEST, keepFraction }));
    assert.ok(results[0]!.count > 0);
    assert.ok(results[0]!.count < results[1]!.count && results[1]!.count < results[2]!.count);
    for (let i = 0; i < 2; i += 1) {
      const larger = new Set(translations(results[i + 1]!));
      for (const translation of translations(results[i]!)) assert.ok(larger.has(translation));
      const matrices = new Set(Array.from({ length: results[i + 1]!.count }, (_, j) =>
        Array.from(results[i + 1]!.matrices.slice(j * 16, (j + 1) * 16)).join(",")));
      for (let j = 0; j < results[i]!.count; j += 1) {
        assert.ok(matrices.has(Array.from(results[i]!.matrices.slice(j * 16, (j + 1) * 16)).join(",")));
      }
    }
  });

  check("procedural foliage: layer, slope, height and unavailable surface filters reject candidates", () => {
    const half: FoliageSurface = { ...FLAT, layerWeightAt: (_id, x) => x < 8 ? 0 : 1 };
    const weighted = generateFoliageCell(RULE, TYPE, half, REQUEST);
    assert.ok(weighted.count > 0);
    for (let i = 0; i < weighted.count; i += 1) assert.ok(weighted.matrices[i * 16 + 12]! >= 8);
    const plane: FoliageSurface = { ...FLAT, normalAt: () => [Math.SQRT1_2, Math.SQRT1_2, 0] };
    assert.equal(generateFoliageCell(RULE, { ...TYPE, slopeMax: 10 }, plane, REQUEST).count, 0);
    assert.equal(generateFoliageCell(RULE, { ...TYPE, heightMin: 3 }, FLAT, REQUEST).count, 0);
    assert.equal(generateFoliageCell(RULE, { ...TYPE, heightMax: 1 }, FLAT, REQUEST).count, 0);
    for (const surface of [{ ...FLAT, layerWeightAt: () => null }, { ...FLAT, normalAt: () => null },
      { ...FLAT, heightAt: () => null }]) assert.equal(generateFoliageCell(RULE, TYPE, surface, REQUEST).count, 0);
    const bounded: FoliageSurface = { ...FLAT, bounds: { minX: 0, maxX: 8, minZ: 0, maxZ: 8 },
      heightAt: (x, z) => x < 8 && z < 8 ? 2 : null };
    const result = generateFoliageCell(RULE, TYPE, bounded, REQUEST);
    assert.ok(result.count > 0);
    for (let i = 0; i < result.count; i += 1) {
      assert.ok(result.matrices[i * 16 + 12]! < 8 && result.matrices[i * 16 + 14]! < 8);
    }
    assert.equal(generateFoliageCell(RULE, TYPE, { ...FLAT, layerWeightAt: () => RULE.minWeight - 0.5e-6 }, REQUEST).count,
      generateFoliageCell(RULE, TYPE, FLAT, REQUEST).count);
  });

  check("procedural foliage: the scaled base of an upright trunk seats at the downhill edge", () => {
    const slope: FoliageSurface = {
      ...FLAT,
      heightAt: (x) => 2 + 0.5 * x,
      normalAt: () => [-1 / Math.sqrt(5), 2 / Math.sqrt(5), 0],
    };
    const rule = { ...RULE, groundRadius: 0.4 };
    const upright: typeof TYPE = { ...TYPE, scaleMin: [2, 2, 2], scaleMax: [2, 2, 2], alignToNormal: false };
    const request = { ...REQUEST, maxInstances: 1 };
    const at = generateFoliageCell(rule, upright, slope, request).matrices;
    const original = generateFoliageCell(RULE, upright, slope, request).matrices;
    near(at[13]!, slope.heightAt(at[12]! - 0.8, at[14]!)!);
    assert.equal(at[12], original[12]);
    assert.equal(at[14], original[14]);
    assert.deepEqual(generateFoliageCell(rule, upright, FLAT, request), generateFoliageCell(RULE, upright, FLAT, request));
    assert.deepEqual(generateFoliageCell(rule, TYPE, slope, request), generateFoliageCell(RULE, TYPE, slope, request));
  });

  check("procedural foliage: caps and disabled requests return exactly sized buffers", () => {
    for (const maxInstances of [0, 1, 7]) {
      const result = generateFoliageCell(RULE, TYPE, FLAT, { ...REQUEST, maxInstances });
      assert.equal(result.count, maxInstances);
      assert.equal(result.matrices.length, result.count * 16);
    }
    const capped = generateFoliageCell({ ...RULE, density: 8 }, TYPE, FLAT, { ...REQUEST, cellSize: 32 });
    assert.equal(capped.count, MAX_FOLIAGE_CELL_INSTANCES);
    assert.equal(capped.matrices.length, MAX_FOLIAGE_CELL_INSTANCES * 16);
    for (const request of [{ ...REQUEST, cellSize: 0 }, { ...REQUEST, cellSize: -1 },
      { ...REQUEST, keepFraction: 0 }, { ...REQUEST, keepFraction: -1 }]) {
      assert.deepEqual(generateFoliageCell(RULE, TYPE, FLAT, request), { count: 0, matrices: new Float32Array(0) });
    }
    assert.equal(generateFoliageCell({ ...RULE, density: 0 }, TYPE, FLAT, REQUEST).matrices.length, 0);
    assert.equal(generateFoliageCell({ ...RULE, density: -1 }, TYPE, FLAT, REQUEST).count, 0);
  });

  check("procedural foliage: cell seeds are unsigned, distinct nearby and support negative layouts", () => {
    // Frozen outputs read from forge-webgl-final, independent of the port.
    assert.equal(foliageCellSeed(17, 0, 0), 2463138948);
    assert.equal(foliageCellSeed(-1, -2, 3), 1998458221);
    assert.equal(foliageCellSeed(1, 1, -1), 2266386124);
    const seeds = new Set<number>();
    for (let z = -10; z <= 10; z += 1) {
      for (let x = -10; x <= 10; x += 1) {
        const seed = foliageCellSeed(1, x, z);
        assert.equal(seed, seed >>> 0);
        seeds.add(seed);
      }
    }
    assert.equal(seeds.size, 441);
    assert.equal(foliageCellSeed(-1, -2, 3), foliageCellSeed(0xffffffff, -2, 3));
    const negative = generateFoliageCell(RULE, TYPE, FLAT, { ...REQUEST, cellX: -1, cellZ: -1 });
    assert.ok(negative.count > 0);
    assert.notDeepEqual(negative.matrices, generateFoliageCell(RULE, TYPE, FLAT, REQUEST).matrices);
    const adjacent = generateFoliageCell(RULE, TYPE, FLAT, { ...REQUEST, cellX: 1 });
    assert.notEqual(negative.matrices[12]! + 16, adjacent.matrices[12]! - 16);
    for (let i = 0; i < negative.count; i += 1) {
      assert.ok(negative.matrices[i * 16 + 12]! >= -16 && negative.matrices[i * 16 + 12]! < 0);
      assert.ok(negative.matrices[i * 16 + 14]! >= -16 && negative.matrices[i * 16 + 14]! < 0);
    }
  });

  check("procedural foliage: world surface uses exact resident tile heights, seam normals and layer ids", () => {
    const def = { tileQuads: 2, spacing: 2, tilesX: 2, tilesZ: 1,
      origin: [10, 5, -4] as [number, number, number], layers: [{ id: "a" }, { id: "b" }, { id: "c" }] };
    const tiles = new TerrainTileMap();
    for (let x = 0; x < 2; x += 1) {
      const tile: TerrainTileData = { x, z: 0, size: 3, layerCount: 2,
        heights: Float32Array.from({ length: 9 }, (_, i) => x * 2 + i % 3 + Math.floor(i / 3)),
        weights: new Uint8Array(9 * 4) };
      for (let i = 0; i < 9; i += 1) { tile.weights[i * 4] = 51; tile.weights[i * 4 + 1] = 204; }
      tiles.set(tile);
    }
    const surface = worldTerrainFoliageSurface(def, tiles);
    assert.deepEqual(surface.bounds, { minX: 10, maxX: 18, minZ: -4, maxZ: 0 });
    for (const x of [10, 13.9, 14, 14.1, 18]) {
      assert.equal(surface.heightAt(x, -2), terrainHeightAt(def, tiles, x, -2));
      assert.deepEqual(surface.normalAt(x, -2), terrainSmoothNormalAt(def, tiles, x, -2));
      near(surface.layerWeightAt("a", x, -2), 0.2);
      near(surface.layerWeightAt("b", x, -2), 0.8);
      assert.equal(surface.layerWeightAt("c", x, -2), 0);
    }
    assert.equal(surface.layerWeightAt("unknown", 14, -2), null);
    assert.equal(surface.heightAt(9, -2), null);
    assert.equal(surface.layerWeightAt("b", 9, -2), null);
    tiles.delete(1, 0);
    assert.equal(surface.heightAt(15, -2), null);
    assert.equal(surface.normalAt(15, -2), null);
    assert.equal(surface.layerWeightAt("b", 15, -2), null);
    assert.equal(surface.heightAt(14, -2), terrainHeightAt(def, tiles, 14, -2));
  });

  // Ground rises with X (height = x), so a height band cuts the cell along X.
  const RAMP: FoliageSurface = { ...FLAT, heightAt: (x) => x };
  const heights = (cell: GeneratedFoliageCell): number[] =>
    Array.from({ length: cell.count }, (_, i) => cell.matrices[i * 16 + 13]!);
  const scales = (cell: GeneratedFoliageCell): number[] =>
    Array.from({ length: cell.count }, (_, i) => Math.hypot(cell.matrices[i * 16]!, cell.matrices[i * 16 + 1]!, cell.matrices[i * 16 + 2]!));
  const subset = (small: GeneratedFoliageCell, large: GeneratedFoliageCell): void => {
    const all = new Set(translations(large));
    for (const translation of translations(small)) assert.ok(all.has(translation), `${translation} missing`);
  };

  check("procedural foliage rule bands: Height Min/Max cut hard, an open side and the type limits still apply", () => {
    const full = generateFoliageCell(RULE, TYPE, RAMP, REQUEST);
    const capped = generateFoliageCell({ ...RULE, heightMax: 8 }, TYPE, RAMP, REQUEST);
    assert.ok(capped.count > 0 && capped.count < full.count);
    assert.ok(heights(capped).every((y) => y <= 8));
    subset(capped, full);
    const band = generateFoliageCell({ ...RULE, heightMin: 4, heightMax: 8 }, TYPE, RAMP, REQUEST);
    assert.ok(heights(band).every((y) => y >= 4 && y <= 8) && band.count < capped.count);
    // The type's own Height Max is a hard limit on top of the rule's band.
    const typeCapped = generateFoliageCell({ ...RULE, heightMax: 8 }, { ...TYPE, heightMax: 6 }, RAMP, REQUEST);
    assert.ok(heights(typeCapped).every((y) => y <= 6));
  });

  check("procedural foliage rule bands: falloff thins the edge as a nested subset, never moves a plant", () => {
    const hard8 = generateFoliageCell({ ...RULE, heightMax: 8 }, TYPE, RAMP, REQUEST);
    const soft = generateFoliageCell({ ...RULE, heightMax: 8, heightFalloff: 4 }, TYPE, RAMP, REQUEST);
    const hard12 = generateFoliageCell({ ...RULE, heightMax: 12 }, TYPE, RAMP, REQUEST);
    assert.ok(hard8.count < soft.count && soft.count < hard12.count);
    assert.ok(heights(soft).every((y) => y < 12));
    subset(hard8, soft);
    subset(soft, hard12);
    // Thinning grows toward the outer edge of the falloff.
    const inBand = (lo: number, hi: number) => heights(soft).filter((y) => y >= lo && y < hi).length;
    assert.ok(inBand(8, 10) > inBand(10, 12));
  });

  check("procedural foliage rule bands: Edge Scale shrinks plants in the falloff only", () => {
    const rule = { ...RULE, heightMax: 8, heightFalloff: 4 };
    const plain = generateFoliageCell(rule, TYPE, RAMP, REQUEST);
    const shrunk = generateFoliageCell({ ...rule, edgeScale: 0.25 }, TYPE, RAMP, REQUEST);
    assert.deepEqual(translations(shrunk), translations(plain));
    const ys = heights(shrunk), ss = scales(shrunk);
    assert.ok(scales(plain).every((scale) => Math.abs(scale - 1) < 1e-5));
    ys.forEach((y, i) => {
      if (y <= 8) near(ss[i]!, 1);
      else assert.ok(ss[i]! < 1 && ss[i]! >= 0.25 - 1e-5);
    });
    assert.ok(ys.some((y) => y > 8));
  });

  check("procedural foliage rule bands: a band that covers everything matches an unbanded rule bit for bit", () => {
    assert.deepEqual(
      generateFoliageCell({ ...RULE, heightMin: -1e4, heightMax: 1e4, heightFalloff: 5, edgeScale: 0.2 }, TYPE, RAMP, REQUEST),
      generateFoliageCell(RULE, TYPE, RAMP, REQUEST),
    );
  });

  check("far foliage surface: exact tiles where resident, the global map elsewhere", () => {
    const def = { tileQuads: 4, spacing: 2, tilesX: 2, tilesZ: 1,
      origin: [0, 10, 0] as [number, number, number], layers: [{ id: "a" }, { id: "b" }] };
    // Global map: stride 2 vertices (4 m); height = 10 + 0.5 * x (world-space), layer b weight 255.
    const width = 5, height = 3;
    const global: FoliageGlobalMap = {
      map: { width, height, stride: 2, heights: Float32Array.from({ length: width * height }, (_, i) => 10 + (i % width) * 4 * 0.5) },
      normals: new Float32Array(width * height * 3),
      weights: Uint8Array.from({ length: width * height * 4 * 2 }, (_, i) => (i % 4 === 1 && i < width * height * 4 ? 255 : 0)),
    };
    const tiles = new TerrainTileMap();
    const surface = globalFoliageSurface(def, global, tiles);
    near(surface.heightAt(6, 3), 10 + 3);
    near(surface.layerWeightAt("b", 6, 3), 1);
    near(surface.layerWeightAt("a", 6, 3), 0);
    assert.deepEqual(surface.normalAt(6, 3), [0, 1, 0]);
    assert.equal(surface.exact, false);
    assert.equal(surface.heightAt(20, 3), null, "off the map");
    assert.equal(surface.layerWeightAt("missing", 6, 3), null);
    const tile: TerrainTileData = { x: 0, z: 0, size: 5, layerCount: 2,
      heights: new Float32Array(25).fill(7), weights: new Uint8Array(25 * 4) };
    tiles.set(tile);
    const mixed = globalFoliageSurface(def, global, tiles);
    assert.equal(mixed.heightAt(3, 3), terrainHeightAt(def, tiles, 3, 3));
    assert.equal(mixed.exact, true);
    near(mixed.heightAt(12, 3), 16);
    assert.equal(mixed.exact, false);
  });

  check("far foliage block: the ring cells of a block, packed, at the same positions", () => {
    const block = generateFoliageBlock(RULE, TYPE, RAMP, { blockX: -1, blockZ: 1, cellSize: 8, cellsPerSide: 2, keepFraction: 0.5 });
    const cells = [[-2, 2], [-1, 2], [-2, 3], [-1, 3]].map(([cellX, cellZ]) =>
      generateFoliageCell(RULE, TYPE, RAMP, { cellX: cellX!, cellZ: cellZ!, cellSize: 8, keepFraction: 0.5 }));
    assert.equal(block.count, cells.reduce((sum, cell) => sum + cell.count, 0));
    assert.deepEqual(translations(block).sort(), cells.flatMap(translations).sort());
  });

  check("far foliage tint: coverage where the rule grows, nothing elsewhere, and the plants' colour", () => {
    const def = { tileQuads: 4, spacing: 2, tilesX: 1, tilesZ: 1, origin: [0, 0, 0] as [number, number, number], layers: [{ id: "grass" }] };
    const width = 3, height = 3;
    // Heights 0, 10, 20 along X; grass weight 255 except the last column (0).
    const global: FoliageGlobalMap = {
      map: { width, height, stride: 2, heights: Float32Array.from({ length: 9 }, (_, i) => (i % 3) * 10) },
      normals: new Float32Array(27),
      weights: Uint8Array.from({ length: 9 * 4 * 2 }, (_, i) => (i < 36 && i % 4 === 0 && Math.floor(i / 4) % 3 !== 2 ? 255 : 0)),
    };
    const type = normalizeFoliageTypeParams({ name: "Tree", meshAssetId: "tree", farTint: 0.5 });
    const rule = { ...RULE, layerId: "grass", density: 0.01, minWeight: 0.5 };
    const source = { rule, type, color: [0.02, 0.05, 0.02] as const, footprint: 30 };
    const tint = foliageFarTintMap(def, global, [source])!;
    const cover = 0.5 * (1 - Math.exp(-4 * 0.01 * 30));
    near(tint.coverage[0]!, cover);
    near(tint.coverage[1]!, cover);
    assert.equal(tint.coverage[2], 0, "no grass, no tint");
    tint.color.forEach((channel, i) => near(channel, [0.02, 0.05, 0.02][i]!));
    const capped = foliageFarTintMap(def, global, [{ ...source, rule: { ...rule, heightMax: 5 } }])!;
    near(capped.coverage[0]!, cover);
    assert.equal(capped.coverage[1], 0, "above the rule's Height Max");
    assert.equal(foliageFarTintMap(def, global, [{ ...source, type: { ...type, farTint: 0 } }]), null);
  });


function track(points: [number, number][], clear: [number, number][]): WorldTerrainSpline {
  return {
    id: "track", coordinateSpace: "world",
    points: points.map(([x, z], i) => ({ id: String(i), position: [x, 0, z], width: 3, falloff: 2 })),
    segments: points.slice(1).map((_, i) => ({
      id: String(i), startPointId: String(i), endPointId: String(i + 1),
      mesh: { enabled: true, assetId: "track", deform: true, clear },
    })),
  };
}

check("regional painted paths clear the core in resident and distant foliage, and retain bank plants", () => {
  const { def } = createFlatWorldTerrain({ name: "Path", tileQuads: 64, tilesX: 1, tilesZ: 1, spacing: 0.25, baseHeight: 0 });
  def.origin = [0, 0, 0];
  def.layers = [{ id: "grass", name: "Grass", color: "#00ff00" }, { id: "road", name: "Road", color: "#777777" }];
  const path = track([[8, 0], [8, 16]], []);
  delete path.segments[0]!.mesh;
  path.segments[0]!.paint = { enabled: true, strength: 1, layerId: "road", width: 2, falloff: 1 };
  def.splines = [path];
  const ground = { signature: roadGroundSignature(def), order: [path.id], changes: [], bridgeDecks: [
    { center: [3, 8] as const, direction: [1, 0] as const, halfLength: 1, halfWidth: 2, top: 0.05 },
  ] };
  const store = new FoliageTerrainStore();
  const tile = createFlatTerrainTile(def, 0, 0);
  const register = (regional: boolean) => {
    store.setTerrain("ground", foliageGeneratorTerrain({ ...def, ...(regional ? { generatedGround: { def, ground: { road: ground } } } : {}) }));
    store.setTile("ground", tile);
    return store.generate("ground", RULE, TYPE, REQUEST);
  };
  const legacy = register(false), cell = register(true);
  const distances = (result: GeneratedFoliageCell) => translations(result).map(t => Math.abs(Number(t.split(",")[0]) - 8));
  assert.ok(distances(legacy).some(d => d < 1));
  assert.ok(distances(cell).every(d => d > 1));
  assert.ok(distances(cell).some(d => d > 1 && d < 2));
  assert.ok(translations(cell).every(t => {
    const [x, , z] = t.split(",").map(Number);
    return Math.abs(x! - 3) > 1 || Math.abs(z! - 8) > 2;
  }));
  store.removeTile("ground", 0, 0);
  const weights = new Uint8Array(16);
  for (let i = 0; i < 4; i++) weights[i * 4] = 255;
  store.setGlobal("ground", { map: { width: 2, height: 2, stride: 64, heights: new Float32Array(4) },
    normals: new Float32Array(12), weights });
  const block = store.generateBlock("ground", RULE, TYPE, { blockX: 0, blockZ: 0, cellsPerSide: 1, cellSize: 16, keepFraction: 1 });
  assert.deepEqual(block, { ...cell, exact: false });
});

check("a bush keeps off a yard's painted ground", () => {
  const { def } = createFlatWorldTerrain({ name: "Yard", tileQuads: 64, tilesX: 1, tilesZ: 1, spacing: 0.25, baseHeight: 0 });
  def.origin = [0, 0, 0];
  def.layers = [{ id: "grass", name: "Grass", color: "#00ff00" }];
  def.splines = [track([[2, 2], [14, 2]], [])];
  const grown = (areas: GroundArea[], type: typeof TYPE) => {
    const store = new FoliageTerrainStore();
    const ground = { road: { signature: roadGroundSignature(def), order: [def.splines![0]!.id], changes: [], areas } };
    store.setTerrain("ground", { ...foliageGeneratorTerrain(def), generatedGround: { def, ground } });
    store.setTile("ground", createFlatTerrainTile(def, 0, 0));
    return translations(store.generate("ground", RULE, type, REQUEST));
  };
  const yard: GroundArea[] = [{ id: "path", layer: "grass", fade: 0, polygon: [[6, 7], [10, 7], [10, 9], [6, 9]] }];
  const near = (t: string): boolean => {
    const [x, , z] = t.split(",").map(Number);
    return Math.hypot(Math.max(6 - x!, 0, x! - 10), Math.max(7 - z!, 0, z! - 9)) < 1.5;
  };
  const free = grown([], { ...TYPE, tall: true });
  assert.ok(free.some(near));
  assert.deepEqual(grown(yard, { ...TYPE, tall: true }), free.filter((t) => !near(t)));
  assert.deepEqual(grown(yard, TYPE), grown([], TYPE));
});

check("nothing grows under a deck the road's spline names, and a river plant sees its footprint", () => {
  const { def } = createFlatWorldTerrain({ name: "Deck", tileQuads: 64, tilesX: 1, tilesZ: 1, spacing: 0.25, baseHeight: 0 });
  def.origin = [0, 0, 0];
  def.layers = [{ id: "grass", name: "Grass", color: "#00ff00" }];
  const road = track([[2, 8], [14, 8]], []);
  Object.assign(road.segments[0]!, { deck: { width: 5 } });
  const grown = (splines: WorldTerrainSpline[], type = TYPE) => {
    const store = new FoliageTerrainStore();
    store.setTerrain("ground", foliageGeneratorTerrain({ ...def, splines }));
    store.setTile("ground", createFlatTerrainTile(def, 0, 0));
    return translations(store.generate("ground", RULE, type, REQUEST));
  };
  const under = (t: string): boolean => {
    const [x, , z] = t.split(",").map(Number);
    return x! > 2 && x! < 14 && Math.abs(z! - 8) < 2.5;
  };
  const free = grown([]);
  assert.ok(free.some(under));
  assert.deepEqual(grown([road]), free.filter((t) => !under(t)));
  // A modelled bridge keeps a bush off its railing as well; grass comes up to it.
  Object.assign(road.segments[0]!, { deck: { width: 5, style: "stone" } });
  const near = (t: string): boolean => {
    const [x, , z] = t.split(",").map(Number);
    return Math.hypot(Math.max(2 - x!, 0, x! - 14), Math.max(Math.abs(z! - 8) - 2.5, 0)) < 2;
  };
  assert.deepEqual(grown([road]), free.filter((t) => !under(t)));
  const bushes = grown([], { ...TYPE, tall: true });
  assert.ok(bushes.some((t) => near(t) && !under(t)));
  assert.deepEqual(grown([road], { ...TYPE, tall: true }), bushes.filter((t) => !near(t)));
  Object.assign(road.segments[0]!, { deck: { width: 5 } });
  const spans: unknown[] = [];
  forEachBridgeSpan(road, (a, b, strips) => spans.push([a, b, strips]));
  assert.deepEqual(spans, [[[2, 0, 8], [14, 0, 8], [[-2.5, 2.5]]]]);
});

check("nothing grows on cleared ground, near or far, and the rest stands as it did", () => {
  const def = { tileQuads: 16, spacing: 1, tilesX: 1, tilesZ: 1, origin: [0, 0, 0] as [number, number, number],
    layers: [{ id: "grass", name: "Grass", color: "#00ff00" }] };
  const store = new FoliageTerrainStore();
  store.setTerrain("ground", def);
  store.setTile("ground", createFlatTerrainTile(def, 0, 0));
  const grow = () => translations(store.generate("ground", RULE, TYPE, REQUEST));
  const before = grow();
  store.setClearings([{ outline: [[4, 4], [8, 4], [8, 8], [4, 8]], clear: 1 }]);
  const outside = before.filter((at) => {
    const [x, , z] = at.split(",").map(Number) as [number, number, number];
    return Math.hypot(Math.max(4 - x, 0, x - 8), Math.max(4 - z, 0, z - 8)) >= 1;
  });
  assert.ok(outside.length < before.length);
  assert.deepEqual(grow(), outside);
  store.setGlobal("ground", { map: { width: 2, height: 2, stride: 16, heights: new Float32Array(4) }, normals: new Float32Array(12), weights: new Uint8Array(16).fill(255) });
  assert.deepEqual(translations(store.generateBlock("ground", RULE, TYPE, { blockX: 0, blockZ: 0, cellsPerSide: 1, cellSize: 16, keepFraction: 1 })), outside);
  store.setClearings([]);
  assert.deepEqual(grow(), before);
});

check("wheel tracks remove only their own matrices from cells, cluster centres, attachments and distant blocks", () => {
  const def = { tileQuads: 16, spacing: 1, tilesX: 1, tilesZ: 1, origin: [0, 0, 0] as [number, number, number],
    layers: [{ id: "grass", name: "Grass", color: "#00ff00" }] };
  const tile = createFlatTerrainTile(def, 0, 0);
  const store = new FoliageTerrainStore();
  const road = track([[8, 0], [8, 16]], [[-1.25, -0.4], [0.4, 1.25]]);
  const disabled = structuredClone(road);
  disabled.segments[0]!.mesh!.enabled = false;
  const inactive = [{ ...road, hidden: true }, disabled, track([[8, 0], [8, 16]], [])];
  assert.equal(foliageClearance(foliageClearSplines({ ...def, splines: inactive })), undefined);
  const centre = { ...RULE, cluster: { spacing: 2, radius: 1, centre: true } };
  const attached = { ...RULE, attached: [{ rule: centre, type: TYPE }] };
  for (const rule of [RULE, centre, attached]) {
    const grow = (splines?: WorldTerrainSpline[]) => {
      store.setTerrain("ground", { ...def, ...(splines ? { splines } : {}) });
      store.setTile("ground", tile);
      return store.generate("ground", rule, TYPE, REQUEST);
    };
    const original = grow();
    assert.deepEqual(grow(inactive), original);
    const cell = grow([road]);
    const kept = original.matrices.filter((_, i, all) => {
      const distance = Math.abs(all[Math.floor(i / 16) * 16 + 12]! - 8);
      return distance < 0.4 || distance > 1.25;
    });
    assert.ok(cell.count > 0 && cell.count < original.count);
    assert.deepEqual(cell.matrices, kept);
    store.removeTile("ground", 0, 0);
    store.setGlobal("ground", { map: { width: 2, height: 2, stride: 16, heights: new Float32Array(4) },
      normals: new Float32Array(12), weights: new Uint8Array(16).fill(255) });
    const block = store.generateBlock("ground", rule, TYPE, { blockX: 0, blockZ: 0, cellsPerSide: 1, cellSize: 16, keepFraction: 1 });
    assert.deepEqual(block, { ...cell, exact: false });
  }
});

check("smooth clearance follows the mesh past the chord, including the tangent from an uncleared neighbour", () => {
  const road = track([[0, 0], [16, 0], [16, 16]], [[-0.1, 0.1]]);
  road.smooth = true;
  delete road.segments[1]!.mesh!.clear;
  const excludes = foliageClearance([road])!;
  assert.ok(excludes(9, -1));
  assert.ok(!excludes(9, 0));
  assert.ok(!excludes(16, 16));
  const key = foliageClearanceKey([road]);
  road.points[0]!.width = 8;
  road.points[1]!.position[1] = 2;
  road.segments[0]!.mesh!.collision = false;
  assert.equal(foliageClearanceKey([road]), key);
  road.points[2]!.position[2] = 32;
  assert.notEqual(foliageClearanceKey([road]), key);
});

check("asymmetric clearance follows the bent module's +X even on a reversed chain edge", () => {
  const road = track([[0, 0], [0, 8], [8, 8]], [[0.8, 1.2]]);
  Object.assign(road.segments[1]!, { startPointId: "2", endPointId: "1" });
  const chain = roundedRoadChain(resolveLandscapeSplineMeshChains(road)[0]!);
  const part = deformRoadPart({
    // Three rings of the road: on its straight, in the rounded corner and after it; the track and the far side of each.
    attributes: { position: { size: 3, values: Float32Array.of(1, 0, 0, -1, 0, 0, 1, 0, 2, -1, 0, 2, 1, 0, 8, -1, 0, 8, 1, 0, 14, -1, 0, 14, 1, 0, 16) } },
    indices: null,
  }, chain, () => [0, 1, 0])!;
  const v = part.attributes.position!.values;
  const inner = foliageClearance([road])!;
  const outer = foliageClearance([track([[0, 0], [0, 8], [8, 8]], [[-1.2, -0.8]])])!;
  for (const vertex of [2, 4, 6]) {
    const [x, z, farX, farZ] = [v[vertex * 3]!, v[vertex * 3 + 2]!, v[vertex * 3 + 3]!, v[vertex * 3 + 5]!];
    assert.ok(inner(x, z) && !inner(farX, farZ), `inner ${vertex}`);
    assert.ok(outer(farX, farZ) && !outer(x, z), `outer ${vertex}`);
  }
});

check("foliage terrain store: snapshots inputs, removes tiles, replaces terrains and clears ownership", () => {
  const def = { tileQuads: 2, spacing: 2, tilesX: 1, tilesZ: 1,
    origin: [0, 10, 0] as [number, number, number], layers: [{ id: "grass" }] };
  const tile: TerrainTileData = { x: 0, z: 0, size: 3, layerCount: 1,
    heights: new Float32Array(9).fill(3), weights: new Uint8Array(36) };
  for (let i = 0; i < 9; i += 1) tile.weights[i * 4] = 255;
  const store = new FoliageTerrainStore();
  const request = { ...REQUEST, cellSize: 2 };
  assert.throws(() => store.setTile("missing", tile), /Unknown foliage terrain: missing/);
  assert.throws(() => store.generate("missing", RULE, TYPE, request), /Unknown foliage terrain: missing/);
  store.setTerrain("ground", def);
  store.setTile("ground", tile);
  const before = store.generate("ground", RULE, TYPE, request);
  assert.equal(before.count, 9);
  for (let i = 0; i < before.count; i += 1) assert.equal(before.matrices[i * 16 + 13], 13);
  def.origin[1] = 100;
  def.layers[0]!.id = "changed";
  tile.heights.fill(100);
  tile.weights.fill(0);
  assert.deepEqual(store.generate("ground", RULE, TYPE, request), before);
  store.removeTile("ground", 0, 0);
  assert.equal(store.generate("ground", RULE, TYPE, request).count, 0);
  store.removeTile("missing", 0, 0);
  store.setTile("ground", tile);
  store.setTerrain("ground", def);
  assert.equal(store.generate("ground", RULE, TYPE, request).count, 0);
  store.removeTerrain("ground");
  assert.throws(() => store.generate("ground", RULE, TYPE, request), /Unknown foliage terrain/);
  store.setTerrain("other", def);
  store.clear();
  assert.throws(() => store.generate("other", RULE, TYPE, request), /Unknown foliage terrain/);
});

check("far foliage: existing global map keeps world heights and height filters with a nonzero datum", () => {
  const def = { tileQuads: 4, spacing: 2, tilesX: 1, tilesZ: 1,
    origin: [0, 10, 0] as [number, number, number], layers: [{ id: "grass" }] };
  const tiles = new TerrainTileMap();
  tiles.set({ x: 0, z: 0, size: 5, layerCount: 1,
    heights: new Float32Array(25).fill(3), weights: new Uint8Array(100) });
  const map = buildTerrainGlobalMap(def, tiles, 2);
  const global: FoliageGlobalMap = { map, normals: new Float32Array(12),
    weights: Uint8Array.from({ length: 16 }, (_, i) => i % 4 === 0 ? 255 : 0) };
  tiles.delete(0, 0);
  const surface = globalFoliageSurface(def, global, tiles);
  assert.equal(surface.heightAt(3, 3), 13);
  assert.equal(surface.exact, false);
  const source = { rule: RULE, type: { ...TYPE, farTint: 1, heightMax: 14 }, color: [0.1, 0.2, 0.3] as const, footprint: 1 };
  const tint = foliageFarTintMap(def, global, [source])!;
  assert.ok(tint.coverage.every((value) => value > 0));
  const rejected = foliageFarTintMap(def, global, [{ ...source, type: { ...source.type, heightMin: 14 } }])!;
  assert.ok(rejected.coverage.every((value) => value === 0));
});

// PLE-01: a lake ecosystem rule's water band.
test("a water band keeps plants in its depth and shore bands and never moves the others", () => {
  // Ground falls 0.25 m per metre along X from 2 m; the lake's level is 0, its shore at x = 8.
  const lake: FoliageSurface = {
    ...FLAT,
    heightAt: (x) => 2 - x * 0.25,
    water: (body, x) => body === "lake" ? { level: 0, distance: x - 8, shelter: 0.5 } : null,
  };
  const free = generateFoliageCell({ ...RULE, layerId: "", water: { body: "lake" } }, TYPE, lake, REQUEST);
  const shallow = generateFoliageCell({ ...RULE, layerId: "", water: { body: "lake", depth: { min: 0, max: 1, falloff: 0 } } }, TYPE, lake, REQUEST);
  assert.ok(shallow.count > 0 && shallow.count < free.count);
  const kept = new Set(translations(free));
  for (const t of translations(shallow)) assert.ok(kept.has(t), "a band only removes plants");
  for (let i = 0; i < shallow.count; i += 1) {
    const x = shallow.matrices[i * 16 + 12]!, y = shallow.matrices[i * 16 + 13]!;
    assert.ok(-y >= -1e-6 && -y <= 1 + 1e-6, `depth ${-y} at x ${x}`);
  }
  // Another body, or a surface without water, grows nothing.
  assert.equal(generateFoliageCell({ ...RULE, layerId: "", water: { body: "pond" } }, TYPE, lake, REQUEST).count, 0);
  assert.equal(generateFoliageCell({ ...RULE, layerId: "", water: { body: "lake" } }, TYPE, FLAT, REQUEST).count, 0);
  // A shelter band outside the field's value removes everything.
  assert.equal(generateFoliageCell({ ...RULE, layerId: "", water: { body: "lake", shelter: { min: 0.8, max: 1, falloff: 0 } } }, TYPE, lake, REQUEST).count, 0);
});

test("a surface-anchored water rule floats its plants on the level, upright", () => {
  const lake: FoliageSurface = {
    ...FLAT,
    heightAt: () => -2, normalAt: () => [Math.SQRT1_2, Math.SQRT1_2, 0],
    water: () => ({ level: 0.5, distance: 10, shelter: 1 }),
  };
  const cell = generateFoliageCell({ ...RULE, layerId: "", water: { body: "lake", anchor: "surface" } }, { ...TYPE, alignToNormal: true }, lake, REQUEST);
  assert.ok(cell.count > 0);
  for (let i = 0; i < cell.count; i += 1) {
    const m = cell.matrices.subarray(i * 16, i * 16 + 16);
    assert.ok(m[13]! >= 0.5 + TYPE.zOffsetMin - 1e-6 && m[13]! <= 0.5 + TYPE.zOffsetMax + 1e-6);
    // Upright: the model's up axis is world up.
    assert.ok(Math.abs(m[4]!) < 1e-6 && Math.abs(m[6]!) < 1e-6 && m[5]! > 0);
  }
});

test("water-oriented foliage faces the signed shore gradient and follows the ground slope", () => {
  const shoreX = -0.6, shoreZ = 0.8;
  const normal: [number, number, number] = [shoreX * 0.3, Math.sqrt(0.91), shoreZ * 0.3];
  const lake: FoliageSurface = {
    ...FLAT,
    heightAt: (x, z) => -(normal[0] * x + normal[2] * z) / normal[1],
    normalAt: () => normal,
    water: (_body, x, z) => ({ level: 0, distance: shoreX * x + shoreZ * z, shelter: 0.5 }),
  };
  const type = { ...TYPE, alignToNormal: true, randomYaw: true };
  for (const cluster of [undefined, { centre: true, spacing: 4, radius: 1 }]) {
    const rule: FoliageRuleParams = { ...RULE, cluster, water: { body: "lake", orientation: "towardWater" } };
    const oriented = generateFoliageCell(rule, type, lake, REQUEST);
    assert.ok(oriented.count > 0);
    const defaultRule = { ...rule, water: { body: "lake" } };
    const defaultCell = generateFoliageCell(defaultRule, type, lake, REQUEST);
    assert.deepEqual(translations(oriented), translations(defaultCell));
    const inset = generateFoliageCell({ ...rule, water: { ...rule.water!, groundInset: 0.24 } }, type, lake, REQUEST);
    const parallel = generateFoliageCell({ ...rule, water: { body: "lake", orientation: "alongShore" } }, type, lake, REQUEST);
    assert.equal(inset.count, oriented.count);
    assert.deepEqual(translations(parallel), translations(oriented));
    for (let i = 0; i < oriented.count; i++) {
      const m = oriented.matrices.subarray(i * 16, i * 16 + 16);
      const projection = m[0]! * shoreX + m[2]! * shoreZ;
      assert.ok(projection > 0.9 * Math.hypot(m[0]!, m[2]!), "local +X faces the lake");
      const tangent = parallel.matrices.subarray(i * 16, i * 16 + 16);
      assert.ok(Math.abs(tangent[0]! * shoreX + tangent[2]! * shoreZ) < 0.4 * Math.hypot(tangent[0]!, tangent[2]!), "local +X follows the shore");
      const upLength = Math.hypot(m[4]!, m[5]!, m[6]!);
      normal.forEach((value, axis) => near(m[4 + axis]! / upLength, value));
      near(inset.matrices[i * 16 + 13]! + 0.24, m[13]!);
    }
    const flatField = { ...lake, water: () => ({ level: 0, distance: 0, shelter: 0.5 }) };
    assert.deepEqual(generateFoliageCell(rule, type, flatField, REQUEST), defaultCell);
  }
});

test("a blocked centre leaves neither a ring nor attachments, even when their own sites are clear", () => {
  const surface: FoliageSurface = { ...FLAT, water: () => ({ level: 2, distance: 0, shelter: 0 }) };
  const base = { ...RULE, water: { body: "brook" } };
  const tree = { ...base, cluster: { centre: true, spacing: 6, radius: 2 } };
  const trunk = { ...normalizeFoliageTypeParams({ scaleMin: [2, 2, 2] }), footprint: Array(16).fill(0.75) };
  const anchors = [{ rule: tree, type: trunk }];
  const counts = () => [
    generateFoliageCell(tree, trunk, surface, REQUEST).count,
    generateFoliageCell({ ...base, around: { anchors, inner: 0, outer: 1 } }, TYPE, surface, REQUEST).count,
    generateFoliageCell({ ...base, attached: anchors }, TYPE, surface, REQUEST).count,
  ];
  assert.ok(counts().every(count => count > 0));
  surface.blockedAt = (body, _x, _z, radius) => body === "brook" && radius >= 1.5;
  assert.deepEqual(counts(), [0, 0, 0]);
});

test("shore roots follow only accepted trees on steep ground, with the same pivots and scales across cell sizes", () => {
  const lake: FoliageSurface = {
    ...FLAT,
    heightAt: (x) => 1 - Math.max(0, x - 8) * 0.3,
    normalAt: (x) => x > 8 ? [0.3, Math.sqrt(0.91), 0] : [0, 1, 0],
    water: () => ({ level: -10, distance: -3, shelter: 1 }),
    layerWeightAt: (id, _x, z) => id === "forest" && z > 12 ? 0.6 : 0,
  };
  const tree: FoliageRuleParams = {
    ...RULE, layerId: "", cluster: { centre: true, spacing: 3, radius: 1.5 }, avoidPaint: ["forest"], water: { body: "lake" },
  };
  const treeType = { ...TYPE, alignToNormal: false };
  const roots: FoliageRuleParams = {
    ...RULE, layerId: "", slopeMin: 13, water: { body: "lake" }, attached: [{ rule: tree, type: treeType }],
  };
  const rootType = { ...TYPE, alignToNormal: true };
  const at = (cell: GeneratedFoliageCell, read: (m: Float32Array) => void) => {
    for (let i = 0; i < cell.count; i++) read(cell.matrices.subarray(i * 16, i * 16 + 16));
  };
  const kept = new Map<string, number>();
  at(generateFoliageCell(tree, treeType, lake, REQUEST), (m) => {
    assert.ok(m[14]! <= 12);
    if (m[12]! > 8) kept.set(`${m[12]}/${m[14]}`, Math.hypot(m[0]!, m[1]!, m[2]!));
  });
  assert.ok(kept.size > 0);
  const keys = new Set<string>();
  for (let cellZ = 0; cellZ < 2; cellZ++) for (let cellX = 0; cellX < 2; cellX++) {
    at(generateFoliageCell(roots, rootType, lake, { ...REQUEST, cellX, cellZ, cellSize: 8 }), (m) => {
      const key = `${m[12]}/${m[14]}`;
      assert.ok(!keys.has(key));
      near(Math.hypot(m[0]!, m[1]!, m[2]!), kept.get(key)!);
      near(m[4]! / Math.hypot(m[4]!, m[5]!, m[6]!), 0.3);
      keys.add(key);
    });
  }
  assert.deepEqual(keys, new Set(kept.keys()));
});

check("foliage terrain store: two lakes at different levels keep their water bands apart", () => {
  // Ground rises 0.25 m per metre along X from -2 m; lake A (level 0) covers x 0..8, lake B (level 1.5) x 8..16.
  const def = { tileQuads: 16, spacing: 1, tilesX: 1, tilesZ: 1, origin: [0, 0, 0] as [number, number, number], layers: [{ id: "grass" }] };
  const size = 17;
  const tile: TerrainTileData = { x: 0, z: 0, size, layerCount: 1, heights: new Float32Array(size * size), weights: new Uint8Array(size * size * 4) };
  for (let z = 0; z < size; z += 1) for (let x = 0; x < size; x += 1) tile.heights[z * size + x] = x * 0.25 - 2;
  const field = (minX: number, level: number) => ({
    min: [minX, 0] as const, nx: 8, nz: 16, spacing: 1, level, maxDistance: 64,
    distance: new Float32Array(9 * 17).fill(5), shelter: new Float32Array(9 * 17).fill(0.5),
  });
  const store = new FoliageTerrainStore();
  store.setTerrain("ground", def);
  store.setTile("ground", tile);
  store.setWater("lakeA", field(0, 0));
  store.setWater("lakeB", field(8, 1.5));
  const band = { min: 0.5, max: 1.5, falloff: 0 };
  const xs = (body: string) => {
    const cell = store.generate("ground", { ...RULE, layerId: "", density: 4, water: { body, depth: band } }, TYPE, { ...REQUEST, cellSize: 16 });
    assert.ok(cell.count > 0, body);
    return Array.from({ length: cell.count }, (_, i) => cell.matrices[i * 16 + 12]!);
  };
  // Depth 0.5..1.5 below each level: ground -1.5..-0.5 (x 2..6) for A, 0..1 (x 8..12) for B.
  for (const x of xs("lakeA")) assert.ok(x >= 2 - 1e-6 && x <= 6 + 1e-6, `A at ${x}`);
  for (const x of xs("lakeB")) assert.ok(x >= 8 - 1e-6 && x <= 12 + 1e-6, `B at ${x}`);
  // A removed: its rule grows nothing, B's is unchanged.
  store.setWater("lakeA", null);
  assert.equal(store.generate("ground", { ...RULE, layerId: "", water: { body: "lakeA", depth: band } }, TYPE, { ...REQUEST, cellSize: 16 }).count, 0);
});
