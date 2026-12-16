/** Places worth walking to, on the same unprotected surface as the roads. */
import type { BridgeRiver } from "./bridges.ts";
import type { WorldPoint } from "./normalize.ts";
import { trailPlanner, wooded } from "./pathNetwork.ts";
import type { CoverName, Landform } from "./randomWorld.ts";
import { resolveRoadClass } from "./roadClass.ts";
import { sample } from "./roadNetworkGraph.ts";
import { distance, mix } from "./roadNetworkGrid.ts";
import { networkSites, type RoadGraph } from "./settlementNetwork.ts";
import type { SiteLandscape } from "./settlementSite.ts";

export type LandmarkKind = "summit" | "viewpoint" | "lakeshore" | "riverside" | "clearing";
export interface LandmarkRequest {
  bounds: { min: WorldPoint; max: WorldPoint };
  /** Road edge band in metres. */
  band: number;
  /** Carved heights and distance to the actual ocean waterline, without the road setback. */
  land: SiteLandscape;
  lakes: readonly { polygon: readonly WorldPoint[]; surface: number }[];
  rivers: readonly BridgeRiver[];
  graph: RoadGraph;
  settlements: readonly { at: WorldPoint; core: number }[];
  landform: Landform;
  cover?: CoverName;
  seed: number;
}
export interface PlannedLandmark {
  id: string;
  kind: LandmarkKind;
  at: WorldPoint;
  /** View direction, clockwise from north. */
  facingDeg?: number;
}

type Ground = ReturnType<typeof trailPlanner>["g"];
type Candidate = { at: WorldPoint; kind: LandmarkKind; score: number; facing?: number };

const priorities: Record<Landform, LandmarkKind[]> = {
  mountains: ["summit", "viewpoint", "lakeshore", "riverside", "clearing"],
  hills: ["summit", "viewpoint", "lakeshore", "clearing", "riverside"],
  plain: ["lakeshore", "riverside", "clearing", "viewpoint", "summit"],
  valley: ["riverside", "viewpoint", "lakeshore", "summit", "clearing"],
  island: ["lakeshore", "viewpoint", "summit", "clearing", "riverside"],
  coast: ["lakeshore", "viewpoint", "riverside", "summit", "clearing"],
};

function slope({ h }: Ground, [x, z]: WorldPoint) {
  return Math.hypot(h([x + 4, z]) - h([x - 4, z]), h([x, z + 4]) - h([x, z - 4])) / 8;
}

function ray([x, z]: WorldPoint, degrees: number, r: number): WorldPoint {
  const a = degrees * Math.PI / 180;
  return [x + r * Math.sin(a), z - r * Math.cos(a)];
}

// Look across a 100 degree fan. A distant low valley behind a nearer
// ridge does not give a view, nor does an entirely flat horizon.
function view(g: Ground, p: WorldPoint, facing: number, { min, max }: LandmarkRequest["bounds"]) {
  const eye = g.h(p) + 1.65;
  for (let angle = -50; angle <= 50; angle += 10) {
    for (const r of [25, 55, 95, 140, 200, 260, 330, 400]) {
      const q = ray(p, facing + angle, r);
      if (q[0] < min[0] || q[1] < min[1] || q[0] > max[0] || q[1] > max[1]) return false;
      if (eye - g.h(q) < Math.min(5, r * .03)) return false;
    }
  }
  return true;
}

function highPoint(g: Ground, start: WorldPoint, step: number) {
  let p = start;
  for (let size = step / 2; size > 1; size /= 2) {
    const base = p;
    for (let i = 0; i < 8; i++) {
      const q = ray(base, i * 45, size);
      if (g.h(q) > g.h(p)) p = q;
    }
  }
  const h = g.h(p);
  let drop = 0, saddle = Infinity;
  for (let angle = 0; angle < 360; angle += 22.5) {
    if (g.h(ray(p, angle, 8)) > h + .1 || g.h(ray(p, angle, 30)) > h) return;
    const relief = h - Math.min(g.h(ray(p, angle, 75)), g.h(ray(p, angle, 145)));
    saddle = Math.min(saddle, relief);
    drop += relief / 16;
  }
  if (saddle > 1.5 && drop > 6) return { at: p, prominence: saddle * .6 + drop * .4 };
}

export function planLandmarks(request: LandmarkRequest): PlannedLandmark[] {
  if (!request.graph.edges.length) return [];
  const { bounds: { min, max }, band, landform, settlements, land } = request;
  const { g, connect } = trailPlanner(request, resolveRoadClass(null, "path"));
  const side = Math.sqrt((max[0] - min[0]) * (max[1] - min[1]));
  const count = Math.max(1, Math.min(24, Math.round(side / (landform === "mountains" ? 420 : 350))));
  const gap = Math.max(70, side / Math.sqrt(count) * (landform === "mountains" || side < 1500 ? .21 : .31));
  const candidates: Candidate[] = [];
  let state = request.seed ^ 0x5f272a61;
  const random = () => ((state = Math.imul(state, 1664525) + 1013904223) >>> 0) / 4294967296;
  const suitable = (p: WorldPoint, road: number) => g.road(p) >= road && g.clear(p, 3)
    && settlements.every(s => distance(p, s.at) >= s.core + 60) && !land.floods?.(...p);
  const rugged = landform === "mountains" || landform === "valley";
  const starts = networkSites(request.graph).filter((s, i) => (rugged || i % 2 === 0) && g.clear(s.at, 2))
    .map(({ at }) => ({ at, h: g.h(at) }));
  if (!starts.length) return [];
  function offer(at: WorldPoint, kind: LandmarkKind, value: number, facing?: number) {
    const priority = 4 - priorities[landform].indexOf(kind);
    // Prefer an outing to the foot of a ridge over a much longer ascent
    // to an equally good spot. Do not reward being right beside a road.
    const h = g.h(at);
    let effort = Infinity, approach = starts[0]!;
    for (const start of starts) {
      const d = Math.max((start.at[0] - at[0]) ** 2 + (start.at[1] - at[1]) ** 2, 25 * (h - start.h) ** 2);
      if (d < effort) { effort = d; approach = start; }
    }
    effort = Math.sqrt(effort);
    // On steep maps two nearby points of the same height can face
    // each other across a deep gully. Probe the intervening slope.
    if (rugged && effort < 350) {
      const mid = g.h(mix(at, approach.at, .5));
      effort += 7 * Math.max(0, Math.max(Math.abs(mid - h), Math.abs(mid - approach.h)) - .11 * distance(at, approach.at));
    }
    const score = priority * .55 + Math.min(1.5, value) + random() * .55
      - (rugged ? Math.max(0, effort - 120) / 80 : Math.max(0, effort - 190) / 120);
    candidates.push({ at, kind, score, ...(facing !== undefined ? { facing } : {}) });
  }

  // Probe banks separately: a dry strip can easily fit between two terrain samples.
  const waterSite = (p: WorldPoint, river: boolean, bend: number) => {
    const d = river ? g.river(p) : Math.min(g.lake(p), g.sea(p));
    if (d < 6 || d > 11 || !suitable(p, 25)) return;
    const grade = slope(g, p);
    if (grade > .24 || g.lakes.some(l => l.gap(p) < 12 && g.h(p) <= l.surface)) return;
    offer(p, river ? "riverside" : "lakeshore", 1 - grade * 4 + bend + (g.road(p) - 25) / 180);
  };
  const banks = [
    ...request.rivers.map(({ points, halfWidth }) => ({ points, halfWidth, river: true })),
    ...request.lakes.map(({ polygon }) => ({ points: [...polygon, polygon[0]!], halfWidth: 0, river: false })),
  ];
  for (const bank of banks) {
    const { halfWidth, river } = bank;
    const points = sample([...bank.points], side < 1500 ? 5 : 9);
    for (let i = 1; i < points.length - 1; i++) {
      const p = points[i]!;
      const a = points[Math.max(0, i - 2)]!, b = points[Math.min(points.length - 1, i + 2)]!;
      const d = distance(a, b);
      if (!d) continue;
      const bend = river ? Math.min(.7, 8 * ((distance(a, p) + distance(b, p)) / d - 1)) : 0;
      for (const sign of [1, -1]) {
        const s = sign * (halfWidth + 8.5) / d;
        waterSite([p[0] + s * (b[1] - a[1]), p[1] - s * (b[0] - a[0])], river, bend);
      }
    }
  }
  if (land.shore && (landform === "coast" || landform === "island")) {
    const pitch = Math.max(16, side / 125);
    for (let x = min[0] + band; x <= max[0] - band; x += pitch) {
      for (let z = min[1] + band; z <= max[1] - band; z += pitch) {
        const d = g.sea([x, z]);
        if (d >= 6 && d <= 11) waterSite([x, z], false, 0);
      }
    }
  }

  const step = rugged ? Math.max(24, side / 72) : Math.max(45, side / 65);
  const width = Math.floor((max[0] - min[0] - 2 * band) / step);
  const depth = Math.floor((max[1] - min[1] - 2 * band) / step);
  if (width <= 0 || depth <= 0) return [];
  const x0 = min[0] + band + step * random(), z0 = min[1] + band + step * random();
  const points = Array.from({ length: width * depth }, (_, i): WorldPoint =>
    [x0 + i % width * step, z0 + Math.floor(i / width) * step]);
  const heights = points.map(g.h);
  for (const [i, p] of points.entries()) {
    if (!suitable(p, 60)) continue;
    const h = heights[i]!;
    let peak = true, drop = 0, facing = 0;
    for (let angle = 0; angle < 360; angle += 45) {
      const a = angle * Math.PI / 180, u = Math.round(Math.sin(a)), v = -Math.round(Math.cos(a));
      if (i % width + u < 0 || i % width + u >= width || !(h > heights[i + u + v * width]!)) peak = false;
      const k = Math.round(135 / step);
      if (i % width + k * u < 0 || i % width + k * u >= width) continue;
      const delta = (h - heights[i + k * (u + v * width)]!) / Math.hypot(u, v);
      if (delta > drop) { drop = delta; facing = angle; }
    }
    if (peak) {
      const top = highPoint(g, p, step);
      if (top && suitable(top.at, 60)) offer(top.at, "summit", top.prominence / 17);
    }
    if (drop <= 7 && (!wooded(request.cover) || g.road(p) <= 80)) continue;
    const grade = slope(g, p);
    if (grade < .245 && drop > 7) offer(p, "viewpoint", drop / 40 - grade, facing);
    if (wooded(request.cover) && grade < .135 && g.road(p) > 80 && Math.min(g.sea(p), g.lake(p), g.river(p)) > 45)
      offer(p, "clearing", 1 - 6 * grade);
  }

  // Narrow benches can sit between grid rows on a mountainside.
  // Look across the road for some flat woodland on the same shelf.
  if (wooded(request.cover) && rugged) {
    for (let i = 1; i < starts.length; i += 2) {
      const { at, h } = starts[i]!, before = starts[i - 1]!.at;
      const angle = Math.atan2(at[1] - before[1], at[0] - before[0]) * 180 / Math.PI;
      for (const sign of [-1, 1]) {
        const p = ray(at, angle, sign * (84 + random() * 45));
        if (!suitable(p, 80) || Math.min(g.river(p), g.lake(p), g.sea(p)) < 45 || Math.abs(g.h(p) - h) > 25) continue;
        const grade = slope(g, p);
        if (grade < .15) offer(p, "clearing", 1 - 6 * grade);
      }
    }
  }

  const result: PlannedLandmark[] = [], used = new Map<LandmarkKind, number>();
  const misses = new Map<LandmarkKind, number>();
  let failed = 0, views = 0;
  while (result.length < count && failed < (rugged ? 10 + 2 * count : 12)) {
    let best = -Infinity, pick: Candidate | undefined;
    for (const candidate of candidates) {
      const { at, kind, score } = candidate;
      if (score === -Infinity || (kind === "viewpoint" && views >= 60)) continue;
      let near = gap * 3;
      for (const site of result) near = Math.min(near, distance(site.at, at));
      if (near < gap) continue;
      // Reserve an occasional close pair for a circuit through the trees.
      const pair = wooded(request.cover) && result.length % 4 === 2;
      const spread = pair ? -.72 * near / gap : .77 * near / gap;
      const rank = score + spread - 1.55 * (used.get(kind) ?? 0) - .8 * Math.min(4, misses.get(kind) ?? 0);
      if (rank > best) { best = rank; pick = candidate; }
    }
    if (!pick) break;
    pick.score = -Infinity;
    const { at, kind, facing } = pick;
    if (facing !== undefined && (++views > 60 || !view(g, at, facing, request.bounds))) continue;
    const site = { id: `landmark-${result.length + 1}`, at, kind, ...(facing !== undefined ? { facingDeg: facing } : {}) };
    if (!connect(site)) {
      failed++;
      misses.set(kind, (misses.get(kind) ?? 0) + 1);
      for (const other of candidates) if (other.kind === kind && distance(other.at, at) < 80) other.score = -Infinity;
      continue;
    }
    used.set(kind, (used.get(kind) ?? 0) + 1);
    result.push(site);
  }
  // A ridge can exhaust the search budget. Try the remaining benches
  // with a gentle direct approach before giving up on this part of the map.
  if (rugged && result.length < count) {
    let tries = 0;
    for (const { at, kind, score } of candidates.sort((a, b) => b.score - a.score)) {
      if (result.length >= count || tries >= 8) break;
      if (score === -Infinity || (kind !== "clearing" && kind !== "summit")
        || result.some(site => distance(site.at, at) < gap)) continue;
      const start = starts.find(s => distance(s.at, at) < 170 && Math.abs(g.h(at) - s.h) < 25);
      if (!start) continue;
      const probes = sample([at, start.at], 12);
      let y = g.h(at);
      if (probes.some(p => {
        const h = g.h(p), rise = Math.abs(h - y);
        y = h;
        return rise > 3.5;
      })) continue;
      const site = { id: `landmark-${result.length + 1}`, at, kind };
      tries++;
      if (connect(site)) result.push(site);
    }
  }
  return result;
}
