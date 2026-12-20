// Ported from Forge WebGL engine/terrain/terrainPuddlePreparation.ts @ forge-webgl-final (04b5fb23); docs/PORT_LOG.md §2.
// Adapted (plan phase 5a step 6): a puddle is a component placed by its seed
// and level, its region the working area around the seed (Forge's
// puddleRegionAroundSeed, unchanged); the tiles it needs are listed here and
// read by the caller (the render binding reads them through the terrain's
// reader), then the bed is the terrain's own surface (terrainHeightAt) over
// that bounded set. Forge's per-body tile budget is kept. No authored height
// or paint is changed.
import { terrainHeightAt } from "./terrainHeightQuery.ts";
import type { TerrainPuddleRegion } from "./terrainPuddle.ts";
import { PUDDLE_LIMITS } from "./puddleWater.ts";
import { tileKey, type TerrainTileData, type WorldTerrainDef } from "./terrainTypes.ts";
import { createSurfaceQuery, type SurfaceRegion } from "./surfaceRegions.ts";
import { regionalLodLevels } from "./regionalLod.ts";

export function puddleRegionAroundSeed(def: WorldTerrainDef, seed: readonly [number, number], size: number, level: number): TerrainPuddleRegion {
  const s = def.spacing, cells = Math.max(2, Math.ceil(size / s));
  if (!Number.isFinite(size) || size <= 0 || cells > 128 || cells * s > PUDDLE_LIMITS.extent) throw new Error("Puddle working area exceeds its budget");
  return { minX: def.origin[0] + Math.floor((seed[0] - cells * s / 2 - def.origin[0]) / s) * s,
    minZ: def.origin[2] + Math.floor((seed[1] - cells * s / 2 - def.origin[2]) / s) * s,
    size: cells * s, cellSize: s, level, seed };
}

/** The largest working area a terrain allows: 128 cells and 128 m. */
export function puddleMaxSize(def: Pick<WorldTerrainDef, "spacing">): number {
  return Math.min(128 * def.spacing, PUDDLE_LIMITS.extent);
}

/** True when the seed lies on the terrain's tile grid (holes included: the fill reports them). */
export function terrainContainsSeed(def: WorldTerrainDef, seed: readonly [number, number]): boolean {
  const span = def.tileQuads * def.spacing;
  const x = seed[0] - def.origin[0];
  const z = seed[1] - def.origin[2];
  return x >= 0 && z >= 0 && x < def.tilesX * span && z < def.tilesZ * span;
}

/** The declared tiles under `region` (Forge's per-body read budget: 16). */
export function puddleBedTileKeys(def: WorldTerrainDef, region: TerrainPuddleRegion): string[] {
  const s = def.spacing, span = def.tileQuads * s, keys: string[] = [];
  const known = new Set(def.tiles.map((tile) => tile.key));
  for (let z = Math.max(0, Math.floor((region.minZ - def.origin[2]) / span)); z <= Math.min(def.tilesZ - 1, Math.floor((region.minZ + region.size - def.origin[2]) / span)); z++) {
    for (let x = Math.max(0, Math.floor((region.minX - def.origin[0]) / span)); x <= Math.min(def.tilesX - 1, Math.floor((region.minX + region.size - def.origin[0]) / span)); x++) {
      const key = tileKey(x, z);
      if (known.has(key)) keys.push(key);
    }
  }
  if (keys.length > PUDDLE_LIMITS.tiles) throw new Error("Puddle tile read budget exceeded");
  return keys;
}

/** The bed: the terrain's surface (the collider's triangles) over the tiles read for it; null outside them. */
export function puddleBedHeight(def: WorldTerrainDef, tiles: ReadonlyMap<string, TerrainTileData>, regions: readonly SurfaceRegion[] = []): (x: number, z: number) => number | null {
  const lookup = { tile: (tx: number, tz: number) => tiles.get(tileKey(tx, tz)) };
  const query = createSurfaceQuery(regions.filter(r => r.geometrySpacing !== undefined));
  return (x, z) => {
    const height = terrainHeightAt(def, lookup, x, z);
    return height === null || !regions.length ? height : query(x, z, { height, weights: [], geometrySpacing: def.spacing, paintSpacing: 0 }).height;
  };
}

/** Follow the fixed regional ground detail within the existing puddle grid budget. */
export function puddleRegionalLevels(region: TerrainPuddleRegion, regions: readonly SurfaceRegion[]): number {
  const box = { minX: region.minX, minZ: region.minZ, maxX: region.minX + region.size, maxZ: region.minZ + region.size };
  let levels = regions.reduce((count, r) => r.geometrySpacing !== undefined && puddleRegionTouches(r.bounds, region)
    && (r.intersects?.(box) ?? true) ? Math.max(count, regionalLodLevels(region.cellSize, r.geometrySpacing)) : count, 0);
  while (levels > 0 && Math.round(region.size / (region.cellSize / 2 ** levels)) > 128) levels--;
  return levels;
}

/** World X/Z bounds (a track bed change, a window) against a puddle's working area, edges included. */
export function puddleRegionTouches(bounds: { minX: number; minZ: number; maxX: number; maxZ: number }, region: TerrainPuddleRegion): boolean {
  return bounds.maxX >= region.minX && bounds.minX <= region.minX + region.size
    && bounds.maxZ >= region.minZ && bounds.minZ <= region.minZ + region.size;
}

/**
 * Phase 8d (D21): how many times a puddle's bed grid halves to follow runtime
 * tracks, as the terrain's detail does (Forge: the quality's track detail
 * levels, at most 2). Null when the track window misses the working area: the
 * bed is the plain terrain. Forge refused a refined grid past 128 × 128 cells;
 * here it refines only as far as the grid still fits.
 */
export function puddleTrackLevels(
  region: TerrainPuddleRegion,
  window: { minX: number; minZ: number; size: number } | null,
  detailLevels: number,
): number | null {
  if (!window || !puddleRegionTouches({ ...window, maxX: window.minX + window.size, maxZ: window.minZ + window.size }, region)) return null;
  let levels = Math.max(0, Math.min(2, Math.floor(Number.isFinite(detailLevels) ? detailLevels : 0)));
  while (levels > 0 && Math.round(region.size / (region.cellSize / 2 ** levels)) > 128) levels -= 1;
  return levels;
}
