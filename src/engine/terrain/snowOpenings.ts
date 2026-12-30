import { SNOW_PLOUGH } from "../environment/snowPlough.ts";
import { smoothstep } from "../environment/surfaceResponse.ts";
import type { SplineEntrance } from "./landscape.ts";
import type { RoadTops } from "./roadTops.ts";
import { emptySnowUse, type SnowUse } from "./snowUse.ts";

export type SnowOpenings = ReturnType<typeof createSnowOpenings>;
interface Gap { x: number; z: number; profile: number; left: boolean; along: number; half: number; outer: number }
export const OPENING_REACH = 8;
const cell = (v: number) => Math.floor(v / OPENING_REACH);
const key = (x: number, z: number) => z * 0x1000000 + x;

/** Index in world space too: two nearby streets can share both a profile and spline metres. */
export function createSnowOpenings(tops: RoadTops, points: readonly SplineEntrance[]) {
  const bins = new Map<number, Gap[]>();
  const hit = { ...emptySnowUse(), strip: false, x: 0, z: 0, top: 0, distance: 0 };
  for (const { position: [x, , z], width } of points) {
    if (tops.topAt(x, z, hit) === null && !tops.edgeAt(x, z, 3, -Infinity, hit)) continue;
    const { profile, across, along, traffic, framed } = hit;
    const p = tops.profiles[profile];
    if (!profile || !p || p.path || p.centre || !framed || traffic <= SNOW_PLOUGH.traffic[0]) continue;
    const gap = { x, z, profile, left: across < 0, along, half: Math.max(1, width / 2 - .4),
      outer: p.walks[across < 0 ? 0 : 1]?.[1] ?? p.half + 1.2 };
    for (let j = cell(z) - 1; j <= cell(z) + 1; j++) for (let i = cell(x) - 1; i <= cell(x) + 1; i++) {
      const k = key(i, j), list = bins.get(k);
      if (list) list.push(gap);
      else bins.set(k, [gap]);
    }
  }
  return {
    at(x: number, z: number, hit: Pick<SnowUse, "profile" | "across" | "along">) {
      const list = bins.get(key(cell(x), cell(z)));
      let share = 0;
      if (list) for (let i = 0; i < list.length; i++) {
        const g = list[i]!;
        if (g.profile !== hit.profile || g.left !== (hit.across < 0) || (x - g.x) ** 2 + (z - g.z) ** 2 > OPENING_REACH ** 2) continue;
        // Past the pavement the passage is no wider than the path that leads on from it.
        const past = smoothstep(g.outer - 1.5, g.outer - .1, Math.abs(hit.across));
        const half = g.half + (.3 - g.half) * past;
        share = Math.max(share, 1 - smoothstep(half, half + .9 - .4 * past, Math.abs(hit.along - g.along)));
      }
      return share;
    },
  };
}
