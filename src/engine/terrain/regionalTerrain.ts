// Yüzey.1. A query over resident World Terrain tiles. It never writes to the
// tiles, the edit session or the render cache. Rebuild for a new base definition.
import { SurfaceRegionIndex, type SurfaceRegionInvalidation } from "./surfaceRegionIndex.ts";
import { createSurfaceQuery, type SurfaceRegion } from "./surfaceRegions.ts";
import { terrainHeightAt, terrainLayerWeightsAt, terrainTileAddressAt, type TerrainTileLookup } from "./terrainHeightQuery.ts";
import type { TerrainSurfacePages } from "./terrainSurfacePages.ts";
import { tileKey, type WorldTerrainDef } from "./terrainTypes.ts";

/**
 * Schema 1 does not say which splines were baked. Treat saved spline IDs as
 * baked unless the producer has explicit provenance for the input tiles.
 * Source IDs refer to the underlying operation, not individual region pieces.
 */
export function createRegionalTerrain(
  def: WorldTerrainDef,
  tiles: TerrainTileLookup,
  options: {
    readonly bakedSources?: ReadonlySet<string>;
    readonly pages?: Pick<TerrainSurfacePages, "markDirty">;
  } = {},
) {
  const baked = new Set(options.bakedSources ?? def.splines?.map(s => s.id));
  const declared = new Set(def.tiles.map(t => t.key));
  const index = new SurfaceRegionIndex<SurfaceRegion>(def);
  const queries = new Map<string, ReturnType<typeof createSurfaceQuery>>();
  function invalidate(change: SurfaceRegionInvalidation) {
    for (const key of change.tiles) queries.delete(key);
    for (const bounds of change.bounds) options.pages?.markDirty(bounds);
    return change;
  }
  return {
    upsert(region: SurfaceRegion) { return invalidate(index.upsert(region)); },
    remove(id: string) { return invalidate(index.remove(id)); },
    /** Both channels use the same resident copy, even when only one edge tile is loaded. */
    sample(x: number, z: number) {
      const address = terrainTileAddressAt(def, x, z, (tx, tz) =>
        declared.has(tileKey(tx, tz)) && !!tiles.tile(tx, tz));
      if (!address) return null;
      const [tx, tz] = address, key = tileKey(tx, tz);
      const local: TerrainTileLookup = { tile: (i, j) => i === tx && j === tz ? tiles.tile(i, j) : undefined };
      const height = terrainHeightAt(def, local, x, z);
      const weights = terrainLayerWeightsAt(def, local, x, z);
      if (height === null || !weights) return null;
      let query = queries.get(key);
      if (!query) {
        query = createSurfaceQuery(index.forTile(tx, tz), baked);
        queries.set(key, query);
      }
      return query(x, z, { height, weights, geometrySpacing: def.spacing, paintSpacing: def.spacing });
    },
  };
}
