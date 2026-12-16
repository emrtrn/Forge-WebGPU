/** Measures planned or built road centrelines and their topology in world XZ metres. */
import { sourceDistance } from "./field.ts";
import type { WorldPoint } from "./normalize.ts";
import { MinHeap } from "./routeQueue.ts";
import type { RoadClass } from "./vocabulary.ts";

export interface CheckNetworkNode { id: string; at: WorldPoint }
export interface CheckNetworkEdge {
  id: string;
  from: string;
  to: string;
  roadClass: RoadClass;
  points: readonly WorldPoint[];
}
export interface RoadNetworkCheckInput {
  bounds: { min: WorldPoint; max: WorldPoint };
  band: number;
  nodes: readonly CheckNetworkNode[];
  edges: readonly CheckNetworkEdge[];
  purposes?: readonly { at: WorldPoint; radius: number }[];
}
export interface RoadNetworkReport {
  edges: number;
  components: number;
  borderEnds: string[];
  bandEdges: string[];
  mainCutEdges: string[];
  purposelessEnds: string[];
  crossings: { first: string; second: string; at: WorldPoint }[];
  detour: { ratio: number; from: string; to: string } | null;
  lengthKm: Partial<Record<RoadClass, number>>;
  totalKm: number;
  densityKmPerKm2: number;
}

interface Box { minX: number; minZ: number; maxX: number; maxZ: number }
type LineBox = Box & ({ a: WorldPoint; b: WorldPoint } | { left: LineBox; right: LineBox });
interface Link { to: number; edge: number; length: number }

const round = (value: number, scale = 100): number => Math.round(value * scale) / scale || 0;
const distance = (a: WorldPoint, b: WorldPoint): number => Math.hypot(b[0] - a[0], b[1] - a[1]);
const interpolate = (a: WorldPoint, b: WorldPoint, t: number): WorldPoint =>
  [a[0] + t * (b[0] - a[0]), a[1] + t * (b[1] - a[1])];
const cross = (ax: number, az: number, bx: number, bz: number): number => ax * bz - az * bx;
const overlaps = (a: Box, b: Box): boolean =>
  a.minX <= b.maxX && a.maxX >= b.minX && a.minZ <= b.maxZ && a.maxZ >= b.minZ;

function lineBox(points: readonly WorldPoint[], first: number, last: number): LineBox {
  if (last - first <= 1) {
    const a = points[first]!, b = points[last]!;
    return { a, b, minX: Math.min(a[0], b[0]), minZ: Math.min(a[1], b[1]),
      maxX: Math.max(a[0], b[0]), maxZ: Math.max(a[1], b[1]) };
  }
  const middle = Math.floor((first + last) / 2);
  const left = lineBox(points, first, middle), right = lineBox(points, middle, last);
  return { left, right, minX: Math.min(left.minX, right.minX), minZ: Math.min(left.minZ, right.minZ),
    maxX: Math.max(left.maxX, right.maxX), maxZ: Math.max(left.maxZ, right.maxZ) };
}

/** Roads may touch this near a node they share, metres. */
export const JUNCTION_REACH = 25;

function overlapContact(a: WorldPoint, b: WorldPoint, shared: readonly WorldPoint[]): WorldPoint | undefined {
  const covers = (node: WorldPoint, at: WorldPoint): boolean => distance(node, at) <= JUNCTION_REACH;
  if (!shared.some(node => covers(node, a))) return a;
  if (!shared.some(node => covers(node, b))) return b;
  if (shared.some(node => covers(node, a) && covers(node, b))) return;

  // Different shared nodes cover the two ends. A gap between their disks still counts.
  const length = distance(a, b), dx = (b[0] - a[0]) / length, dz = (b[1] - a[1]) / length;
  const start = shared.find(node => covers(node, a))!;
  const end = shared.find(node => covers(node, b))!;
  const reach = (node: WorldPoint, direction: number): number => {
    const x = node[0] - a[0], z = node[1] - a[1];
    const aside = cross(dx, dz, x, z);
    return x * dx + z * dz + direction * Math.sqrt(Math.max(0, JUNCTION_REACH ** 2 - aside ** 2));
  };
  const exit = reach(start, 1), enter = reach(end, -1);
  if (exit < enter) return interpolate(a, b, (exit + enter) / (2 * length));
}

function segmentContact(a: WorldPoint, b: WorldPoint, c: WorldPoint, d: WorldPoint,
  shared: readonly WorldPoint[]): WorldPoint | undefined {
  const rx = b[0] - a[0], rz = b[1] - a[1], sx = d[0] - c[0], sz = d[1] - c[1];
  if (rx === 0 && rz === 0) {
    // The caller already checked the boxes, including point against point.
    if (cross(sx, sz, a[0] - c[0], a[1] - c[1]) === 0) return overlapContact(a, a, shared);
    return;
  }
  const x = c[0] - a[0], z = c[1] - a[1], divisor = cross(rx, rz, sx, sz);
  if (divisor !== 0) {
    const t = cross(x, z, sx, sz) / divisor, u = cross(x, z, rx, rz) / divisor;
    if (t < 0 || t > 1 || u < 0 || u > 1) return;
    const at = interpolate(a, b, t);
    return overlapContact(at, at, shared);
  }
  if (cross(x, z, rx, rz) !== 0) return;
  const axis = Math.abs(rx) >= Math.abs(rz) ? 0 : 1;
  const t = (c[axis] - a[axis]) / (b[axis] - a[axis]), u = (d[axis] - a[axis]) / (b[axis] - a[axis]);
  const start = Math.max(0, Math.min(t, u)), end = Math.min(1, Math.max(t, u));
  if (start <= end) return overlapContact(interpolate(a, b, start), interpolate(a, b, end), shared);
}

function lineContact(a: LineBox, b: LineBox, shared: readonly WorldPoint[]): WorldPoint | undefined {
  if (!overlaps(a, b)) return;
  if ("left" in a && "left" in b) {
    return lineContact(a.left, b.left, shared) ?? lineContact(a.left, b.right, shared)
      ?? lineContact(a.right, b.left, shared) ?? lineContact(a.right, b.right, shared);
  }
  if ("left" in a) return lineContact(a.left, b, shared) ?? lineContact(a.right, b, shared);
  if ("left" in b) return lineContact(a, b.left, shared) ?? lineContact(a, b.right, shared);
  return segmentContact(a.a, a.b, b.a, b.b, shared);
}

function findCrossings(edges: readonly CheckNetworkEdge[], boxes: readonly (LineBox | undefined)[],
  positions: ReadonlyMap<string, WorldPoint>): RoadNetworkReport["crossings"] {
  const crossings: RoadNetworkReport["crossings"] = [];
  for (const [i, first] of edges.entries()) {
    const a = boxes[i];
    if (!a) continue;
    for (let j = i + 1; j < edges.length; j++) {
      const b = boxes[j];
      if (!b || !overlaps(a, b)) continue;
      const second = edges[j]!, shared: WorldPoint[] = [];
      for (const id of [first.from, first.to]) {
        if (id !== second.from && id !== second.to) continue;
        const at = positions.get(id);
        if (at) shared.push(at);
        if (first.from === first.to) break;
      }
      const at = lineContact(a, b, shared);
      if (at) crossings.push({ first: first.id, second: second.id, at: [round(at[0], 10), round(at[1], 10)] });
    }
  }
  return crossings;
}

/** Where two roads meet away from a node they share. */
export function roadCrossings(nodes: readonly CheckNetworkNode[], edges: readonly CheckNetworkEdge[]): RoadNetworkReport["crossings"] {
  const boxes = edges.map(({ points }) => points.length ? lineBox(points, 0, points.length - 1) : undefined);
  return findCrossings(edges, boxes, new Map(nodes.map(({ id, at }) => [id, at])));
}

function countComponents(graph: readonly Link[][]): number {
  const seen = new Uint8Array(graph.length);
  let components = 0;
  for (const [root, links] of graph.entries()) {
    if (!links.length || seen[root]) continue;
    components++;
    const stack = [root];
    seen[root] = 1;
    while (stack.length) {
      for (const { to } of graph[stack.pop()!]!) {
        if (seen[to]) continue;
        seen[to] = 1;
        stack.push(to);
      }
    }
  }
  return components;
}

function bridges(graph: readonly Link[][]): Set<number> {
  const cuts = new Set<number>();
  const entered = new Uint32Array(graph.length), low = new Uint32Array(graph.length);
  let time = 0;
  for (const [root, links] of graph.entries()) {
    if (!links.length || entered[root]) continue;
    entered[root] = low[root] = ++time;
    const stack = [{ node: root, parentEdge: -1, next: 0 }];
    while (stack.length) {
      const frame = stack[stack.length - 1]!, { node, parentEdge } = frame;
      const link = graph[node]![frame.next++];
      if (!link) {
        stack.pop();
        const parent = stack[stack.length - 1]?.node;
        if (parent !== undefined) {
          if (low[node]! > entered[parent]!) cuts.add(parentEdge);
          low[parent] = Math.min(low[parent]!, low[node]!);
        }
      } else if (link.edge !== parentEdge) {
        if (entered[link.to]) low[node] = Math.min(low[node]!, entered[link.to]!);
        else {
          entered[link.to] = low[link.to] = ++time;
          stack.push({ node: link.to, parentEdge: link.edge, next: 0 });
        }
      }
    }
  }
  return cuts;
}

function worstDetour(nodes: readonly CheckNetworkNode[], graph: readonly Link[][]): RoadNetworkReport["detour"] {
  const active = nodes.flatMap((_, i) => graph[i]!.length ? [i] : []);
  if (active.length < 2) return null;
  const count = Math.min(active.length, 400);
  const costs = new Float64Array(nodes.length), settled = new Uint8Array(nodes.length);
  let best: RoadNetworkReport["detour"] = null;
  for (let i = 0; i < count; i++) {
    const start = active[Math.floor(i * (active.length - 1) / (count - 1))]!;
    const from = nodes[start]!, heap = new MinHeap();
    costs.fill(Infinity);
    settled.fill(0);
    costs[start] = 0;
    heap.push(0, start);
    while (heap.size) {
      const node = heap.pop();
      if (settled[node]) continue;
      settled[node] = 1;
      for (const { to, length } of graph[node]!) {
        const cost = costs[node]! + length;
        if (cost >= costs[to]!) continue;
        costs[to] = cost;
        heap.push(cost, to);
      }
    }
    for (const end of active) {
      if (!settled[end] || (count === active.length && end <= start)) continue;
      const to = nodes[end]!, direct = distance(from.at, to.at);
      if (direct < 200) continue;
      const ratio = costs[end]! / direct;
      if (!best || ratio > best.ratio) best = { ratio, from: from.id, to: to.id };
    }
  }
  return best && { ...best, ratio: round(best.ratio) };
}

export function checkRoadNetwork({ bounds: { min, max }, band, nodes, edges, purposes = [] }:
  RoadNetworkCheckInput): RoadNetworkReport {
  const nodeIndices = new Map(nodes.map(({ id }, i) => [id, i]));
  const positions = new Map(nodes.map(({ id, at }) => [id, at]));
  const graph: Link[][] = nodes.map(() => []), mainGraph: Link[][] = nodes.map(() => []);
  const boxes: (LineBox | undefined)[] = [];
  const bandEdges: string[] = [], borderEnds: string[] = [], purposelessEnds: string[] = [];
  const lengthKm: RoadNetworkReport["lengthKm"] = {};
  let total = 0;
  const inset = { minX: min[0] + band, minZ: min[1] + band, maxX: max[0] - band, maxZ: max[1] - band };
  const outsideInset = ({ minX, minZ, maxX, maxZ }: Box): boolean =>
    minX < inset.minX || minZ < inset.minZ || maxX > inset.maxX || maxZ > inset.maxZ;
  for (const [index, edge] of edges.entries()) {
    const { id, from, to, roadClass, points } = edge;
    const box = points.length ? lineBox(points, 0, points.length - 1) : undefined;
    boxes.push(box);
    // The inset rectangle is convex, so an entire segment is allowed iff both ends are.
    if (box && outsideInset(box)) bandEdges.push(id);
    let length = 0;
    for (let i = 1; i < points.length; i++) length += distance(points[i - 1]!, points[i]!);
    total += length;
    lengthKm[roadClass] = (lengthKm[roadClass] ?? 0) + length;
    const a = nodeIndices.get(from), b = nodeIndices.get(to);
    if (a === undefined || b === undefined) continue;
    const forward = { to: b, edge: index, length }, reverse = { to: a, edge: index, length };
    graph[a]!.push(forward);
    graph[b]!.push(reverse);
    if (roadClass === "highway" || roadClass === "arterial" || roadClass === "collector") {
      mainGraph[a]!.push(forward);
      mainGraph[b]!.push(reverse);
    }
  }
  for (const [index, { id, at }] of nodes.entries()) {
    if (graph[index]!.length !== 1) continue;
    const [x, z] = at;
    const nearBorder = x <= min[0] + 1 || x >= max[0] - 1 || z <= min[1] + 1 || z >= max[1] - 1;
    const onBandLine = band > 0 && (x === inset.minX || x === inset.maxX || z === inset.minZ || z === inset.maxZ);
    if (outsideInset({ minX: x, maxX: x, minZ: z, maxZ: z }) || (nearBorder && !onBandLine)) borderEnds.push(id);
    if (!purposes.some(p => sourceDistance(at, { kind: "point", position: p.at, radius: p.radius }) === 0)) {
      purposelessEnds.push(id);
    }
  }
  const cuts = bridges(mainGraph);
  const area = (max[0] - min[0]) * (max[1] - min[1]);
  for (const roadClass of Object.keys(lengthKm) as RoadClass[]) {
    lengthKm[roadClass] = round(lengthKm[roadClass]! / 1000);
  }
  return {
    edges: edges.length,
    components: countComponents(graph),
    borderEnds, bandEdges,
    mainCutEdges: edges.flatMap(({ id }, index) => cuts.has(index) ? [id] : []),
    purposelessEnds,
    crossings: findCrossings(edges, boxes, positions),
    detour: worstDetour(nodes, graph),
    lengthKm,
    totalKm: round(total / 1000),
    densityKmPerKm2: area > 0 ? round(total * 1000 / area) : 0,
  };
}

export function roadNetworkIssues(report: RoadNetworkReport): string[] {
  const issues: string[] = [];
  const add = (label: string, items: readonly string[], limit = 5): void => {
    if (!items.length) return;
    const rest = items.length > limit ? ` and ${items.length - limit} more` : "";
    issues.push(`${label}: ${items.slice(0, limit).join(", ")}${rest}.`);
  };
  add("Road ends near the map border", report.borderEnds);
  add("Roads entering the border band or leaving the map", report.bandEdges);
  add("Roads whose removal disconnects the main network", report.mainCutEdges);
  add("Road ends with no purpose", report.purposelessEnds);
  add("Road crossings away from shared junctions", report.crossings.map(({ first, second }) => `${first} / ${second}`), 2);
  if (report.components > 1) issues.push(`The road network has ${report.components} disconnected components.`);
  if (!report.edges) issues.push("The network has no roads.");
  return issues;
}
