import { TERRAIN_LOD_MAX_DETAIL_LEVELS, type TerrainRegionalLod, type TerrainRegionalPatch } from "./terrainLod.ts";
import type { SurfaceRegion } from "./surfaceRegions.ts";
import type { TerrainWorldBounds } from "./terrainTypes.ts";

/** Round a spacing request down to an attainable grid, up to three halvings. */
export function regionalLodLevels(baseSpacing: number, requested: number): number {
  if (!(baseSpacing > 0 && requested > 0 && Number.isFinite(baseSpacing) && Number.isFinite(requested))) {
    throw new Error("Regional terrain spacing must be positive and finite");
  }
  return Math.min(TERRAIN_LOD_MAX_DETAIL_LEVELS, Math.max(0, Math.ceil(Math.log2(baseSpacing / requested))));
}

/**
 * Compile the world-space sources once per placement or edit. The offsets are
 * added to selector coordinates to get world coordinates. Custom sources with
 * no height metadata can supply a conservative displacement margin in metres.
 */
export function createRegionalLod(
  regions: readonly SurfaceRegion[], baseSpacing: number,
  worldOffsetX = 0, worldOffsetZ = 0, worldOffsetY = 0, margin = 0,
): TerrainRegionalLod | null {
  if (![worldOffsetX, worldOffsetZ, worldOffsetY, margin].every(Number.isFinite) || margin < 0) {
    throw new Error("Invalid regional terrain placement or margin");
  }
  const sources = regions.flatMap(region => {
    if (region.geometrySpacing === undefined) return [];
    const levels = regionalLodLevels(baseSpacing, region.geometrySpacing);
    return levels ? [{ region, levels }] : [];
  });
  if (!sources.length) return null;
  // Add signed displacement bounds in a stable order across load sequences.
  sources.sort((a, b) => a.region.id < b.region.id ? -1 : a.region.id > b.region.id ? 1 : 0);
  const cache = new Map<string, TerrainRegionalPatch | null>();
  function query(b: TerrainWorldBounds): TerrainRegionalPatch | null {
    const key = `${b.minX}:${b.minZ}:${b.maxX}:${b.maxZ}`;
    const cached = cache.get(key);
    if (cached !== undefined) return cached;
    const world = {
      minX: b.minX + worldOffsetX, minZ: b.minZ + worldOffsetZ,
      maxX: b.maxX + worldOffsetX, maxZ: b.maxZ + worldOffsetZ,
    };
    let levels = 0, min = Infinity, max = -Infinity, lower = -margin, raise = margin;
    for (const { region, levels: depth } of sources) {
      const bounds = region.bounds;
      if (bounds.minX > world.maxX || bounds.maxX < world.minX || bounds.minZ > world.maxZ || bounds.maxZ < world.minZ
        || region.intersects?.(world) === false) continue;
      levels = Math.max(levels, depth);
      if (region.heightRange) {
        min = Math.min(min, region.heightRange[0] - worldOffsetY);
        max = Math.max(max, region.heightRange[1] - worldOffsetY);
      }
      // Additive strokes can stack on top of any absolute profile.
      lower += Math.min(0, region.heightDeltaRange?.[0] ?? region.heightDelta ?? 0);
      raise += Math.max(0, region.heightDeltaRange?.[1] ?? region.heightDelta ?? 0);
    }
    const patch = levels ? { levels, min, max, lower, raise } : null;
    // Bound retained misses as the camera travels across a large world.
    if (cache.size >= 16384) cache.clear();
    cache.set(key, patch);
    return patch;
  }
  return { query };
}
