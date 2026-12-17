import { smoothstep, valueNoise } from "../environment/surfaceResponse.ts";
import { ROAD_RELIEF_EDGE_FADE, ROAD_RELIEF_WALL, ROAD_RELIEF_WANDER, type RoadRelief } from "../procgen/road/roadSection.ts";

export const ROAD_HOLLOW_ATTRIBUTE = "roadhollow";

export function roadReliefAt(relief: RoadRelief, half: number, u: number, x: number, z: number): { height: number; hollow: number } {
  const edge = smoothstep(0, ROAD_RELIEF_EDGE_FADE, half - Math.abs(u));
  if (edge === 0) return { height: 0, hollow: 0 };

  let height = 0;
  let hollow = 0;
  if (relief.depth > 0) {
    const shift = ROAD_RELIEF_WANDER * (2 * valueNoise(x / 9, z / 9) - 1);
    const across = Math.abs(u - shift) - relief.ruts;
    const wall = smoothstep(0, ROAD_RELIEF_WALL, Math.abs(across) - relief.width / 2);
    if (wall > 0) {
      const depth = relief.depth * (0.55 + 0.45 * valueNoise(x / 5 + 17, z / 5));
      height = wall * depth * (across < 0 ? relief.centre : 1);
    }
    hollow = 1 - wall;
  }
  if (relief.bumps > 0) {
    const bumps = 0.7 * valueNoise(x / 1.3, z / 1.3) + 0.3 * valueNoise(x / 0.5, z / 0.5 + 31);
    height += relief.bumps * bumps * (1 - 0.5 * hollow);
  }
  return { height: height * edge, hollow: hollow * edge };
}

export function reliefFade(distance: number, from: number, to: number): number {
  return smoothstep(0, 3, Math.min(distance - from, to - distance));
}
