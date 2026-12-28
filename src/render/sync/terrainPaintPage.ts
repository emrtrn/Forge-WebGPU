import { DataUtils } from "three/webgpu";
import { writeRegionalPaint } from "../../engine/terrain/regionalPaint.ts";
import type { SurfaceRegion } from "../../engine/terrain/surfaceRegions.ts";
import { terrainTileAddressAt, terrainWeightSampler, type TerrainQueryDef, type TerrainTileLookup } from "../../engine/terrain/terrainHeightQuery.ts";
import type { SurfaceBounds } from "../../engine/terrain/terrainSurfacePages.ts";
import { TERRAIN_MAX_LAYERS, tileKey } from "../../engine/terrain/terrainTypes.ts";

/** Shared by the editor, synchronous fallback and worker. The base tile frame is local. */
export function samplePaintPage(regions: readonly SurfaceRegion[], bounds: SurfaceBounds, quads: number,
  local: TerrainQueryDef, tiles: TerrainTileLookup, keys: ReadonlySet<string>, ox: number, oz: number, output: Float32Array) {
  const sample = terrainWeightSampler(local, tiles);
  return writeRegionalPaint(regions, bounds, (bounds.maxX - bounds.minX) / quads, local.spacing, (x, z) => {
    const lx = x - ox, lz = z - oz;
    const weights = sample(lx, lz);
    if (weights) return weights;
    return terrainTileAddressAt(local, lx, lz, (tx, tz) => keys.has(tileKey(tx, tz))) ? null : undefined;
  }, output);
}

/** One texture layer, two RGBA16F strips. No rounding until the final conversion. */
export function packPaintPage(samples: Float32Array, quads: number, target: Uint16Array = new Uint16Array(samples.length)) {
  const vertices = quads + 1;
  for (let row = 0; row < vertices; row++) {
    for (let col = 0; col < vertices; col++) {
      const src = (row * vertices + col) * TERRAIN_MAX_LAYERS;
      const dst = (row * vertices * 2 + col) * 4;
      for (let i = 0; i < TERRAIN_MAX_LAYERS; i++) {
        target[dst + (i < 4 ? i : vertices * 4 + i - 4)] = DataUtils.toHalfFloat(samples[src + i]!);
      }
    }
  }
  return target;
}
