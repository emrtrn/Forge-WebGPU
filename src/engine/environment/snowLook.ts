// How weather snow looks up close: the World Environment's `surface.snowGrain`, `snowGrainSize`, `snowGlow` and `snowClumps`.
// Look only. The shader is render/materials/snowGrain.ts, snowLighting.ts and render/plant/plantSnow.ts.

export interface SnowLookSettings {
  /** Strength of the grain and clods in the snow's normal, 0..2; 0 is a smooth surface. */
  readonly snowGrain: number;
  /** Multiplier on the grain's size. */
  readonly snowGrainSize: number;
  /** How much light snow throws onward and lets in past the terminator, 0..2; 0 is a plain matte surface. */
  readonly snowGlow: number;
  /** Snow on plants: 1 lies in pads with bare leaves between, 0 whitens evenly. */
  readonly snowClumps: number;
}

export const SNOW_LOOK_DEFAULTS: SnowLookSettings = { snowGrain: 1, snowGrainSize: 1, snowGlow: 1, snowClumps: 1 };
export const SNOW_LOOK_RANGES: Readonly<Record<keyof SnowLookSettings, readonly [number, number]>> = {
  snowGrain: [0, 2], snowGrainSize: [0.25, 4], snowGlow: [0, 2], snowClumps: [0, 1],
};

/** A setting within its range; absent: its default. */
export function snowLookSetting(settings: Partial<SnowLookSettings> | null | undefined, key: keyof SnowLookSettings): number {
  const [low, high] = SNOW_LOOK_RANGES[key];
  return Math.min(high, Math.max(low, settings?.[key] ?? SNOW_LOOK_DEFAULTS[key]));
}
