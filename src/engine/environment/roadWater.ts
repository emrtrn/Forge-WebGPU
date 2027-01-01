import type { RoadDrainage } from "../terrain/roadDrainage.ts";
import {
  patchSizeOf, smoothstep, SURFACE_PATTERN_DEFAULTS, valueNoise, weatheredLook, WET_DARKEN, WET_GLOSS,
  type Rgb, type SurfaceLook, type SurfacePattern,
} from "./surfaceResponse.ts";

export const ROAD_WATER = {
  // Noise repeats in metres [along, across]. The walk has its own smaller hollows.
  long: [7, .8], short: [2.2, .33], shift: 17, longShare: .6, streak: [.25, .75],
  // Aggregate breaks the waterline at a fixed size, whatever the patch size is.
  grit: [.45, .11], ragged: .12,
  paving: [1.9, 1.1], fine: [.6, .5], offset: [7, 5], weights: [.7, .3], walk: [.5, .85],
  // Crossfall starts partway down the crown. Streaks widen the ditch towards the centre.
  slopeStart: .35, slopeLie: .45, ditch: [.2, 1.5], flat: .5, rim: .08, skirt: .2,
  dryGap: .17, kerb: .35, outside: .5,
  // The film thins over the whole crossfall, its front wandering with the streaks.
  dampStart: .1, dampSlope: .8, dampVariation: .5,
  walkDamp: .3, walkVariation: .5, walkLate: .08, walkDelay: .88,
  // Steep grades drain even the gutter.
  grade: [.04, .12], runoff: .75,
  patchBand: .2, patchLie: [.1, .5], minPatch: .3, poolBand: .07, poolLie: [.15, .5],
  // All points reach the same dry and soaked endpoints. Snow hides the drying order.
  filmDelay: .65, filmBand: .35, evenSnow: .12,
} as const;

export const ROAD_WET = {
  gloss: .85, // Share of patch gloss at full wetness.
  glossFrom: .45, // Damp paving below this stays matte.
  darken: 1.5, // Multiplier on wet darkening.
  pool: .55, // Extra darkening under a puddle.
  crest: .03, // Wind crest strength left on paving.
  smooth: .5, // How much the sheen flattens the fine normal.
} as const;

export const ROAD_MELT_WATER = {
  // Share held in the gutter, sheen between tracks and wetness after the shine fades.
  pool: .8, between: .08, damp: .62, shine: [.6, 1], dry: [0, .25],
  // Melt water above this keeps the gutter as full as it gets.
  brim: .7,
  // Groove and traffic thresholds, and how much grain breaks the line.
  line: [.2, .68], traffic: [.05, .3], grain: .45,
} as const;

const c = ROAD_WATER, m = ROAD_MELT_WATER;
const clamp01 = (x: number) => Math.max(0, Math.min(1, x));
const mix = (a: number, b: number, t: number) => a * (1 - t) + b * t;

/** Rain spreads the sheen evenly again. Only paving takes the extra standing water. */
export function roadMeltWater({ puddleFill, meltWater: water = 0 }: { puddleFill: number; meltWater?: number }, rain: number, traffic: number) {
  return { water, lines: traffic > 0 ? water * (1 - rain) : 0, fill: Math.max(puddleFill, Math.min(1, water / m.brim) * m.pool) };
}

export function meltLineWet(line: number, water: number): number {
  return line * smoothstep(...m.dry, water) * mix(m.damp, 1, smoothstep(...m.shine, water));
}

/** During thaw the exposed paving can shine even under full coverage. */
export function roadBare(snow: number, water = 0): number {
  return Math.max(1 - smoothstep(0, c.evenSnow, snow), water);
}

interface MeltLine { water: number; lines: number; line: number }

export function roadSheen(wet: number, snow: number, melt?: MeltLine): number {
  const sheen = ROAD_WET.gloss * smoothstep(ROAD_WET.glossFrom, 1, wet) * roadBare(snow, melt?.water);
  return melt ? sheen * mix(1, mix(m.between, 1, melt.line), melt.lines) : sheen;
}

export function pavedLook(
  look: SurfaceLook,
  weather: { wet: number; snow: number; patch?: number; pool?: number },
  porosity: number,
  snowColor: Rgb,
  snow: number,
  wetGloss = WET_GLOSS,
  melt?: MeltLine,
): SurfaceLook {
  const bare = roadBare(snow, melt?.water);
  if (!bare) return weatheredLook(look, weather, porosity, snowColor, wetGloss);
  const amount = weather.wet * (WET_DARKEN[0] + WET_DARKEN[1] * clamp01(porosity));
  const darken = Math.max(0, 1 - amount * mix(1, ROAD_WET.darken, bare)) * (1 - ROAD_WET.pool * (weather.pool ?? 0) * bare);
  const [r, g, b] = look.color;
  const patch = Math.max(weather.patch ?? 0, roadSheen(weather.wet, snow, melt));
  // Apply the film once, then let the usual patches, puddles and snow take over.
  return weatheredLook({ ...look, color: [r * darken, g * darken, b * darken] },
    { ...weather, wet: 0, patch }, porosity, snowColor, wetGloss);
}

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
      const reach = mix(...c.ditch, streak);
      const ditch = smoothstep(inner - reach, inner + c.rim - reach * c.flat, a);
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
