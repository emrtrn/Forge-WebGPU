// Pure surface state for plan phase W (weather).
// Advance by simulation seconds only, never by hour differences.
import { SURFACE_RATES } from "./surfaceAccumulation.ts";
import type { Season } from "./worldEnvironment.ts";

/** Live surface state of a level. snowDepth in metres, the rest 0..1. */
export interface SurfaceCondition {
  wetness: number;
  puddleFill: number;
  /** Melt water on roads, visual only. */
  meltWater: number;
  snowCoverage: number;
  snowDepth: number;
  freshSnow: number;
  snowThaw: number;
  snowAge: number;
}

/** Live precipitation. Both strengths are independent and in 0..1. */
export interface Precipitation { rain: number; snow: number }

/** Fractions or metres per simulation second. Zero stops that direction. */
export interface SurfaceConditionRates {
  wettingRate: number;
  dryingRate: number;
  puddleFillRate: number;
  puddleDrainRate: number;
  snowAccumulationRate: number;
  snowMeltRate: number;
  snowDepthRate: number;
  snowDepthMeltRate: number;
  snowAgingRate: number;
  /** Deepest snow, metres. */
  snowMaxDepth: number;
}

export const SURFACE_CONDITION_RATES: Readonly<SurfaceConditionRates> = {
  ...SURFACE_RATES,
  puddleFillRate: .005, puddleDrainRate: .0025,
  snowDepthRate: .001, snowDepthMeltRate: .0005, snowAgingRate: .004, snowMaxDepth: .4,
};
/** Depth the patches reach by the time they close, metres: a fast depth rate must not raise walls beside bare ground. */
export const SNOW_PATCH_DEPTH = .15;
const FRESH_SNOW_DEPTH = .08, FRESH_SNOW_SECONDS = 20, SNOW_THAW_DEPTH = .12, TRACKS_CLEAR = 4;
/** Melting in the absence of snowfall runs at 1 + RAIN_MELT * rain. */
export const RAIN_MELT = 2;
/** Liquid water melting snow supplies, as a rain strength. */
export const MELT_WATER = .5;
/** Roads run with melt water sooner than they soak, and it outlasts the even film. */
const MELT_RISE = 3, MELT_DRY = .5;

/** The season's multiplier of both snow melt rates (user request 2026-12-16): a winter's snow outlasts its clear weather. */
export type SeasonMelt = Readonly<Record<Season, number>>;
/** The schema's defaults repeat these (a schema imports only core; a test keeps them equal). */
export const SEASON_MELT: SeasonMelt = { spring: .5, summer: 1, autumn: .3, winter: .05 };

/** The melt multiplier now: a timed season change moves it with its progress. */
export function seasonMeltScale(melt: SeasonMelt, state: { readonly season: Season; readonly seasonFrom?: Season; readonly seasonProgress?: number }): number {
  const to = nonnegative(melt[state.season]);
  if (state.seasonFrom === undefined) return to;
  const from = nonnegative(melt[state.seasonFrom]);
  return from + (to - from) * clamp01(state.seasonProgress ?? 1);
}

const nonnegative = (value: number): number => Number.isFinite(value) ? Math.max(0, value) : 0;
const clamp01 = (value: number): number => Number.isNaN(value) ? 0 : Math.min(1, Math.max(0, value));

const timeToBound = (distance: number, rate: number): number => distance > 0 && rate > 0 ? distance / rate : Infinity;

/** The event happens in this segment; coincident events count as one past an earlier segment's roundoff. */
const reaches = (step: number, boundAt: number): boolean => boundAt !== Infinity && boundAt - step <= 2 * Number.EPSILON * boundAt;

// Frame-by-frame subtraction can leave nanoseconds of snow at a shared
// endpoint. Snap both clocks there so the layer gate also closes on that frame.
const reachesSnow = (step: number, boundAt: number): boolean => reaches(step + 1e-8, boundAt);

/** `meltScale` slows or speeds the melt; a slower melt also gives less water. */
export function advanceSurfaceCondition(
  current: Readonly<SurfaceCondition>, precipitation: Readonly<Precipitation>,
  rates: Readonly<SurfaceConditionRates>, seconds: number, meltScale = 1,
): SurfaceCondition {
  if (!Number.isFinite(seconds) || seconds <= 0) return current;

  const rain = clamp01(nonnegative(precipitation.rain));
  const snow = clamp01(nonnegative(precipitation.snow));
  const netSnow = snow - rain;
  const accumulating = netSnow > 0;
  const scale = nonnegative(meltScale);
  const meltStrength = (snow === 0 ? 1 + RAIN_MELT * rain : Math.max(0, -netSnow)) * scale;
  const meltLiquid = MELT_WATER * Math.min(1, scale);
  const coverageMelt = nonnegative(rates.snowMeltRate) * meltStrength;
  const depthMelt = nonnegative(rates.snowDepthMeltRate) * meltStrength;
  const coverageGrowth = nonnegative(rates.snowAccumulationRate) * Math.max(0, netSnow);
  const depthGrowth = nonnegative(rates.snowDepthRate) * Math.max(0, netSnow);
  const aging = nonnegative(rates.snowAgingRate);
  const fall = Math.min(depthGrowth / FRESH_SNOW_DEPTH, Math.max(0, netSnow) / FRESH_SNOW_SECONDS);
  const quiet = 1 - clamp01(netSnow);
  const maxDepth = nonnegative(rates.snowMaxDepth);
  const wetting = nonnegative(rates.wettingRate);
  const drying = nonnegative(rates.dryingRate);
  const filling = nonnegative(rates.puddleFillRate);
  const draining = nonnegative(rates.puddleDrainRate);
  let wetness = clamp01(current.wetness);
  let puddleFill = clamp01(current.puddleFill);
  let meltWater = clamp01(current.meltWater);
  let snowCoverage = clamp01(current.snowCoverage);
  let snowDepth = snowCoverage > 0 ? nonnegative(current.snowDepth) : 0;
  let freshSnow = snowCoverage ? clamp01(current.freshSnow) : 0;
  let snowThaw = snowCoverage ? clamp01(current.snowThaw) : 0;
  let snowAge = snowCoverage ? clamp01(current.snowAge) : 0;
  let remaining = seconds;

  // Delay only the excess melt time. Count down once so rounding at equality
  // cannot repeatedly put coverage on hold after a water event.
  let hold = 0;
  if (snowDepth > 0 && coverageMelt > 0) {
    const thaw = timeToBound(snowDepth, depthMelt);
    const uncover = snowCoverage / coverageMelt;
    if (!reachesSnow(uncover, thaw)) hold = thaw - uncover;
  }

  // Two snow bounds, cover reaching older deep snow, the start of coverage loss and six water bounds.
  for (let segment = 0; segment < 11 && remaining > 0; segment++) {
    const depthFall = snowDepth > 0 ? depthMelt : 0;
    const coverageFall = hold === 0 && snowCoverage > 0 ? coverageMelt : 0;
    const coverageRise = snowCoverage < 1 ? coverageGrowth : 0;
    // Deeper snow left from a melt waits until the patches have grown back round it.
    const waitAt = coverageRise > 0 ? timeToBound(snowDepth / SNOW_PATCH_DEPTH - snowCoverage, coverageRise) : Infinity;
    const waiting = waitAt !== Infinity && waitAt > 1e-8;
    const depthRise = snowDepth < maxDepth && !waiting && (snowCoverage > 0 || coverageRise > 0) ? depthGrowth : 0;
    const melting = depthFall > 0 || coverageFall > 0;
    const liquid = Math.max(rain, melting ? meltLiquid : 0);
    const wet = liquid > 0;
    const dry = !wet && !accumulating;
    const waterBound = wet ? 1 : 0;
    const wetnessRate = wet && wetness < 1 ? wetting * liquid : dry && wetness > 0 ? -drying : 0;
    const puddleRate = wet && wetness === 1 && puddleFill < 1 ? filling * liquid
      : dry && wetness === 0 && puddleFill > 0 ? -draining : 0;
    // Rain takes over the film. Otherwise the tracks outlast the snow.
    const meltRate = rain > 0 ? -filling * rain : melting ? wetting * meltLiquid * MELT_RISE : -drying * MELT_DRY;
    const meltBound = meltRate > 0 ? 1 : 0;

    const coverageBound = accumulating ? 1 : 0;
    const coverageAt = timeToBound(Math.abs(coverageBound - snowCoverage), coverageRise + coverageFall);
    const depthAt = depthFall > 0 ? timeToBound(snowDepth, depthFall)
      : coverageRise > 0 ? Infinity : timeToBound(maxDepth - snowDepth, depthRise);
    const wetnessAt = timeToBound(Math.abs(waterBound - wetness), Math.abs(wetnessRate));
    const puddleAt = timeToBound(Math.abs(waterBound - puddleFill), Math.abs(puddleRate));
    const meltAt = timeToBound(Math.abs(meltBound - meltWater), Math.abs(meltRate));
    const step = Math.min(remaining, hold > 0 ? hold : Infinity, waiting ? waitAt : Infinity, coverageAt, depthAt, wetnessAt, puddleAt, meltAt);
    if (hold > 0) hold = reachesSnow(step, hold) ? 0 : hold - step;

    const nextCoverage = reachesSnow(step, coverageAt) ? coverageBound
      : clamp01(snowCoverage + (coverageRise - coverageFall) * step);
    if (reachesSnow(step, depthAt)) {
      snowDepth = accumulating ? maxDepth : 0;
    } else if (depthRise > 0) {
      const patches = coverageRise > 0 ? Math.max(snowDepth, SNOW_PATCH_DEPTH * nextCoverage) : Infinity;
      snowDepth = Math.min(maxDepth, patches, snowDepth + depthRise * step);
    } else if (depthFall > 0) {
      snowDepth = Math.max(0, snowDepth - depthFall * step);
    }
    snowCoverage = nextCoverage;
    if (snowCoverage === 0) {
      snowDepth = freshSnow = snowThaw = snowAge = 0;
    } else {
      freshSnow = clamp01(freshSnow + (fall - TRACKS_CLEAR * aging * quiet) * step);
      snowThaw = clamp01(snowThaw + (depthFall / SNOW_THAW_DEPTH - fall) * step);
      snowAge = clamp01(snowAge + (accumulating ? -fall : aging) * step);
    }
    wetness = reaches(step, wetnessAt) ? waterBound : clamp01(wetness + wetnessRate * step);
    puddleFill = reaches(step, puddleAt) ? waterBound : clamp01(puddleFill + puddleRate * step);
    meltWater = reaches(step, meltAt) ? meltBound : clamp01(meltWater + meltRate * step);
    remaining -= step;
  }

  return wetness === current.wetness && puddleFill === current.puddleFill && meltWater === current.meltWater
    && snowCoverage === current.snowCoverage && snowDepth === current.snowDepth
    && freshSnow === current.freshSnow && snowThaw === current.snowThaw && snowAge === current.snowAge
    ? current : { wetness, puddleFill, meltWater, snowCoverage, snowDepth, freshSnow, snowThaw, snowAge };
}
