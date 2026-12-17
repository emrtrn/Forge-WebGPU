import type { BridgeRiver } from "../bridges.ts";
import { sourceDistance } from "../field.ts";
import { trimTrailhead, type FinishedJunctionRoad } from "../junctions.ts";
import type { WorldPoint } from "../normalize.ts";
import { ROAD_FALLOFF } from "../../procgen/road/roadRecipe.ts";
import { tightenProfileBounds } from "../roadProfileBounds.ts";
import { smoothReachableRoadProfile } from "../roadProfileSmooth.ts";
import { MAX_ROUTE_POINTS, resampleKeepingVertices, routeWalls, type RouteContext } from "../route.ts";
import type { StageTerrain } from "../stage.ts";

export const TRAIL_EARTHWORK_M = 0.6;
export const TRAILHEAD_BLEND_M = 25;
/** Blend beside a trail that lies on the ground: on 2 m ground vertices a narrower one breaks up the paint. */
const TRAIL_FALLOFF_M = 1.5;
const SAMPLE_M = 1.5;
const EARTHWORK_TOLERANCE = 1e-8;
const roundM = (value: number) => Number(value.toFixed(3));
const distance = (a: WorldPoint, b: WorldPoint) => Math.hypot(b[0] - a[0], b[1] - a[1]);
const pointAt = (a: WorldPoint, b: WorldPoint, t: number): WorldPoint =>
  [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];

export interface TrailEarthwork {
  maxCut: number;
  maxFill: number;
  maxTrailheadCut: number;
  maxTrailheadFill: number;
}

export function fitTrail(context: RouteContext, terrain: StageTerrain, control: WorldPoint[], halfWidth: number, maxSlopeDeg: number,
  rivers: readonly BridgeRiver[], from: readonly FinishedJunctionRoad[], to: readonly FinishedJunctionRoad[]) {
  const start = from.length ? trimTrailhead(control, "from", from) : undefined;
  const end = to.length ? trimTrailhead(start?.points ?? control, "to", to) : undefined;
  if (start === null || end === null) return { reason: "cannot meet the edge of the finished road" };
  const route = resampleKeepingVertices(end?.points ?? start?.points ?? control, SAMPLE_M)
    .map(([x, z]): WorldPoint => [roundM(x), roundM(z)]);
  let points = route.filter((point, i) => !i || distance(route[i - 1]!, point) > 0);
  if (points.length < 2) return { reason: "has zero length after junction trim" };

  const clearance = halfWidth + 1;
  if (routeWalls(context, control, clearance).hitsWall(points)) return { reason: "cannot clear the lake or border band" };
  const wet = (point: WorldPoint) => (context.ocean?.distance(...point) ?? Infinity) < clearance
    || rivers.some(river => sourceDistance(point, { kind: "polyline", points: river.points }) < river.halfWidth + halfWidth);
  const runs = points.map((point, i) => i ? distance(points[i - 1]!, point) : 0);
  for (let i = 0; i < points.length; i++) {
    const b = points[i]!, a = points[i - 1] ?? b;
    const pieces = Math.max(1, Math.ceil(runs[i]!));
    for (let j = 1; j <= pieces; j++) {
      if (wet(pointAt(a, b, j / pieces))) {
        return { reason: "cannot clear the Ocean or river" };
      }
    }
  }
  const limit = Math.tan(maxSlopeDeg * Math.PI / 180);
  for (;;) {
    const ground = points.map(point => context.sampleHeight(...point));
    if (ground.some(height => height === null)) return { reason: "has no terrain height along its route" };
    const profile = trailProfile(points, ground as number[], limit, start?.height, end?.height);
    const { heights, station, allowanceAt, headDistance, transitions } = profile;
    const earthwork: TrailEarthwork = { maxCut: 0, maxFill: 0, maxTrailheadCut: 0, maxTrailheadFill: 0 };
    const next: WorldPoint[] = [points[0]!];
    for (let i = 1; i < points.length; i++) {
      const a = points[i - 1]!, b = points[i]!, s = station[i - 1]!, run = station[i]! - s;
      const fractions = [...terrainBreaks(terrain, a, b), ...transitions.map(at => (at - s) / run)]
        .filter(t => t > 0 && t < 1);
      let excess = EARTHWORK_TOLERANCE;
      let split: WorldPoint | undefined;
      for (const t of [0, ...fractions, 1]) {
        const point = pointAt(a, b, t);
        const y = context.sampleHeight(...point);
        if (y === null) return { reason: "has no terrain height along its route" };
        const cut = y - (heights[i - 1]! + t * (heights[i]! - heights[i - 1]!));
        const at = s + t * run;
        if (headDistance(at) < TRAILHEAD_BLEND_M - EARTHWORK_TOLERANCE) {
          earthwork.maxTrailheadCut = Math.max(earthwork.maxTrailheadCut, cut);
          earthwork.maxTrailheadFill = Math.max(earthwork.maxTrailheadFill, -cut);
        } else {
          earthwork.maxCut = Math.max(earthwork.maxCut, cut);
          earthwork.maxFill = Math.max(earthwork.maxFill, -cut);
        }
        const over = Math.abs(cut) - allowanceAt(at);
        if (over <= excess) continue;
        excess = over;
        split = [roundM(point[0]), roundM(point[1])];
      }
      if (split) {
        if (distance(a, split) === 0 || distance(b, split) === 0) return { reason: "cannot fit the terrain at spline precision" };
        next.push(split);
      }
      next.push(b);
    }
    if (next.length === points.length) {
      // A bank needs the roads' blend, or it stands as a wall and tilts the trail.
      const falloffs = heights.map((y, i) => TRAIL_FALLOFF_M
        + (ROAD_FALLOFF - TRAIL_FALLOFF_M) * Math.max(0, Math.min(1, Math.abs(y - ground[i]!) - TRAIL_EARTHWORK_M)));
      return { points, heights, earthwork, falloffs };
    }
    if (next.length > MAX_ROUTE_POINTS) return { reason: "cannot fit the terrain within the spline point limit" };
    points = next;
  }
}

/** The heightfield is planar between grid lines and cell diagonals. */
function terrainBreaks({ spacing, min }: StageTerrain, a: WorldPoint, b: WorldPoint): number[] {
  if (!spacing) {
    const steps = Math.ceil(distance(a, b) / 0.25);
    return Array.from({ length: Math.max(0, steps - 1) }, (_, i) => (i + 1) / steps);
  }
  const [ax, az] = [(a[0] - min[0]) / spacing, (a[1] - min[1]) / spacing];
  const [bx, bz] = [(b[0] - min[0]) / spacing, (b[1] - min[1]) / spacing];
  const breaks: number[] = [];
  for (const [from, to] of [[ax, bx], [az, bz], [ax + az, bx + bz]] as const) {
    for (let line = Math.floor(Math.min(from, to)) + 1; line < Math.max(from, to); line++) {
      breaks.push((line - from) / (to - from));
    }
  }
  return breaks;
}

function trailProfile(points: WorldPoint[], ground: number[], limit: number, start?: number, end?: number) {
  const runs = points.map((point, i) => i ? distance(points[i - 1]!, point) : 0);
  const station = [0];
  for (let i = 1; i < points.length; i++) station.push(station[i - 1]! + runs[i]!);
  const last = points.length - 1, length = station[last]!;
  const extra = (pin: number | undefined, i: number) => pin === undefined
    ? 0 : Math.max(0, Math.abs(roundM(pin) - ground[i]!) - TRAIL_EARTHWORK_M);
  const before = extra(start, 0), after = extra(end, last);
  const allowanceAt = (at: number) => TRAIL_EARTHWORK_M + Math.max(0,
    before * (1 - at / TRAILHEAD_BLEND_M), after * (1 - (length - at) / TRAILHEAD_BLEND_M));
  const headDistance = (at: number) => Math.min(start === undefined ? Infinity : at, end === undefined ? Infinity : length - at);
  const transitions = [
    ...(start === undefined ? [] : [TRAILHEAD_BLEND_M]),
    ...(end === undefined ? [] : [length - TRAILHEAD_BLEND_M]),
    ...(before && after ? [(TRAILHEAD_BLEND_M * (before - after) + after * length) / (before + after)] : []),
  ];
  // Leave a little room for plan coordinates rounded to millimetres at inserted points.
  const allowance = station.map(at => allowanceAt(at) - 0.002);
  // Keep the saved millimetre precision inside the cut/fill envelope.
  const low = ground.map((y, i) => Math.ceil((y - allowance[i]!) * 1000 - 1e-8) / 1000);
  const high = ground.map((y, i) => Math.floor((y + allowance[i]!) * 1000 + 1e-8) / 1000);
  low[0] = high[0] = roundM(start ?? ground[0]!);
  low[last] = high[last] = roundM(end ?? ground[last]!);
  const bounds = (grade: number) => {
    const step = runs.map(run => Math.max(0, grade * run - 0.001));
    const lower = [...low], upper = [...high];
    return tightenProfileBounds(lower, upper, step) ? { lower, upper, step } : null;
  };
  let reachable = bounds(limit);
  if (!reachable) {
    // Find the smallest maximum grade compatible with the ground and junctions.
    let lo = limit, hi = 1 + Math.max(...runs.slice(1).map((run, i) =>
      Math.abs(Math.max(low[i]!, Math.min(high[i]!, roundM(ground[i]!)))
        - Math.max(low[i + 1]!, Math.min(high[i + 1]!, roundM(ground[i + 1]!)))) / run + 0.001 / run));
    for (let i = 0; i < 24; i++) {
      const mid = (lo + hi) / 2;
      if (bounds(mid)) hi = mid;
      else lo = mid;
    }
    reachable = bounds(hi)!;
  }
  const heights = smoothReachableRoadProfile({ ...reachable, station, ground, smoothM: 1.5 }).map(roundM);
  return { heights, station, allowanceAt, headDistance, transitions };
}
