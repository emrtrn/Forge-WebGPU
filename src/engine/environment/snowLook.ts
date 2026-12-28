// How weather snow looks up close: the World Environment's `surface.snowGrain`, `snowGrainSize`, `snowGlow`, `snowSparkle` and
// `snowSparkleDensity`.
// Look only. The shader is render/materials/snowGrain.ts, snowLighting.ts and snowSparkle.ts.

export interface SnowLookSettings {
  /** Strength of the grain and clods in the snow's normal, 0..2; 0 is a smooth surface. */
  readonly snowGrain: number;
  /** Multiplier on the grain's size. */
  readonly snowGrainSize: number;
  /** How much light snow throws onward and lets in past the terminator, 0..2; 0 is a plain matte surface. */
  readonly snowGlow: number;
  /** Brightness of the crystals that mirror a light into the lens, 0..2; 0 is none. */
  readonly snowSparkle: number;
  /** How closely those crystals lie, 0..1. */
  readonly snowSparkleDensity: number;
}

export const SNOW_LOOK_DEFAULTS: SnowLookSettings = { snowGrain: 1, snowGrainSize: 1, snowGlow: 1, snowSparkle: 1, snowSparkleDensity: 0.5 };
export const SNOW_LOOK_RANGES: Readonly<Record<keyof SnowLookSettings, readonly [number, number]>> = {
  snowGrain: [0, 2], snowGrainSize: [0.25, 4], snowGlow: [0, 2], snowSparkle: [0, 2], snowSparkleDensity: [0, 1],
};

/** A setting within its range; absent: its default. */
export function snowLookSetting(settings: Partial<SnowLookSettings> | null | undefined, key: keyof SnowLookSettings): number {
  const [low, high] = SNOW_LOOK_RANGES[key];
  return Math.min(high, Math.max(low, settings?.[key] ?? SNOW_LOOK_DEFAULTS[key]));
}
