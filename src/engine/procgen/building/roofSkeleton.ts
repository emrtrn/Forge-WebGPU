/**
 * The straight skeleton of a right-angled plan as roof planes (buildings plan
 * §6.2, PB5). All eaves lie level and all planes share one slope, so the roof
 * over a point is as high as half the side of the largest axis-aligned square
 * about it that stays in the plan: the plan's reflex corners push square corners
 * out, as the mitred skeleton does. The plane of an eave edge is therefore a
 * closed formula: over a place `u` along the edge it ends where a square resting
 * on the edge's line there can grow no further. No events are simulated.
 *
 * An edge may instead be an `end`: a gable, or a higher wall. The roof runs into
 * it without a plane of its own, as if the plan went on.
 */
import type { Pair } from "./buildingKit.ts";
import { convexStart, type PlanEdge } from "./planOutline.ts";

/** x, z, and the distance to the eave the plane rises from: the height over the eaves divided by the slope. */
export type RoofPoint = readonly [number, number, number];
export interface RoofPlane {
  /** Index of its eave edge. */
  readonly edge: number;
  /** Seen from above, counter-clockwise as the outline; the first two are the eave. Neighbours share every corner. */
  readonly points: readonly RoofPoint[];
}
/** Where two planes meet, from its lower to its higher end; `edges` are theirs. */
export interface RoofCrease { readonly kind: "ridge" | "hip" | "valley"; readonly a: RoofPoint; readonly b: RoofPoint; readonly edges: Pair }
export interface RoofSkeleton { readonly planes: readonly RoofPlane[]; readonly creases: readonly RoofCrease[] }

const FAR = 1e4, EPS = 1e-6;
type Cell = readonly [number, number, number, number];
const sorted = (values: number[]): number[] => values.sort((a, b) => a - b).filter((value, i, all) => i === 0 || value - all[i - 1]! > EPS);
const near = (p: RoofPoint, q: RoofPoint): boolean => Math.abs(p[0] - q[0]) < 1e-5 && Math.abs(p[1] - q[1]) < 1e-5;
const turn = (p: RoofPoint, q: RoofPoint, r: RoofPoint): number => (q[0] - p[0]) * (r[1] - p[1]) - (q[1] - p[1]) * (r[0] - p[0]);

function inside(edges: readonly PlanEdge[], x: number, z: number): boolean {
  let odd = false;
  for (const { a, b } of edges) if (a[0] === b[0] && a[0] > x && Math.min(a[1], b[1]) < z && Math.max(a[1], b[1]) > z) odd = !odd;
  return odd;
}

export function roofSkeleton(edges: readonly PlanEdge[], ends: ReadonlySet<number>): RoofSkeleton {
  const xs = [-FAR, ...sorted(edges.map(({ a }) => a[0])), FAR], zs = [-FAR, ...sorted(edges.map(({ a }) => a[1])), FAR];
  /** Outside the plan: what stops a square, and the strips beyond an end, which only stop the plane itself. */
  const blocked: Cell[] = [], open: Cell[] = [];
  for (let i = 1; i < xs.length; i += 1) for (let j = 1; j < zs.length; j += 1) {
    const cell: Cell = [xs[i - 1]!, xs[i]!, zs[j - 1]!, zs[j]!], x = (cell[0] + cell[1]) / 2, z = (cell[2] + cell[3]) / 2;
    if (inside(edges, x, z)) continue;
    const past = (index: number): boolean => { const { name, a } = edges[index]!; return name === "front" ? z > a[1] : name === "back" ? z < a[1] : name === "right" ? x > a[0] : x < a[0]; };
    const beside = (index: number): boolean => { const { a, b } = edges[index]!, axis = a[0] === b[0] ? 1 : 0, at = axis ? z : x; return at > Math.min(a[axis], b[axis]) && at < Math.max(a[axis], b[axis]); };
    // Two ends that meet at a corner leave the quarter past it open too.
    const beyond = [...ends].some((index) => past(index) && (beside(index) || (ends.has((index + 1) % edges.length) && past((index + 1) % edges.length) && convexStart(edges, (index + 1) % edges.length))));
    (beyond ? open : blocked).push(cell);
  }

  const planes = edges.flatMap(({ a, b }, edge): RoofPlane[] => {
    if (ends.has(edge)) return [];
    const length = Math.abs(b[0] - a[0]) + Math.abs(b[1] - a[1]), dx = (b[0] - a[0]) / length, dz = (b[1] - a[1]) / length;
    // Along the edge, and inward from it.
    const local = ([x0, x1, z0, z1]: Cell): Cell => {
      const u = [x0, x1].flatMap((x) => [z0, z1].map((z) => (x - a[0]) * dx + (z - a[1]) * dz)), v = [x0, x1].flatMap((x) => [z0, z1].map((z) => (x - a[0]) * dz - (z - a[1]) * dx));
      return [Math.min(...u), Math.max(...u), Math.min(...v), Math.max(...v)];
    };
    const above = (cells: readonly Cell[]): Cell[] => cells.map(local).filter(([, , v0]) => v0 > -EPS);
    const stops = above(blocked), clips = above(open);
    // Eaves on the same line share the plane between them.
    const twins = edges.flatMap((other, index): Pair[] => {
      if (index === edge || ends.has(index) || other.name !== edges[edge]!.name) return [];
      const [u0, u1, v0] = local([Math.min(other.a[0], other.b[0]), Math.max(other.a[0], other.b[0]), Math.min(other.a[1], other.b[1]), Math.max(other.a[1], other.b[1])]);
      return Math.abs(v0) < EPS ? [[u0, u1]] : [];
    });
    const from = Math.max(-FAR, ...twins.filter(([, u1]) => u1 < EPS).map(([, u1]) => u1 / 2)), to = Math.min(FAR, ...twins.filter(([u0]) => u0 > length - EPS).map(([u0]) => (u0 + length) / 2));
    const upper = (u: number): number => Math.min(...stops.map(([a0, a1, v0]) => Math.max(a0 - u, u - a1, v0 / 2)), ...clips.filter(([a0, a1]) => u > a0 + EPS && u < a1 - EPS).map(([, , v0]) => v0));
    const lower = (u: number): number => Math.max(0, -u, u - length);
    const starts = [length, ...stops.map(([a0]) => a0)], stopsAt = [0, ...stops.map(([, a1]) => a1)], halves = [...stops.map(([, , v0]) => v0 / 2), ...clips.map(([, , v0]) => v0)];
    const breaks = sorted([
      0, length, from, to, ...starts, ...stopsAt, ...clips.flatMap(([a0, a1]) => [a0, a1]),
      ...halves.flatMap((v) => [...starts.flatMap((u) => [u - v, u + v]), ...stopsAt.flatMap((u) => [u + v, u - v])]),
      ...starts.flatMap((p) => stopsAt.map((q) => (p + q) / 2)),
    ].filter((u) => u >= from - EPS && u <= to + EPS && u > -FAR / 2 && u < FAR / 2));
    // The breaks about the edge where the plane has any depth, and the points at its two tips.
    const deep = (u: number): boolean => upper(u) > lower(u) + EPS, middle = breaks.findIndex((u, i) => u >= -EPS && (deep(u) || deep((u + breaks[i + 1]!) / 2)));
    let first = middle, last = middle;
    while (first > 0 && deep((breaks[first - 1]! + breaks[first]!) / 2)) first -= 1;
    while (last < breaks.length - 1 && deep((breaks[last]! + breaks[last + 1]!) / 2)) last += 1;
    const span = breaks.slice(first, last + 1), at = (u: number, v: number): RoofPoint => [a[0] + dx * u + dz * v, a[1] + dz * u - dx * v, v];
    // A step in the upper line (beside an end) takes both of its heights.
    const top = span.flatMap((u, i): RoofPoint[] => {
      const sides = [...(i > 0 ? [upper(u - 1e-5)] : []), ...(i < span.length - 1 ? [upper(u + 1e-5)] : [])];
      return sides.length === 2 && Math.abs(sides[0]! - sides[1]!) < 1e-3 ? [at(u, upper(u))] : sides.map((v) => at(u, Math.max(lower(u), Math.round(v * 1e4) / 1e4)));
    });
    const loop = [...span.filter((u) => u >= -EPS && u <= length + EPS && (Math.abs(u) < EPS || Math.abs(u - length) < EPS)).map((u) => at(u, 0)), ...span.filter((u) => u > length + EPS).map((u) => at(u, lower(u))), ...top.reverse(), ...span.filter((u) => u < -EPS).map((u) => at(u, lower(u)))];
    return [{ edge, points: tidy(loop) }];
  });

  // Every corner of a neighbour that lies on a side becomes a corner there too.
  const corners = planes.flatMap(({ points }) => points);
  const whole = planes.map(({ edge, points }): RoofPlane => ({
    edge, points: points.flatMap((p, i) => {
      const q = points[(i + 1) % points.length]!, length = Math.hypot(q[0] - p[0], q[1] - p[1]);
      const between = corners.map((c) => ({ c, t: ((c[0] - p[0]) * (q[0] - p[0]) + (c[1] - p[1]) * (q[1] - p[1])) / length, off: Math.abs(turn(p, q, c)) / length }))
        .filter(({ t, off }) => off < 1e-5 && t > 1e-4 && t < length - 1e-4).sort((m, n) => m.t - n.t);
      return [p, ...between.filter(({ t }, k) => k === 0 || t - between[k - 1]!.t > 1e-4).map(({ c }) => c)];
    }),
  }));
  return { planes: whole, creases: creasesOf(whole, edges) };
}

/** Drops repeated corners and corners on a straight side. */
function tidy(points: readonly RoofPoint[]): RoofPoint[] {
  const distinct = points.filter((p, i) => !near(p, points.at(i - 1)!));
  return distinct.filter((p, i) => {
    const before = distinct.at(i - 1)!, after = distinct[(i + 1) % distinct.length]!;
    return Math.abs(turn(before, p, after)) > 1e-5 * Math.hypot(after[0] - before[0], after[1] - before[1]);
  });
}

function creasesOf(planes: readonly RoofPlane[], edges: readonly PlanEdge[]): RoofCrease[] {
  const pieces: RoofCrease[] = [];
  const key = (p: RoofPoint): string => `${Math.round(p[0] * 1e3)}/${Math.round(p[1] * 1e3)}`;
  const sides = new Map<string, RoofPlane>();
  for (const plane of planes) plane.points.forEach((p, i) => sides.set(`${key(p)}>${key(plane.points[(i + 1) % plane.points.length]!)}`, plane));
  for (const plane of planes) plane.points.forEach((p, i) => {
    const q = plane.points[(i + 1) % plane.points.length]!, other = sides.get(`${key(q)}>${key(p)}`);
    if (!other || planes.indexOf(other) < planes.indexOf(plane)) return;
    const [one, two] = [edges[plane.edge]!, edges[other.edge]!];
    if (one.name === two.name) return;
    // Convex where this plane, carried on past the crease, passes over the other one.
    const inward = (e: PlanEdge): Pair => (e.name === "front" ? [0, -1] : e.name === "back" ? [0, 1] : e.name === "right" ? [-1, 0] : [1, 0]);
    const [m, n] = [inward(one), inward(two)], out: Pair = [q[1] - p[1], p[0] - q[0]];
    const kind = (m[0] - n[0]) * -out[0] + (m[1] - n[1]) * -out[1] < 0 ? "valley" : Math.abs(p[2] - q[2]) < 1e-5 ? "ridge" : "hip";
    pieces.push({ kind, edges: [plane.edge, other.edge], ...(p[2] <= q[2] ? { a: p, b: q } : { a: q, b: p }) });
  });
  // One crease where pieces of a kind run on.
  for (let i = 0; i < pieces.length; i += 1) for (let j = 0; j < pieces.length; j += 1) {
    const [one, two] = [pieces[i]!, pieces[j]!];
    if (i === j || one.kind !== two.kind) continue;
    for (const [p, q, r, s] of [[one.a, one.b, two.a, two.b], [one.a, one.b, two.b, two.a], [one.b, one.a, two.a, two.b]] as const) {
      if (!near(q, r) || Math.abs(turn(p, q, s)) > 1e-5 || (s[0] - r[0]) * (q[0] - p[0]) + (s[1] - r[1]) * (q[1] - p[1]) < 0) continue;
      pieces[i] = { ...one, ...(p[2] <= s[2] ? { a: p, b: s } : { a: s, b: p }) };
      pieces.splice(j, 1); i = -1; break;
    }
    if (i === -1) break;
  }
  return pieces;
}

/** Corner indices of a plane's triangles, its orientation kept; no triangle is flat, so no corner on a side is lost. */
export function planeTriangles(points: readonly RoofPoint[]): Array<[number, number, number]> {
  const left = points.map((_, i) => i), found: Array<[number, number, number]> = [], sense = Math.sign(points.reduce((sum, p, i) => { const q = points[(i + 1) % points.length]!; return sum + p[0] * q[1] - p[1] * q[0]; }, 0));
  while (left.length > 2) {
    const size = left.length;
    let best = -1, widest = 1e-6;
    for (let i = 0; i < size; i += 1) {
      const [a, b, c] = [left[(i + size - 1) % size]!, left[i]!, left[(i + 1) % size]!], [p, q, r] = [points[a]!, points[b]!, points[c]!];
      const area = turn(p, q, r) * sense, reach = area / Math.max(1e-9, Math.hypot(r[0] - p[0], r[1] - p[1]));
      if (area < 1e-6 || reach <= widest) continue;
      if (left.some((k) => k !== a && k !== b && k !== c && turn(p, q, points[k]!) * sense > -1e-7 && turn(q, r, points[k]!) * sense > -1e-7 && turn(r, p, points[k]!) * sense > -1e-7)) continue;
      best = i; widest = reach;
    }
    if (best < 0) throw new Error("a roof plane could not be split into triangles");
    found.push([left[(best + size - 1) % size]!, left[best]!, left[(best + 1) % size]!]);
    left.splice(best, 1);
  }
  return found;
}
