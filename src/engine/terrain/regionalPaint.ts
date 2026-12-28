import { createSurfaceQuery, type SurfacePoint, type SurfaceRegion } from "./surfaceRegions.ts";
import type { SurfaceBounds } from "./terrainSurfacePages.ts";
import { TERRAIN_MAX_LAYERS } from "./terrainTypes.ts";

export const REGIONAL_PAINT_SPANS = [64, 128, 256] as const;
export const REGIONAL_PAINT_QUADS = 64;

/** Write signed normalized weight changes, with shared samples on both page edges. */
export function writeRegionalPaint(
  regions: readonly SurfaceRegion[], bounds: SurfaceBounds, spacing: number, baseSpacing: number,
  baseAt: (x: number, z: number) => readonly number[] | null | undefined, output: Float32Array,
): { painted: boolean; waiting: boolean } {
  const query = createSurfaceQuery(regions);
  const base: SurfacePoint = { height: 0, geometrySpacing: 0, paintSpacing: baseSpacing, weights: [] };
  const width = Math.round((bounds.maxX - bounds.minX) / spacing) + 1;
  const height = Math.round((bounds.maxZ - bounds.minZ) / spacing) + 1;
  output.fill(0);
  let painted = false;
  for (let z = 0; z < height; z += 1) {
    for (let x = 0; x < width; x += 1) {
      const px = bounds.minX + x * spacing, pz = bounds.minZ + z * spacing;
      if (!regions.some(({ bounds, paintCandidate }) => px >= bounds.minX && px <= bounds.maxX
        && pz >= bounds.minZ && pz <= bounds.maxZ && (!paintCandidate || paintCandidate(px, pz)))) continue;
      const weights = baseAt(px, pz);
      if (weights === null) return { painted: false, waiting: true };
      if (!weights) continue;
      base.weights = weights;
      const result = query(px, pz, base).weights;
      if (result === weights) continue;
      const sum = weights.reduce((a, b) => a + b, 0);
      const offset = (z * width + x) * TERRAIN_MAX_LAYERS;
      for (let layer = 0; layer < result.length; layer++) {
        const delta = result[layer]! - (sum > 0 ? weights[layer]! / sum : Number(layer === 0));
        output[offset + layer] = delta;
        if (delta !== 0) painted = true;
      }
    }
  }
  return { painted, waiting: false };
}
