/**
 * The landing of a side road where it meets another road (PSL.13).
 *
 * The road it joins keeps its own levelled ground, and that runs on past the edge the side road ends at
 * (`terrain/roadBake.ts`). A side road that falls away from that edge at once has only the metres after that ground
 * for its first drop, on a slanted junction for one kerb fewer than for the other. So it keeps about the level
 * of the road it leaves until both its kerbs are clear of that ground, and its grade starts there.
 *
 * Pure; dependency-free.
 */
import type { WorldPoint } from "./normalize.ts";

/** A landing's grade may differ this much from that of the ground it leaves. */
const LANDING_GRADE = 0.02;
/** A sharper junction counts as this one: the sine of 30 degrees. */
const LEAST_SINE = 0.5;
/** The grade a road starts with is carried on from this far before its end, metres. */
const LEAD = 10;
/** Shares of a landing tried in turn where the ground leaves no room for all of it. */
export const LANDING_SHARES = [1, 0.75, 0.5, 0.25] as const;

export interface Landing {
  /** From the side road's end, metres. */
  length: number;
  /** Rise of the joined road's own ground per metre along the side road. */
  grade: number;
}

/**
 * `heading` leaves the junction along the side road, `tangent` runs along the joined road and `grade` is its rise that
 * way. `beyond` is how far the joined road's ground runs on past the side road's end, `half` the side road's half width.
 */
export function landingOn(heading: WorldPoint, tangent: WorldPoint, grade: number, beyond: number, half: number): Landing | undefined {
  const cos = heading[0] * tangent[0] + heading[1] * tangent[1];
  const sin = Math.max(LEAST_SINE, Math.sqrt(Math.max(0, 1 - cos * cos)));
  const length = (beyond + half * Math.min(Math.abs(cos), Math.sqrt(1 - LEAST_SINE ** 2))) / sin;
  return length > 0 ? { length, grade: grade * cos } : undefined;
}

export type Landings = readonly [start: Landing | undefined, end: Landing | undefined];

/** Highest rise between neighbouring points at the road's own limit, less over its landings (`share` of their length). */
export function landedSteps(station: readonly number[], limit: number, landings: Landings, share: number): number[] {
  const total = station.at(-1)!;
  const spans = landings.flatMap((landing, end) => {
    if (!landing) return [];
    const length = landing.length * share;
    return [{ from: end ? total - length : 0, to: end ? total : length, limit: Math.min(limit, LANDING_GRADE + Math.abs(landing.grade)) }];
  });
  return station.map((at, i) => {
    if (!i) return 0;
    const from = station[i - 1]!;
    let rise = limit * (at - from);
    for (const span of spans) rise -= (limit - span.limit) * Math.max(0, Math.min(at, span.to) - Math.max(from, span.from));
    return Math.max(0, rise);
  });
}

/** The joined road's ground as a sample before the road's end, for the smoothing to go on from. */
export const leadOf = (landing: Landing | undefined, height: number): { distance: number; height: number } | undefined =>
  landing && { distance: LEAD, height: height - landing.grade * LEAD };

/** Longest leg over a landing and the start of the slope after it, metres. */
const FINE_LEG = 3;
const FINE_REACH = 24;

/**
 * A route with short legs at its start (`end` 0) or end, so its profile can keep a landing there. The points lie on
 * the curve through the route's own, so its bends keep their radius.
 */
export function fineEnd(points: readonly WorldPoint[], end: 0 | 1): WorldPoint[] {
  const line = end ? [...points].reverse() : [...points];
  const out: WorldPoint[] = [line[0]!];
  let walked = 0;
  for (let i = 1; i < line.length; i++) {
    const a = line[i - 1]!, b = line[i]!, span = Math.hypot(b[0] - a[0], b[1] - a[1]);
    const count = walked < FINE_REACH ? Math.ceil(span / FINE_LEG - 1e-6) : 1;
    for (let k = 1; k < count; k++) out.push(onCurve(line[i - 2], a, b, line[i + 1], k / count));
    out.push(b);
    walked += span;
  }
  return end ? out.reverse() : out;
}

/** Between `a` and `b`, on the parabolas through them and the points on either side, one passing into the other. */
function onCurve(before: WorldPoint | undefined, a: WorldPoint, b: WorldPoint, after: WorldPoint | undefined, t: number): WorldPoint {
  const span = Math.hypot(b[0] - a[0], b[1] - a[1]), at = span * t;
  /** Off the straight leg, as far as a parabola through a third point `s` along the line lies there. */
  const bow = (other: WorldPoint | undefined, s: number): WorldPoint => {
    if (!other) return [0, 0];
    const share = at * (at - span) / (s * (s - span));
    return [0, 1].map((k) => (other[k]! - a[k]! - (b[k]! - a[k]!) * s / span) * share) as unknown as WorldPoint;
  };
  const back = bow(before, before ? -Math.hypot(a[0] - before[0], a[1] - before[1]) : 0);
  const on = bow(after, after ? span + Math.hypot(after[0] - b[0], after[1] - b[1]) : 0);
  const weight = !before ? 1 : !after ? 0 : t;
  return [0, 1].map((k) => a[k]! + (b[k]! - a[k]!) * t + back[k]! * (1 - weight) + on[k]! * weight) as unknown as WorldPoint;
}
