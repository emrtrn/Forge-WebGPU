import type { WorldTerrainDef } from "../terrain/terrainTypes.ts";

/** `cells` bounds the work; `tiles` lets a lake reach over the small tiles of a 1 km world too. */
export const LAKE_LIMITS = { bodies: 8, cells: 262_144, size: 1024, tiles: 36, decodeBytes: 32 * 1024 ** 2, geometryBytes: 32 * 1024 ** 2 } as const;
export const LAKE_WHEEL_RIPPLE_DEFAULTS = {
  wheelRipplesEnabled: true, wheelRippleStrength: 2, wheelRippleSpeed: 1.8,
  wheelRippleWidth: 0.45, wheelRippleWavelength: 0.35, wheelRippleLifetime: 1.6, wheelRippleInterval: 0.12,
};
export const LAKE_SURFACE_WAVE_DEFAULTS = {
  surfaceWavesEnabled: true, surfaceWaveHeight: 0.02, surfaceWaveLength: 12,
  surfaceWavePeriod: 5, surfaceWaveDirection: 30, surfaceWaveShoreDepth: 0.5,
};

export interface LakePlacement {
  readonly seed: readonly [number, number];
  readonly surfaceLevel: number;
  readonly bounds: { min: readonly [number, number]; max: readonly [number, number] };
}

/** Bounds snapped out to the source grid, with the terrain's real edge preserved. */
export function lakePlacement(def: WorldTerrainDef, seed: readonly [number, number], size: number, surfaceLevel: number): LakePlacement {
  if (![...seed, size, surfaceLevel].every(Number.isFinite) || size <= 0) throw new Error("Lake requires a finite seed, level and working area.");
  const axis = (coordinate: number, origin: number, tiles: number) => {
    const cells = tiles * def.tileQuads;
    const middle = (coordinate - origin) / def.spacing;
    if (middle < 0 || middle >= cells) throw new Error("Lake seed is outside the terrain.");
    const half = Math.min(Math.sqrt(LAKE_LIMITS.cells) / 2 - 1, size / (2 * def.spacing));
    return [origin + Math.max(0, Math.floor(middle - half)) * def.spacing,
      origin + Math.min(cells, Math.ceil(middle + half)) * def.spacing] as const;
  };
  const x = axis(seed[0], def.origin[0], def.tilesX);
  const z = axis(seed[1], def.origin[2], def.tilesZ);
  return { seed, surfaceLevel, bounds: { min: [x[0], z[0]], max: [x[1], z[1]] } };
}
