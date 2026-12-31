/**
 * A settlement's streets as a graph of junctions (PSL.8).
 *
 * The lattice of a grid or radial layout is built as one; grown streets are cut
 * into one at their junctions. Edges can then go without leaving anything
 * behind: `emitStreets` joins what is left into streets that run through their
 * junctions, rounds the corners where only two are left, and ends every other
 * street on the edge of the one it meets. Roads of the plan are not part of the
 * graph: a street end on a road is an anchor.
 *
 * Pure and deterministic; dependency-free.
 */
import type { WorldPoint } from "./normalize.ts";
import {
  distance, dot, headingFrom, JOINT_GAP, lineLength, linePart, MIN_JUNCTION_DEG, mix, NEAR_MISS_SHARE, nearestOn, streetProblems, unit, type RuleLine,
} from "./streetRules.ts";
import type { InnerStreetPattern, InnerStreetRequest, PlannedStreet } from "./streets.ts";

export interface StreetNode {
  at: WorldPoint;
  /** Stands on a road's edge, at that road's level. */
  road?: { height?: number };
}

export interface StreetEdge {
  a: number;
  b: number;
  /** Centre line from `a` to `b`. */
  points: WorldPoint[];
  pattern: InnerStreetPattern;
  /** Start of the ids of the streets made of it. */
  prefix: string;
  /** The street it was part of: two edges of one stay one where they can. */
  street: string;
  /** Lower runs through a junction first. */
  rank: number;
}

export interface StreetGraph {
  nodes: StreetNode[];
  edges: StreetEdge[];
}

/** Two street ends this close along the street they meet are one junction, metres. */
const SAME_JUNCTION = 4;
/** A junction's street runs straight on when it turns less than this, degrees. */
const THROUGH_TURN = 40;
/** A bend sharper than this is rounded, degrees. */
const CORNER_TURN = 12;
/** Most a street turns from one leg to the next along a curve, degrees. */
const CURVE_TURN = 24;
/** Room over the smallest turn radius a rounded corner keeps, and that radius without one, metres. */
const CORNER_ROOM = 2, DEFAULT_TURN_RADIUS = 12;
const CORNER_STEP = 4;
const EDGE_STEP = 8;
/** What is left of a street too short to stand on its own, metres. */
const SHORTEST = 14;

const cosDeg = (deg: number): number => Math.cos(deg * Math.PI / 180);

/** Cuts finished streets into a graph; `roads` are what else their ends may stand on. */
export function streetGraph(streets: readonly PlannedStreet[], roads: readonly RuleLine[], width: number): StreetGraph {
  const nodes: StreetNode[] = [], edges: StreetEdge[] = [];
  const half = width / 2;
  const lines = streets.map(({ points }): RuleLine => ({ points, halfWidths: points.map(() => half) }));
  const cuts: { s: number; node: number }[][] = streets.map(() => []);
  const ends: [number, number][] = [];
  const nodeOn = (street: number, s: number, at: WorldPoint): number => {
    const near = cuts[street]!.find(cut => Math.abs(cut.s - s) <= SAME_JUNCTION);
    if (near) return near.node;
    nodes.push({ at });
    cuts[street]!.push({ s, node: nodes.length - 1 });
    return nodes.length - 1;
  };
  streets.forEach(({ points }, index) => {
    ends.push([points[0]!, points.at(-1)!].map((end): number => {
      let street: { index: number; s: number; at: WorldPoint; gap: number } | undefined;
      lines.forEach((line, other) => {
        if (other === index) return;
        const hit = nearestOn(line, end, half + JOINT_GAP);
        if (hit && (!street || hit.gap < street.gap)) street = { index: other, s: hit.s, at: hit.point, gap: hit.gap };
      });
      if (street) return nodeOn(street.index, street.s, street.at);
      const road = roads.map(line => nearestOn(line, end, Math.max(...line.halfWidths) + JOINT_GAP))
        .find(hit => hit !== undefined && hit.gap <= JOINT_GAP);
      nodes.push({ at: end, ...(road ? { road: road.height === undefined ? {} : { height: road.height } } : {}) });
      return nodes.length - 1;
    }) as [number, number]);
  });
  streets.forEach((street, index) => {
    const total = lineLength(street.points), [first, last] = ends[index]!;
    const inner = cuts[index]!.filter(({ s }) => s > SAME_JUNCTION && s < total - SAME_JUNCTION).sort((a, b) => a.s - b.s);
    // A junction right at an end is that end.
    for (const { s, node } of cuts[index]!) {
      if (s <= SAME_JUNCTION) replaceNode(edges, ends, node, first);
      else if (s >= total - SAME_JUNCTION) replaceNode(edges, ends, node, last);
    }
    const stops = [{ s: 0, node: first }, ...inner, { s: total, node: last }];
    for (let i = 1; i < stops.length; i++) {
      const from = stops[i - 1]!, to = stops[i]!;
      const points = linePart(street.points, from.s, to.s);
      if (distance(points[0]!, nodes[from.node]!.at) > 0.01) points.unshift(nodes[from.node]!.at);
      if (distance(points.at(-1)!, nodes[to.node]!.at) > 0.01) points.push(nodes[to.node]!.at);
      edges.push({ a: from.node, b: to.node, points, pattern: street.pattern, prefix: street.id.replace(/-\d+$/, ""), street: street.id, rank: index });
    }
  });
  return { nodes, edges };
}

function replaceNode(edges: StreetEdge[], ends: [number, number][], from: number, to: number): void {
  if (from === to) return;
  for (const edge of edges) {
    if (edge.a === from) edge.a = to;
    if (edge.b === from) edge.b = to;
  }
  for (const pair of ends) for (const k of [0, 1] as const) if (pair[k] === from) pair[k] = to;
}

export function degrees({ nodes, edges }: StreetGraph): number[] {
  const count = nodes.map(() => 0);
  for (const { a, b } of edges) {
    count[a]!++;
    count[b]!++;
  }
  return count;
}

/** Without the edges no road can be reached from. */
export function anchored(graph: StreetGraph): StreetGraph {
  const at = new Map<number, StreetEdge[]>();
  for (const edge of graph.edges) for (const node of [edge.a, edge.b]) at.set(node, [...at.get(node) ?? [], edge]);
  const reached = new Set<number>(), queue = [...at.keys()].filter(node => graph.nodes[node]!.road);
  for (const node of queue) {
    if (reached.has(node)) continue;
    reached.add(node);
    for (const { a, b } of at.get(node) ?? []) queue.push(a === node ? b : a);
  }
  return { nodes: graph.nodes, edges: graph.edges.filter(({ a }) => reached.has(a)) };
}

/**
 * Open ends that stop just short of a street are cut back to a row of lots from
 * it; a piece with nothing left goes. `block` as in `streetRules.ts`, metres.
 */
export function settleEnds(graph: StreetGraph, roads: readonly RuleLine[], width: number, block: number): StreetGraph {
  const half = width / 2, nodes = [...graph.nodes];
  let edges = anchored(graph).edges.map(edge => ({ ...edge }));
  for (let again = true; again;) {
    again = false;
    const count = degrees({ nodes, edges });
    for (const edge of edges) {
      const end = [edge.a, edge.b].findIndex(node => count[node] === 1 && !nodes[node]!.road);
      if (end < 0) continue;
      const others = [...roads, ...edges.filter(one => one !== edge).map(({ points }): RuleLine => ({ points, halfWidths: points.map(() => half) }))];
      const total = lineLength(edge.points);
      const blocked = (at: WorldPoint) => others.some(line => (nearestOn(line, at, block + 40)?.gap ?? Infinity) < block * NEAR_MISS_SHARE);
      let cut = 0;
      while (cut < total && blocked(linePart(edge.points, end ? total - cut - 0.01 : cut, end ? total - cut : cut + 0.01)[0]!)) cut += 2;
      if (cut === 0 && total >= SHORTEST) continue;
      again = true;
      if (total - cut < SHORTEST) {
        edges = edges.filter(one => one !== edge);
        break;
      }
      edge.points = end ? linePart(edge.points, 0, total - cut) : linePart(edge.points, cut, total);
      nodes[end ? edge.b : edge.a] = { at: end ? edge.points.at(-1)! : edge.points[0]! };
    }
  }
  return anchored({ nodes, edges });
}

/** Where a used lot meets its street: the middle of its front. */
export interface LotFront {
  at: WorldPoint;
  /** Half the front's length, metres. */
  half: number;
  /** Middle of the lot. */
  middle: WorldPoint;
}

export function lotFront(polygon: readonly WorldPoint[]): LotFront {
  const a = polygon[0]!, b = polygon[polygon.length / 2 - 1] ?? polygon[1]!;
  const sum = polygon.reduce<WorldPoint>((s, p) => [s[0] + p[0], s[1] + p[1]], [0, 0]);
  return { at: mix(a, b, 0.5), half: distance(a, b) / 2, middle: [sum[0] / polygon.length, sum[1] / polygon.length] };
}

/** A lot fronts the nearest street, at most this far from its edge, metres. */
const FRONT_REACH = 4;
/** Street kept past the last lot of a dead end, metres. */
export const END_ROOM = 3;

/** The share of the network nearest a point, still tied to the roads. */
export function innerStreets(graph: StreetGraph, center: WorldPoint, count: number): StreetGraph {
  const far = ({ points }: StreetEdge) => distance(center, points[Math.floor(points.length / 2)]!);
  const kept = new Set([...graph.edges].sort((a, b) => far(a) - far(b)).slice(0, count));
  return anchored({ nodes: graph.nodes, edges: graph.edges.filter(edge => kept.has(edge)) });
}

/** No street this many blocks out from one: it is the edge of the settlement. */
const OUTER_BLOCKS = 4;

/**
 * Drops what no building needs: open ends back to their last junction or lot,
 * then empty streets on the outside, as long as every lot keeps its way to a
 * road. One between two blocks stays: it is what makes them blocks, and so does
 * the ring of a radial layout, whose empty spokes are open ends. At most `limit`
 * cuts, outermost first, after leaving the first `skip` places as they are.
 * A shortened end keeps `room` metres past its last lot.
 * `block` is the depth of a block, edge to edge, metres.
 */
export function pruneStreets(graph: StreetGraph, roads: readonly RuleLine[], fronts: readonly LotFront[], width: number, block: number,
  limit = Infinity, skip = 0, room = END_ROOM): { graph: StreetGraph; cuts: number } {
  const half = width / 2;
  const lineOf = (points: readonly WorldPoint[]): RuleLine => ({ points: points as WorldPoint[], halfWidths: points.map(() => half) });
  const nodes = [...graph.nodes];
  const middle = fronts.reduce<WorldPoint>((sum, { at }) => [sum[0] + at[0] / fronts.length, sum[1] + at[1] / fronts.length], [0, 0]);
  const far = ({ points }: StreetEdge) => distance(middle, points[Math.floor(points.length / 2)]!);
  let edges = graph.edges.map(edge => ({ ...edge })).sort((a, b) => far(b) - far(a));
  let cuts = 0;
  /** Lots on each edge, as arc lengths of their front's ends. */
  const served = new Map<StreetEdge, [number, number][]>(edges.map(edge => [edge, []]));
  for (const front of fronts) {
    let best: { edge?: StreetEdge; s: number; gap: number } | undefined;
    for (const line of roads) {
      const hit = nearestOn(line, front.at, 40);
      if (hit && (!best || hit.gap < best.gap)) best = { s: 0, gap: hit.gap };
    }
    for (const edge of edges) {
      const hit = nearestOn(lineOf(edge.points), front.at, half + FRONT_REACH);
      if (hit && (!best || hit.gap < best.gap)) best = { edge, s: hit.s, gap: hit.gap };
    }
    if (best?.edge) served.get(best.edge)!.push([best.s - front.half, best.s + front.half]);
  }
  /** Edges left alone. */
  const left = new Set<StreetEdge>();
  const passedOver = (edge: StreetEdge) => {
    if (left.size < skip) left.add(edge);
    return left.has(edge);
  };
  const drop = (edge: StreetEdge) => {
    edges = edges.filter(one => one !== edge);
    cuts++;
  };
  const trimEnds = () => {
    for (let again = true; again;) {
      again = false;
      const count = degrees({ nodes, edges });
      for (const edge of edges) {
        const open = [edge.a, edge.b].map(node => count[node] === 1 && !nodes[node]!.road);
        if (!open[0] && !open[1]) continue;
        if (cuts >= limit) return;
        const lots = served.get(edge)!, total = lineLength(edge.points);
        // Empty, or a stub past a junction: its lots find the streets that meet there.
        if (!lots.length || total < SHORTEST + half) {
          if (passedOver(edge)) continue;
          drop(edge);
          again = true;
          break;
        }
        const from = open[0] ? Math.max(0, Math.min(...lots.map(([a]) => a)) - room) : 0;
        const to = open[1] ? Math.min(total, Math.max(...lots.map(([, b]) => b)) + room) : total;
        if ((from < 6 && total - to < 6) || passedOver(edge)) continue;
        edge.points = linePart(edge.points, from < 6 ? 0 : from, total - to < 6 ? total : to);
        // The node belongs to this edge alone.
        if (from >= 6) nodes[edge.a] = { at: edge.points[0]! };
        if (total - to >= 6) nodes[edge.b] = { at: edge.points.at(-1)! };
        served.set(edge, lots.map(([a, b]) => [a - (from < 6 ? 0 : from), b - (from < 6 ? 0 : from)]));
        cuts++;
      }
    }
  };
  const outer = (edge: StreetEdge) => {
    const at = linePart(edge.points, lineLength(edge.points) / 2, lineLength(edge.points))[0]!;
    const out = unit([at[0] - middle[0], at[1] - middle[1]]);
    const others = [...roads, ...edges.filter(one => one !== edge).map(({ points }) => lineOf(points))];
    for (let s = block; s <= OUTER_BLOCKS * block; s += block / 2) {
      const point: WorldPoint = [at[0] + out[0] * s, at[1] + out[1] * s];
      if (others.some(line => nearestOn(line, point, block / 2))) return false;
    }
    return true;
  };
  trimEnds();
  // From the outside in, so a block's far side goes before the near one.
  for (const edge of edges.filter(one => !served.get(one)!.length)) {
    if (cuts >= limit) break;
    if (!edges.includes(edge)) continue;
    const reach = block * 0.75 + half;
    const occupied = fronts.some(({ middle: at }) => {
      const hit = nearestOn(lineOf(edge.points), at, reach);
      return hit?.beside;
    });
    if (occupied || edge.pattern === "radial" || !outer(edge) || passedOver(edge)) continue;
    const rest = edges.filter(one => one !== edge);
    if (anchored({ nodes, edges: rest }).edges.filter(one => served.get(one)!.length).length < rest.filter(one => served.get(one)!.length).length) continue;
    drop(edge);
    trimEnds();
  }
  return { graph: anchored({ nodes, edges }), cuts };
}

// ---------------------------------------------------------------- emitting

interface Side { edge: StreetEdge; end: 0 | 1 }
interface Chain {
  parts: { edge: StreetEdge; reversed: boolean }[];
  /** Nodes at its two ends. */
  ends: [number, number];
  /** Runs into another street at that end. */
  meets: [boolean, boolean];
}

type EmitRequest = Pick<InnerStreetRequest, "width" | "minTurnRadius" | "profileStreet">;

/**
 * The graph as streets. A street whose corner or profile cannot be built takes
 * its edges with it, and the rest is joined again without them.
 */
export function emitStreets(graph: StreetGraph, roads: readonly RuleLine[], request: EmitRequest, block: number): PlannedStreet[] {
  let current = anchored(graph);
  for (;;) {
    const failed = new Set<StreetEdge>();
    const streets = tryEmit(current, roads, request, block, failed);
    if (!failed.size) return streets;
    current = anchored({ nodes: current.nodes, edges: current.edges.filter(edge => !failed.has(edge)) });
  }
}

function tryEmit(graph: StreetGraph, roads: readonly RuleLine[], request: EmitRequest, block: number, failed: Set<StreetEdge>): PlannedStreet[] {
  const half = request.width / 2, chains = chainsOf(graph);
  const lines = new Map<Chain, RuleLine & { heights?: number[] }>();
  const built: { chain: Chain; points: WorldPoint[]; heights?: number[] }[] = [];
  const paths = new Map(chains.map(chain => [chain, chainPath(chain, request.minTurnRadius ?? DEFAULT_TURN_RADIUS)]));
  const fail = (chain: Chain) => {
    // The least of it that can go: its last edge, or the only one.
    const part = chain.parts.reduce((a, b) => b.edge.rank >= a.edge.rank ? b : a);
    failed.add(part.edge);
  };
  for (const [chain, path] of paths) if (!path) fail(chain);
  if (failed.size) return [];
  const waiting = [...chains];
  while (waiting.length) {
    // A street that comes back to itself ends on its own side.
    const throughOf = (chain: Chain, end: 0 | 1) => chains.find(other => passes(other, chain.ends[end]));
    let index = waiting.findIndex(chain => ([0, 1] as const).every(end => !chain.meets[end] || throughOf(chain, end) === chain || lines.has(throughOf(chain, end)!)));
    if (index < 0) index = 0;
    const [chain] = waiting.splice(index, 1) as [Chain];
    let points = paths.get(chain)!;
    const heights: [number | undefined, number | undefined] = [graph.nodes[chain.ends[0]]!.road?.height, graph.nodes[chain.ends[1]]!.road?.height];
    for (const end of [0, 1] as const) {
      if (!chain.meets[end]) continue;
      const through = throughOf(chain, end)!;
      const path = through === chain ? passing(points, graph.nodes[chain.ends[end]]!.at, end) : paths.get(through)!;
      const target = lines.get(through) ?? { points: path, halfWidths: path.map(() => half) };
      const cut = endOnEdge(points, target, end);
      points = cut.points;
      heights[end] = cut.height;
    }
    points = stepped(points).map(([x, z]): WorldPoint => [Number(x.toFixed(3)), Number(z.toFixed(3))]);
    if (points.length < 2 || lineLength(points) < SHORTEST) {
      fail(chain);
      return [];
    }
    const pattern = patternOf(chain);
    let profile = request.profileStreet?.(points, pattern, heights[0], heights[1], [...roads, ...lines.values()]);
    const own = ([0, 1] as const).find(end => chain.meets[end] && throughOf(chain, end) === chain);
    if (own !== undefined && profile) {
      const path = passing(points, points.at(own ? -1 : 0)!, own);
      heights[own] = profile[points.findIndex(point => distance(point, path[Math.floor(path.length / 2)]!) < EDGE_STEP)];
      profile = request.profileStreet?.(points, pattern, heights[0], heights[1], [...roads, ...lines.values()]);
    }
    if (profile === null) {
      fail(chain);
      return [];
    }
    const line = { points, halfWidths: points.map(() => half), ...(profile ? { heights: profile } : {}) };
    // Trimmed and rounded, it still has to keep the rules against what stands.
    const broken = streetProblems(line, [...roads, ...lines.values()], block).find(({ rule }) => rule !== "nearMiss");
    if (broken) {
      fail(yielding(chain, [...lines.keys()][broken.other - roads.length]));
      return [];
    }
    lines.set(chain, line);
    built.push({ chain, points, ...(profile ? { heights: profile } : {}) });
  }
  // Read the other way round: a street built later can run beside a short one, or leave an end just short of it.
  const all = [...lines];
  for (const [chain, line] of all) {
    const others = all.filter(([other]) => other !== chain);
    const problem = streetProblems(line, [...roads, ...others.map(([, other]) => other)], block)[0];
    if (!problem) continue;
    const { parts } = chain;
    if (problem.rule === "nearMiss") failed.add(parts.at(distance(problem.at, line.points[0]!) < 0.01 ? 0 : -1)!.edge);
    else fail(yielding(chain, others[problem.other - roads.length]?.[0]));
    return [];
  }
  const count = new Map<string, number>();
  return built.map(({ chain, points, heights }) => {
    const { prefix } = chain.parts[0]!.edge, pattern = patternOf(chain);
    const n = (count.get(prefix) ?? 0) + 1;
    count.set(prefix, n);
    const joined = chain.ends.every((node, end) => chain.meets[end] || graph.nodes[node]!.road !== undefined);
    return { id: `${prefix}-${n}`, pattern, points, ...(heights ? { heights } : {}), joined };
  });
}

/** Which of two streets goes when they cannot both stay: a climb carries the level streets on it. */
const yielding = (chain: Chain, other: Chain | undefined): Chain =>
  other && patternOf(chain) === "climb" && patternOf(other) !== "climb" ? other : chain;

/** A street that climbs for a part of its way is built as one that climbs. */
const patternOf = ({ parts }: Chain): InnerStreetPattern => (parts.find(({ edge }) => edge.pattern === "climb") ?? parts[0]!).edge.pattern;

/** Where a street passes a point it also ends on, without that end. */
function passing(points: readonly WorldPoint[], at: WorldPoint, end: 0 | 1): WorldPoint[] {
  const total = lineLength(points), rest = end ? linePart(points, 0, total - 30) : linePart(points, 30, total);
  const s = nearestOn({ points: rest, halfWidths: rest.map(() => 0) }, at)?.s ?? 0;
  return linePart(rest, s - 20, s + 20);
}

/** Whether a street runs through a node instead of ending there. */
const passes = (chain: Chain, node: number): boolean =>
  chain.parts.some(({ edge, reversed }, i) => i + 1 < chain.parts.length && (reversed ? edge.a : edge.b) === node);

/** Direction an edge leaves a node in. */
const leaving = ({ edge, end }: Side): WorldPoint => headingFrom(edge.points, end);

function chainsOf(graph: StreetGraph): Chain[] {
  const sides = new Map<number, Side[]>();
  const add = (node: number, side: Side) => sides.set(node, [...sides.get(node) ?? [], side]);
  for (const edge of graph.edges) {
    add(edge.a, { edge, end: 0 });
    add(edge.b, { edge, end: 1 });
  }
  /** The side that carries on from each side, across its node. */
  const onward = new Map<string, Side>();
  const order = new Map(graph.edges.map((edge, i) => [edge, i]));
  const key = ({ edge, end }: Side) => `${order.get(edge)}:${end}`;
  for (const [node, here] of sides) {
    if (graph.nodes[node]!.road || here.length < 2) continue;
    let best: { a: Side; b: Side; score: number } | undefined;
    for (let i = 0; i < here.length; i++) for (let j = i + 1; j < here.length; j++) {
      const a = here[i]!, b = here[j]!;
      const straight = -dot(leaving(a), leaving(b));
      const through = straight >= cosDeg(THROUGH_TURN);
      const score = (through ? 100 : 0) - (through ? Math.min(a.edge.rank, b.edge.rank) * 1e-3 : 0)
        + (a.edge.street === b.edge.street ? a.edge.pattern === "climb" ? 200 : 10 : 0) + straight;
      if (!best || score > best.score) best = { a, b, score };
    }
    onward.set(key(best!.a), best!.b);
    onward.set(key(best!.b), best!.a);
  }
  const used = new Set<StreetEdge>(), chains: Chain[] = [];
  const nodeOf = ({ edge, end }: Side) => end ? edge.b : edge.a;
  // A ring nothing ends on has no place to start: at one of its junctions it carries on into the side street.
  for (let ring = ringOf(graph, onward, key); ring; ring = ringOf(graph, onward, key)) {
    const open = ring.find(side => sides.get(nodeOf(side))!.length > 2);
    if (!open) break;
    const other = onward.get(key(open))!;
    const branch = sides.get(nodeOf(open))!.find(side => key(side) !== key(open) && key(side) !== key(other))!;
    const left = onward.get(key(branch));
    if (left) onward.delete(key(left));
    onward.delete(key(other));
    onward.set(key(open), branch);
    onward.set(key(branch), open);
  }
  const walk = (start: Side) => {
    const parts: Chain["parts"] = [];
    let side: Side = start;
    for (;;) {
      used.add(side.edge);
      parts.push({ edge: side.edge, reversed: side.end === 1 });
      const next = onward.get(key({ edge: side.edge, end: side.end ? 0 : 1 }));
      if (!next || used.has(next.edge)) break;
      side = next;
    }
    const last: Side = { edge: side.edge, end: side.end ? 0 : 1 };
    const ends: [number, number] = [nodeOf(start), nodeOf(last)];
    chains.push({ parts, ends, meets: [start, last].map((one, i) => (sides.get(nodeOf(one))?.length ?? 0) > 1
      && !graph.nodes[ends[i]!]!.road && ends[0] !== ends[1]) as [boolean, boolean] });
  };
  for (const edge of graph.edges) for (const end of [0, 1] as const) {
    if (!used.has(edge) && !onward.has(key({ edge, end }))) walk({ edge, end });
  }
  return chains;
}

/** The sides of a closed ring, each at the node it leaves from; undefined when there is none. */
function ringOf(graph: StreetGraph, onward: ReadonlyMap<string, Side>, key: (side: Side) => string): Side[] | undefined {
  const seen = new Set<StreetEdge>();
  for (const edge of graph.edges) {
    if (seen.has(edge)) continue;
    const walked: Side[] = [];
    let side: Side | undefined = { edge, end: 0 };
    while (side && !(walked.length && side.edge === edge)) {
      walked.push(side);
      seen.add(side.edge);
      side = onward.get(key({ edge: side.edge, end: side.end ? 0 : 1 }));
    }
    if (side) return walked;
  }
  return undefined;
}

/** The centre line of a chain with its corners rounded; null when one has no room. */
function chainPath(chain: Chain, turnRadius: number): WorldPoint[] | null {
  let path: WorldPoint[] = [];
  const corners: { s: number; at: WorldPoint }[] = [];
  chain.parts.forEach(({ edge, reversed }, i) => {
    const points = reversed ? [...edge.points].reverse() : edge.points;
    // Within one street a bend is its own curve already.
    const last = path.at(-2), at = points[0]!, next = points[1];
    const curve = i > 0 && last && next && chain.parts[i - 1]!.edge.street === edge.street
      && dot(unit([at[0] - last[0], at[1] - last[1]]), unit([next[0] - at[0], next[1] - at[1]])) > cosDeg(CURVE_TURN);
    if (i && !curve) corners.push({ s: lineLength(path), at });
    path = i ? [...path, ...points.slice(1)] : [...points];
  });
  const total = lineLength(path), radius = turnRadius + CORNER_ROOM;
  const pieces: WorldPoint[][] = [];
  let from = 0;
  for (const { s } of corners) {
    const before = headingFrom(linePart(path, from, s), 1), after = headingFrom(linePart(path, s, total), 0);
    const turn = Math.acos(Math.max(-1, Math.min(1, -dot(before, after))));
    if (turn * 180 / Math.PI < CORNER_TURN) continue;
    if (turn * 180 / Math.PI > 180 - MIN_JUNCTION_DEG) return null;
    // A quadratic curve's tightest radius, at its middle, is t · cos² / sin of half the turn.
    const reach = radius * Math.sin(turn / 2) / Math.cos(turn / 2) ** 2;
    if (s - reach < from || s + reach > total) return null;
    const a = linePart(path, s - reach, s)[0]!, b = linePart(path, s, s + reach).at(-1)!, corner = linePart(path, s, total)[0]!;
    pieces.push(linePart(path, from, s - reach));
    const steps = Math.max(3, Math.ceil(2 * reach / CORNER_STEP));
    pieces.push(Array.from({ length: steps - 1 }, (_, k): WorldPoint => {
      const t = (k + 1) / steps;
      return mix(mix(a, corner, t), mix(corner, b, t), t);
    }));
    from = s + reach;
  }
  return [...pieces.flat(), ...linePart(path, from, total)];
}

/** Ends a street on the edge of the one it runs into; a rounded corner there may have moved out of its reach. */
function endOnEdge(points: readonly WorldPoint[], target: RuleLine, end: 0 | 1): { points: WorldPoint[]; height?: number } {
  const ordered = end ? [...points].reverse() : [...points];
  const reached = nearestOn(target, ordered[0]!)!;
  if (reached.gap > 0) ordered.unshift(reached.point);
  const total = lineLength(ordered);
  const gapAt = (s: number) => nearestOn(target, linePart(ordered, s, total)[0]!)?.gap ?? Infinity;
  let inside = 0, outside = 0;
  while (outside < total && gapAt(outside) < 0) {
    inside = outside;
    outside = Math.min(total, outside + 1);
  }
  for (let i = 0; i < 14; i++) {
    const middle = (inside + outside) / 2;
    if (gapAt(middle) < 0) inside = middle;
    else outside = middle;
  }
  const cut = linePart(ordered, outside, total);
  if (cut.length < 2) return { points: cut };
  const height = nearestOn(target, cut[0]!)?.height;
  return { points: end ? cut.reverse() : cut, ...(height === undefined ? {} : { height }) };
}

/** Straight runs at the ordinary step, no two points on top of each other. */
function stepped(points: readonly WorldPoint[]): WorldPoint[] {
  const kept: WorldPoint[] = points.length ? [points[0]!] : [];
  for (let i = 1; i < points.length; i++) {
    const last = kept.at(-1)!, point = points[i]!, next = points[i + 1];
    if (next) {
      const straight = dot(unit([point[0] - last[0], point[1] - last[1]]), unit([next[0] - point[0], next[1] - point[1]])) > 0.99999;
      if (distance(last, point) < 2 || (straight && distance(last, next) <= EDGE_STEP + 0.01)) continue;
      kept.push(point);
    } else {
      if (kept.length > 1 && distance(last, point) < 2) kept.pop();
      kept.push(point);
    }
  }
  return kept;
}
