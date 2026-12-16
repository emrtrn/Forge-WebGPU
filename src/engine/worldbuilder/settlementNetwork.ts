/**
 * Settlements on a planned road network (PRI-K16: the network first, then the
 * settlements). A settlement on a road splits it, so the road runs through its
 * centre and becomes its main street. One beside the network is linked to it:
 * a hamlet by one road, a village or town by two, so it is not a dead end.
 *
 * World XZ throughout; pure and deterministic. Every function returns a new
 * network.
 */
import { sourceDistance, type DistanceSource } from "./field.ts";
import type { WorldPoint } from "./normalize.ts";
import type { NetworkRoadClass, PlannedRoadNetwork } from "./roadNetwork.ts";

export type RoadGraph = Pick<PlannedRoadNetwork, "nodes" | "edges">;
type Edge = RoadGraph["edges"][number];
type Node = RoadGraph["nodes"][number];

/** Spacing of the sites tried along a road, metres. */
const SITE_STEP = 32;
/** A settlement or link this close to a road or junction takes its place instead of adding a stub, metres. */
export const NODE_REACH = 30;
/** A link is tested for crossings up to this short of its target, metres. */
const LINK_END = 1;
/** The second link of a settlement leaves at least this far round from the first, degrees. */
const LINK_SPREAD_DEG = 70;
/** A road keeps at least this much beyond a settlement's approach, metres. */
const MIN_REST = 120;
const CLASS_ORDER: readonly NetworkRoadClass[] = ["collector", "local", "track"];

export interface NetworkSite {
  at: WorldPoint;
  /** The highest class of road there. */
  roadClass: NetworkRoadClass;
}

export interface NetworkSettlement {
  id: string;
  at: WorldPoint;
  /** The least class of the roads that serve it. */
  roadClass: NetworkRoadClass;
  links: 1 | 2;
  /** Cut its roads this far out, so the settlement's own road limits end there, metres. */
  approach?: number;
}

const distance = (a: WorldPoint, b: WorldPoint): number => Math.hypot(b[0] - a[0], b[1] - a[1]);
const higher = (a: NetworkRoadClass, b: NetworkRoadClass): NetworkRoadClass =>
  CLASS_ORDER.indexOf(a) <= CLASS_ORDER.indexOf(b) ? a : b;

export function line(graph: Pick<RoadGraph, "nodes">, edge: Pick<Edge, "from" | "to" | "guide">): WorldPoint[] {
  const at = (id: string): WorldPoint => graph.nodes.find(node => node.id === id)!.at;
  return [at(edge.from), ...edge.guide, at(edge.to)];
}

const lengthOf = (points: readonly WorldPoint[]): number =>
  points.slice(1).reduce((sum, p, i) => sum + distance(points[i]!, p), 0);

/** The point `s` metres along `points` and the leg it lies on. */
function along(points: readonly WorldPoint[], s: number): { at: WorldPoint; leg: number } {
  let walked = 0;
  for (let leg = 1; leg < points.length; leg++) {
    const a = points[leg - 1]!, b = points[leg]!, d = distance(a, b);
    if (walked + d >= s || leg === points.length - 1) {
      const t = d > 0 ? Math.min(1, (s - walked) / d) : 0;
      return { at: [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t], leg };
    }
    walked += d;
  }
  return { at: points[0]!, leg: 1 };
}

interface Hit { edge: Edge; s: number; at: WorldPoint; distance: number }

function nearest(graph: RoadGraph, p: WorldPoint): Hit | null {
  let best: Hit | null = null;
  for (const edge of graph.edges) {
    const points = line(graph, edge);
    let walked = 0;
    for (let i = 1; i < points.length; i++) {
      const a = points[i - 1]!, b = points[i]!, d = distance(a, b);
      const t = d > 0 ? Math.max(0, Math.min(1, ((p[0] - a[0]) * (b[0] - a[0]) + (p[1] - a[1]) * (b[1] - a[1])) / (d * d))) : 0;
      const at: WorldPoint = [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
      const off = distance(p, at);
      if (!best || off < best.distance) best = { edge, s: walked + d * t, at, distance: off };
      walked += d;
    }
  }
  return best;
}

/** Distance to the nearest road, for many points against one network. */
export function roadDistance(graph: RoadGraph): (p: WorldPoint) => number {
  const roads = graph.edges.map((edge): DistanceSource => ({ kind: "polyline", points: line(graph, edge) }));
  return p => roads.reduce((least, road) => Math.min(least, sourceDistance(p, road)), Infinity);
}

/** Every junction and a point each `SITE_STEP` along the roads between them. */
export function networkSites(graph: RoadGraph): NetworkSite[] {
  const sites: NetworkSite[] = graph.nodes.map(({ id, at }) => ({
    at, roadClass: graph.edges.filter(e => e.from === id || e.to === id).map(e => e.roadClass).reduce(higher, "track"),
  }));
  for (const edge of graph.edges) {
    const points = line(graph, edge), length = lengthOf(points);
    const count = Math.floor((length - 2 * NODE_REACH) / SITE_STEP);
    for (let i = 0; i <= count; i++) {
      const s = length / 2 + (i - count / 2) * SITE_STEP;
      if (s <= NODE_REACH || s >= length - NODE_REACH) continue;
      const { at } = along(points, s);
      // Beside a junction the settlement would move onto it.
      if (graph.nodes.every(node => distance(node.at, at) > NODE_REACH)) sites.push({ at, roadClass: edge.roadClass });
    }
  }
  return sites;
}

function freeEdgeId(graph: RoadGraph): string {
  let top = 0;
  for (const { id } of graph.edges) top = Math.max(top, Number(/^net-e(\d+)$/.exec(id)?.[1] ?? 0));
  return `net-e${top + 1}`;
}

/** Cuts a road at `s`: the first part keeps the road's id. */
function split(graph: RoadGraph, edge: Edge, s: number, node: Node, tolerance = 1): RoadGraph {
  const points = line(graph, edge), { leg } = along(points, s);
  // A guide point on the cut would leave a leg of no length.
  const apart = (p: WorldPoint): boolean => distance(p, node.at) > tolerance;
  const second: Edge = { id: freeEdgeId(graph), from: node.id, to: edge.to, roadClass: edge.roadClass, guide: points.slice(leg, -1).filter(apart) };
  return {
    nodes: [...graph.nodes, node],
    edges: graph.edges.flatMap(e => e === edge ? [{ ...edge, to: node.id, guide: points.slice(1, leg).filter(apart) }, second] : [e]),
  };
}

/** A node at `p` on the network: the junction there, else a new one that cuts the road. */
export function nodeAt(graph: RoadGraph, p: WorldPoint, id: string, tolerance = 1): { graph: RoadGraph; node: string } {
  const close = graph.nodes.filter(n => distance(n.at, p) <= NODE_REACH).sort((a, b) => distance(a.at, p) - distance(b.at, p))[0];
  if (close) return { graph, node: close.id };
  const hit = nearest(graph, p)!;
  return { graph: split(graph, hit.edge, hit.s, { id, at: hit.at }, tolerance), node: id };
}

function rename(graph: RoadGraph, from: string, to: string): RoadGraph {
  const name = (id: string): string => id === from ? to : id;
  return {
    nodes: graph.nodes.map(n => ({ ...n, id: name(n.id) })),
    edges: graph.edges.map(e => ({ ...e, from: name(e.from), to: name(e.to) })),
  };
}

function crossesRoad(graph: RoadGraph, a: WorldPoint, b: WorldPoint): boolean {
  const side = (p: WorldPoint, q: WorldPoint, r: WorldPoint): number => (q[0] - p[0]) * (r[1] - p[1]) - (q[1] - p[1]) * (r[0] - p[0]);
  // Stop short of the road the link ends on.
  const d = distance(a, b), t = Math.max(0, 1 - LINK_END / d);
  const end: WorldPoint = [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
  return graph.edges.some(edge => {
    const points = line(graph, edge);
    return points.slice(1).some((q, i) => {
      const p = points[i]!;
      return side(a, end, p) * side(a, end, q) < 0 && side(p, q, a) * side(p, q, end) < 0;
    });
  });
}

/** Where the roads of a settlement beside the network meet it, nearest first. */
function linkTargets(graph: RoadGraph, at: WorldPoint, links: number, open: (a: WorldPoint, b: WorldPoint) => boolean): WorldPoint[] {
  const closest = nearest(graph, at);
  const options = [...(closest ? [closest.at] : []), ...networkSites(graph).map(site => site.at)]
    .map(p => ({ p, d: distance(p, at) })).sort((a, b) => a.d - b.d);
  const chosen: WorldPoint[] = [];
  for (const { p, d } of options) {
    if (chosen.length === links) break;
    if (chosen.length && d > 2.5 * distance(chosen[0]!, at) + 200) break;
    const apart = chosen.every(q => {
      const dot = ((p[0] - at[0]) * (q[0] - at[0]) + (p[1] - at[1]) * (q[1] - at[1])) / (d * distance(q, at));
      return dot < Math.cos(LINK_SPREAD_DEG * Math.PI / 180);
    });
    if (apart && d > 0 && !crossesRoad(graph, at, p) && open(at, p)) chosen.push(p);
  }
  return chosen;
}

const round = (value: number): number => Math.round(value * 10) / 10;

/**
 * Puts a settlement on the network, or links it; null when no link can reach it.
 * `at` is where it ends up: a site beside a road moves onto it.
 * `open`: no water or wall between two points.
 */
export function joinSettlement(source: RoadGraph, settlement: NetworkSettlement,
  open: (a: WorldPoint, b: WorldPoint) => boolean): { graph: RoadGraph; at: WorldPoint } | null {
  const { id } = settlement;
  let { at } = settlement;
  let graph = source;
  const hit = nearest(graph, at);
  if (!hit) return null;
  const spot = hit.distance <= NODE_REACH ? hit.at : at;
  const junction = graph.nodes.map(node => ({ node, d: distance(node.at, spot) })).sort((a, b) => a.d - b.d)[0]!;
  if (junction.d <= NODE_REACH) {
    at = junction.node.at;
    graph = rename(graph, junction.node.id, id);
  } else if (hit.distance <= NODE_REACH) {
    at = [round(hit.at[0]), round(hit.at[1])];
    graph = split(graph, hit.edge, hit.s, { id, at });
  } else {
    const targets = linkTargets(graph, at, settlement.links, open);
    if (!targets.length) return null;
    graph = { ...graph, nodes: [...graph.nodes, { id, at }] };
    targets.forEach((target, index) => {
      const joined = nodeAt(graph, target, `${id}-link-${index + 1}`);
      // Two targets can fall on the same junction.
      if (joined.graph.edges.some(e => e.from === id && e.to === joined.node)) return;
      graph = { ...joined.graph, edges: [...joined.graph.edges,
        { id: freeEdgeId(joined.graph), from: id, to: joined.node, roadClass: settlement.roadClass, guide: [] }] };
    });
  }
  graph = { ...graph, edges: graph.edges.map(e => e.from === id || e.to === id ? { ...e, roadClass: higher(e.roadClass, settlement.roadClass) } : e) };
  const { approach } = settlement;
  if (approach === undefined) return { graph, at };
  let count = 0;
  for (const edge of graph.edges.filter(e => e.from === id || e.to === id)) {
    const points = line(graph, edge), length = lengthOf(points);
    if (length < approach + MIN_REST) continue;
    const s = edge.from === id ? approach : length - approach;
    graph = split(graph, edge, s, { id: `${id}-approach-${++count}`, at: along(points, s).at });
  }
  return { graph, at };
}
