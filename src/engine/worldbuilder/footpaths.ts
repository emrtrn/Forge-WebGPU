/** Plan pedestrian shortcuts between street levels after roads and pads are baked. */
import { CellHeap } from "./cellHeap.ts";
import { inCore, type CoreShape } from "./core.ts";
import type { StreetLine } from "./masks.ts";
import type { WorldPoint } from "./normalize.ts";
import { polygonsOverlap } from "./parcels.ts";
import { polygonHitsCorridor, type CorridorLine } from "./streetCorridor.ts";
import { STAIR_ANGLE_DEG, type PadStair } from "./terraces.ts";

/** Spacing between candidate street nodes, metres. */
export const FOOTPATH_STREET_STEP = 6;
/** Extra reach beyond the receiving road's half width at a junction, metres. */
export const FOOTPATH_JUNCTION_MARGIN = 1.5;
/** Shortest road-edge-to-road-edge path, metres. */
export const FOOTPATH_MIN_LENGTH = 8;
/** Longest road-edge-to-road-edge path, metres. */
export const FOOTPATH_MAX_LENGTH = 80;
/** Smallest difference between the road levels at the path ends, metres. */
export const FOOTPATH_MIN_RISE = 2;
/** Required ratio of street walk to shortcut length. */
export const FOOTPATH_DETOUR_FACTOR = 2.5;
/** A path saves at least this much walking, metres: the ratio alone lets short ones crowd together. */
export const FOOTPATH_MIN_SAVING = 60;
/** Clearance reserved on each side of the path, metres. */
export const FOOTPATH_CLEARANCE = 0.5;
/** Maximum spacing of ground and obstruction probes, metres. */
export const FOOTPATH_PROBE_STEP = 1;
/** Ground slope is measured over this run, metres. */
export const FOOTPATH_SLOPE_RUN = 2;
/** Spacing of profile vertices before simplification, metres. */
export const FOOTPATH_PROFILE_STEP = 2;
/** Maximum vertical error of a simplified leg, metres. */
export const FOOTPATH_PROFILE_ERROR = 0.15;
/** A leg above this rise/run needs steps. */
export const FOOTPATH_STAIR_GRADE = 0.12;
/** Saving assigned to a previously disconnected street pair, metres. */
export const FOOTPATH_DISCONNECTED_SAVING = 1e9;
/** Coordinate precision of a stair flight, decimal places. */
export const FOOTPATH_COORD_DECIMALS = 3;
/** Height precision of a stair flight, decimal places. */
export const FOOTPATH_LEVEL_DECIMALS = 2;

export interface FootpathRequest {
  idPrefix: string;
  core: CoreShape;
  streets: readonly StreetLine[];
  obstacles: ReadonlyArray<readonly WorldPoint[]>;
  blockedAt: (point: WorldPoint) => boolean;
  ground: (x: number, z: number) => number | null;
  width: number;
  maxPaths: number;
}

export interface Footpath {
  id: string;
  from: string;
  to: string;
  points: WorldPoint[];
  heights: number[];
  stairs: PadStair[];
  streetLengthM: number | null;
}

type Edge = { to: number; length: number };
type Sample = ReturnType<typeof sampleLeg> & { road: Road; node: number };
type Road = { id: string; legs: Leg[]; nodes: { at: number; node: number }[] };
type Bounds = { minX: number; minZ: number; maxX: number; maxZ: number };
type Leg = { points: [WorldPoint, WorldPoint]; halfWidths: [number, number]; levels: [number, number]; along: WorldPoint; at: number; length: number; bounds: Bounds };
type Obstacle = { line: CorridorLine; bounds: Bounds };
type Landing = { trim: number; skew: number; level: number };
type Candidate = { a: Sample; b: Sample; i: number; j: number; start: Landing; end: Landing; along: WorldPoint; length: number; run: number; rejected?: true };
type Ranked = { candidate: Candidate; walk: number; saving: number };

const EPSILON = 1e-8;
const MAX_GRADE = Math.tan(STAIR_ANGLE_DEG * Math.PI / 180);
const dot = (a: WorldPoint, b: WorldPoint): number => a[0] * b[0] + a[1] * b[1];
const delta = (a: WorldPoint, b: WorldPoint): WorldPoint => [b[0] - a[0], b[1] - a[1]];
const move = (a: WorldPoint, along: WorldPoint, d: number): WorldPoint => [a[0] + along[0] * d, a[1] + along[1] * d];
const mix = (a: number, b: number, t: number): number => a + (b - a) * t;
const clamp = (t: number): number => Math.min(1, Math.max(0, t));
const round = (value: number, digits: number): number => Number(value.toFixed(digits));
const roundPoint = (p: WorldPoint): WorldPoint => [round(p[0], FOOTPATH_COORD_DECIMALS), round(p[1], FOOTPATH_COORD_DECIMALS)];

function bounds(points: readonly WorldPoint[], margin = 0): Bounds {
  let minX = Infinity, minZ = Infinity, maxX = -Infinity, maxZ = -Infinity;
  for (const [x, z] of points) {
    minX = Math.min(minX, x);
    minZ = Math.min(minZ, z);
    maxX = Math.max(maxX, x);
    maxZ = Math.max(maxZ, z);
  }
  return { minX: minX - margin, minZ: minZ - margin, maxX: maxX + margin, maxZ: maxZ + margin };
}

function boundsOverlap(a: Bounds, b: Bounds): boolean {
  return a.minX <= b.maxX && a.maxX >= b.minX && a.minZ <= b.maxZ && a.maxZ >= b.minZ;
}

function sampleLeg(leg: Leg, t: number) {
  return { leg, t, point: move(leg.points[0], leg.along, t * leg.length), half: mix(...leg.halfWidths, t) };
}

function walkingGraph(streets: readonly StreetLine[], core: CoreShape) {
  const roads: Road[] = [], samples: Sample[] = [], graph: Edge[][] = [];
  const addNode = (road: Road, leg: Leg, t: number, sample: boolean): Sample => {
    const node = graph.push([]) - 1;
    road.nodes.push({ at: leg.at + t * leg.length, node });
    const entry = { ...sampleLeg(leg, t), road, node };
    if (sample && inCore(core, entry.point)) samples.push(entry);
    return entry;
  };

  const ends: Sample[] = [];
  for (const { id, points, halfWidths, heights } of streets) {
    if (!heights) continue;
    const road: Road = { id, legs: [], nodes: [] };
    let at = 0;
    for (let i = 1; i < points.length; i += 1) {
      const a = points[i - 1]!, b = points[i]!, offset = delta(a, b);
      const length = Math.hypot(...offset);
      if (length === 0) continue;
      const widths: [number, number] = [halfWidths[i - 1]!, halfWidths[i]!];
      road.legs.push({ points: [a, b], along: [offset[0] / length, offset[1] / length], at, length,
        halfWidths: widths, levels: [heights[i - 1]!, heights[i]!], bounds: bounds([a, b], Math.max(...widths) + EPSILON) });
      at += length;
    }
    const first = road.legs[0], last = road.legs.at(-1);
    if (!first || !last) continue;
    roads.push(road);
    ends.push(addNode(road, first, 0, true));
    let i = 0;
    for (let s = FOOTPATH_STREET_STEP; s < at - EPSILON; s += FOOTPATH_STREET_STEP) {
      while (s > road.legs[i]!.at + road.legs[i]!.length) i += 1;
      const leg = road.legs[i]!;
      const t = (s - leg.at) / leg.length;
      if (inCore(core, sampleLeg(leg, t).point)) addNode(road, leg, t, true);
    }
    ends.push(addNode(road, last, 1, true));
  }

  for (const end of ends) for (const road of roads) {
    if (road === end.road) continue;
    let nearest: ReturnType<typeof sampleLeg> | undefined, distanceSq = Infinity;
    for (const leg of road.legs) {
      const t = clamp(dot(delta(leg.points[0], end.point), leg.along) / leg.length);
      const hit = sampleLeg(leg, t);
      const offset = delta(hit.point, end.point), sq = dot(offset, offset);
      if (sq < distanceSq) {
        nearest = hit;
        distanceSq = sq;
      }
    }
    if (nearest && distanceSq <= (nearest.half + FOOTPATH_JUNCTION_MARGIN) ** 2) {
      const junction = addNode(road, nearest.leg, nearest.t, false);
      join(graph, end.node, junction.node, Math.sqrt(distanceSq));
    }
  }
  for (const { nodes } of roads) {
    nodes.sort((a, b) => a.at - b.at);
    for (let i = 1; i < nodes.length; i += 1) join(graph, nodes[i - 1]!.node, nodes[i]!.node, nodes[i]!.at - nodes[i - 1]!.at);
  }
  return { roads, samples, graph };
}

function join(graph: Edge[][], a: number, b: number, length: number): void {
  graph[a]!.push({ to: b, length });
  graph[b]!.push({ to: a, length });
}

/** A landing cap follows the local road edge, even for an oblique approach. */
function landing(sample: Sample, dir: WorldPoint, side: WorldPoint): Landing | null {
  const { leg, t, half } = sample;
  const cross = dot(dir, [-leg.along[1], leg.along[0]]);
  const sign = Math.sign(cross);
  const taper = (leg.halfWidths[1] - leg.halfWidths[0]) / leg.length;
  const normal: WorldPoint = [-sign * leg.along[1] - taper * leg.along[0], sign * leg.along[0] - taper * leg.along[1]];
  const exit = dot(dir, normal);
  if (Math.abs(cross) < EPSILON || exit <= EPSILON) return null;
  const trim = half / exit;
  const at = leg.at + t * leg.length + trim * dot(dir, leg.along);
  const levelLeg = at >= leg.at && at <= leg.at + leg.length ? leg
    : sample.road.legs.find((leg) => at <= leg.at + leg.length) ?? sample.road.legs.at(-1)!;
  return { trim, skew: -dot(side, normal) / exit, level: mix(...levelLeg.levels, clamp((at - levelLeg.at) / levelLeg.length)) };
}

function candidates(samples: Sample[]): Candidate[] {
  const pairs: Candidate[] = [];
  samples.forEach((a, i) => {
    for (let j = i + 1; j < samples.length; j += 1) {
      const b = samples[j]!, offset = delta(a.point, b.point), run = Math.hypot(...offset);
      if (a.leg === b.leg || run < FOOTPATH_MIN_LENGTH) continue;
      const along: WorldPoint = [offset[0] / run, offset[1] / run], side: WorldPoint = [-along[1], along[0]];
      const start = landing(a, along, side), end = landing(b, [-along[0], -along[1]], side);
      if (!start || !end) continue;
      const length = run - start.trim - end.trim;
      if (length >= FOOTPATH_MIN_LENGTH && length <= FOOTPATH_MAX_LENGTH
          && Math.abs(start.level - end.level) >= FOOTPATH_MIN_RISE) pairs.push({ a, b, i, j, start, end, along, length, run });
    }
  });
  return pairs;
}

function walkingDistances(samples: Sample[], graph: Edge[][]): Float64Array[] {
  const distances = new Float64Array(graph.length), settled = new Uint8Array(graph.length), heap = new CellHeap(distances);
  return samples.map(({ node: source }) => {
    distances.fill(Infinity);
    settled.fill(0);
    distances[source] = 0;
    heap.push(source);
    while (heap.size) {
      const node = heap.pop();
      if (settled[node]) continue;
      settled[node] = 1;
      for (const { to, length } of graph[node]!) {
        const distance = distances[node]! + length;
        if (distance >= distances[to]!) continue;
        distances[to] = distance;
        heap.push(to);
      }
    }
    return Float64Array.from(samples, ({ node }) => distances[node]!);
  });
}

/** A shortest walk after adding an edge uses that edge at most once. */
function addShortcut(walks: Float64Array[], { i, j, run }: Candidate): void {
  const from = walks[i]!.slice(), to = walks[j]!.slice();
  for (let a = 0; a < walks.length; a += 1) {
    const row = walks[a]!, viaFrom = from[a]! + run, viaTo = to[a]! + run;
    for (let b = 0; b < walks.length; b += 1) row[b] = Math.min(row[b]!, viaFrom + to[b]!, viaTo + from[b]!);
  }
}

function boundary(points: readonly WorldPoint[]): Obstacle {
  return { line: { points: [...points, points[0]!], halfWidths: Array<number>(points.length + 1).fill(0) }, bounds: bounds(points) };
}

function profile(request: FootpathRequest, roads: Road[], obstacles: Obstacle[], outline: CorridorLine[], candidate: Candidate) {
  const { a, b, start, end, along, length, run } = candidate;
  const side: WorldPoint = [-along[1], along[0]], half = request.width / 2 + FOOTPATH_CLEARANCE;
  const at = (t: number, lateral: number): WorldPoint =>
    move(move(a.point, along, mix(start.trim + start.skew * lateral, run - end.trim - end.skew * lateral, t)), side, lateral);
  if (length <= half * Math.abs(start.skew + end.skew)) return null;
  const corridor = [at(0, -half), at(1, -half), at(1, half), at(0, half)];
  const box = bounds(corridor);
  if (corridor.some((p) => !inCore(request.core, p)) || polygonHitsCorridor(corridor, outline)) return null;
  for (const road of roads) for (const leg of road.legs) {
    // The landing cap already clips against the attachment leg's edge.
    if (leg === a.leg || leg === b.leg || !boundsOverlap(box, leg.bounds)) continue;
    if (polygonHitsCorridor(corridor, [leg], road === a.road || road === b.road ? -EPSILON : EPSILON)) return null;
  }
  for (const obstacle of obstacles) {
    if (boundsOverlap(box, obstacle.bounds)
        && (polygonsOverlap(corridor, obstacle.line.points) || polygonHitsCorridor(corridor, [obstacle.line]))) return null;
  }

  const stride = Math.ceil(FOOTPATH_PROFILE_STEP / FOOTPATH_PROBE_STEP);
  const steps = stride * Math.ceil(length / FOOTPATH_PROFILE_STEP);
  const across = Math.ceil(half * Math.hypot(1, Math.max(Math.abs(start.skew), Math.abs(end.skew))) / FOOTPATH_PROBE_STEP);
  const sideRun = length + half * Math.abs(start.skew + end.skew);
  const checks = Math.ceil(sideRun / FOOTPATH_PROBE_STEP);
  for (let i = 0; i <= checks; i += 1) for (let j = -across; j <= across; j += 1) {
    const p = at(i / checks, (j / across) * half);
    if (request.blockedAt(p) || !Number.isFinite(request.ground(...p))) return null;
  }

  const ground: number[] = [];
  for (let i = 0; i <= steps; i += 1) {
    const height = request.ground(...at(i / steps, 0));
    if (height === null || !Number.isFinite(height)) return null;
    ground.push(i === 0 ? start.level : i === steps ? end.level : height);
  }
  const step = length / steps;
  const window = FOOTPATH_SLOPE_RUN / step;
  const heightAt = (i: number): number => mix(ground[Math.floor(i)]!, ground[Math.min(steps, Math.floor(i) + 1)]!, i % 1);
  for (let i = 0; i + window <= steps; i += 1) {
    if (Math.abs(heightAt(i + window) - ground[i]!) > MAX_GRADE * FOOTPATH_SLOPE_RUN
        || Math.abs(ground[steps - i]! - heightAt(steps - i - window)) > MAX_GRADE * FOOTPATH_SLOPE_RUN) return null;
  }

  const fit = (stride: number) => {
    const legs: ({ to: number; stair: PadStair | null; count: number } | undefined)[] = [];
    legs[steps] = { to: steps, stair: null, count: 0 };
    // Work back from the landing so a locally valid leg cannot strand the rest.
    for (let i = steps - stride; i >= 0; i -= stride) {
      let lowGrade = -MAX_GRADE, highGrade = MAX_GRADE;
      for (let j = i + 1; j <= steps && lowGrade <= highGrade; j += 1) {
        const rise = ground[j]! - ground[i]!, run = (j - i) * step, grade = rise / run;
        const tail = legs[j];
        if (tail && tail.count + 1 <= (legs[i]?.count ?? Infinity) && grade >= lowGrade && grade <= highGrade) {
          let stair: PadStair | null = null;
          if (Math.abs(grade) > FOOTPATH_STAIR_GRADE) {
            const ends = [roundPoint(at(i / steps, 0)), roundPoint(at(j / steps, 0))] as const;
            const [foot, head] = rise > 0 ? ends : [ends[1], ends[0]];
            const low = round(Math.min(ground[i]!, ground[j]!), FOOTPATH_LEVEL_DECIMALS);
            const high = round(Math.max(ground[i]!, ground[j]!), FOOTPATH_LEVEL_DECIMALS);
            stair = { foot, head, width: request.width, low, high };
          }
          if (!stair || stair.high - stair.low <= MAX_GRADE * Math.hypot(...delta(stair.foot, stair.head))) {
            legs[i] = { to: j, stair, count: tail.count + 1 };
          }
        }
        lowGrade = Math.max(lowGrade, (rise - FOOTPATH_PROFILE_ERROR) / run);
        highGrade = Math.min(highGrade, (rise + FOOTPATH_PROFILE_ERROR) / run);
      }
    }
    return legs;
  };
  let legs = fit(stride);
  if (!legs[0]) legs = fit(1);
  if (!legs[0]) return null;
  const points: WorldPoint[] = [at(0, 0)], heights = [start.level], stairs: PadStair[] = [];
  for (let i = 0; i < steps;) {
    const { to, stair } = legs[i]!;
    points.push(at(to / steps, 0));
    heights.push(ground[to]!);
    if (stair) stairs.push(stair);
    i = to;
  }
  return { points, heights, stairs, corridor };
}

export function planFootpaths(request: FootpathRequest): Footpath[] {
  if (request.maxPaths < 1 || !(request.width > 0)) return [];
  const { roads, samples, graph } = walkingGraph(request.streets, request.core);
  const outline = request.core.outline ? [boundary(request.core.outline).line] : [];
  const obstacles = request.obstacles.filter((points) => points.length >= 3).map(boundary);
  const pairs = candidates(samples);
  if (!pairs.length) return [];
  const walks = walkingDistances(samples, graph);
  const paths: Footpath[] = [];
  while (paths.length < request.maxPaths) {
    const ranked: Ranked[] = [];
    for (const candidate of pairs) {
      if (candidate.rejected) continue;
      const walk = walks[candidate.i]![candidate.j]!;
      if (walk < FOOTPATH_DETOUR_FACTOR * candidate.length || walk - candidate.length < FOOTPATH_MIN_SAVING) candidate.rejected = true;
      else ranked.push({ candidate, walk, saving: Number.isFinite(walk) ? walk - candidate.length : FOOTPATH_DISCONNECTED_SAVING });
    }
    ranked.sort((a, b) => b.saving - a.saving || a.candidate.length - b.candidate.length);
    const count = paths.length;
    for (const { candidate, walk } of ranked) {
      candidate.rejected = true;
      const route = profile(request, roads, obstacles, outline, candidate);
      if (!route) continue;
      const { a, b, start, end } = candidate;
      const { points, heights, stairs, corridor } = route;
      const reverse = start.level > end.level;
      paths.push({ id: `${request.idPrefix}-${paths.length + 1}`, from: (reverse ? b : a).road.id, to: (reverse ? a : b).road.id,
        points: reverse ? points.reverse() : points, heights: reverse ? heights.reverse() : heights,
        stairs: reverse ? stairs.reverse() : stairs, streetLengthM: Number.isFinite(walk) ? walk : null });
      obstacles.push(boundary(corridor));
      if (paths.length < request.maxPaths) addShortcut(walks, candidate);
      break;
    }
    if (paths.length === count) break;
  }
  return paths;
}
