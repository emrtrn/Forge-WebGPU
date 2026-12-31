/**
 * Streets that climb a slope from a settlement's roads (PSL.8).
 *
 * A main road follows the ground, so the slopes beside it are out of reach of
 * level streets that start on it. A climbing street leaves the road squarely,
 * then crosses the contours at the angle that keeps its grade: straight up a
 * gentle slope, diagonally over a steep one. Contour streets branch off it a
 * block apart, like off any other street.
 *
 * Deterministic: the ground alone decides where they go. Pure; dependency-free.
 */
import { inCore } from "./core.ts";
import { sourcesWithin } from "./field.ts";
import type { StreetLine } from "./masks.ts";
import type { WorldPoint } from "./normalize.ts";
import { slopeGrade, terrainGradient } from "./settlementTopography.ts";
import { crowdsJunction, distance, dot, lineLength, linePart, meetsSquarely, nearestOn, streetProblems, unit, type RuleLine } from "./streetRules.ts";
import type { InnerStreetRequest, PlannedStreet } from "./streets.ts";

const STEP = 4;
/** Starts tried along a road, metres apart. */
const START_STEP = 16;
/** Longest climb, metres: two or three rows of blocks. */
const LONGEST = 240;
/** Aimed at within the grade limit, so the built profile has room for the ground's bumps. */
const GRADE_SHARE = 0.85;
/** Steepest natural leg over the grade limit: cut and fill take the rest. */
export const LEG_SHARE = 1.6;
/** The slope is read over this distance: a street follows the hill, not its bumps, metres. */
export const HILL_REACH = 24;
/** Farthest a climb leaves its road from the right angle, degrees: it goes on turning over the metres its junction is read. */
const START_SKEW = 30;
/** A climb with less rise than this opens no new level, metres. */
const LEAST_RISE = 3;
/** Steep ground a climb crosses to the next buildable pocket, metres. */
const CORE_GAP = 48;
/** Least way between two climbs, in spacings: a contour street with lots of its own on it. */
const CLIMB_GAP = 1.6;

const height = (request: InnerStreetRequest, point: WorldPoint) => request.sampleHeight(point[0], point[1]);
const rotate = ([x, z]: WorldPoint, angle: number): WorldPoint =>
  [x * Math.cos(angle) - z * Math.sin(angle), x * Math.sin(angle) + z * Math.cos(angle)];
const angleBetween = (a: WorldPoint, b: WorldPoint) => Math.atan2(a[0] * b[1] - a[1] * b[0], dot(a, b));
/** `from` turned towards `to`, by `most` radians at most. */
const turned = (from: WorldPoint, to: WorldPoint, most: number) =>
  rotate(from, Math.max(-most, Math.min(most, angleBetween(from, to))));

/** The climbing streets of a core beside those `standing`, the ones nearest its centre first. `block` as in `streetRules.ts`, metres. */
export function climbStreets(request: InnerStreetRequest, block: number, standing: readonly PlannedStreet[] = []): PlannedStreet[] {
  const core = { center: request.center, radius: request.coreRadius, ...(request.coreOutline ? { outline: request.coreOutline } : {}) };
  const half = request.width / 2, shortest = request.spacing * 1.2;
  const found: { points: WorldPoint[]; joined: boolean; startHeight: number; endHeight?: number; score: number }[] = [];
  const nearRoad = sourcesWithin(request.streets.map(({ points, halfWidths }) => ({ kind: "polyline", points, radii: halfWidths })));
  for (const road of request.streets) {
    if (!road.heights || road.roadClass === "path" || road.points.length < 2) continue;
    const total = lineLength(road.points);
    for (let s = START_STEP; s < total; s += START_STEP) {
      const at = linePart(road.points, s, Math.min(total, s + 1))[0]!;
      if (!inCore(core, at)) continue;
      const hit = nearestOn(road, at)!, reach = hit.distance - hit.gap;
      for (const side of [1, -1] as const) {
        const normal: WorldPoint = [-hit.tangent[1] * side, hit.tangent[0] * side];
        const start: WorldPoint = [at[0] + normal[0] * reach, at[1] + normal[1] * reach];
        for (const lean of [1, -1] as const) {
          const climb = walk(start, normal, lean, road, request, core, nearRoad);
          if (!climb) continue;
          const length = lineLength(climb.points), rise = Math.max(...climb.points.map(point => Math.abs(height(request, point)! - hit.height!)));
          if (length < shortest || rise < LEAST_RISE) continue;
          found.push({ ...climb, startHeight: hit.height!, score: length - 0.5 * distance(at, request.center) });
        }
      }
    }
  }
  const streets: PlannedStreet[] = [];
  const lines: RuleLine[] = [...request.streets, ...standing.map(({ points, heights }) => ({ points, halfWidths: points.map(() => half), ...(heights ? { heights } : {}) }))];
  const middle = (points: WorldPoint[]) => linePart(points, lineLength(points) / 2, Infinity)[0]!;
  for (const climb of found.sort((a, b) => b.score - a.score)) {
    if (streets.length >= (request.maxStreets ?? Infinity)) break;
    const gap = CLIMB_GAP * request.spacing;
    if ([...standing, ...streets].some(({ points }) => distance(points[0]!, climb.points[0]!) < gap
      || (nearestOn({ points, halfWidths: points.map(() => 0) }, middle(climb.points))?.distance ?? Infinity) < gap)) continue;
    const total = lineLength(climb.points);
    for (let length = total; length >= shortest; length -= STEP * 2) {
      const points = linePart(climb.points, 0, length).map(([x, z]): WorldPoint => [Number(x.toFixed(3)), Number(z.toFixed(3))]);
      const line = { points, halfWidths: points.map(() => half) };
      if (crowdsJunction(line, lines, block) || streetProblems(line, lines, block).length) continue;
      const joined = climb.joined && length === total;
      const heights = request.profileStreet?.(points, "climb", climb.startHeight, joined ? climb.endHeight : undefined, lines);
      if (heights === null) continue;
      streets.push({ id: `${request.idPrefix}-climb-${streets.length + 1}`, pattern: "climb", points, ...(heights ? { heights } : {}), joined });
      lines.push({ ...line, ...(heights ? { heights } : {}) });
      break;
    }
  }
  return streets;
}

/** One climb from a road's edge, leaning to one side of the fall line where the slope is too steep to take straight. */
function walk(start: WorldPoint, normal: WorldPoint, lean: 1 | -1, road: StreetLine, request: InnerStreetRequest,
  core: Parameters<typeof inCore>[0], nearRoad: (point: WorldPoint, reach: number) => boolean): { points: WorldPoint[]; joined: boolean; endHeight?: number } | null {
  const limit = slopeGrade(request.maxSlopeDeg), half = request.width / 2;
  const most = 2 * Math.asin(Math.min(1, STEP / (2 * (request.minTurnRadius ?? 12)))) * 0.85;
  const uphill = (point: WorldPoint) => terrainGradient(point, request.sampleHeight, HILL_REACH);
  const ahead = uphill([start[0] + normal[0] * 12, start[1] + normal[1] * 12]);
  if (!ahead || request.blockedAt(start) || !inCore(core, start)) return null;
  const up = dot(ahead, normal) >= 0 ? 1 : -1;
  const wanted = (point: WorldPoint, heading: WorldPoint): WorldPoint => {
    const gradient = uphill(point);
    if (!gradient) return heading;
    const slope = Math.hypot(...gradient);
    const [x, z] = unit(gradient);
    // Level ground, or over the crest: straight on.
    if (slope < 0.02 || up * (x * heading[0] + z * heading[1]) < 0.1) return heading;
    const along = Math.min(1, limit * GRADE_SHARE / slope), across = lean * Math.sqrt(1 - along * along);
    return [up * x * along - z * across, up * z * along + x * across];
  };
  const others = request.streets.filter(line => line !== road);
  const points = [start];
  let inside = 1;
  const home = () => points.length > 1 && inside > 1 ? { points: points.slice(0, inside), joined: false } : null;
  let heading = turned(normal, wanted(start, normal), START_SKEW * Math.PI / 180);
  for (let walked = 0; walked < LONGEST; walked += STEP) {
    const from = points.at(-1)!;
    if (walked) heading = turned(heading, wanted(from, heading), most);
    const next: WorldPoint = [from[0] + heading[0] * STEP, from[1] + heading[1] * STEP];
    const below = height(request, from), above = height(request, next);
    if (below === null || above === null || Math.abs(above - below) > limit * LEG_SHARE * STEP || request.blockedAt(next)) break;
    if (nearRoad(next, half)) for (const line of walked < request.spacing ? others : request.streets) {
      const hit = nearestOn(line, next, Math.max(...line.halfWidths) + half + STEP);
      if (!hit || hit.gap > half) continue;
      const away = unit([from[0] - hit.point[0], from[1] - hit.point[1]]), edge = hit.distance - hit.gap;
      const end: WorldPoint = [hit.point[0] + away[0] * edge, hit.point[1] + away[1] * edge];
      if (!hit.beside || !meetsSquarely(heading, hit.tangent) || distance(from, end) < 0.5) return home();
      return { points: [...points, end], joined: true, ...(hit.height === undefined ? {} : { endHeight: hit.height }) };
    }
    points.push(next);
    if (inCore(core, next)) inside = points.length;
    else if ((points.length - inside) * STEP > CORE_GAP) break;
  }
  return home();
}
