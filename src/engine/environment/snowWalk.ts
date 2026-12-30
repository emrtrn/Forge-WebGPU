import type { SnowUse, SnowUseProfile } from "../terrain/snowUse.ts";
import { smoothstep } from "./surfaceResponse.ts";

export const SNOW_WALK = {
  rightPhase: 41, pathPhase: 13, width: [.26, .62], maxShare: .8, wander: .35,
  slow: 2 * Math.PI / 17.3, fast: 2 * Math.PI / 6.1, shift: 1.7, waves: [.62, .38],
  innerFade: .18, outerFade: .32, border: .2, pathMargin: .3,
  pressure: [.4, .72], full: .6, slush: [.12, .4], pathSlush: .5,
  size: [2.56, 6.4], stretch: 1.13, denseHeight: .03, singleHeight: .05, reliefFloor: .02,
  dense: [.05, .45], single: [.02, .15], singleBorder: .15,
  light: .3, denseShade: .25, singleShade: .2, earth: [.2, .7, .35],
} as const;

const c = SNOW_WALK;
interface WalkFrame { u: number; half: number; at: number; calm: number }

export function walkFrame(use: SnowUse, profile: SnowUseProfile, out: WalkFrame): boolean {
  if (use.traffic <= 0) return false;
  if (profile.path) {
    out.u = use.across;
    out.half = profile.half;
    out.at = use.along + c.pathPhase;
    out.calm = 0;
  } else {
    const left = use.across < 0, walk = profile.walks[left ? 0 : 1], a = Math.abs(use.across);
    if (!use.framed || !walk || a < walk[0] || a > walk[1]) return false;
    out.u = a - (walk[0] + walk[1]) / 2;
    out.half = (walk[1] - walk[0]) / 2;
    out.at = use.along + (left ? 0 : c.rightPhase);
    out.calm = use.churn;
  }
  return true;
}

const mix = (range: readonly [number, number], t: number) => range[0] + (range[1] - range[0]) * t;

/** Returns signed metres from the wandering centre. */
export function walkBand(u: number, half: number, at: number, t: number, path: boolean, calm: number,
  out: { pressed: number; slush: number }): number {
  const wide = Math.min(mix(c.width, t), c.maxShare * half);
  const room = Math.max(0, Math.min(c.wander, half - wide)) * (1 - calm);
  const offset = u - room * (c.waves[0] * Math.sin(c.slow * at) + c.waves[1] * Math.sin(c.fast * at + c.shift));
  const border = half + (path ? c.pathMargin : 0) - Math.abs(u);
  const inside = t > 0 ? (1 - smoothstep(wide - c.innerFade, wide + c.outerFade, Math.abs(offset)))
    * smoothstep(0, c.border, border) : 0;
  out.pressed = inside * mix(c.pressure, smoothstep(0, c.full, t));
  out.slush = inside * mix(c.slush, t) * (path ? c.pathSlush : 1);
  return offset;
}
