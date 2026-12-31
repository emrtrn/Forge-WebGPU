// Where a road's painted lines run (roads plan PRI.9): dashed or solid along the centre, and each edge line. Pure; the
// mesh carries the result to the shader that draws them (render/materials/roadPaint.ts).
import type { Vec3 } from "../../core/index.ts";
import { samplePathAtDistance, type SampledPath } from "./roadPath.ts";
import type { RoadOpening } from "./roadJunctions.ts";
import type { RoadSide } from "./roadPatches.ts";

/**
 * Vertex attribute of a carriageway: centre line (0 none, 1 dashed, 2 solid), left and right edge line, and its
 * frame: 1 where its UV is across and along the road, 1 more where a side road opens its left edge and 2 more its right.
 * Within a crossing and its setbacks the first three values are -1, start and end in metres.
 * A junction's surface has frame 0: no edge to break away, no slab joints.
 */
export const ROAD_MARK_ATTRIBUTE = "roadmark";

const BEND_RADIUS = 90; // Tighter bends cut sight distance for passing.
const BEND_WINDOW = 10; // Each half of the window spans several road samples.
const WINDOW_STEPS = 4; // Compare a full window and its two halves on one grid.
const BEND_SUPPORT_RADIUS = 180; // Allow curvature to ease on either half while rejecting a lone kink.
const BEND_REACH = 15; // Keep the centre solid on the approach and exit.
const JOIN_APPROACH = 30; // Keep passing away from the junction at a joined end.
const MOUTH_APPROACH = 20; // Keep passing away from both approaches to a side-road mouth.
const MIN_DASHED_GAP = 24; // Avoid a brief return to dashes between solid lines.
const MIN_BEND_SOLID = 12; // Avoid an isolated sliver of bend paint.
const JOIN_SETBACK = 1; // Leave the end of a joined road clear of paint.
const MOUTH_SETBACK = 0.3; // Leave a margin beside the missing edge strip.
const MIN_EDGE = 3; // Drop small edge fragments around mouths.

export interface RoadMarkingRules {
  readonly centre: "none" | "dashed" | "solid";
  readonly edges: boolean;
}

export interface RoadMarkingRoad {
  /** Centreline distances use 3D length. A closed path repeats its first point at the end. */
  readonly path: SampledPath;
  /** The drawn road, as distances on the path. */
  readonly from: number;
  readonly to: number;
  readonly closed: boolean;
  /** Whether the road meets another road at its start and end. */
  readonly joined: readonly [boolean, boolean];
  /** Missing side strips, in any order. They may overlap or extend beyond the drawn road. */
  readonly openings: readonly RoadOpening[];
  /** Distances along the centreline before adding the line setbacks. */
  readonly crossings?: readonly RoadMarkingSpan[];
}

export interface RoadMarkingSpan { readonly from: number; readonly to: number }
type CentreSpan = RoadMarkingSpan & { readonly kind: "dashed" | "solid" };

export interface RoadMarkings {
  readonly crossings?: readonly RoadMarkingSpan[];
  /** Sorted, disjoint spans. Different kinds can share an endpoint. */
  readonly centre: readonly CentreSpan[];
  /** Sorted, disjoint spans. The left side is the mesh's -X. */
  readonly left: readonly RoadMarkingSpan[];
  readonly right: readonly RoadMarkingSpan[];
}

// The reciprocal circumradius of three points in the ground plane, signed by the turn.
function curvature(a: Vec3, b: Vec3, c: Vec3): number {
  const ax = b[0] - a[0], az = b[2] - a[2];
  const bx = c[0] - b[0], bz = c[2] - b[2];
  const cx = ax + bx, cz = az + bz;
  const scale = Math.sqrt((ax * ax + az * az) * (bx * bx + bz * bz) * (cx * cx + cz * cz));
  return scale > 0 ? 2 * (ax * bz - az * bx) / scale : 0;
}

function tightBends(path: SampledPath, closed: boolean): RoadMarkingSpan[] {
  // Short paths use a smaller window. A ring's window covers at most half its circumference.
  const steps = Math.max((closed ? 4 : 2) * WINDOW_STEPS, Math.ceil(path.total * WINDOW_STEPS / BEND_WINDOW));
  const step = path.total / steps;
  const samples = Array.from({ length: closed ? steps : steps + 1 }, (_, i) => samplePathAtDistance(path, i * step)?.position);
  const bends: RoadMarkingSpan[] = [];
  const first = closed ? 0 : WINDOW_STEPS;
  const last = closed ? steps - 1 : steps - WINDOW_STEPS;
  const sample = (i: number) => samples[closed ? (i + steps) % steps : i];
  let start: number | undefined;
  for (let i = first; i <= last; i++) {
    const a = sample(i - WINDOW_STEPS);
    const b = sample(i - WINDOW_STEPS / 2);
    const c = samples[i];
    const d = sample(i + WINDOW_STEPS / 2);
    const e = sample(i + WINDOW_STEPS);
    let tight = false;
    if (a && b && c && d && e) {
      const turn = curvature(a, c, e);
      const direction = Math.sign(turn);
      tight = Math.abs(turn) > 1 / BEND_RADIUS
        && direction * curvature(a, b, c) > 1 / BEND_SUPPORT_RADIUS
        && direction * curvature(c, d, e) > 1 / BEND_SUPPORT_RADIUS;
    }
    if (tight) start ??= (i - 0.5) * step;
    else if (start !== undefined) {
      bends.push({ from: start, to: (i - 0.5) * step });
      start = undefined;
    }
  }
  if (start !== undefined) bends.push({ from: start, to: (last + 0.5) * step });
  return bends;
}

function addSpan(spans: RoadMarkingSpan[], from: number, to: number, bounds: RoadMarkingSpan, period: number): void {
  if (period > 0) {
    const length = to - from;
    if (length >= period) {
      spans.push(bounds);
      return;
    }
    if (from < 0 || from >= period) from = ((from % period) + period) % period;
    to = from + length;
    if (to > period) {
      addSpan(spans, 0, to - period, bounds, 0);
      to = period;
    }
  }
  from = Math.max(bounds.from, from);
  to = Math.min(bounds.to, to);
  if (from < to) spans.push({ from, to });
}

function mergeSpans(spans: RoadMarkingSpan[], bridge = 0): RoadMarkingSpan[] {
  spans.sort((a, b) => a.from - b.from);
  const merged: RoadMarkingSpan[] = [];
  for (const span of spans) {
    const last = merged.at(-1);
    if (last && (span.from <= last.to || span.from - last.to < bridge)) {
      merged[merged.length - 1] = { from: last.from, to: Math.max(last.to, span.to) };
    } else merged.push(span);
  }
  return merged;
}

function gaps(spans: readonly RoadMarkingSpan[], { from, to }: RoadMarkingSpan): RoadMarkingSpan[] {
  const result: RoadMarkingSpan[] = [];
  for (const span of spans) {
    if (from < span.from) result.push({ from, to: span.from });
    from = span.to;
  }
  if (from < to) result.push({ from, to });
  return result;
}

function longSpans(
  spans: readonly RoadMarkingSpan[], bounds: RoadMarkingSpan, ring: boolean, minimum: number,
  junctions: readonly RoadMarkingSpan[] = [],
): RoadMarkingSpan[] {
  const keep = (span: RoadMarkingSpan) => span.to - span.from >= minimum
    || junctions.some((join) => join.from < span.to && join.to > span.from);
  const first = spans[0], last = spans.at(-1);
  const wraps = ring && first !== last && first?.from === bounds.from && last?.to === bounds.to;
  const keepWrap = wraps && (first.to - first.from + last.to - last.from >= minimum || keep(first) || keep(last));
  return spans.filter((span) => wraps && (span === first || span === last) ? keepWrap : keep(span));
}

function dashedCentre(
  road: RoadMarkingRoad, bounds: RoadMarkingSpan, period: number, ring: boolean,
  startsJoined: boolean, endsJoined: boolean,
): CentreSpan[] {
  const junctions: RoadMarkingSpan[] = [];
  if (startsJoined) addSpan(junctions, bounds.from, road.from + JOIN_APPROACH, bounds, 0);
  if (endsJoined) addSpan(junctions, road.to - JOIN_APPROACH, bounds.to, bounds, 0);
  for (const { from, to } of road.openings) {
    if (to > from) addSpan(junctions, from - MOUTH_APPROACH, to + MOUTH_APPROACH, bounds, period);
  }
  const spans = [...junctions];
  for (const { from, to } of tightBends(road.path, road.closed)) {
    addSpan(spans, from - BEND_REACH, to + BEND_REACH, bounds, period);
  }

  // Bridge short dashed gaps first so two nearby patches can hold one steady solid line.
  const merged = mergeSpans(spans, MIN_DASHED_GAP);
  const first = merged[0], last = merged.at(-1);
  if (ring && first && last && (first.from - bounds.from) + (bounds.to - last.to) < MIN_DASHED_GAP) {
    if (first === last) merged[0] = bounds;
    else {
      merged[0] = { from: bounds.from, to: first.to };
      merged[merged.length - 1] = { from: last.from, to: bounds.to };
    }
  }
  const solid = longSpans(merged, bounds, ring, MIN_BEND_SOLID, junctions);
  return [
    ...solid.map((span): CentreSpan => ({ ...span, kind: "solid" })),
    ...gaps(solid, bounds).map((span): CentreSpan => ({ ...span, kind: "dashed" })),
  ].sort((a, b) => a.from - b.from);
}

/** Leave room for the ramps on both sides. Test before kerb openings are added. */
export function crossingSpans(
  road: Pick<RoadMarkingRoad, "from" | "to" | "openings" | "crossings">,
  blocked: readonly RoadMarkingSpan[] = [],
  meetsDeck: (start: number, end: number) => boolean = () => false,
): RoadMarkingSpan[] {
  const obstacles = [...road.openings, ...blocked];
  const clear = (span: RoadMarkingSpan) => span.from >= road.from + 1 && span.to <= road.to - 1
    && !meetsDeck(span.from - 1, span.to + 1)
    && !obstacles.some(({ from, to }) => from < span.to + 1 && to > span.from - 1);
  return mergeSpans((road.crossings ?? []).filter(clear));
}

export const CROSSING_SETBACK = 0.5;

export function roadMarkings(road: RoadMarkingRoad, rules: RoadMarkingRules): RoadMarkings {
  const startsJoined = !road.closed && road.joined[0];
  const endsJoined = !road.closed && road.joined[1];
  const from = Math.max(0, road.from + (startsJoined ? JOIN_SETBACK : 0));
  const to = Math.min(road.path.total, road.to - (endsJoined ? JOIN_SETBACK : 0));
  if (!(to > from)) return { centre: [], left: [], right: [] };

  const bounds = { from, to };
  const period = road.closed ? road.path.total : 0;
  const ring = from === 0 && to === period;
  const edge = (side: RoadSide) => {
    const mouths: RoadMarkingSpan[] = [];
    for (const opening of road.openings) {
      if (opening.side !== side || opening.to <= opening.from) continue;
      addSpan(mouths, opening.from - MOUTH_SETBACK, opening.to + MOUTH_SETBACK, bounds, period);
    }
    return longSpans(gaps(mergeSpans(mouths), bounds), bounds, ring, MIN_EDGE);
  };
  let centre: readonly CentreSpan[] = [];
  if (rules.centre === "solid") centre = [{ ...bounds, kind: "solid" }];
  else if (rules.centre === "dashed") centre = dashedCentre(road, bounds, period, ring, startsJoined, endsJoined);
  const left = rules.edges ? edge(-1) : [], right = rules.edges ? edge(1) : [];
  if (!road.crossings?.length) return { centre, left, right };
  const crossings = crossingSpans(road);

  // Cut the finished lines so the dash phase and the rules for short fragments stay the same.
  const clear = gaps(mergeSpans(crossings.map(({ from, to }) => ({
    from: from - CROSSING_SETBACK, to: to + CROSSING_SETBACK,
  }))), bounds);
  const trim = <T extends RoadMarkingSpan>(spans: readonly T[]) => spans.flatMap((span) => clear.flatMap((gap) => {
    const from = Math.max(span.from, gap.from), to = Math.min(span.to, gap.to);
    return from < to ? [{ ...span, from, to }] : [];
  }));
  return { crossings, centre: trim(centre), left: trim(left), right: trim(right) };
}

function spanAt<T extends RoadMarkingSpan>(spans: readonly T[], distance: number): T | undefined {
  let low = 0, high = spans.length;
  while (low < high) {
    const mid = (low + high) >>> 1;
    if (spans[mid]!.from <= distance) low = mid + 1;
    else high = mid;
  }
  // The following span wins at a change of kind. An exposed endpoint is included.
  const span = spans[low - 1];
  return span && distance <= span.to ? span : undefined;
}

/** What the lines are at one distance: centre 0 none, 1 dashed, 2 solid; edges 0 or 1. */
export function roadMarkingAt(markings: RoadMarkings, distance: number): { centre: 0 | 1 | 2; left: 0 | 1; right: 0 | 1 } {
  const centre = spanAt(markings.centre, distance);
  return {
    centre: centre ? (centre.kind === "solid" ? 2 : 1) : 0,
    left: spanAt(markings.left, distance) ? 1 : 0,
    right: spanAt(markings.right, distance) ? 1 : 0,
  };
}
