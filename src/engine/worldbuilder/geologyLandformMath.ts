import type { BriefTerrain } from "./briefTerrain.ts";
import type { briefWorldBounds } from "./worldBrief.ts";

export const DEG = Math.PI / 180;
export const CLEARANCE_FADE = 12;
export type Height = BriefTerrain["height"];
export type Bounds = ReturnType<typeof briefWorldBounds>;
export type Box = { left: number; right: number; top: number; bottom: number };
export interface LandformPlanning {
  height: Height;
  clearance: Height;
  bounds: Bounds;
  spacing: number;
  seed: number;
}

export const unit = (t: number): number => Math.max(0, Math.min(1, t));

export function smoothstep(t: number): number {
  const u = unit(t);
  return u * u * (3 - 2 * u);
}
