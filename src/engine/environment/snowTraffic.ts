import { wheelOffset, type SnowUse, type SnowUseProfile } from "../terrain/snowUse.ts";
import { ROAD_SNOW_FULL_LIFT_DEPTH } from "./snowSurface.ts";
import { smoothstep, valueNoise } from "./surfaceResponse.ts";

/** Shared with terrainSnowUse.ts. Distances in metres, colours linear, other coefficients unitless. */
export const SNOW_TRAFFIC = {
  packed: ROAD_SNOW_FULL_LIFT_DEPTH, edge: .8, narrowHalf: 2, narrowShare: .2, centreEdge: .15,
  noiseSize: 2.3, fineSize: .6, jitter: .16,
  wander: [[23, .07], [61, .05]], // wavelength, amplitude
  bottom: .15, widening: .1, shoulder: .6,
  compression: .55, variation: .5, between: .55, betweenNoise: .4,
  ridgeMax: .04, ridgeShare: .15, ridgeStart: .25, ridgePeak: .55, ridgeEnd: .9,
  junction: .3, junctionNoise: .55, junctionFine: .35,
  patchLight: .7, patchNoise: .6, wetFine: .4, wetPatch: [.15, .55],
  colorDepth: .08, slush: [.15, .6], wet: [.75, .97], wetLimit: .85,
  slushTint: [.55, .53, .50], wetColor: [.055, .055, .06], wetLight: .8, wetNoise: .4,
  slushRoughness: .6, wetRoughness: .35,
} as const;

export interface WornSnow { depth: number; pressed: number }

const c = SNOW_TRAFFIC;

/** Find the nearest lane centre separately for the left and right wheel.
 * This also covers lines in the neighbouring lane, even on narrow roads. */
function centreDistance(x: number, p: SnowUseProfile): number {
  if (p.centre > 0) return Math.abs(x);
  const lane = Math.max(0, Math.min(p.lanes - 1, Math.floor((x + p.half) / p.laneWidth)));
  return Math.abs(x - ((lane + .5) * p.laneWidth - p.half));
}

export function wornSnow(
  depth: number, use: SnowUse, profile: SnowUseProfile | undefined, x: number, z: number, amount: number, out: WornSnow,
): WornSnow {
  out.depth = depth;
  out.pressed = 0;
  const a = Math.abs(use.across);
  if (depth <= c.packed || amount <= 0 || !use.profile || !profile || profile.path || use.traffic <= 0) return out;
  const t = Math.min(1, use.traffic * amount);
  const gap = profile.centre / 2;
  const edge = profile.half < c.narrowHalf ? Math.min(c.edge, profile.half * c.narrowShare) : c.edge;
  const inside = (1 - smoothstep(profile.half - edge, profile.half, a))
    * (gap > 0 ? smoothstep(gap, gap + c.centreEdge, a) : 1);
  if (!use.churn && (!use.framed || !inside)) return out;
  const n = valueNoise(x / c.noiseSize, z / c.noiseSize);
  const n2 = valueNoise(x / c.fineSize, z / c.fineSize);
  const churned = t * (c.junction + c.junctionNoise * ((1 - c.junctionFine) * n + c.junctionFine * n2));
  out.pressed = churned * use.churn;
  const excess = depth - c.packed;
  let ridge = 0;
  if (use.framed && inside > 0 && use.churn < 1) {
    let across = use.across;
    for (const [wavelength, amplitude] of c.wander) across -= amplitude * Math.sin(use.along * (2 * Math.PI / wavelength));
    const offset = wheelOffset(profile);
    const d = Math.min(centreDistance(across + offset, profile), centreDistance(across - offset, profile)) + (n2 - .5) * c.jitter;
    const bottom = c.bottom + c.widening * t;
    const line = 1 - smoothstep(bottom, bottom + c.shoulder, d);
    const strength = c.compression + (1 - c.compression) * t;
    const deep = line * strength * (1 - (1 - t) * c.variation * n);
    const between = c.between * t * (1 - c.betweenNoise + c.betweenNoise * n);
    out.pressed += Math.max(between, deep) * inside * (1 - use.churn);
    ridge = Math.min(c.ridgeMax, c.ridgeShare * excess * strength) * t * inside * (1 - use.churn)
      * smoothstep(bottom + c.ridgeStart, bottom + c.ridgePeak, d)
      * (1 - smoothstep(bottom + c.ridgePeak, bottom + c.ridgeEnd, d));
  }
  out.depth = Math.max(c.packed, depth - excess * out.pressed + ridge);
  return out;
}
