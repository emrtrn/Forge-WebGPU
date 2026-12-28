// Ported from Forge WebGL engine/worldbuilder/fences.ts @ forge-webgl-final (04b5fb23); docs/PORT_LOG.md §2.
/**
 * Lot boundary fences, L7 (World Builder plan v0.4 §13.5 "L7 Donatı": "uygun
 * rollerde parsel sınırı çiti"; F1 step 13b).
 *
 * A role with a `fence` spec gets one round its lot (the host parcel and the
 * parcels merged into it), centred on the boundary:
 *
 * - the street front too unless `front: false`, open `gap` metres wide where
 *   the building's entrance meets it;
 * - never on a road, a building, street furniture, water or protected
 *   ground: the boundary is sampled every `STEP` and blocked samples stay open;
 * - a boundary an earlier lot already fenced (neighbours share side edges)
 *   is not fenced twice;
 * - what is left is one list of points round the lot (buildings plan PB4,
 *   BK11): a panel, the entrance's gate or an opening between each two. A
 *   point stands at corners and where the ground bends, so a fence is one
 *   actor and its bays are cut when it is drawn (`drawFence`).
 *
 * Fences follow the ground, so they belong after Apply Pads (the pads change
 * the ground at the lot boundary). Pure and deterministic. Dependency-free.
 */
import { insidePolygon, sourceDistance, type DistanceSource } from "./field.ts";
import type { WorldPoint } from "./normalize.ts";
import type { FenceSpan } from "../procgen/structures/fenceLine.ts";
import { DEFAULT_FENCE_GAP, DEFAULT_FENCE_THICKNESS, type FenceSpec } from "./regionProfile.ts";

/** Boundary sample spacing, metres. */
const STEP = 0.25;
/** Post to post without a style, metres. */
const DEFAULT_BAY = 2;
/** A fence may leave the boundary, and the ground between two points, by this much, metres. */
const STRAIGHT = 0.05;
/** A neighbour's fence this close to a corner is run up to, metres. */
const LEAN = 1;
/** Free runs shorter than this stay open, metres. */
const MIN_PIECE = 0.5;
/** Clear ground beside a road's edge, a building or furniture, metres. */
const CLEARANCE = 0.2;

export interface FenceRequest {
  /** The lot outline: street front first, then the back edge in reverse (`mergedPolygon`). */
  outline: readonly WorldPoint[];
  spec: FenceSpec;
  /** Of the fence's style, where it has one: its thickness and its bays, metres. */
  thickness?: number;
  bay?: number;
  /** Where the entrance meets the front; absent puts the gap at the front's middle. */
  entrance?: WorldPoint;
  roads: readonly DistanceSource[];
  /** Footprints of buildings and street furniture. */
  obstacles: ReadonlyArray<readonly WorldPoint[]>;
  /** Pieces laid on earlier lots; this lot's are appended when it is done. */
  laid: FencePiece[];
  blockedAt: (point: WorldPoint) => boolean;
  sampleHeight: (x: number, z: number) => number | null;
}

export interface FencePiece {
  a: WorldPoint;
  b: WorldPoint;
}

/** One point of the fence (`forge.structure` `points`), in the world. */
export interface PlannedFencePoint { at: [number, number, number]; next: FenceSpan; post: boolean }

export interface FenceResult {
  /** Round the lot, the lot on the left; empty when nothing of the boundary is fenced. */
  points: PlannedFencePoint[];
  /** The panels in the ground plan, for the lots after this one. */
  pieces: FencePiece[];
  /** Boundary length fenced, metres. */
  length: number;
  /** Boundary length left open by an obstacle (not the entrance gap or a shared edge), metres. */
  open: number;
}

/** A stretch of the boundary, end to end with the next one. */
interface Run { a: WorldPoint; b: WorldPoint; kind: "panel" | "gate" | "open" | "shared"; /** An end leans on an earlier lot's fence. */ leans: [boolean, boolean] }

export function planFence(request: FenceRequest): FenceResult {
  const { outline, spec } = request;
  const half = outline.length / 2;
  const thickness = request.thickness ?? spec.thickness ?? DEFAULT_FENCE_THICKNESS;
  const gap = spec.gap ?? DEFAULT_FENCE_GAP;
  const front = outline.slice(0, half);
  const frontLength = polylineLength(front);
  const entranceAt = request.entrance ? project(front, request.entrance) : frontLength / 2;
  const earlier = [...request.laid];
  const reach = Math.max(thickness, DEFAULT_FENCE_THICKNESS) + STRAIGHT;
  const shared = (point: WorldPoint) => earlier.some((piece) => segmentDistance(point, piece.a, piece.b) <= reach);
  const blocked = (point: WorldPoint) =>
    request.roads.some((road) => sourceDistance(point, road) < CLEARANCE + thickness / 2) ||
    request.obstacles.some((outlineOf) => insidePolygon(point[0], point[1], outlineOf) || polygonDistance(point, outlineOf) < CLEARANCE + thickness / 2) ||
    request.blockedAt(point) ||
    request.sampleHeight(point[0], point[1]) === null;

  let open = 0;
  const runs: Run[] = [];
  const add = (a: WorldPoint, b: WorldPoint, kind: Run["kind"], leans: Run["leans"] = [false, false]): void => { if (distance(a, b) > 1e-6) runs.push({ a, b, kind, leans }); };
  const sampled = (a: WorldPoint, b: WorldPoint): WorldPoint[] => {
    const count = Math.max(1, Math.round(distance(a, b) / STEP));
    return Array.from({ length: count }, (_, k) => lerp(a, b, (k + 0.5) / count));
  };
  const lay = (a: WorldPoint, b: WorldPoint): void => {
    const span = distance(a, b);
    if (span < 1e-6) return;
    const kinds = sampled(a, b).map((point): Run["kind"] => (shared(point) ? "shared" : blocked(point) ? "open" : "panel")), count = kinds.length;
    open += kinds.filter((kind) => kind === "open").length * span / count;
    const parts: { from: number; to: number; kind: Run["kind"] }[] = [];
    kinds.forEach((kind, k) => { if (parts.at(-1)?.kind === kind) parts.at(-1)!.to = k + 1; else parts.push({ from: k, to: k + 1, kind }); });
    const leans = parts.map((part, i): Run["leans"] => [part.kind === "panel" && parts[i - 1]?.kind === "shared", part.kind === "panel" && parts[i + 1]?.kind === "shared"]);
    // The last steps to a neighbour's fence are fenced too: this one ends in its post.
    parts.forEach((part, i) => {
      if (part.kind !== "shared" || (part.to - part.from) * span / count > LEAN) return;
      if (parts[i + 1]?.kind === "panel") parts[i + 1]!.from = part.from;
      else if (parts[i - 1]?.kind === "panel") parts[i - 1]!.to = part.to;
      else return;
      part.to = part.from;
    });
    parts.forEach(({ from, to, kind }, i) => {
      const [p, q] = [lerp(a, b, from / count), lerp(a, b, to / count)];
      add(p, q, kind === "panel" && distance(p, q) < MIN_PIECE ? "open" : kind, leans[i]);
    });
  };

  let frontS = 0;
  for (let index = 0; index < outline.length; index += 1) {
    const a = outline[index]!;
    const b = outline[(index + 1) % outline.length]!;
    const span = distance(a, b);
    if (index >= half - 1) { lay(a, b); continue; }
    if (spec.front === false) add(a, b, "open");
    else {
      const share = (s: number) => Math.min(1, Math.max(0, (s - frontS) / (span || 1)));
      const [p, q] = [lerp(a, b, share(entranceAt - gap / 2)), lerp(a, b, share(entranceAt + gap / 2))];
      lay(a, p);
      add(p, q, "gate");
      lay(q, b);
    }
    frontS += span;
  }

  // A gate hangs in one straight, free opening of its full width; anything else stays an opening.
  for (let i = 0; i < runs.length; i += 1) {
    const run = runs[i]!;
    if (run.kind !== "gate") continue;
    let last = i;
    while (runs[last + 1]?.kind === "gate") last += 1;
    const whole = runs.slice(i, last + 1), end = whole.at(-1)!.b;
    const straight = whole.every(({ b }) => segmentDistance(b, run.a, end) < STRAIGHT);
    const hangs = straight && distance(run.a, end) > gap * 0.8 && !whole.some(({ a, b }) => sampled(a, b).some((point) => blocked(point) || shared(point)));
    runs.splice(i, whole.length, { a: run.a, b: end, kind: hangs ? "gate" : "open", leans: [false, false] });
  }

  // Panels that run on nearly straight are one.
  const pieces: Run[] = [];
  for (let i = 0; i < runs.length;) {
    if (runs[i]!.kind !== "panel") { pieces.push(runs[i]!); i += 1; continue; }
    let last = i;
    while (runs[last + 1]?.kind === "panel" && !runs[last]!.leans[1] && !runs[last + 1]!.leans[0]) {
      const end = runs[last + 1]!.b;
      if (!runs.slice(i, last + 1).every(({ b }) => segmentDistance(b, runs[i]!.a, end) < STRAIGHT)) break;
      last += 1;
    }
    pieces.push({ a: runs[i]!.a, b: runs[last]!.b, kind: "panel", leans: [runs[i]!.leans[0], runs[last]!.leans[1]] });
    i = last + 1;
  }

  const panels = pieces.filter(({ kind }) => kind === "panel");
  request.laid.push(...panels.map(({ a, b }) => ({ a, b })));
  const points: PlannedFencePoint[] = [];
  const ground = (point: WorldPoint, inward: WorldPoint): number => {
    const t = Math.min(1, STEP / Math.max(STEP, distance(point, inward)));
    return request.sampleHeight(...point) ?? request.sampleHeight(...lerp(point, inward, t)) ?? 0;
  };
  if (panels.length > 0) pieces.forEach((piece, i) => {
    const before = pieces[(i + pieces.length - 1) % pieces.length]!, span = piece.kind === "shared" ? "open" : piece.kind;
    if (span === "open" && points.at(-1)?.next === "open") return;
    const post = !(piece.kind === "panel" && piece.leans[0]) && !(before.kind === "panel" && before.leans[1]);
    const [from, to] = [piece.a, piece.b];
    const start = piece.kind === "panel" ? ground(from, to) : ground(from, before.a);
    points.push({ at: [from[0], start, from[1]], next: span, post });
    if (span !== "panel") return;
    // Between the ends a point stands only where the ground leaves the straight line, and always at a bay's post.
    const bays = Math.max(1, Math.round(distance(from, to) / (request.bay ?? DEFAULT_BAY)));
    const heights = Array.from({ length: bays + 1 }, (_, k) => (k === 0 ? start : k === bays ? ground(to, from) : request.sampleHeight(...lerp(from, to, k / bays)) ?? start));
    const cut = (low: number, high: number): void => {
      let worst = STRAIGHT, at = -1;
      for (let k = low + 1; k < high; k += 1) {
        const off = Math.abs(heights[k]! - heights[low]! - (heights[high]! - heights[low]!) * (k - low) / (high - low));
        if (off > worst) { worst = off; at = k; }
      }
      if (at < 0) return;
      cut(low, at);
      const [x, z] = lerp(from, to, at / bays);
      points.push({ at: [x, heights[at]!, z], next: "panel", post: true });
      cut(at, high);
    };
    cut(0, bays);
  });
  return { points: lotOnTheLeft(points), pieces: panels.map(({ a, b }) => ({ a, b })), length: round(panels.reduce((sum, { a, b }) => sum + distance(a, b), 0), 1), open: round(open, 1) };
}

/** The same fence in the order `drawFence` reads: the lot on the left of each span. */
function lotOnTheLeft(points: PlannedFencePoint[]): PlannedFencePoint[] {
  const area = points.reduce((sum, { at: [x, , z] }, i) => { const [nx, , nz] = points[(i + 1) % points.length]!.at; return sum + x * nz - nx * z; }, 0);
  if (area <= 0) return points;
  const n = points.length;
  return points.map((_, j) => ({ ...points[n - 1 - j]!, next: points[(2 * n - 2 - j) % n]!.next }));
}

/** Arc length of the polyline's point nearest `point`. */
function project(points: readonly WorldPoint[], point: WorldPoint): number {
  let best = { s: 0, gap: Infinity };
  let s = 0;
  for (let index = 1; index < points.length; index += 1) {
    const a = points[index - 1]!;
    const b = points[index]!;
    const span = distance(a, b);
    const t = span === 0 ? 0 : Math.min(1, Math.max(0, ((point[0] - a[0]) * (b[0] - a[0]) + (point[1] - a[1]) * (b[1] - a[1])) / (span * span)));
    const gap = distance(point, lerp(a, b, t));
    if (gap < best.gap) best = { s: s + span * t, gap };
    s += span;
  }
  return best.s;
}

function polygonDistance(point: WorldPoint, polygon: readonly WorldPoint[]): number {
  let best = Infinity;
  for (let index = 0; index < polygon.length; index += 1) {
    best = Math.min(best, segmentDistance(point, polygon[index]!, polygon[(index + 1) % polygon.length]!));
  }
  return best;
}

function segmentDistance(point: WorldPoint, a: WorldPoint, b: WorldPoint): number {
  const dx = b[0] - a[0];
  const dz = b[1] - a[1];
  const lengthSq = dx * dx + dz * dz;
  const t = lengthSq === 0 ? 0 : Math.min(1, Math.max(0, ((point[0] - a[0]) * dx + (point[1] - a[1]) * dz) / lengthSq));
  return Math.hypot(point[0] - (a[0] + dx * t), point[1] - (a[1] + dz * t));
}

function polylineLength(points: readonly WorldPoint[]): number {
  let length = 0;
  for (let index = 1; index < points.length; index += 1) length += distance(points[index - 1]!, points[index]!);
  return length;
}

function lerp(a: WorldPoint, b: WorldPoint, t: number): WorldPoint {
  return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
}

function distance(a: WorldPoint, b: WorldPoint): number {
  return Math.hypot(b[0] - a[0], b[1] - a[1]);
}

function round(value: number, digits: number): number {
  return Number(value.toFixed(digits));
}
