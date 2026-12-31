/**
 * What a settlement's street network must keep (PSL.8), in one place: the
 * generators ask before they build a street, the tests ask the finished world.
 *
 * - `overlap`: two streets meet only at a junction, never on top of each other.
 * - `parallel`: two streets side by side leave room for a block between them.
 * - `sharp`: a street meets another at `MIN_JUNCTION_DEG` or more.
 * - `nearMiss`: an end that stops just short of another street joins it or stays away.
 *
 * Whether an open end serves a building is for `streetGraph.ts`, which knows the
 * lots. Roads of the plan are only met, not judged. Pure; dependency-free.
 */
import type { StreetLine } from "./masks.ts";
import type { WorldPoint } from "./normalize.ts";

export type RuleLine = Pick<StreetLine, "points" | "halfWidths" | "heights"> & { id?: string };
export type StreetRule = "overlap" | "parallel" | "sharp" | "nearMiss";
export interface StreetProblem {
  rule: StreetRule;
  /** Index of the other line in the list it was tested against. */
  other: number;
  at: WorldPoint;
}

/** Narrowest angle between a street and the one it meets, degrees. */
export const MIN_JUNCTION_DEG = 45;
/** Streets closer to each other's direction than this run side by side, degrees. */
export const PARALLEL_DEG = 35;
/** Side by side for less than this is two streets passing, metres. */
const PARALLEL_RUN = 16;
/** An end this close to another street's edge is joined to it, metres. */
export const JOINT_GAP = 0.6;
/** An open end keeps this share of a block from the next street: one row of lots. */
export const NEAR_MISS_SHARE = 0.5;
/** Length over which a street's direction at its end is read, metres. */
const HEADING_REACH = 10;
const SAMPLE = 2;

const COS_PARALLEL = Math.cos(PARALLEL_DEG * Math.PI / 180);
const COS_JUNCTION = Math.cos((MIN_JUNCTION_DEG - 0.5) * Math.PI / 180);
const SIN_JUNCTION = Math.sin(MIN_JUNCTION_DEG * Math.PI / 180);

export const distance = (a: WorldPoint, b: WorldPoint): number => Math.hypot(b[0] - a[0], b[1] - a[1]);
export const mix = (a: WorldPoint, b: WorldPoint, t: number): WorldPoint => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
export const unit = ([x, z]: WorldPoint): WorldPoint => {
  const length = Math.hypot(x, z) || 1;
  return [x / length, z / length];
};
export const dot = (a: WorldPoint, b: WorldPoint): number => a[0] * b[0] + a[1] * b[1];
export const lineLength = (points: readonly WorldPoint[]): number =>
  points.reduce((sum, point, i) => i ? sum + distance(points[i - 1]!, point) : 0, 0);

/** The part of a line between two arc lengths, with its ends interpolated. */
export function linePart(points: readonly WorldPoint[], from: number, to: number): WorldPoint[] {
  const part: WorldPoint[] = [];
  const add = (point: WorldPoint) => {
    if (!part.length || distance(part.at(-1)!, point) > 1e-6) part.push(point);
  };
  let s = 0;
  for (let i = 1; i < points.length; i++) {
    const a = points[i - 1]!, b = points[i]!, span = distance(a, b);
    if (span > 0 && s + span >= from && s <= to) {
      add(mix(a, b, Math.max(0, (from - s) / span)));
      add(mix(a, b, Math.min(1, (to - s) / span)));
    }
    s += span;
  }
  // Rounding can put the asked part just past the end.
  if (!part.length && points.length) part.push(from > 0 ? points.at(-1)! : points[0]!);
  return part;
}

export interface LineHit {
  point: WorldPoint;
  tangent: WorldPoint;
  /** Centre line to centre line, and from the point to the line's edge, metres. */
  distance: number;
  gap: number;
  /** Arc length of `point` on the line. */
  s: number;
  height?: number;
  /** Beside the line, not beyond one of its ends. */
  beside: boolean;
}

/** Length of every leg of a line, kept while the line lives: the same streets are asked about at each sample. */
const legLengths = new WeakMap<readonly WorldPoint[], Float64Array>();
function legsOf(points: readonly WorldPoint[]): Float64Array {
  const known = legLengths.get(points);
  if (known?.length === points.length) return known;
  const legs = new Float64Array(points.length);
  for (let i = 1; i < points.length; i++) legs[i] = Math.hypot(points[i]![0] - points[i - 1]![0], points[i]![1] - points[i - 1]![1]);
  legLengths.set(points, legs);
  return legs;
}

/** The nearest point of a line; undefined when all of it is farther than `reach`. */
export function nearestOn(line: RuleLine, point: WorldPoint, reach = Infinity): LineHit | undefined {
  const legs = legsOf(line.points);
  let best: LineHit | undefined, s = 0;
  for (let i = 1; i < line.points.length; i++) {
    const a = line.points[i - 1]!, b = line.points[i]!;
    const dx = b[0] - a[0], dz = b[1] - a[1], span = legs[i]!;
    const start = s;
    s += span;
    const limit = best?.distance ?? reach;
    if (point[0] < Math.min(a[0], b[0]) - limit || point[0] > Math.max(a[0], b[0]) + limit
      || point[1] < Math.min(a[1], b[1]) - limit || point[1] > Math.max(a[1], b[1]) + limit || span === 0) continue;
    const raw = ((point[0] - a[0]) * dx + (point[1] - a[1]) * dz) / (span * span);
    const t = Math.max(0, Math.min(1, raw));
    const at = mix(a, b, t), offset = distance(at, point);
    if (offset >= limit) continue;
    const half = line.halfWidths[i - 1]! * (1 - t) + line.halfWidths[i]! * t;
    const outer = (i === 1 && raw < 0) || (i === line.points.length - 1 && raw > 1);
    best = {
      point: at, tangent: [dx / span, dz / span], distance: offset, gap: offset - half, s: start + t * span,
      ...(line.heights ? { height: line.heights[i - 1]! * (1 - t) + line.heights[i]! * t } : {}),
      beside: !outer || Math.abs(raw - t) * span < 0.01,
    };
  }
  return best;
}

/** Direction a street leaves one of its ends in, read over its first metres. */
export function headingFrom(points: readonly WorldPoint[], end: 0 | 1): WorldPoint {
  const total = lineLength(points), reach = Math.min(HEADING_REACH, total);
  const part = end ? linePart(points, total - reach, total).reverse() : linePart(points, 0, reach);
  return unit([part.at(-1)![0] - part[0]![0], part.at(-1)![1] - part[0]![1]]);
}

/** Whether a direction meets a tangent at an angle a junction can take. */
export const meetsSquarely = (heading: WorldPoint, tangent: WorldPoint): boolean => Math.abs(dot(heading, tangent)) <= COS_JUNCTION;

/** Length of a street that belongs to its junction with another: from the edge to clear ground at the narrowest angle. */
const junctionReach = (half: number, otherHalf: number): number => (half + otherHalf) / SIN_JUNCTION + 4;

/**
 * Every rule `line` breaks against `others`, the first place for each of them.
 * `block` is the ground a block needs between two streets, edge to edge, metres.
 */
export function streetProblems(line: RuleLine, others: readonly RuleLine[], block: number): StreetProblem[] {
  const problems: StreetProblem[] = [];
  const { points } = line, half = Math.max(...line.halfWidths), total = lineLength(points);
  const nearMiss = block * NEAR_MISS_SHARE;
  const closed = distance(points[0]!, points.at(-1)!) < JOINT_GAP;
  const samples: { point: WorldPoint; tangent: WorldPoint; s: number }[] = [];
  let walked = 0;
  for (let i = 1; i < points.length; i++) {
    const a = points[i - 1]!, b = points[i]!, span = distance(a, b), steps = Math.max(1, Math.ceil(span / SAMPLE));
    const tangent = unit([b[0] - a[0], b[1] - a[1]]);
    for (let k = i === 1 ? 0 : 1; k <= steps; k++) samples.push({ point: mix(a, b, k / steps), tangent, s: walked + span * k / steps });
    walked += span;
  }
  const ends = [points[0]!, points.at(-1)!] as const;
  /** What each end stands on: its nearest line, when it touches one. */
  const joints = ends.map(end => {
    let best: { hit: LineHit; other: number } | undefined;
    others.forEach((other, index) => {
      const hit = nearestOn(other, end, nearMiss + 40);
      if (hit && (!best || hit.gap < best.hit.gap)) best = { hit, other: index };
    });
    return best;
  });
  joints.forEach((joint, end) => {
    if (!joint || closed) return;
    const { hit, other } = joint, at = ends[end]!;
    if (hit.gap > JOINT_GAP) {
      if (hit.gap < nearMiss) problems.push({ rule: "nearMiss", other, at });
    } else if (hit.beside && !meetsSquarely(headingFrom(points, end as 0 | 1), hit.tangent)) {
      problems.push({ rule: "sharp", other, at });
    }
  });
  const box = [Infinity, Infinity, -Infinity, -Infinity] as [number, number, number, number];
  for (const [x, z] of points) {
    box[0] = Math.min(box[0], x); box[1] = Math.min(box[1], z);
    box[2] = Math.max(box[2], x); box[3] = Math.max(box[3], z);
  }
  others.forEach((other, index) => {
    const otherHalf = Math.max(...other.halfWidths), reach = block + half + otherHalf;
    if (!other.points.some((b, i) => {
      const a = other.points[Math.max(0, i - 1)]!;
      return Math.max(a[0], b[0]) >= box[0] - reach && Math.min(a[0], b[0]) <= box[2] + reach
        && Math.max(a[1], b[1]) >= box[1] - reach && Math.min(a[1], b[1]) <= box[3] + reach;
    })) return;
    const junction = junctionReach(half, otherHalf);
    // Where the other's own ends stand on this street.
    const landings = [other.points[0]!, other.points.at(-1)!].flatMap(end => {
      const hit = nearestOn(line, end, half + JOINT_GAP);
      return hit ? [hit.s] : [];
    });
    const own = joints.map((joint, end) => joint?.other === index && joint.hit.gap <= JOINT_GAP ? (end ? total : 0) : undefined);
    let run = 0, overlap = false, parallel = false;
    for (let i = 0; i < samples.length && !(overlap && parallel); i++) {
      const { point, tangent, s } = samples[i]!;
      const hit = nearestOn(other, point, reach);
      const gap = hit ? hit.distance - half - otherHalf : Infinity;
      if (gap < -0.05 && !overlap && ![...own, ...landings].some(at => at !== undefined && Math.abs(s - at) <= junction)) {
        overlap = true;
        problems.push({ rule: "overlap", other: index, at: point });
      }
      const alongside = hit && hit.beside && gap < block - 0.5 && Math.abs(dot(tangent, hit.tangent)) > COS_PARALLEL;
      run = alongside ? run + (i ? s - samples[i - 1]!.s : 0) : 0;
      if (run >= PARALLEL_RUN && !parallel) {
        parallel = true;
        problems.push({ rule: "parallel", other: index, at: point });
      }
    }
  });
  return problems;
}

/** Two streets this close along the one they meet cross it as one junction, metres. */
const SAME_CROSSING = 4;

/**
 * Whether an end of `line` meets a street too near another junction: less than
 * `spacing` metres along it, no lot fits between.
 * For streets that choose where they go; a lattice meets a road where it must.
 * With `rooted` the met street's own ends count too: its mouth on a road is a junction.
 */
export function crowdsJunction(line: RuleLine, others: readonly RuleLine[], spacing: number, rooted = false): boolean {
  return [line.points[0]!, line.points.at(-1)!].some(end => others.some(met => {
    const hit = nearestOn(met, end, Math.max(...met.halfWidths) + JOINT_GAP);
    if (!hit || hit.gap > JOINT_GAP) return false;
    const crowded = (point: WorldPoint) => {
      const joint = nearestOn(met, point, Math.max(...met.halfWidths) + JOINT_GAP);
      const apart = joint ? Math.abs(joint.s - hit.s) : Infinity;
      return apart > SAME_CROSSING && apart < spacing;
    };
    return others.some(other => (rooted || other !== met) && (crowded(other.points[0]!) || crowded(other.points.at(-1)!)));
  }));
}
