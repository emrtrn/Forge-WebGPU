// How roads share the ground where they meet (roads plan PRI.7a). Each spline's deform is a corridor with a round
// cap at each end, level at the end's height. Baked one after another, a later road's cap flattens the slope of the
// road it meets. So the caps of all roads go first, then the roads themselves, the through road after its branches.
import { splineToPolyline, type ForgeLandscapeSpline, type LandscapeSplineSubSegment, type SplineCorridorSample } from "./landscape.ts";

/** `ends`: the caps past a road's loose ends. `body`: the road beside its centre line. */
export const ROAD_BAKE_PARTS = ["ends", "body"] as const;
export type RoadBakePart = (typeof ROAD_BAKE_PARTS)[number];

/** Two ends this close are one node, metres. */
const NODE = 0.1;
/** An end this far past another road's levelled edge still meets it, metres. */
const REACH = 2;

type Position = LandscapeSplineSubSegment["start"]["position"];
const same = (a: Position | undefined, b: Position | undefined): boolean =>
  a !== undefined && b !== undefined && Math.hypot(a[0] - b[0], a[2] - b[2]) < 1e-6;

/** Which part of a corridor a sample lies in; `pieces` are those the corridor index holds, in order. */
export function roadPartOf(pieces: readonly LandscapeSplineSubSegment[]): (hit: SplineCorridorSample) => RoadBakePart {
  const starts = new Set<unknown>(), ends = new Set<unknown>();
  const closed = same(pieces[0]?.start.position, pieces.at(-1)?.end.position);
  pieces.forEach((piece, i) => {
    const [before, after] = [pieces[i - 1] ?? (closed ? pieces.at(-1) : undefined), pieces[i + 1] ?? (closed ? pieces[0] : undefined)];
    if (!same(before?.end.position, piece.start.position)) starts.add(piece.start);
    if (!same(after?.start.position, piece.end.position)) ends.add(piece.end);
  });
  return ({ t, start, end }) => ((t <= 0 && starts.has(start)) || (t >= 1 && ends.has(end)) ? "ends" : "body");
}

/**
 * The roads in the order their bodies are baked; the last one wins. Less important roads come first (`rankOf`, higher
 * is more important), and a road that ends at another's side always comes before it.
 */
export function roadBakeOrder<T extends ForgeLandscapeSpline>(splines: readonly T[], rankOf: (spline: T) => number): T[] {
  const roads = splines.map((spline, index) => {
    const pieces = splineToPolyline(spline);
    const xs = pieces.flatMap(({ start, end }) => [start.position[0], end.position[0]]);
    const zs = pieces.flatMap(({ start, end }) => [start.position[2], end.position[2]]);
    const reach = Math.max(0, ...spline.points.map(({ width }) => width / 2)) + REACH;
    const range = (values: number[]): [number, number] =>
      values.reduce<[number, number]>(([low, high], v) => [Math.min(low, v - reach), Math.max(high, v + reach)], [Infinity, -Infinity]);
    return { spline, index, rank: rankOf(spline), pieces, reach, x: range(xs), z: range(zs), tips: [pieces[0]?.start.position, pieces.at(-1)?.end.position].filter((tip) => tip !== undefined) };
  });
  type Road = (typeof roads)[number];
  const gap = (a: Position, b: Position): number => Math.hypot(a[0] - b[0], a[2] - b[2]);
  // An end at a node it shares with another end goes on as that road: only a lone end stops at a road's side.
  const lone = roads.map((road) => road.tips.filter((tip) => !roads.some((other) => other !== road && other.tips.some((one) => gap(one, tip) < NODE))));
  const endsOn = (branch: Road, main: Road): boolean => lone[branch.index]!.some((tip) => {
    if (tip[0] < main.x[0] || tip[0] > main.x[1] || tip[2] < main.z[0] || tip[2] > main.z[1]) return false;
    return main.pieces.some(({ start: { position: a }, end: { position: b } }) => {
      const dx = b[0] - a[0], dz = b[2] - a[2];
      const t = Math.max(0, Math.min(1, ((tip[0] - a[0]) * dx + (tip[2] - a[2]) * dz) / (dx * dx + dz * dz || 1)));
      return Math.hypot(tip[0] - a[0] - dx * t, tip[2] - a[2] - dz * t) < main.reach;
    });
  });
  const order: T[] = [];
  const done = new Set<Road>();
  const add = (road: Road): void => {
    if (done.has(road)) return;
    done.add(road);
    for (const branch of ranked) if (branch !== road && !done.has(branch) && endsOn(branch, road)) add(branch);
    order.push(road.spline);
  };
  const ranked = [...roads].sort((a, b) => a.rank - b.rank || a.index - b.index);
  ranked.forEach(add);
  return order;
}
