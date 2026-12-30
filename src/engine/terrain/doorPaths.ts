import type { RoadTops } from "./roadTops.ts";

export interface SnowDoor { x: number; z: number; dx: number; dz: number }
export interface DoorPath { x: number; z: number; endX: number; endZ: number }
export const DOOR_WIDTH = 1.1, DOOR_MERGE = 1.5;

/** Straight out from the threshold. The dipping edge strip is still ground, not pavement. */
export function doorPath(tops: RoadTops, { x, z, dx, dz }: SnowDoor): DoorPath | null {
  const length = Math.hypot(dx, dz);
  if (!length) return null;
  dx /= length;
  dz /= length;
  const hit = { strip: false };
  const paved = (d: number) => tops.topAt(x + dx * d, z + dz * d, hit) !== null && !hit.strip;
  if (paved(0)) return null;
  for (let d = .25; d <= 12; d += .25) {
    if (!paved(d)) continue;
    // Retain the paved side of the last millimetre so the opening has a road frame.
    let lo = d - .25, hi = d;
    for (let i = 0; i < 8; i++) {
      const mid = (lo + hi) / 2;
      if (paved(mid)) hi = mid;
      else lo = mid;
    }
    return { x, z, endX: x + dx * hi, endZ: z + dz * hi };
  }
  return null;
}
