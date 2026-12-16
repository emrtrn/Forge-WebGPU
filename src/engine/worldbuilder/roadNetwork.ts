/** Search for a collector circuit on the natural ground before adding any cross roads. */
import type { BridgeRiver } from "./bridges.ts";
import type { WorldPoint } from "./normalize.ts";
import type { CoverName, Landform } from "./randomWorld.ts";
import { area, assess, fits, grade, length, sample, separated, smooth, subdivide } from "./roadNetworkGraph.ts";
import { circuit, distance, networkGrid, search, stamp, type Grid } from "./roadNetworkGrid.ts";
import { circumradius } from "./route.ts";
import type { SiteLandscape } from "./settlementSite.ts";

export type NetworkRoadClass = "collector" | "local" | "track";
export interface RoadNetworkRequest {
  bounds: { min: WorldPoint; max: WorldPoint };
  land: SiteLandscape;
  rivers: readonly BridgeRiver[];
  landform: Landform;
  cover?: CoverName;
  seed: number;
  limits: Record<NetworkRoadClass, { maxSlopeDeg: number; minTurnRadius: number; width: number }>;
}
export interface PlannedRoadNetwork {
  band: number;
  nodes: { id: string; at: WorldPoint }[];
  edges: { id: string; from: string; to: string; roadClass: NetworkRoadClass; guide: WorldPoint[] }[];
  notes: string[];
}

export function roadEdgeBand({ min, max }: RoadNetworkRequest["bounds"]): number {
  return Math.max(96, Math.min(320, .08 * Math.min(max[0] - min[0], max[1] - min[1])));
}

interface Road {
  cls: NetworkRoadClass;
  points: WorldPoint[];
}

function split(grid: Grid, ring: WorldPoint[], nodes: Set<WorldPoint>) {
  const roads: Road[] = [];
  const n = ring.length - 1;
  const cuts = ring.slice(0, n).flatMap((p, i) => nodes.has(p) ? [i] : []);
  if (!cuts.length) cuts.push(0);
  cuts.push(cuts[0]! + n);
  for (let i = 1; i < cuts.length; i++) {
    const start = cuts[i - 1]!, end = cuts[i]!;
    const parts = Math.ceil((end - start) / 119);
    let a = start;
    for (let j = 1; j <= parts; j++) {
      let b = start + Math.round((end - start) * j / parts);
      const preferred = b;
      while (b < end && grid.river[grid.index(ring[b % n]!)]! < 21 && b - a < 119) b++;
      if (b < end && grid.river[grid.index(ring[b % n]!)]! < 21) {
        while (b > a + 1 && grid.river[grid.index(ring[b % n]!)]! < 21) b--;
      }
      if (b - a > 119 || end - b > (parts - j) * 119) b = preferred;
      const points = Array.from({ length: b - a + 1 }, (_, k) => ring[(a + k) % n]!);
      roads.push({ cls: "collector", points });
      a = b;
    }
  }
  for (let i = roads.length - 1; i > 0; i--) {
    const a = roads[i - 1]!, b = roads[i]!;
    if (!nodes.has(b.points[0]!) && a.points.length + b.points.length <= 121) {
      a.points.push(...b.points.slice(1));
      roads.splice(i, 1);
    }
  }
  return roads;
}

function pieces(edges: Road[], junctions: Set<WorldPoint>) {
  const roads: Road[] = [];
  for (const e of edges) {
    let start = 0;
    for (let i = 1; i < e.points.length; i++) if (junctions.has(e.points[i]!)) {
      roads.push({ cls: e.cls, points: e.points.slice(start, i + 1) });
      start = i;
    }
  }
  return roads;
}

// Splitting one face leaves most spans unchanged. Cache only within
// one circuit, where an ordered pair of endpoints identifies a span.
type Grades = Map<WorldPoint, Map<WorldPoint, ReturnType<typeof grade>>>;
function quality(grid: Grid, roads: Road[], cache?: Grades) {
  let steep = 0, total = 0, peak = 0;
  for (const { points, cls } of roads) {
    const a = points[0]!, b = points.at(-1)!;
    const cached = cls === "collector" ? cache?.get(a)?.get(b) : undefined;
    const m = cached ?? grade(grid, points, cls);
    if (cache && cls === "collector" && !cached) {
      if (!cache.has(a)) cache.set(a, new Map());
      cache.get(a)!.set(b, m);
    }
    if (cls !== "track") {
      steep += m.steep;
      total += length(points);
    }
    peak = Math.max(peak, m.peak);
  }
  return { bad: steep / total, peak };
}

function thresholds(grid: Grid) {
  const f = grid.request.landform;
  return {
    target: { plain: .45, hills: .35, mountains: .20, island: .45, coast: .30, valley: .65 }[f],
    peak: f === "mountains" ? 1.8 : 1.6,
    bad: f === "mountains" ? .20 : f === "plain" || f === "island" ? .05 : .1,
    gap: grid.side > 1500 ? 90 : 60,
  };
}

function ringSize(grid: Grid, line: WorldPoint[]) {
  const zs = line.map(p => p[1]);
  return grid.request.landform === "valley" ? (Math.max(...zs) - Math.min(...zs)) / (grid.south - grid.north) : area(line) / grid.area;
}

function collector(grid: Grid) {
  const { target, peak, bad, gap } = thresholds(grid);
  let best = Infinity, ring: WorldPoint[] = [];
  if (!grid.cells.length) return ring;
  const hard = grid.request.landform === "mountains" || grid.request.landform === "coast";
  const attempts = grid.side > 3000 ? 4 : hard ? (grid.side < 1500 ? 36 : 16) : grid.request.landform === "island" ? 9 : 5;
  for (let k = 0; k < attempts; k++) {
    const raw = circuit(grid, k);
    if (raw.length < 10) continue;
    const line = smooth(grid, raw, "collector");
    if (!line.length) continue;
    const size = ringSize(grid, line);
    const m = assess(grid, line, "collector");
    if (m.invalid || !separated(line, gap + 4)) continue;
    // A closed guide must stay smooth at the seam and still split into
    // at least three distinct spans on a map with no feasible cross road.
    let dense = subdivide(subdivide(line));
    while (dense.length < 250) dense = subdivide(dense);
    const radius = grid.request.limits.collector.minTurnRadius;
    if (dense.slice(1).some((p, i) => circumradius(dense[i - 1] ?? dense.at(-2)!, dense[i]!, p) < radius * .91)) continue;
    const roads = split(grid, dense, new Set());
    const g = quality(grid, roads);
    const score = Math.max(0, g.peak - peak + .025) * 5 + Math.max(0, g.bad - bad + .01) * 8 + Math.max(0, target - size) * 10
      - size * .35 + g.bad + Math.max(0, m.peak - peak) * .35;
    if (!Number.isFinite(g.peak) || !fits(grid, dense)) continue;
    if (score < best) {
      best = score;
      ring = dense;
      if (size >= target && g.peak < peak - .01 && g.bad < bad) break;
    }
  }
  if (!ring.length) {
    // Shrink to the largest dry pocket when the wider searches cannot
    // get round an inlet or through the neck connecting two regions.
    const [x, z] = grid.centre;
    for (let r = grid.radius - 4; r >= grid.request.limits.collector.minTurnRadius; r *= .88) {
      const circle = Array.from({ length: 252 }, (_, i): WorldPoint => {
        const a = i * Math.PI / 126;
        return [x + Math.cos(a) * r, z + Math.sin(a) * r];
      });
      circle.push(circle[0]!);
      if (!assess(grid, circle, "collector").invalid) return circle;
    }
  }
  return ring;
}

function spine(grid: Grid): Road[] {
  if (!grid.radius) return [];
  const [x, z] = grid.centre;
  let best: WorldPoint[] = [];
  for (let i = 0; i < 24; i++) {
    const a = i * Math.PI / 24;
    const walk = (sign: number) => {
      const line: WorldPoint[] = [grid.centre];
      for (let j = 1; j <= 59; j++) {
        const t = j * sign * Math.min(50, Math.max(3, grid.side / 110));
        const p: WorldPoint = [x + Math.cos(a) * t, z + Math.sin(a) * t];
        if (!fits(grid, [line.at(-1)!, p]) || grid.past(p) < 15) break;
        line.push(p);
      }
      return line;
    };
    const line = walk(-1).reverse().concat(walk(1).slice(1));
    if (line.length > Math.max(1, best.length) && !assess(grid, line, "track").invalid) best = line;
  }
  return best.length ? [{ cls: "track", points: best }] : [];
}

// Split one face at a time. A chord has to leave room for both new
// faces and approach both junctions across the existing road.
function links(grid: Grid, ring: WorldPoint[]) {
  const { gap, peak, bad } = thresholds(grid);
  const { side, points, index, spacing, request } = grid;
  const minArea = side > 1500 ? 26000 : 13000;
  const junctions = new Set<WorldPoint>();
  const added: Road[] = [];
  const faces = [ring.slice(0, -1)];
  const large = side > 3000;
  const budget = large ? 12 : side < 1500 ? 2 : request.landform === "plain" ? 6 : 4;
  let main = split(grid, ring, junctions);
  const cache: Grades = new Map();
  let current = quality(grid, main, cache);
  const margin = new Float32Array(points.length).fill(gap * 1.5);
  stamp(grid, margin, ring, gap * 1.5);
  for (let pass = 0; pass < budget && faces.length;) {
    faces.sort((a, b) => area([...b, b[0]!]) - area([...a, a[0]!]));
    const face = faces.shift()!, n = face.length;
    const sites: number[] = [];
    for (let i = 0; i < n; i++) {
      const p = face[i]!;
      if (grid.river[index(p)]! < 38 || !grid.open[index(p)]) continue;
      if (sites.length && distance(p, face[sites.at(-1)!]!) < Math.max(55, spacing / 8, side / 65)) continue;
      if ([...junctions].some(v => distance(p, v) < gap * 1.6)) continue;
      sites.push(i);
    }
    const cumulative = [0];
    for (let i = 0; i < n; i++) cumulative.push(cumulative[i]! + distance(face[i]!, face[(i + 1) % n]!));
    const routes: { a: number; b: number; score: number }[] = [];
    for (const a of sites) for (const b of sites) {
      if (a >= b) continue;
      const p = face[a]!, q = face[b]!, d = distance(p, q);
      if (d < Math.min(.42 * spacing, side * .21)) continue;
      const cosine = (i: number) => {
        const l = face[(i + n - 2) % n]!, r = face[(i + 2) % n]!;
        return Math.abs((l[0] - r[0]) * (p[0] - q[0]) + (l[1] - r[1]) * (p[1] - q[1])) / (distance(l, r) * d);
      };
      const angle = Math.max(cosine(a), cosine(b));
      if (angle > .8) continue;
      const arc = cumulative[b]! - cumulative[a]!;
      const short = Math.min(arc, cumulative[n]! - arc);
      if (short < d * 1.32) continue;
      const score = short / d + short / side - angle * .8 - Math.abs(grid.h[index(p)]! - grid.h[index(q)]!) * 4 / d;
      routes.push({ a, b, score });
    }
    for (const { a, b } of routes.sort((l, r) => r.score - l.score).slice(0, large ? 2 : !added.length ? 22 : 6)) {
      const p = face[a]!, q = face[b]!, weights = grid.buffers.weights.fill(0);
      for (const i of grid.cells) {
        const v = points[i]!;
        if (margin[i]! < gap + 8 - grid.step) {
          const range = ((margin[i]! + grid.step) / .68) ** 2;
          if ((v[0] - p[0]) ** 2 + (v[1] - p[1]) ** 2 > range && (v[0] - q[0]) ** 2 + (v[1] - q[1]) ** 2 > range) continue;
        }
        weights[i] = 1 + Math.max(0, 1 - margin[i]! / (gap * 1.5)) * 1.5;
      }
      const path = search(grid, index(p), index(q), weights, undefined, true);
      if (path.length < 4 || length(path) > 1.45 * distance(p, q)) continue;
      path[0] = p; path[path.length - 1] = q;
      const line = smooth(grid, path, "local");
      if (line.length < 3 || line.length > 120) continue;
      const m = assess(grid, line, "local");
      if (m.invalid || m.tight) continue;
      const ok = (i: number, dest: WorldPoint) => {
        const v = face[i]!;
        return [face[(i + n - 1) % n]!, face[(i + 1) % n]!].every(u =>
          (dest[0] - v[0]) * (u[0] - v[0]) + (dest[1] - v[1]) * (u[1] - v[1]) < .8 * distance(v, u) * distance(v, dest));
      };
      if (!ok(a, line[1]!) || !ok(b, line.at(-2)!)) continue;
      if (sample(line, 8).some(v => margin[index(v)]! < Math.min(.55 * Math.min(distance(v, p), distance(v, q)), gap + 8) - grid.step * .8)) continue;
      const left = face.slice(a, b + 1).concat(line.slice(1, -1).reverse());
      const right = face.slice(b).concat(face.slice(0, a + 1), line.slice(1, -1));
      const sizes = [left, right].map(l => area([...l, l[0]!]));
      if (Math.min(...sizes) < minArea || Math.abs(sizes[0]! + sizes[1]! - area([...face, face[0]!])) > 1) continue;
      // A local must meet a local or collector at both ends.
      const cls = m.peak > 1.38 || m.bad > .09 ? "track" : "local";
      const branch: Road = { cls, points: line };
      const nodes = new Set([...junctions, p, q]);
      const next = split(grid, ring, nodes);
      if (added.some(r => r.cls === "track" && (r.points.includes(p) || r.points.includes(q)))) branch.cls = "track";
      const g = quality(grid, [...next, ...pieces([...added, branch], nodes)], cache);
      if (g.peak > Math.max(peak, current.peak) || g.bad > Math.max(bad, current.bad)) continue;
      current = g;
      main = next;
      junctions.add(p); junctions.add(q);
      added.push(branch);
      stamp(grid, margin, line, gap * 1.5);
      faces.push(left, right);
      pass++;
      break;
    }
  }
  return [...main, ...pieces(added, junctions)];
}

export function planRoadNetwork(request: RoadNetworkRequest): PlannedRoadNetwork {
  const band = roadEdgeBand(request.bounds);
  const grid = networkGrid(request, band);
  const notes: string[] = [];
  const nodes: PlannedRoadNetwork["nodes"] = [], edges: PlannedRoadNetwork["edges"] = [];
  const ring = collector(grid);
  const roads = ring.length ? links(grid, ring) : spine(grid);
  if (ring.length) {
    const g = quality(grid, roads);
    const goal = thresholds(grid);
    if (ringSize(grid, ring) < goal.target) notes.push("Steep slopes or water limited the extent of the main road.");
    if (g.bad > goal.bad || g.peak > goal.peak) notes.push("Some climbs need more cutting or filling than planned.");
  } else {
    notes.push(roads.length ? "The open ground is too narrow for a loop. A single road follows the land."
      : "No dry ground is open to a road.");
  }
  if (roads.length) {
    const ids = new Map<WorldPoint, string>();
    const node = (at: WorldPoint) => {
      if (!ids.has(at)) {
        const id = `net-n${nodes.length + 1}`;
        ids.set(at, id);
        nodes.push({ id, at });
      }
      return ids.get(at)!;
    };
    for (const { points, cls } of roads) {
      edges.push({ id: `net-e${edges.length + 1}`, from: node(points[0]!), to: node(points.at(-1)!), roadClass: cls, guide: points.slice(1, -1) });
    }
  }
  return { band, nodes, edges, notes };
}
