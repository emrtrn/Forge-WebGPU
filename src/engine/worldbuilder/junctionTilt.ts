/**
 * Side roads on a road that climbs (PSL.13). The ground of the joined road slopes along it, so across the mouth of a
 * side road; a side road level from kerb to kerb would drop at the one and rise at the other where that ground ends.
 * It takes the slope over at its mouth (`tilt` of its points) and levels out over the metres after it.
 *
 * Pure; dependency-free.
 */
import type { TerrainSpline } from "../terrain/terrainTypes.ts";
import { landingOn } from "./junctionLanding.ts";
import type { WorldPoint } from "./normalize.ts";
import type { GeneratedSpline } from "./stage.ts";

/** Length over which a side road's direction is read, metres. */
const HEADING = 6;
/** Grade a kerb gets at most from the tilt running out, and the least length for it, metres. */
const RUN_OUT = 0.06, LEAST_RUN_OUT = 6;
/** Less than this across a road does not show. */
const LEAST_TILT = 0.005;
/** An end this far past a road's levelled ground still lies on it, metres. */
const REACH = 1;
/** A point this near a centre line is on that road, metres: it may bend past the junction. */
const ON_LINE = 2;

const flat = ({ position }: TerrainSpline["points"][number]): WorldPoint => [position[0], position[2]];

/** `splines` with their ends on the side of one of `roads` tilted like that road's ground there. */
export function tiltMouths(splines: readonly GeneratedSpline[], roads: readonly TerrainSpline[]): GeneratedSpline[] {
  const carrying = roads.filter(({ segments, coordinateSpace }) => coordinateSpace === "world" && segments.some(({ mesh }) => mesh?.enabled));
  return splines.map((entry) => {
    const { spline } = entry;
    if (!spline.segments.some(({ mesh }) => mesh?.enabled) || spline.points.length < 2) return entry;
    const points = spline.points.map(flat), station = [0];
    for (let i = 1; i < points.length; i++) station.push(station[i - 1]! + Math.hypot(points[i]![0] - points[i - 1]![0], points[i]![1] - points[i - 1]![1]));
    const total = station.at(-1)!, tilts = points.map(() => 0);
    for (const end of [0, 1] as const) {
      const from = points.at(end ? -1 : 0)!, order = end ? [...points.keys()].reverse() : [...points.keys()];
      const ahead = points[order.find((i) => (end ? total - station[i]! : station[i]!) >= HEADING) ?? order.at(-1)!]!;
      const length = Math.hypot(ahead[0] - from[0], ahead[1] - from[1]);
      if (!(length > 0)) continue;
      const heading: WorldPoint = [(ahead[0] - from[0]) / length, (ahead[1] - from[1]) / length];
      const half = spline.points.at(end ? -1 : 0)!.width / 2;
      const mouth = mouthOn(from, heading, half, carrying.filter(({ id }) => id !== spline.id));
      if (!mouth) continue;
      const landing = landingOn(heading, mouth.tangent, mouth.grade, mouth.past, half);
      // Across the spline's own direction, which at its far end runs into the junction.
      const across = (heading[1] * mouth.tangent[0] - heading[0] * mouth.tangent[1]) * (end ? -1 : 1), tilt = mouth.grade * across;
      if (!landing || Math.abs(tilt) < LEAST_TILT) continue;
      const out = Math.min(total - landing.length, Math.max(LEAST_RUN_OUT, Math.abs(tilt) * half / RUN_OUT));
      if (out <= 0) continue;
      station.forEach((at, i) => { tilts[i]! += tilt * Math.max(0, Math.min(1, 1 - ((end ? total - at : at) - landing.length) / out)); });
    }
    if (!tilts.some(Boolean)) return entry;
    // A bridge's deck and the ground at its ends stay level.
    const decked = new Set(spline.segments.flatMap(({ deck, startPointId, endPointId }) => (deck ? [startPointId, endPointId] : [])));
    return { ...entry, spline: { ...spline, points: spline.points.map((point, i) => {
      const tilt = Number(tilts[i]!.toFixed(4));
      return tilt && !decked.has(point.id) ? { ...point, tilt } : point;
    }) } };
  });
}

interface Foot { off: number; at: WorldPoint; level: number; tangent: WorldPoint; past: number }

/** The nearest points of the roads' centre lines within `reach` of their ground, one of each piece. */
function feet(at: WorldPoint, roads: readonly TerrainSpline[], reach: (half: number) => number): Foot[] {
  return roads.flatMap(({ points }) => points.slice(1).flatMap((q, i) => {
    const p = points[i]!, [ax, az] = flat(p), [bx, bz] = flat(q), dx = bx - ax, dz = bz - az, run = Math.hypot(dx, dz);
    if (!(run > 0)) return [];
    const t = Math.max(0, Math.min(1, ((at[0] - ax) * dx + (at[1] - az) * dz) / (run * run)));
    const foot: WorldPoint = [ax + dx * t, az + dz * t], off = Math.hypot(at[0] - foot[0], at[1] - foot[1]), half = (p.width + (q.width - p.width) * t) / 2;
    return off > reach(half) ? [] : [{ off, at: foot, level: p.position[1] + (q.position[1] - p.position[1]) * t, tangent: [dx / run, dz / run] as WorldPoint, past: half + p.falloff - off }];
  }));
}

/**
 * The road whose side a point lies on: its direction there, its grade between the two kerbs of the side road, and how
 * far its ground runs on past the point. Its grade can change at the junction itself, so both kerbs are asked.
 */
function mouthOn(at: WorldPoint, heading: WorldPoint, half: number, roads: readonly TerrainSpline[]): { tangent: WorldPoint; grade: number; past: number } | undefined {
  const found = feet(at, roads, (width) => width + REACH), nearest = Math.min(...found.map(({ off }) => off));
  // Where roads end in one point, the one that runs across the side road.
  const along = ({ tangent }: Foot): number => Math.abs(tangent[0] * heading[0] + tangent[1] * heading[1]);
  const on = found.filter(({ off }) => off < nearest + 0.5).sort((a, b) => along(a) - along(b))[0];
  // An end near the road's centre goes on as that road.
  if (!on || on.off <= on.past / 4) return undefined;
  const level = (side: -1 | 1): number => {
    const beside: WorldPoint = [on.at[0] + on.tangent[0] * half * side, on.at[1] + on.tangent[1] * half * side];
    return feet(beside, roads, () => ON_LINE).sort((a, b) => a.off - b.off)[0]?.level ?? on.level;
  };
  return { tangent: on.tangent, grade: (level(1) - level(-1)) / (2 * half), past: on.past };
}
