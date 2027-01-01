import type { RoadDrainage } from "../terrain/roadDrainage.ts";
import { patchSizeOf, smoothstep, SURFACE_PATTERN_DEFAULTS, valueNoise, type SurfacePattern } from "./surfaceResponse.ts";

export const ROAD_WATER = {
  // Noise repeats in metres [along, across]. The walk has its own smaller hollows.
  long: [7, .8], short: [2.2, .33], shift: 17, longShare: .6, streak: [.25, .75],
  // Aggregate breaks the waterline at a fixed size, whatever the patch size is.
  grit: [.45, .11], ragged: .2,
  paving: [1.9, 1.1], fine: [.6, .5], offset: [7, 5], weights: [.7, .3], walk: [.5, .85],
  // Crossfall starts partway down the crown. Streaks widen the ditch towards the centre.
  slopeStart: .35, slopeLie: .45, ditch: [.25, .8], rim: .08, skirt: .2,
  dryGap: .29, kerb: .35, outside: .5,
  // The film thins over the whole crossfall, its front wandering with the streaks.
  dampStart: .1, dampSlope: .8, dampVariation: .3,
  walkDamp: .3, walkVariation: .5, walkLate: .08, walkDelay: .88,
  // Steep grades drain even the gutter.
  grade: [.04, .12], runoff: .75,
  patchBand: .2, patchLie: [.1, .5], minPatch: .3, poolBand: .09, poolLie: [.15, .5],
  // All points reach the same dry and soaked endpoints. Snow hides the drying order.
  filmDelay: .5, filmBand: .5, evenSnow: .12,
} as const;

const c = ROAD_WATER;
const clamp01 = (x: number) => Math.max(0, Math.min(1, x));
const mix = (a: number, b: number, t: number) => a * (1 - t) + b * t;

/** A framed road's wetness, patches and puddles before surfaceWeatherAt applies exposure and material response. */
export function roadWater(
  drainage: RoadDrainage,
  { across: x, along: l, ny = 1, cavity = 0, mouth }: { across: number; along: number; ny?: number; cavity?: number;
    /** Share of a junction's world-space water here, and that water. */
    mouth?: { share: number; patch: number; puddle: number } },
  { wetness, puddleFill, snowCoverage }: { wetness: number; puddleFill: number; snowCoverage: number },
  pattern: Partial<SurfacePattern> = SURFACE_PATTERN_DEFAULTS,
): { film: number; patch: number; puddle: number } {
  const { inner, low, kerb, walk, foot } = drainage[x < 0 ? 0 : 1];
  const a = Math.abs(x), size = patchSizeOf(pattern);
  let lie: number = c.outside, damp: number = lie, late = 0, hold = 0;
  if (a <= low || (!walk && kerb === low)) {
    const n1 = valueNoise(l / (c.long[0] * size), x / (c.long[1] * size));
    const n2 = valueNoise(l / (c.short[0] * size) + c.shift, x / (c.short[1] * size));
    const streak = smoothstep(...c.streak, mix(n2, n1, c.longShare));
    if (a <= low) {
      const slope = smoothstep(c.slopeStart * inner, inner, a);
      const ditch = smoothstep(inner - mix(...c.ditch, streak), inner + c.rim, a);
      lie = mix(c.slopeLie * slope, 1, ditch) * foot;
      hold = 1;
      damp = clamp01(Math.max(lie, c.dampSlope * smoothstep(c.dampStart * inner, inner, a)) + (streak - .5) * c.dampVariation);
    } else {
      lie = damp = foot;
      hold = 1 - smoothstep(low, low + c.skirt, a);
    }
    const grit = valueNoise(l / c.grit[0], x / c.grit[1]) - .5;
    late = clamp01(lie - (1 - streak) * c.dryGap + grit * c.ragged * lie);
  } else if (a <= kerb) {
    lie = damp = c.kerb;
  } else if (walk > 0 && a <= walk) {
    const m1 = valueNoise(l / (c.paving[0] * size) + c.offset[0], x / (c.paving[1] * size));
    const m2 = valueNoise(l / (c.fine[0] * size), x / (c.fine[1] * size) + c.offset[1]);
    const w = smoothstep(...c.walk, c.weights[0] * m1 + c.weights[1] * m2);
    lie = damp = c.walkDamp + c.walkVariation * w;
    late = c.walkDelay * w + c.walkLate;
    hold = 1;
  }
  late += (1 - late) * cavity * lie;
  const tilt = Math.sqrt(Math.max(0, 1 - ny * ny));
  hold *= 1 - c.runoff * smoothstep(...c.grade, tilt);
  const amount = puddleFill * clamp01(pattern.wetSpread ?? 1);
  const core = clamp01(pattern.puddleCore ?? SURFACE_PATTERN_DEFAULTS.puddleCore!);
  const at = (x: number, band: number) => {
    const start = (1 - late) * (1 - band);
    return smoothstep(start, start + band, clamp01(x));
  };
  const patch = at(amount, c.patchBand) * hold * mix(c.minPatch, 1, smoothstep(...c.patchLie, lie));
  const puddle = at(amount * core, c.poolBand) * hold * smoothstep(...c.poolLie, lie);
  const f = (1 - damp) * c.filmDelay;
  const snow = snowCoverage * clamp01(pattern.snowSpread ?? 1);
  const film = mix(smoothstep(f, f + c.filmBand, wetness), wetness, smoothstep(0, c.evenSnow, snow));
  const own = { film, patch, puddle: Math.min(puddle, patch) };
  return mouth ? { film: mix(own.film, wetness, mouth.share), patch: mix(own.patch, mouth.patch, mouth.share),
    puddle: mix(own.puddle, mouth.puddle, mouth.share) } : own;
}
