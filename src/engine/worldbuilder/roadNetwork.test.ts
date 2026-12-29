import { strict as assert } from "node:assert";
import { test } from "vitest";
import { bridgeRoute, BRIDGE_MAX_SPAN } from "./bridges.ts";
import { cellCenter, gridSpecForBounds } from "./field.ts";
import type { WorldPoint } from "./normalize.ts";
import { LANDFORMS, randomWorldBrief, type Landform, type WorldSize } from "./randomWorld.ts";
import { resolveRoadClass } from "./roadClass.ts";
import { planRoadNetwork, roadEdgeBand, type PlannedRoadNetwork, type RoadNetworkRequest } from "./roadNetwork.ts";
import { circumradius, LAKE_ROAD_CLEARANCE } from "./route.ts";
import { siteLandscape } from "./settlementSite.ts";
import { ISLAND_FORMS, type IslandForm } from "./islandShape.ts";
import { briefWorldBounds, normalizeWorldBrief } from "./worldBrief.ts";

const limits = {
  collector: resolveRoadClass(null, "collector"),
  local: resolveRoadClass(null, "local"),
  track: resolveRoadClass(null, "track"),
};

function world(size: WorldSize, landform: Landform, seed: number, islandForm?: IslandForm, lakes = 1): RoadNetworkRequest {
  const raw = randomWorldBrief({
    id: "test", name: "Test", size, landform, seed, mountainHeight: "medium", settlements: [], islandForm,
    rivers: landform === "island" ? 0 : 1, lakes,
  });
  const { brief, issues } = normalizeWorldBrief(raw.brief);
  assert(brief, issues.join(", "));
  const bounds = briefWorldBounds(brief), { min, max } = bounds;
  const base = siteLandscape(brief), { terrain } = base;
  const rivers = terrain.courses.map(({ points, width }) => ({ points, halfWidth: width / 2 }));
  const height = (x: number, z: number) => terrain.height(Math.max(min[0], Math.min(max[0], x)), Math.max(min[1], Math.min(max[1], z)));
  const land = { ...base, height, ...(landform === "island" ? { shore: (x: number, z: number) => base.shore!(x, z) - 60 } : {}) };
  return { bounds, land, rivers, limits, seed, landform };
}

type Edge = PlannedRoadNetwork["edges"][number];
const distance = (a: WorldPoint, b: WorldPoint) => Math.hypot(a[0] - b[0], a[1] - b[1]);
const blend = (a: WorldPoint, b: WorldPoint, t: number): WorldPoint =>
  [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];

function graph(edges: Edge[], nodes: string[], skip?: Edge) {
  const seen = new Set([nodes[0]!]);
  for (const v of seen) for (const e of edges) {
    if (e === skip) continue;
    if (v === e.from) seen.add(e.to);
    if (v === e.to) seen.add(e.from);
  }
  assert.equal(seen.size, nodes.length, skip ? `collector cut at ${skip.id}` : "disconnected");
}

function landMeasures(q: RoadNetworkRequest, net: PlannedRoadNetwork, lines: WorldPoint[][]) {
  const { min, max } = q.bounds;
  const step = 10;
  const spec = gridSpecForBounds(q.bounds, step), w = spec.width;
  const h = new Float64Array(w * spec.depth).fill(NaN);
  for (let i = 0; i < h.length; i++) {
    const [x, z] = cellCenter(spec, i % w, Math.floor(i / w));
    if (Math.min(x - min[0], z - min[1], max[0] - x, max[1] - z) < net.band) continue;
    if ((q.land.lake?.(x, z) ?? Infinity) < LAKE_ROAD_CLEARANCE || (q.land.shore?.(x, z) ?? Infinity) < LAKE_ROAD_CLEARANCE + limits.collector.width / 2) continue;
    h[i] = q.land.height(x, z);
  }
  const seen = new Set<number>();
  let biggest: number[] = [];
  const grade = Math.tan(limits.track.maxSlopeDeg * Math.PI / 180);
  for (let start = 0; start < h.length; start++) {
    if (!Number.isFinite(h[start]) || seen.has(start)) continue;
    const component = [start];
    seen.add(start);
    for (const i of component) for (const dx of [-1, 0, 1]) for (const dz of [-1, 0, 1]) {
      const j = i + dx + dz * w;
      if (!seen.has(j) && Math.abs(h[i]! - h[j]!) <= grade * step * Math.hypot(dx, dz)) {
        seen.add(j);
        component.push(j);
      }
    }
    if (component.length > biggest.length) biggest = component;
  }
  const reach = .6 * { plain: 520, hills: 600, mountains: 800, valley: 550, island: 550 }[q.landform];
  // Compare each cell centre with the road segments directly.
  const coverage = biggest.filter(i => {
    const [x, z] = cellCenter(spec, i % w, Math.floor(i / w));
    return lines.some(line => {
      for (let j = 1; j < line.length; j++) {
        const a = line[j - 1]!, b = line[j]!;
        if (Math.abs(x - a[0]) > reach + 60 || Math.abs(z - a[1]) > reach + 60) continue;
        const dx = b[0] - a[0], dz = b[1] - a[1];
        const t = Math.min(1, Math.max(0, ((x - a[0]) * dx + (z - a[1]) * dz) / (dx * dx + dz * dz)));
        if ((x - a[0] - t * dx) ** 2 + (z - a[1] - t * dz) ** 2 <= reach ** 2) return true;
      }
      return false;
    });
  }).length / biggest.length;
  return { coverage, area: biggest.length * step * step };
}

function faces(lines: WorldPoint[][]) {
  const outgoing = new Map<WorldPoint, WorldPoint[][]>();
  const bearing = (l: WorldPoint[]) => Math.atan2(l[1]![1] - l[0]![1], l[1]![0] - l[0]![0]);
  for (const line of lines) for (const path of [line, line.slice().reverse()]) {
    const p = path[0]!;
    if (!outgoing.has(p)) outgoing.set(p, []);
    outgoing.get(p)!.push(path);
  }
  for (const list of outgoing.values()) list.sort((a, b) => bearing(a) - bearing(b));
  const areas: number[] = [];
  const seen = new Set<WorldPoint[]>();
  for (const list of outgoing.values()) for (const start of list) {
    if (seen.has(start)) continue;
    let line = start, area = 0;
    while (!seen.has(line)) {
      seen.add(line);
      for (let i = 1; i < line.length; i++) {
        const a = line[i - 1]!, b = line[i]!;
        area += a[0] * b[1] - b[0] * a[1];
      }
      const next = outgoing.get(line.at(-1)!)!;
      line = next[(next.findIndex(p => p[1] === line.at(-2)) + 1) % next.length]!;
    }
    areas.push(Math.abs(area) / 2);
  }
  return areas;
}

function along(line: WorldPoint[], at: number) {
  for (let i = 1; i < line.length; i++) {
    const a = line[i - 1]!, b = line[i]!, d = distance(a, b);
    if (at <= d) return blend(a, b, at / d);
    at -= d;
  }
  return line.at(-1)!;
}

function geometry(net: PlannedRoadNetwork, lines: WorldPoint[][], small: boolean) {
  const ring = lines.filter((_, i) => net.edges[i]!.roadClass === "collector");
  for (const { at } of net.nodes) {
    const incident = lines.filter(l => l[0] === at || l.at(-1) === at);
    const out = (l: WorldPoint[]) => l[0] === at ? l : l.slice().reverse();
    const main = incident.filter(l => ring.includes(l)).map(out);
    if (main.length) {
      assert.equal(main.length, 2);
      const a = along(main[0]!, 30), b = along(main[1]!, 30);
      const dot = (a[0] - at[0]) * (b[0] - at[0]) + (a[1] - at[1]) * (b[1] - at[1]);
      assert(dot <= Math.cos(100 * Math.PI / 180) * distance(a, at) * distance(b, at), "deflection");
    }
    if (incident.length === 2) {
      const [a, b] = incident.map(out);
      assert(a!.length + b!.length - 1 > 120 || net.edges[lines.indexOf(incident[0]!)]!.roadClass !== net.edges[lines.indexOf(incident[1]!)]!.roadClass, "redundant node");
      assert(circumradius(a![1]!, at, b![1]!) >= .9 * limits.collector.minTurnRadius, "node radius");
    }
  }
  assert(Math.min(...faces(lines)) >= (small ? 12000 : 25000), "face");
  const samples = lines.map(l => {
    const n = Math.ceil(l.slice(1).reduce((s, p, i) => s + distance(p, l[i]!), 0) / 5);
    return Array.from({ length: n }, (_, i) => along(l, i * 5));
  });
  for (const [i, line] of lines.entries()) for (const [j, other] of lines.entries()) {
    const shared = i === j ? [] : [line[0]!, line.at(-1)!].filter(p => p === other[0] || p === other.at(-1));
    let run = 0;
    const gap = small ? 60 : 90;
    for (const [k, p] of samples[i]!.entries()) {
      const near = shared.every(v => distance(p, v) > (small ? 100 : 150)) && samples[j]!.some((v, t) =>
        (i !== j || Math.abs(k - t) > 80) && Math.abs(p[0] - v[0]) < gap && distance(p, v) < gap);
      run = near ? run + 5 : 0;
      assert(run <= 120, "parallels");
    }
  }
  return faces(ring)[0]!;
}

type Segment = { a: WorldPoint; b: WorldPoint; edge: Edge };
function intersects({ a, b }: Segment, { a: c, b: d }: Segment) {
  const cross = (p: WorldPoint, q: WorldPoint, r: WorldPoint) =>
    (q[0] - p[0]) * (r[1] - p[1]) - (q[1] - p[1]) * (r[0] - p[0]);
  for (const k of [0, 1] as const) {
    if (Math.max(a[k], b[k]) < Math.min(c[k], d[k]) || Math.max(c[k], d[k]) < Math.min(a[k], b[k])) return false;
  }
  if (a === c || a === d || b === c || b === d) {
    const p = a === c || a === d ? a : b;
    const q = p === a ? b : a, r = p === c ? d : c;
    return Math.abs(cross(p, q, r)) < 1e-7 && distance(q, r) < Math.max(distance(p, q), distance(p, r));
  }
  return cross(a, b, c) * cross(a, b, d) <= 0 && cross(c, d, a) * cross(c, d, b) <= 0;
}

function steepLength(line: WorldPoint[], height: RoadNetworkRequest["land"]["height"], slope: number, max: { peak: number }, decks: Set<number>) {
  let h = height(...line[0]!), steep = 0, walked = 0;
  for (let i = 1; i < line.length; i++) {
    const a = line[i - 1]!, b = line[i]!, d = distance(a, b);
    if (decks.has(i)) { walked = 0; h = height(...b); continue; }
    let start = 0;
    while (start < d) {
      const step = Math.min(20 - walked, d - start);
      start += step;
      walked += step;
      if (walked < 20 && (i < line.length - 1 || start < d)) continue;
      const y = height(...blend(a, b, start / d));
      max.peak = Math.max(max.peak, Math.atan(Math.abs(y - h) / walked) * 180 / Math.PI / slope);
      if (Math.abs(y - h) > walked * Math.tan(slope * Math.PI / 180)) steep += walked;
      h = y;
      walked = 0;
    }
  }
  return steep;
}

function check(request: RoadNetworkRequest, net: PlannedRoadNetwork) {
  const { land, bounds: { min, max }, rivers } = request;
  const { nodes, edges, band } = net;
  const at = new Map(nodes.map(n => [n.id, n.at]));
  assert(edges.length >= 3);
  assert.equal(at.size, nodes.length);
  assert.equal(new Set(edges.map(e => e.id)).size, edges.length);
  graph(edges, [...at.keys()]);
  for (const n of at.keys()) assert(edges.filter(e => e.from === n || e.to === n).length >= 2, n);
  for (const e of edges.filter(e => e.roadClass === "local")) for (const n of [e.from, e.to]) {
    assert(edges.some(r => r !== e && r.roadClass !== "track" && (r.from === n || r.to === n)), "local ends on track");
  }
  const ring = edges.filter(e => e.roadClass === "collector");
  const hubs = [...new Set(ring.flatMap(e => [e.from, e.to]))];
  assert(ring.length > 0);
  for (const e of ring) graph(ring, hubs, e);

  const km = { collector: 0, local: 0, track: 0 };
  const segments: Segment[] = [];
  const strips = new Map<number, { point: WorldPoint; edge: Edge }[]>();
  const lines: WorldPoint[][] = [], maxGrade = { peak: 0 };
  let steep = 0;
  for (const e of edges) {
    const line = [at.get(e.from)!, ...e.guide, at.get(e.to)!];
    assert(line.length <= 120 && e.from !== e.to);
    const cls = request.limits[e.roadClass];
    lines.push(line);
    const xs = line.map(p => p[0]), zs = line.map(p => p[1]);
    const x0 = Math.min(...xs), x1 = Math.max(...xs), z0 = Math.min(...zs), z1 = Math.max(...zs);
    const nearby = rivers.flatMap(({ points, halfWidth }) => {
      const pad = halfWidth + 15;
      let l = points.length, r = -1;
      for (let i = 1; i < points.length; i++) {
        const a = points[i - 1]!, b = points[i]!;
        if (Math.min(a[0], b[0]) > x1 + pad || Math.max(a[0], b[0]) < x0 - pad ||
          Math.min(a[1], b[1]) > z1 + pad || Math.max(a[1], b[1]) < z0 - pad) continue;
        l = Math.min(i - 1, l); r = i;
      }
      return r < 0 ? [] : [{ points: points.slice(l, r + 1), halfWidth }];
    });
    const bridges = bridgeRoute(line, nearby, land.height, e.id);
    assert.deepEqual(bridges.warnings, []);
    for (const span of bridges.spans) assert(span.length <= BRIDGE_MAX_SPAN);
    for (const span of bridges.spans) for (const river of rivers) {
      assert(distance(blend(bridges.points[span.start]!, bridges.points[span.start + 1]!, .5), river.points[0]!) >= 80, "source");
    }
    const over = steepLength(bridges.points, land.height, cls.maxSlopeDeg, maxGrade, new Set(bridges.spans.map(s => s.start + 1)));
    if (e.roadClass !== "track") steep += over;
    let length = 0;
    for (let i = 1; i < line.length; i++) {
      const a = line[i - 1]!, b = line[i]!, d = distance(a, b);
      assert(d > 0 && d <= 60.001);
      if (i > 1) assert(circumradius(line[i - 2]!, a, b) >= .9 * cls.minTurnRadius, e.id);
      const leg = { a, b, edge: e };
      for (const s of segments) if (intersects(s, leg)) assert.fail(`${e.id} intersects ${s.edge.id}`);
      segments.push(leg);
      const n = Math.ceil(d / 2);
      for (let j = 0; j <= n; j++) {
        const point = blend(a, b, j / n);
        const [x, z] = point;
        assert(Math.min(x - min[0], max[0] - x, z - min[1], max[1] - z) >= band + 1);
        assert((land.lake?.(x, z) ?? Infinity) >= LAKE_ROAD_CLEARANCE);
        const shore = land.shore?.(x, z) ?? Infinity;
        assert(shore >= LAKE_ROAD_CLEARANCE + cls.width / 2);

        // Test the full road widths outside the shared junction footprint.
        const key = Math.floor(x / 10) + 10000 * Math.floor(z / 10);
        for (const row of [-10000, 0, 10000]) for (const col of [-1, 0, 1]) {
          for (const other of strips.get(key + row + col) ?? []) {
            const o = other.edge;
            if (o === e || distance(point, other.point) >= (cls.width + limits[o.roadClass].width) / 2) continue;
            assert([e.from, e.to].some(n => (o.from === n || o.to === n) && distance(at.get(n)!, point) <= 25),
              `${e.id} overlaps ${o.id}`);
          }
        }
        if (!strips.has(key)) strips.set(key, []);
        strips.get(key)!.push({ point, edge: e });
      }
      length += d;
    }
    km[e.roadClass] += length / 1000;
  }
  const landStats = landMeasures(request, net, lines);
  const area = geometry(net, lines, max[0] - min[0] < 1500);
  const z = lines.flatMap((l, i) => edges[i]!.roadClass === "collector" ? l.map(p => p[1]) : []);
  const size = request.landform === "valley" ? (Math.max(...z) - Math.min(...z)) / (max[1] - min[1] - 2 * band) : area / landStats.area;
  return { size, coverage: landStats.coverage, grade: 1 - steep / (1000 * (km.collector + km.local)), peak: maxGrade.peak, ratio: 4 * Math.PI * area / (km.collector * 1000) ** 2, ...km };
}

function boundaries(q: RoadNetworkRequest, net: PlannedRoadNetwork) {
  const { min, max } = q.bounds;
  const at = new Map(net.nodes.map(n => [n.id, n.at]));
  assert(net.edges.length > 0);
  assert.equal(net.band, roadEdgeBand(q.bounds));
  if (net.edges.length === 1) {
    assert.equal(net.notes.length, 1);
    assert.match(net.notes[0]!, /single road/);
  } else {
    graph(net.edges, [...at.keys()]);
    for (const n of at.keys()) assert(net.edges.filter(e => e.from === n || e.to === n).length >= 2);
  }
  for (const e of net.edges) {
    const line = [at.get(e.from)!, ...e.guide, at.get(e.to)!];
    assert(e.from !== e.to && line.length <= 120);
    for (let i = 1; i < line.length; i++) {
      const a = line[i - 1]!, b = line[i]!, n = Math.ceil(distance(a, b));
      assert(n > 0);
      for (let k = 0; k <= n; k++) {
        const [x, z] = blend(a, b, k / n);
        assert(Math.min(x - min[0], z - min[1], max[0] - x, max[1] - z) >= net.band + 1, "band");
        assert((q.land.shore?.(x, z) ?? Infinity) >= LAKE_ROAD_CLEARANCE + limits[e.roadClass].width / 2, "shore");
        assert((q.land.lake?.(x, z) ?? Infinity) >= LAKE_ROAD_CLEARANCE, "lake");
      }
    }
  }
}

for (const size of ["1km", "2km"] as const) for (const landform of LANDFORMS) {
  test(`${size} ${landform} circuits on finished ground`, () => {
    const shapes: number[] = [];
    let crossed = 0;
    for (const seed of size === "1km" ? [1, 2] : [1, 2, 3, 11]) {
      const request = world(size, landform, seed);
      const net = planRoadNetwork(request);
      const m = check(request, net);
      shapes.push(m.ratio);
      assert(m.size >= { plain: .45, hills: .35, mountains: .2, valley: .6, island: .45 }[landform], `seed ${seed} extent ${m.size}`);
      assert(m.coverage >= (landform === "mountains" || landform === "valley" ? .5 : .75), `seed ${seed} coverage ${m.coverage}`);
      const cut = net.notes.some(note => note.startsWith("Some climbs"));
      assert(m.grade >= (landform === "mountains" ? .75 - (cut ? .01 : 0) : landform === "plain" || landform === "island" ? .95 : .9), `seed ${seed} grade ${m.grade}`);
      // The planner says so where the river leaves no gentler way.
      assert(m.peak <= (cut ? 2.1 : landform === "mountains" ? 1.8 : 1.6), `seed ${seed} peak ${m.peak}`);
      if (m.local + m.track > 0) crossed += 1;
      if (landform === "hills" || landform === "mountains") assert(net.notes.length <= Number(cut) || size === "1km" && landform === "mountains", net.notes.join("; "));
      else assert.deepEqual(net.notes, []);
      if (seed === 1) {
        assert.deepEqual(planRoadNetwork(request), net);
        assert.notDeepEqual(planRoadNetwork({ ...request, seed: seed + 1 }), net);
      }
    }
    // The river parts some mountains where no road gets across the middle.
    if (size === "2km") assert(crossed >= (landform === "mountains" ? 3 : 4), `${crossed} of 4 have a cross road`);
    if (size === "2km" && landform === "plain") {
      assert(shapes.filter(v => v <= .8).length >= 3);
      assert(Math.max(...shapes) - Math.min(...shapes) > .08, "distinct outlines");
    }
  }, 90000);
}

for (const landform of LANDFORMS) test(`${landform} inset on every leg without lakes`, () => {
  for (const seed of [11, 14, 15, 16]) {
    const request = world("2km", landform, seed, undefined, 0);
    boundaries(request, planRoadNetwork(request));
  }
}, 90000);

for (const size of ["1km", "2km"] as const) for (const form of ISLAND_FORMS) {
  test(`${size} ${form} leaves room for the sandy shore`, () => {
    for (let seed = 1; seed <= (size === "1km" ? 6 : 3); seed++) {
      const request = world(size, "island", seed, form);
      const net = planRoadNetwork(request);
      boundaries(request, net);
      if (size === "2km") assert(net.edges.length >= 3);
    }
  }, 60000);
}

test("a narrow spit has one road, open sea has none", () => {
  const q: RoadNetworkRequest = {
    bounds: { min: [-512, -512], max: [512, 512] }, landform: "island", seed: 7, limits, rivers: [],
    land: { height: () => 0, shore: (x) => 43 - Math.abs(x) },
  };
  const net = planRoadNetwork(q);
  boundaries(q, net);
  assert.equal(net.edges.length, 1);
  const bar = { ...q, land: { height: () => 0, shore: (x: number) => 27 - Math.abs(x - 28) } };
  boundaries(bar, planRoadNetwork(bar));
  assert.equal(planRoadNetwork({ ...q, land: { height: () => 0, shore: () => 0 } }).edges.length, 0);
});

test("a flat square has a collector ring around its lake", () => {
  const request: RoadNetworkRequest = {
    bounds: { min: [-512, -512], max: [512, 512] }, seed: 9, landform: "plain", rivers: [], limits,
    land: { height: () => 0, lake: (x, z) => Math.max(0, Math.hypot(x, z) - 250) },
  };
  const net = planRoadNetwork(request);
  assert.equal(net.band, 96);
  assert.equal(roadEdgeBand({ min: [0, 0], max: [2048, 3000] }), 163.84);
  assert.equal(roadEdgeBand({ min: [0, 0], max: [16384, 16384] }), 320);
  check(request, net);
  const at = new Map(net.nodes.map(n => [n.id, n.at]));
  let hits = 0;
  for (const e of net.edges.filter(e => e.roadClass === "collector")) {
    const line = [at.get(e.from)!, ...e.guide, at.get(e.to)!];
    for (let i = 1; i < line.length; i++) {
      const a = line[i - 1]!, b = line[i]!;
      if ((a[1] > 0) !== (b[1] > 0) && blend(a, b, -a[1] / (b[1] - a[1]))[0] > 0) hits++;
    }
  }
  assert.equal(hits % 2, 1);
});
