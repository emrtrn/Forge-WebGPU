// Shore water motion shared by the lake and the ocean (PLE-11): the swash cycle (water retreats, runs up to the
// top of the shore wetness band, leaves foam that fades) and the caustics' sway with the surface waves. The render
// twin (render/water/shoreSwash.ts) mirrors these formulas in TSL; the tests pin their shape here.
//
// Band coordinate `s`: negative below the still water line in units of the retreat depth (−1 is the deepest point
// the backwash uncovers), positive above it in units of the wetness band (1 is the band's top).
import type { LakeWaveParameters } from "./lakeWaves.ts";
import { LAKE_WAVE_COMPONENTS } from "./lakeWaves.ts";

/** Fraction of a cycle spent rushing up; the backwash takes the rest. */
export const SWASH_UPRUSH = 0.3;
/** Spread of run-up tops between waves: a wave reaches [1 − variation, 1] × run-up. */
export const SWASH_VARIATION = 0.35;
/** Height above the still line where the shore wetness band ends (render/water/shoreWetness.ts). */
export const SWASH_BAND_HEIGHT = 0.35;
/** The ocean's run-up width on the beach, metres from the water line (its band; a lake's is its wetness width). */
export const OCEAN_SWASH_WIDTH = 4;
/** The ocean's shallow wave clock (rad/s) over its coastal travel time field (oceanShore.ts). */
export const OCEAN_SHORE_OMEGA = 2;
export const OCEAN_SHORE_CYCLES = 1000;
/** Depth across which the thin shore sheet takes over from the wet terrain. */
export const OCEAN_FILM_BLEND_DEPTH = 0.048;
/** Depth (metres) by which a lake's water line stands off its still line at most: the fixed bays along the shore (PLE-13e). */
export const SHORE_LINE_SHIFT = 0.045;
/** The same shift in band units on the bank: 4.5 cm of depth on a 1:12 shore. */
export const SHORE_LINE_BANK_SHIFT = 0.54;
/** Band units over which the wet film thins out at the lake's moving front on the bank … */
export const SWASH_FILM_WIDTH = 0.3;
/** … and with the front fully drawn back, where a unit is only the retreat depth. */
export const SWASH_FILM_WIDTH_BACK = 1;
/** A band coordinate that no swash reaches. */
export const SWASH_OUTSIDE = 1000;

export interface ShoreWaveSettings {
  readonly enabled: boolean;
  /** Fraction of the wetness band the run-up climbs (1 = its top). */
  readonly runup: number;
  /** Water depth the backwash uncovers, metres. */
  readonly retreat: number;
  /** Strength of the foam left behind. */
  readonly foam: number;
  /** Seconds for the left foam to fade (to 1/e). */
  readonly foamFade: number;
}

/** Wave count and the fraction of the current cycle at a swash phase (radians, rising with time). */
export function swashCycle(phase: number): { wave: number; cycle: number } {
  const turns = phase / (2 * Math.PI), wave = Math.floor(turns);
  return { wave, cycle: turns - wave };
}

/** This wave's run-up top from a per-wave random in [0, 1). */
export function swashTop(runup: number, random: number): number {
  return runup * (1 - SWASH_VARIATION * random);
}

function ease(t: number): number {
  return t < 0.5 ? 2 * t * t : 1 - 2 * (1 - t) ** 2;
}

/** The swash front at cycle fraction c ∈ [0, 1]: −1 fully retreated, `top` at the end of the uprush. */
export function swashReach(cycle: number, top: number): number {
  if (cycle < SWASH_UPRUSH) return -1 + (top + 1) * ease(cycle / SWASH_UPRUSH);
  return top - (top + 1) * ease((cycle - SWASH_UPRUSH) / (1 - SWASH_UPRUSH));
}

/**
 * A lake's band coordinate with the shore's fixed bays in it: `below` is metres below the still line (negative) or
 * band units above it, `bay` the local shift in [0, 1]. The water's own edge moves by `bay` × SHORE_LINE_SHIFT of
 * depth (render/water/shoreSwash.ts `swashWater`), so film and water keep one front. At the still line the shift
 * only holds the water back, because its surface ends there; up the bank it turns into a run-up that varies about
 * its old height.
 */
export function shoreLineBand(below: number, bay: number, retreat: number): number {
  if (below < 0) {
    const shifted = below + bay * SHORE_LINE_SHIFT;
    return shifted < 0 ? shifted / Math.max(retreat, 1e-4) : shifted / SHORE_LINE_SHIFT * SHORE_LINE_BANK_SHIFT;
  }
  const t = Math.min(1, below / 0.6);
  return below + (bay - 0.5 * t * t * (3 - 2 * t)) * SHORE_LINE_BANK_SHIFT;
}

/** The cycle fraction at which the backwash uncovers `s`, or null when this wave never reaches it. */
export function swashUncoverCycle(s: number, top: number): number | null {
  if (s > top) return null;
  const t = Math.min(1, Math.max(0, (top - s) / (top + 1)));
  const backwash = t < 0.5 ? Math.sqrt(t * 0.5) : 1 - Math.sqrt((1 - t) * 0.5);
  return SWASH_UPRUSH + (1 - SWASH_UPRUSH) * backwash;
}

/** Seconds since the swash last left `s`: 0 while covered, Infinity when neither this nor the previous wave reached it. */
export function swashAge(s: number, cycle: number, top: number, previousTop: number, period: number): number {
  if (s < swashReach(cycle, top)) return 0;
  const current = swashUncoverCycle(s, top);
  if (current !== null && cycle >= current) return (cycle - current) * period;
  // Not reached yet by this wave (still rushing up, or above its top): the previous wave's foam.
  const previous = swashUncoverCycle(s, previousTop);
  return previous === null ? Infinity : (cycle + 1 - previous) * period;
}

/** One sway wave: wave vector (rad/m), angular frequency (rad/s), phase (rad) and weight. */
export type SwayComponent = readonly [kx: number, kz: number, omega: number, phase: number, weight: number];

/** The lake's own surface waves, in its local frame (lakeWaveParameters anchors the phase). */
export function lakeSwayComponents(waves: LakeWaveParameters): SwayComponent[] {
  return waves.components.map(([kx, kz, omega, phase], i) => [kx, kz, omega, phase, LAKE_WAVE_COMPONENTS[i]![4]] as const);
}

/** Wind sea and swell at the spectrum's peak (oceanSpectrum.ts: Pierson–Moskowitz peak, swell at 0.64 of it). */
export function oceanSwayComponents(windSpeed: number, windDirection: number, swellDirection: number): SwayComponent[] {
  const g = 9.81, peak = 0.855 * g / Math.max(1, windSpeed);
  return ([[windDirection, peak, 0.6], [swellDirection, peak * 0.64, 0.4]] as const).map(([degrees, omega, weight]) => {
    const angle = degrees * Math.PI / 180, k = omega * omega / g;
    return [Math.cos(angle) * k, Math.sin(angle) * k, omega, 0, weight] as const;
  });
}

/** One phase around the lake: keep its main wave's rhythm at the origin so the swash follows the shore contour. */
export function lakeSwashPhase(waves: LakeWaveParameters, time: number): number {
  const [, , omega, phase] = waves.components[0]!;
  return omega * time - phase;
}

/** Caustic pattern offset (metres) and the surface height in [−1, 1]: a bounded swing, never a one-way drift. */
export function causticSway(x: number, z: number, time: number, components: readonly SwayComponent[], sway: number): [number, number, number] {
  let ox = 0, oz = 0, height = 0, total = 0;
  for (const [kx, kz, omega, phase, weight] of components) {
    const angle = x * kx + z * kz - omega * time + phase, k = Math.hypot(kx, kz) || 1;
    ox += kx / k * Math.cos(angle) * weight;
    oz += kz / k * Math.cos(angle) * weight;
    height += Math.sin(angle) * weight;
    total += weight;
  }
  const scale = total > 0 ? 1 / total : 0;
  return [ox * scale * sway, oz * scale * sway, height * scale];
}
