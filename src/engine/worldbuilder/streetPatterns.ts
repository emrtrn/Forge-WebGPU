/**
 * Grid and radial streets (PSL.6), as a graph of junctions (PSL.8): the pieces
 * of a rotated lattice, or of a ring and its spokes, between two junctions. A
 * piece that breaks a street rule against a road is left out on its own, and
 * what remains is joined into streets (`streetGraph.ts`).
 */
import { inCore, lengthInCore, type CoreShape } from "./core.ts";
import type { WorldPoint } from "./normalize.ts";
import { slopeGrade } from "./settlementTopography.ts";
import { emitStreets, settleEnds, type StreetEdge, type StreetGraph } from "./streetGraph.ts";
import { distance, lineLength, mix, nearestOn, streetProblems, type LineHit } from "./streetRules.ts";
import { blockOf, type InnerStreetRequest, type InnerStreetResult } from "./streets.ts";

/** Spokes closer than this run side by side at the ring. */
const MAX_ARMS = 10;
/** A piece shorter than this is no street, unless it closes the way between two junctions, metres. */
const SHORTEST_PIECE = 14;
const SAMPLE = 2;
/** Radius of a ring over the least that keeps a block to the road through it. */
const RING_ROOM = 1.15;
/** Share of the network dropped, outermost first, while it has too many streets. */
const OVER_BUDGET_SHARE = 0.1;

export interface RegularStreets extends InnerStreetResult {
  /** Inside the frame a hollow grid leaves for other streets. */
  insideFrame?: (point: WorldPoint) => boolean;
}

/** `hollow`: radius around the centre the grid frames instead of filling. */
export function regularStreets(request: InnerStreetRequest, pattern: "grid" | "radial", hollow = 0): RegularStreets {
  const { center, coreRadius: radius, width } = request, half = width / 2, block = blockOf(request);
  const core: CoreShape = { center, radius, ...(request.coreOutline ? { outline: request.coreOutline } : {}) };
  const before = request.streets.reduce((n, s) => n + 2 * lengthInCore(core, s.points), 0);
  const none: RegularStreets = { streets: [], frontage: { before, after: before } };
  let axis: LineHit | undefined;
  for (const line of request.streets) axis = nearestOn(line, center, axis?.distance ?? radius) ?? axis;
  if (!axis) return none;
  const origin = axis.point, [cos, sin] = axis.tangent;
  const at = (u: number, v: number): WorldPoint => [origin[0] + u * cos - v * sin, origin[1] + u * sin + v * cos];
  const pitch = Math.max(request.spacing, request.length[0]);
  const reach = radius + distance(center, origin);
  const near = request.streets.filter(line => nearestOn(line, origin, reach + block + 40));
  const grade = slopeGrade(request.maxSlopeDeg);

  const graph: StreetGraph = { nodes: [], edges: [] };
  const named = new Map<string, number>();
  const node = (key: string, point: WorldPoint): number => {
    const known = named.get(key);
    if (known !== undefined) return known;
    named.set(key, graph.nodes.push({ at: point }) - 1);
    return graph.nodes.length - 1;
  };
  const onRoad = (point: WorldPoint): LineHit | undefined => {
    let best: LineHit | undefined;
    for (const line of near) {
      const hit = nearestOn(line, point, 40);
      if (hit && (!best || hit.gap < best.gap)) best = hit;
    }
    return best;
  };
  const allowed = (point: WorldPoint) => inCore(core, point) && !request.blockedAt(point) && request.layoutAt(point) !== "contourFollow";
  /** The road's edge between a point on it and one beside it. */
  const roadEdge = (inside: WorldPoint, outside: WorldPoint) => {
    for (let i = 0; i < 12; i++) {
      const middle = mix(inside, outside, 0.5);
      if ((onRoad(middle)?.gap ?? Infinity) <= 0) inside = middle;
      else outside = middle;
    }
    const height = onRoad(outside)?.height;
    return graph.nodes.push({ at: outside, road: height === undefined ? {} : { height } }) - 1;
  };
  /** The parts of one edge a street can take, cut at the roads it crosses. */
  const lay = (from: string, to: string, street: string, rank: number, length: number, point: (t: number) => WorldPoint) => {
    const steps = Math.ceil(length / SAMPLE);
    let points: WorldPoint[] = [], start: number | undefined, last: number | null = null, road: WorldPoint | undefined;
    const close = (end?: number) => {
      const path = points, first = start;
      points = [];
      start = undefined;
      last = null;
      if (path.length < 2) return;
      const a = first ?? graph.nodes.push({ at: path[0]! }) - 1;
      const b = end ?? graph.nodes.push({ at: path.at(-1)! }) - 1;
      if (end !== undefined && distance(path.at(-1)!, graph.nodes[b]!.at) > 0.01) path.push(graph.nodes[b]!.at);
      if (lineLength(path) < SHORTEST_PIECE && (first === undefined || end === undefined)) return;
      const kept = path.filter((_, i) => i % 4 === 0 || i === path.length - 1);
      if (streetProblems({ points: kept, halfWidths: kept.map(() => half) }, near, block).some(({ rule }) => rule !== "nearMiss")) return;
      graph.edges.push({ a, b, points: kept, pattern, prefix: `${request.idPrefix}-${pattern}`, street, rank });
    };
    for (let i = 0; i <= steps; i++) {
      const here = point(i / steps), hit = onRoad(here);
      if (hit && hit.gap <= 0) {
        if (points.length) close(roadEdge(here, points.at(-1)!));
        road = here;
        continue;
      }
      const height = request.sampleHeight(...here);
      if (height === null || !allowed(here)) {
        close();
        road = undefined;
        continue;
      }
      if (last !== null && Math.abs(height - last) > grade * distance(here, points.at(-1)!)) close();
      if (!points.length) {
        if (road) {
          start = roadEdge(road, here);
          points.push(graph.nodes[start]!.at);
        } else if (i === 0) start = node(from, here);
      }
      road = undefined;
      if (!points.length || distance(points.at(-1)!, here) > 0.01) points.push(here);
      last = height;
    }
    if (points.length) close(node(to, points.at(-1)!));
  };

  let insideFrame: RegularStreets["insideFrame"];
  if (pattern === "grid") {
    const count = Math.ceil(reach / pitch);
    // The frame runs along the main road, so a small core still has streets across it inside.
    const frame: [number, number] = hollow ? [Math.max(2, Math.round(hollow / pitch)), Math.max(1, Math.round(hollow / pitch))] : [0, 0];
    if (hollow) insideFrame = ([x, z]) => {
      const dx = x - origin[0], dz = z - origin[1];
      return Math.abs(dx * cos + dz * sin) < frame[0] * pitch && Math.abs(dz * cos - dx * sin) < frame[1] * pitch;
    };
    for (let i = -count; i <= count; i++) for (let j = -count; j < count; j++) {
      // Across the main road first: rows then close the blocks between them.
      if (!(Math.abs(i) < frame[0] && Math.abs(j + 0.5) < frame[1])) {
        lay(`${i},${j}`, `${i},${j + 1}`, `u${i}`, Math.abs(i), pitch, t => at(i * pitch, (j + t) * pitch));
      }
      if (i !== 0 && !(Math.abs(j + 0.5) < frame[0] && Math.abs(i) < frame[1])) {
        lay(`${j},${i}`, `${j + 1},${i}`, `v${i}`, count + 1 + Math.abs(i), pitch, t => at((j + t) * pitch, i * pitch));
      }
    }
  } else {
    // The ring on the approach, then spokes from its outside edge.
    // The ring's far side runs along the road through its middle: a block away, with some room for the road's bends.
    const clear = (block + half + Math.max(...near.map(line => Math.max(...line.halfWidths)))) * RING_ROOM;
    const ring = Math.min(radius * .6, Math.max(36, pitch * .85, clear));
    if (ring < (request.minTurnRadius ?? 0) || ring <= width) return none;
    const arms = Math.max(6, Math.min(MAX_ARMS, 2 * Math.floor(Math.PI * ring / (pitch * .6))));
    const polar = (r: number, a: number) => at(r * Math.cos(a), r * Math.sin(a));
    for (let k = 0; k < arms; k++) {
      const a = 2 * Math.PI * k / arms, step = 2 * Math.PI / arms;
      lay(`r${k}`, `r${(k + 1) % arms}`, "ring", 0, ring * step, t => polar(ring, a + t * step));
      lay(`r${k}`, `s${k}`, `s${k}`, k + 1, reach - ring, t => polar(ring + t * (reach - ring), a));
    }
  }

  const far = (edge: StreetEdge) => distance(edge.points[Math.floor(edge.points.length / 2)]!, center);
  let settled = settleEnds(graph, near, width, block);
  let streets = emitStreets(settled, near, request, block);
  while (streets.length > (request.maxStreets ?? Infinity)) {
    const order = [...settled.edges].sort((a, b) => far(a) - far(b));
    const edges = new Set(order.slice(0, Math.floor(order.length * (1 - OVER_BUDGET_SHARE))));
    settled = settleEnds({ nodes: settled.nodes, edges: settled.edges.filter(edge => edges.has(edge)) }, near, width, block);
    streets = emitStreets(settled, near, request, block);
  }
  const after = before + streets.reduce((sum, { points }) => sum + 2 * lineLength(points), 0);
  return { streets, frontage: { before, after }, ...(insideFrame ? { insideFrame } : {}) };
}
