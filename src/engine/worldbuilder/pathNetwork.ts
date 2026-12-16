/** Walking routes on the carved ground. All distances are in world XZ metres. */
import type { BridgeRiver } from "./bridges.ts";
import { insidePolygon } from "./field.ts";
import type { LandmarkRequest, PlannedLandmark } from "./landmarkSites.ts";
import type { WorldPoint } from "./normalize.ts";
import type { NetworkRoadClass } from "./roadNetwork.ts";
import { length, sample } from "./roadNetworkGraph.ts";
import { distance, mix } from "./roadNetworkGrid.ts";
import { circumradius } from "./route.ts";
import { MinHeap } from "./routeQueue.ts";
import { line, networkSites, NODE_REACH, nodeAt, type RoadGraph } from "./settlementNetwork.ts";

export interface PathNetworkRequest extends LandmarkRequest {
  landmarks: readonly PlannedLandmark[];
  limits: { maxSlopeDeg: number; minTurnRadius: number; width: number };
}
type Edge = Omit<RoadGraph["edges"][number], "roadClass"> & { roadClass: NetworkRoadClass | "path" };
export interface PathGraph { nodes: RoadGraph["nodes"]; edges: Edge[] }
export interface PlannedPaths { graph: PathGraph; notes: string[] }

export const wooded = (cover: LandmarkRequest["cover"]) =>
  cover === "forest" || cover === "meadow" || cover === "alpine" || cover === "farmland";

type Point = WorldPoint;
type Gap = (p: Point) => number;
type Limits = PathNetworkRequest["limits"];

function offset(p: Point, x: number, z: number): Point {
  return [p[0] + x, p[1] + z];
}

// Narrow-band distance queries. Long rivers have thousands of short legs.
function segments(lines: readonly BridgeRiver[], reach: number): Gap {
  type Leg = { a: Point; x: number; z: number; scale: number; r: number };
  const cells = new Map<number, Leg[]>();
  const cell = (x: number) => Math.floor(x / 40);
  for (const { points, halfWidth: r } of lines) for (let i = 1; i < points.length; i++) {
    const a = points[i - 1]!, b = points[i]!, x = b[0] - a[0], z = b[1] - a[1];
    const pad = r + reach, leg = { a, x, z, scale: 1 / (x * x + z * z || 1), r };
    for (let u = cell(Math.min(a[0], b[0]) - pad); u <= cell(Math.max(a[0], b[0]) + pad); u++)
      for (let v = cell(Math.min(a[1], b[1]) - pad); v <= cell(Math.max(a[1], b[1]) + pad); v++) {
        const key = u + v * 65536;
        if (!cells.has(key)) cells.set(key, []);
        cells.get(key)!.push(leg);
      }
  }
  return p => {
    const list = cells.get(cell(p[0]) + cell(p[1]) * 65536);
    let best = reach;
    if (list) for (const { a, x, z, scale, r } of list) {
      const u = p[0] - a[0], v = p[1] - a[1];
      const t = Math.max(0, Math.min(1, (u * x + v * z) * scale));
      const d = (u - x * t) ** 2 + (v - z * t) ** 2;
      if (d < (best + r) ** 2 && best + r > 0) best = Math.sqrt(d) - r;
    }
    return best;
  };
}

function ground(q: LandmarkRequest) {
  const { land, graph, band, settlements, bounds: { min, max } } = q;
  const roads = graph.edges.map(e => ({ points: line(graph, e), halfWidth: 0 }));
  const road = segments(roads, 85);
  const river: Gap = q.rivers.length ? segments(q.rivers, 65) : p => land.river?.(...p) ?? Infinity;
  const sea: Gap = p => land.shore?.(...p) ?? Infinity;
  const lakes = q.lakes.map(({ polygon, surface }) => {
    const xs = polygon.map(p => p[0]), zs = polygon.map(p => p[1]);
    const left = Math.min(...xs), right = Math.max(...xs), top = Math.min(...zs), bottom = Math.max(...zs);
    const edge = segments([{ points: [...polygon, polygon[0]!], halfWidth: 0 }], 65);
    const gap: Gap = p => p[0] >= left && p[0] <= right && p[1] >= top && p[1] <= bottom
      && insidePolygon(...p, polygon) ? 0 : edge(p);
    return { gap, surface };
  });
  const lake: Gap = lakes.length ? p => lakes.reduce((d, l) => Math.min(d, l.gap(p)), Infinity)
    : p => land.lake?.(...p) ?? Infinity;
  // Include the deck ends, not just the intersection with the centre of the river.
  const spans: BridgeRiver[] = [];
  if (q.rivers.length) for (const { points } of roads) {
    let bank: Point[] = [];
    const finish = () => {
      if (bank.some(p => river(p) <= 1.5)) spans.push({ points: [bank[0]!, bank.at(-1)!], halfWidth: 4 });
      bank = [];
    };
    for (const p of sample(points, 3)) {
      if (river(p) <= 15) bank.push(p);
      else if (bank.length) finish();
    }
    finish();
  }
  const bridge = segments(spans, 40);
  const clear = (p: Point, margin: number) =>
    Math.min(p[0] - min[0], max[0] - p[0], p[1] - min[1], max[1] - p[1]) >= band
    && settlements.every(s => distance(p, s.at) >= s.core + margin) && bridge(p) >= 25 + margin
    && sea(p) >= margin && river(p) >= margin && lake(p) >= margin;
  return { road, lake, river, sea, clear, lakes, h: (p: Point) => land.height(...p) };
}

type Ground = ReturnType<typeof ground>;
interface Target { at: Point; id?: string; edge?: Edge }
interface Walk { points: Point[]; target: Target; cost: number }

function effort(grade: number) {
  return 1 + 5 * grade ** 2 + 110 * Math.max(0, grade - .21) ** 2;
}

function legGap(p: Point, a: Point, b: Point) {
  const x = b[0] - a[0], z = b[1] - a[1];
  const t = Math.max(0, Math.min(1, ((p[0] - a[0]) * x + (p[1] - a[1]) * z) / (x * x + z * z || 1)));
  return Math.hypot(p[0] - a[0] - t * x, p[1] - a[1] - t * z);
}

// Check the finished line, including the rounded turns and the last leg to the junction.
interface Progress { legs: number; cost: number; steep: number; total: number; y: number }

function measure(g: Ground, limits: Limits, trail: Gap, points: Point[], endKind: "road" | "path" | "bank", prefix?: Progress) {
  const start = points[0]!, end = points.at(-1)!;
  const max = Math.tan(limits.maxSlopeDeg * Math.PI / 180);
  let { cost, steep, total, y } = prefix ?? { cost: 0, steep: 0, total: 0, y: g.h(start) };
  for (let i = (prefix?.legs ?? 0) + 1; i < points.length; i++) {
    const a = points[i - 1]!, b = points[i]!, d = distance(a, b);
    if (d < 8 || d > 25 || (i > 1 && (circumradius(points[i - 2]!, a, b) < limits.minTurnRadius
      || distance(points[i - 2]!, b) < .63 * (distance(points[i - 2]!, a) + d)))) return;
    for (let j = 1; j < i - 1; j++) {
      const c = points[j - 1]!, e = points[j]!;
      if (Math.abs(a[0] - c[0]) > 60 || Math.abs(a[1] - c[1]) > 60) continue;
      if (Math.min(legGap(a, c, e), legGap(b, c, e), legGap(c, a, b), legGap(e, a, b)) < 8) return;
    }
    const n = Math.ceil(d / 2), step = d / n;
    for (let k = 1; k <= n; k++) {
      const p = mix(a, b, k / n), r = distance(p, end);
      if (!g.clear(p, limits.width / 2 + 1) || g.road(p) + 1e-6 < (endKind === "road" ? Math.min(13, r * .48) : 13)
        || trail(p) + 1e-6 < Math.min(9, .5 * distance(p, start), endKind === "bank" ? 9 : r * .5)) return;
      const h = g.h(p), grade = Math.abs(h - y) / step;
      if (!(grade <= max * .98)) return;
      if (grade > .315) steep += step;
      cost += step * effort(grade);
      total += step;
      y = h;
    }
  }
  return steep > total * .09 ? undefined : { legs: points.length - 1, cost, steep, total, y };
}

function curve(raw: Point[], phase: number, wander: number) {
  let points = sample(raw, 14);
  for (let k = 0; k < 4; k++) {
    points = points.map((p, i) => !i || i === points.length - 1 ? p : mix(p, mix(points[i - 1]!, points[i + 1]!, .5), .48));
  }
  return sample(points, 15).map((p, i, ps) => {
    if (!i || i === ps.length - 1) return p;
    const a = ps[i - 1]!, b = ps[i + 1]!;
    const sway = wander * (Math.sin(i * .68 + phase) + .45 * Math.sin(i * 1.19 - phase))
      * Math.min(1, i / 3, (ps.length - 1 - i) / 3) / distance(a, b);
    return offset(p, (b[1] - a[1]) * sway, (a[0] - b[0]) * sway);
  });
}

const moves = [-2, -1, 0, 1, 2].flatMap(x => [-2, -1, 0, 1, 2].flatMap(z =>
  Math.abs(x) === 1 || Math.abs(z) === 1 ? [{ x, z, d: Math.hypot(x, z) }] : []));

// Search outwards from the destination. The nearest road can be on the
// wrong side of a ravine, so keep several alternative trailheads in play.
function approach(g: Ground, limits: Limits, trail: Gap, targets: Target[], prefix: Point[], phase: number, budget: number) {
  const origin = prefix.at(-1)!;
  // The bank up to the last turn stays fixed for all possible exits.
  const fixed = prefix.length > 2 ? measure(g, limits, trail, prefix.slice(0, -1), "bank") : undefined;
  if (prefix.length > 2 && !fixed) return;
  const sorted = targets.map(t => ({ t, d: distance(t.at, origin) })).filter(s => s.d >= 16)
    .sort((a, b) => a.d - b.d);
  if (!sorted.length) return;
  const goals = sorted.slice(0, 12);
  const check = (raw: Point[], target: Target): Walk | undefined => {
    for (const amount of [3.6, 1]) {
      const points = prefix.slice(0, -1).concat(curve(raw, phase, amount));
      const j = prefix.length - 1;
      if (j > 0) points[j] = mix(origin, mix(points[j - 1]!, points[j + 1]!, .5), .34);
      const walk = measure(g, limits, trail, points, target.edge || target.id ? "path" : "road", fixed);
      if (walk) return { points, cost: walk.cost, target };
    }
  };
  let best: Walk | undefined;
  for (const { t, d } of goals.slice(0, 5)) {
    if (d >= (best?.cost ?? Infinity)) break;
    const walk = check([origin, t.at], t);
    if (walk && (!best || walk.cost < best.cost)) best = walk;
    if (best && best.cost < 1.14 * sorted[0]!.d + length(prefix) * 1.14) return best;
  }
  // On a sustained incline a cell search tends to alternate short
  // diagonals. Try a full traverse with a short, steeper turn instead.
  const first = goals[0]!, end = first.t.at, run = first.d;
  const rise = Math.abs(g.h(origin) - g.h(end));
  if (!best && prefix.length === 1 && run > 55 && rise > .305 * run) {
    const x = (end[0] - origin[0]) / run, z = (end[1] - origin[1]) / run;
    const reach = Math.sqrt((rise / .255) ** 2 - run ** 2) / 2;
    for (const side of [reach, -reach]) {
      const turn = offset(mix(origin, end, .5), z * side, -x * side);
      if (!g.clear(turn, 10)) continue;
      const a = offset(turn, -5 * x, -5 * z), b = offset(turn, 5 * x, 5 * z);
      const points = [...curve([origin, a], phase, 1.4), ...curve([b, end], -phase, 1.4)];
      const walk = measure(g, limits, trail, points, first.t.edge || first.t.id ? "path" : "road");
      if (walk) return { points, cost: walk.cost, target: first.t };
    }
  }
  const step = 13;
  const max = Math.tan(limits.maxSlopeDeg * Math.PI / 180);
  const heap = new MinHeap();
  type Cell = { p: Point; h: number; cost: number; prev?: Cell; done: boolean };
  const cells = new Map<number, Cell>();
  const cell = (key: number, p: Point) => {
    let c = cells.get(key);
    if (!c) {
      const ok = !key || (g.clear(p, 4) && g.road(p) >= 13 && trail(p) >= 10);
      c = { p, h: ok ? g.h(p) : NaN, cost: Infinity, done: !ok };
      cells.set(key, c);
    }
    return c;
  };
  cell(0, origin).cost = 0;
  heap.push(0, 0);
  let tries = 0;
  while (heap.size && budget > 0) {
    const key = heap.pop(), c = cells.get(key)!;
    if (c.done) continue;
    c.done = true;
    budget--;
    if (c.cost >= (best?.cost ?? Infinity)) continue;
    if (key && (targets.length === 1 || g.road(c.p) < 38 || trail(c.p) < 38)) {
      for (const { t } of sorted) {
        if (Math.abs(t.at[0] - c.p[0]) > 36 || distance(c.p, t.at) > 36) continue;
        const raw = [t.at];
        for (let v: Cell | undefined = c; v; v = v.prev) raw.push(v.p);
        const walk = check(raw.reverse(), t);
        if (walk && (!best || walk.cost < best.cost)) best = walk;
        if (best || ++tries > 7) return best;
      }
    }
    for (const { x, z, d } of moves) {
      const id = key + x + z * 65536;
      const next = cell(id, offset(c.p, x * step, z * step));
      if (next.done) continue;
      const grade = Math.abs(next.h - c.h) / (d * step);
      if (grade > max) continue;
      const a = c.prev?.p;
      const turn = a ? 1 - ((c.p[0] - a[0]) * x + (c.p[1] - a[1]) * z) / (distance(a, c.p) * d) : 0;
      const cost = c.cost + d * step * effort(grade) + 14 * turn;
      if (cost >= next.cost || cost >= (best?.cost ?? Infinity)) continue;
      const mid = mix(c.p, next.p, .5);
      if (!g.clear(mid, 4) || g.road(mid) < 10 || trail(mid) < 6) continue;
      next.prev = c;
      next.cost = cost;
      let future = Infinity;
      for (const { t } of goals) future = Math.min(future, (next.p[0] - t.at[0]) ** 2 + (next.p[1] - t.at[1]) ** 2);
      heap.push(cost + Math.sqrt(future) * 1.35, id);
    }
  }
  return best;
}

// Predict along the bank tangent, then correct back to the same offset.
// This also works on an ocean whose outline is only a distance function.
function bank(g: Ground, at: Point, gap: Gap, sign: number, count: number) {
  const normal = (p: Point) => {
    const x = gap(offset(p, 1, 0)) - gap(offset(p, -1, 0));
    const z = gap(offset(p, 0, 1)) - gap(offset(p, 0, -1));
    const d = Math.hypot(x, z) || 1;
    return [x / d, z / d] as const;
  };
  const points = [at];
  for (let i = 1; i <= count; i++) {
    const p = points.at(-1)!, [x, z] = normal(p);
    const q = offset(p, -sign * z * 11, sign * x * 11);
    const [u, v] = normal(q), correction = 8.5 + .9 * Math.sin(i * .6) - gap(q);
    const b = offset(q, u * correction, v * correction);
    const mid = mix(p, b, .5);
    if (distance(p, b) < 8 || distance(p, b) > 15 || !g.clear(b, 3) || g.road(b) < 18
      || [mid, b].some(r => gap(r) < 5.5 || gap(r) > 11.5)) break;
    points.push(b);
  }
  return points;
}

function shore(g: Ground, site: PlannedLandmark) {
  if (site.kind === "riverside") return { gap: g.river, count: 8, min: 68 };
  if (site.kind === "lakeshore") return g.lake(site.at) <= 12
    ? { gap: g.lake, count: 16, min: 150 } : { gap: g.sea, count: 11, min: 100 };
}

// Site selection runs the same incremental search as the public planner.
// An isolated summit or an inaccessible bank never enters the ranked list.
export function trailPlanner(request: LandmarkRequest, limits: Limits) {
  const g = ground(request);
  let roads: RoadGraph = { nodes: [...request.graph.nodes], edges: [...request.graph.edges] };
  const paths: Edge[] = [], sites: { site: PlannedLandmark; cost: number }[] = [];
  let serial = 0, edge = 0;
  const newNode = () => `trail-n${++serial}`;
  const newEdge = () => `trail-e${++edge}`;
  const trailGap = () => segments(paths.map(e => ({ points: line(roads, e), halfWidth: 0 })), 40);
  const targets = () => {
    const list: Target[] = networkSites(roads).filter(s => g.road(s.at) < 1 && g.clear(s.at, 2)).map(({ at }) => ({ at }));
    for (const e of paths) for (const at of e.guide) {
      if (g.road(at) >= 14 && roads.nodes.every(n => distance(n.at, at) > NODE_REACH)) list.push({ at, edge: e });
    }
    for (const { id, at } of roads.nodes) if (g.road(at) > 14) list.push({ id, at });
    return list;
  };
  function addNode(id: string, at: Point) {
    roads = { ...roads, nodes: [...roads.nodes, { id, at }] };
    return id;
  }
  function junction({ at, id, edge: e }: Target) {
    if (id) return id;
    if (e) {
      const cut = e.guide.indexOf(at), node = addNode(newNode(), at);
      paths.push({ ...e, id: newEdge(), from: node, guide: e.guide.slice(cut + 1) });
      e.to = node;
      e.guide = e.guide.slice(0, cut);
      return node;
    }
    const joined = nodeAt(roads, at, `trail-n${serial + 1}`, 0);
    if (joined.graph !== roads) serial++;
    roads = joined.graph;
    return joined.node;
  }
  function append(site: PlannedLandmark, walk: Walk) {
    const points = walk.points;
    let from = junction(walk.target);
    if (!roads.nodes.some(n => n.id === site.id)) addNode(site.id, site.at);
    const parts = Math.ceil((points.length - 1) / 119);
    let end = points.length - 1;
    for (let i = 1; i <= parts; i++) {
      const start = Math.round((points.length - 1) * (1 - i / parts));
      const to = start ? addNode(newNode(), points[start]!) : site.id;
      paths.push({ id: newEdge(), from, to, roadClass: "path", guide: points.slice(start + 1, end).reverse() });
      from = to;
      end = start;
    }
  }

  const phase = (site: PlannedLandmark) => request.seed * .71 + site.at[0] * .03 + site.at[1] * .05;
  function connect(site: PlannedLandmark) {
    if (!g.clear(site.at, 2)) return false;
    const list = targets(), gap = trailGap(), water = shore(g, site);
    const angle = phase(site);
    let walk: Walk | undefined;
    if (water) {
      const arms = [1, -1].map(sign => bank(g, site.at, water.gap, sign, water.count))
        .sort((a, b) => length(b) - length(a));
      for (const arm of arms) {
        if (length(arm.slice(0, -1)) < water.min) continue;
        walk = approach(g, limits, gap, list, arm, angle, 125);
        if (walk) {
          append(site, walk);
          const other = arms.find(a => a !== arm)!;
          if (other.length >= 4) {
            const back = approach(g, limits, trailGap(), targets().filter(t => distance(t.at, site.at) > 40
              && distance(t.at, walk!.target.at) > 50), other.slice(0, 7), -angle, 140);
            if (back) append(site, back);
          }
          break;
        }
      }
    } else {
      walk = approach(g, limits, gap, list, [site.at], angle, 235);
      if (walk) append(site, walk);
    }
    if (!walk) return false;
    sites.push({ site, cost: walk.cost });
    return true;
  }

  function loops() {
    const pairs = sites.flatMap((a, i) => sites.slice(i + 1).map(b => ({ a, b, d: distance(a.site.at, b.site.at) })));
    const paired = new Set<string>();
    const side = request.bounds.max[0] - request.bounds.min[0];
    for (const { a, b, d } of pairs.sort((a, b) => a.d - b.d)) {
      const limit = 1.8 * (a.cost + b.cost);
      if (d > Math.min(limit, side * .42) || paired.has(a.site.id) || paired.has(b.site.id)) continue;
      if (paths.some(e => [e.from, e.to].includes(a.site.id) && [e.from, e.to].includes(b.site.id))) continue;
      // A road cutting the chord generally separates two different faces.
      if (sample([a.site.at, b.site.at], 12).some(p => g.road(p) < 7)) continue;
      const walk = approach(g, limits, trailGap(), [b.site], [a.site.at], phase(a.site), 155);
      if (!walk || walk.cost > limit) continue;
      append(a.site, walk);
      paired.add(a.site.id);
      paired.add(b.site.id);
    }
  }
  return { g, connect, loops, graph: (): PathGraph => ({ nodes: roads.nodes, edges: [...roads.edges, ...paths] }) };
}

export function planPathNetwork(request: PathNetworkRequest): PlannedPaths {
  const planner = trailPlanner(request, request.limits), notes: string[] = [];
  for (const site of request.landmarks) {
    if (!planner.connect(site)) notes.push(`No walkable approach to ${site.id}.`);
  }
  if (wooded(request.cover)) planner.loops();
  return { graph: planner.graph(), notes };
}
