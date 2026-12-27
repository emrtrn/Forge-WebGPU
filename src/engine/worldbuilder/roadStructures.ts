// PRI.10c. Sample the unbaked ground along each road, then clip continuous runs back to their segments.
import { splineToPolyline, type ForgeLandscapeSplineSegment, type RoadCulvertMouth } from "../terrain/landscape.ts";
import { BRIDGE_RAIL } from "../terrain/bridgeLayout.ts";
import { roadBankReach } from "../terrain/roadDitch.ts";
import type { TerrainSpline } from "../terrain/terrainTypes.ts";
import { sourcesWithin, type DistanceSource } from "./field.ts";
import { streetLines, waterSources } from "./masks.ts";
import type { WorldPoint } from "./normalize.ts";
import type { DitchRequest } from "./roadDitches.ts";
import { oceanLandDistance } from "./island.ts";

const sides = [-1, 1] as const;
/** A barrier stops this far before a deck, and comes in to the line of a modelled bridge's railing over this length before that, metres. */
const DECK_GAP = 1, DECK_TAPER = 10;
type Side = typeof sides[number];

/** What the roads' surroundings must leave alone: lots and pads, reserved land, water. */
export function roadsideLimits(input: DitchRequest) {
  const { generated, protectedRegions } = input.recipe;
  const lots = sourcesWithin([...generated.parcels, ...generated.pads].map(({ polygon }) => ({ kind: "polygon", polygon })));
  const protectedLand = sourcesWithin(protectedRegions.map(({ min, max }) =>
    ({ kind: "polygon", polygon: [min, [max[0], min[1]], max, [min[0], max[1]]] })));
  const wet = sourcesWithin(waterSources(input).sources);
  const water = (p: WorldPoint, reach: number) => wet(p, reach) || !!input.ocean && oceanLandDistance(input.ocean, ...p) <= reach;
  return { lots, protectedLand, water };
}

function clearance(input: DitchRequest) {
  const { lots, protectedLand, water } = roadsideLimits(input);
  const roads = streetLines(input).lines.map(({ id, points, halfWidths, roadClass }) => ({
    id, trail: roadClass === "path" || roadClass === "track", source: { kind: "polyline", points, radii: halfWidths } satisfies DistanceSource,
  }));
  return (road: TerrainSpline) => {
    const others = roads.filter(r => r.id !== road.id);
    const junction = sourcesWithin(others.filter(r => !r.trail).map(r => r.source));
    const trail = sourcesWithin(others.filter(r => r.trail).map(r => r.source));
    const entrances = sourcesWithin((road.entrances ?? []).map(({ position, width }) =>
      ({ kind: "point", position: [position[0], position[2]], radius: width / 2 })));
    return (p: WorldPoint, pipe = false) => {
      if (junction(p, 5)) return "junction";
      if (trail(p, 1)) return "trail";
      if (entrances(p, 1)) return "entrance";
      if (lots(p, pipe ? 0 : 6)) return "parcel";
      if (protectedLand(p, 0)) return "protected";
      if (water(p, pipe ? 25 : 0)) return "water";
      return "";
    };
  };
}

// At most a metre per interval, including every segment boundary. Keep arc distance for the run rules.
export function roadStations(road: TerrainSpline, natural: DitchRequest["natural"]) {
  const pieces = splineToPolyline(road);
  const lengths = new Map<ForgeLandscapeSplineSegment, number>();
  const spans = pieces.map(({ segment, start, end }) => {
    const [x, , z] = start.position, dx = end.position[0] - x, dz = end.position[2] - z;
    const length = Math.hypot(dx, dz), before = lengths.get(segment) ?? 0;
    lengths.set(segment, before + length);
    return { segment, start, end, x, z, dx, dz, length, before };
  });
  let distance = 0;
  const cells = spans.flatMap(({ segment, start, end, x, z, dx, dz, length, before }) => {
    const halfAt = (t: number) => (start.width + (end.width - start.width) * t) / 2;
    const total = lengths.get(segment)!, count = Math.ceil(length), step = length / count;
    return Array.from({ length: count }, (_, i) => {
      const t = (i + 0.5) / count, mix = (a: number, b: number) => a + (b - a) * t;
      const half = halfAt(t), bank = half + mix(start.falloff, end.falloff);
      const level = mix(start.position[1], end.position[1]);
      const point = (out: number): WorldPoint => [x + dx * t + dz / length * out, z + dz * t - dx / length * out];
      const ground = (out: number) => natural(...point(out));
      const at = distance + step / 2;
      distance += step;
      return { segment, total, step, at, half, firstHalf: halfAt(i / count), lastHalf: halfAt((i + 1) / count), bank, level, point, ground, centre: ground(0),
        from: (before + i * step) / total, to: i + 1 === count && before + length === total ? 1 : (before + (i + 1) * step) / total,
        bridge: segment.deform?.enabled === false || !!segment.deck };
    });
  });
  const bridges = cells.filter(c => c.bridge);
  for (const c of cells) if (!c.bridge) c.bridge = bridges.some(b => Math.abs(c.at - b.at) - (c.step + b.step) / 2 < DECK_GAP - 1e-6);
  return cells;
}

/** How far out a barrier stands at `at`, `half` being the road's half width there. */
function barrierLine(cells: readonly { segment: ForgeLandscapeSplineSegment; at: number; step: number }[]) {
  const rails = cells.flatMap(({ segment: { deck }, at, step }) => deck?.style ? [{ at, reach: step / 2 + DECK_GAP, line: deck.width / 2 + BRIDGE_RAIL }] : []);
  return (at: number, half: number): { offset: number; tapers: boolean } => {
    let past = DECK_TAPER, line = 0;
    for (const rail of rails) {
      const distance = Math.max(0, Math.abs(at - rail.at) - rail.reach);
      if (distance < past) [past, line] = [distance, rail.line];
    }
    const own = half - 0.35;
    return { offset: past < DECK_TAPER ? line + (own - line) * past / DECK_TAPER : own, tapers: past < DECK_TAPER };
  };
}

export type RoadStation = ReturnType<typeof roadStations>[number];
type Cell = RoadStation;
type Block = ReturnType<ReturnType<typeof clearance>>;
const startOf = (c: Cell) => c.at - c.step / 2;
const endOf = (c: Cell) => c.at + c.step / 2;

/** Whether a point beside cell `index` lies in the road itself, on the inside of a hairpin tighter than the road is wide. */
function inBend(cells: Cell[], index: number, out: number): boolean {
  const [x, z] = cells[index]!.point(out);
  for (const step of sides) for (let i = index + step; cells[i] && Math.abs(cells[i]!.at - cells[index]!.at) < 60; i += step) {
    const c = cells[i]!, [cx, cz] = c.point(0);
    if (Math.hypot(x - cx, z - cz) < c.half - 1) return true;
  }
  return false;
}

function placeSide(cells: Cell[], barrier: ReturnType<typeof barrierLine>, side: Side, track: boolean, local: boolean, block: Block, refused: Map<string, number>) {
  const samples = cells.map(c => {
    const outer = c.ground(side * c.bank), far = track ? null : c.ground(side * (c.half + 5));
    return { cut: outer === null ? Infinity : outer - c.level, drop: far === null ? 0 : c.level - far, wall: false };
  });
  for (const kind of ["wall", "barrier"] as const) {
    const wall = kind === "wall";
    if (!wall && track) continue;
    const gap = wall ? 10 : 16, minimum = wall ? 12 : 16;
    const values = samples.map(({ cut, drop, wall: occupied }, i) => {
      const c = cells[i]!, offset = c.half - (wall ? 0 : 0.35);
      const wanted = wall ? (Number.isFinite(cut) ? cut : 0) : drop;
      const reason = c.bridge ? "bridge" : !wall && (occupied || cut >= 0) ? "bank" :
        (wall ? wanted > 0.6 : cut < 0) ? block(c.point(side * offset)) || (inBend(cells, i, side * offset) ? "bend" : "") : "";
      return { wanted, reason, height: Math.min(3, cut), active: !reason && wanted > (wall ? 1 : 1.8) };
    });
    // Join shoulders of the same run without ever crossing a clearance break.
    for (let i = 0; i < cells.length;) {
      if (values[i]!.active) { i++; continue; }
      const first = i;
      while (i < cells.length && !values[i]!.active) i++;
      if (!first || i === cells.length || startOf(cells[i]!) - startOf(cells[first]!) >= gap) continue;
      const between = values.slice(first, i);
      if (between.every(v => !v.reason && (!wall || v.wanted > 0.6))) for (const v of between) v.active = true;
    }
    for (let i = 0; i < cells.length;) {
      if (!values[i]!.active) { i++; continue; }
      const first = i;
      while (i < cells.length && values[i]!.active) i++;
      if (endOf(cells[i - 1]!) - startOf(cells[first]!) < minimum - 1e-6 || !values.slice(first, i).some(v => v.wanted > 2.5)) continue;
      // Limit the grade in both directions. Each segment shares its end height with the next.
      const heights = wall ? values.slice(first, i).map(v => v.height) : [];
      if (wall) {
        heights.push(0.4);
        heights[0] = 0.4;
        for (let j = 1; j < heights.length; j++) heights[j] = Math.min(heights[j]!, heights[j - 1]! + 0.35 * cells[first + j - 1]!.step);
        for (let j = heights.length - 2; j >= 0; j--) heights[j] = Math.min(heights[j]!, heights[j + 1]! + 0.35 * cells[first + j]!.step);
      }
      for (let j = first; j < i;) {
        const a = j, segment = cells[j]!.segment;
        // A single long authored leg still needs interior heights between its two low tips.
        while (j < i && cells[j]!.segment === segment) {
          if (wall) samples[j]!.wall = true;
          j++;
          if (wall && cells[a]!.total > 12 && j - a >= 4) break;
          if (!wall && j < i && barrier(cells[j]!.at, 0).tapers !== barrier(cells[a]!.at, 0).tapers) break;
        }
        const last = cells[j - 1]!, line = (at: number, half: number) => wall ? half : barrier(at, half).offset;
        (segment.structures ??= []).push({ kind, side, style: wall ? "stone" : local ? "timber" : "steel",
          span: [cells[a]!.from, last.to], offset: [line(startOf(cells[a]!), cells[a]!.firstHalf), line(endOf(last), last.lastHalf)],
          ...(wall ? { height: [heights[a - first]!, heights[j - first]!] as [number, number] } : {}) });
      }
    }
    for (let i = 0; i < values.length;) {
      if (values[i]!.reason === "bank" || values[i]!.wanted <= 2.5 || !values[i]!.reason) { i++; continue; }
      const first = i;
      while (i < values.length && values[i]!.wanted > 2.5 && values[i]!.reason && values[i]!.reason !== "bank") i++;
      if (endOf(cells[i - 1]!) - startOf(cells[first]!) >= 12 - 1e-6) for (let j = first; j < i; j++) {
        // A bridge has its own railing.
        if (values[j]!.reason === "bridge") continue;
        const key = kind + " refused for " + values[j]!.reason;
        refused.set(key, (refused.get(key) ?? 0) + cells[j]!.step);
      }
    }
  }
}

function mouth(c: Cell, side: Side): RoadCulvertMouth {
  let low = c.half, high = c.half + roadBankReach(c.segment, side, (c.from + c.to) / 2, c.bank - c.half);
  for (let i = 0; i < 12; i++) {
    const mid = (low + high) / 2;
    if ((c.ground(mid * side) ?? c.level) < c.level) low = mid;
    else high = mid;
  }
  return { offset: high, level: (c.ground(high * side) ?? c.level) - c.level };
}

function culverts(cells: Cell[], block: Block) {
  const candidates = cells.flatMap((c, i) => {
    const floor = c.centre;
    if (floor === null || c.bridge || c.level - floor < 1.5) return [];
    let left = false, right = false;
    for (const dir of [-1, 1]) for (let j = i + dir; cells[j] && Math.abs(cells[j]!.at - c.at) <= 40; j += dir) {
      const y = cells[j]!.centre;
      if (y === null) continue;
      if (y < floor) return [];
      if (y >= floor + 1) {
        if (dir < 0) left = true;
        else right = true;
      }
    }
    if (!left || !right || block(c.point(0), true)) return [];
    const slopes = sides.map(side => {
      const y = c.ground(side * c.bank), far = c.ground(side * (c.half + 12));
      return y === null || far === null || c.level - y < 1.5 || block(c.point(side * c.bank), true) ? NaN : far - y;
    });
    return slopes[0]! * slopes[1]! <= 0 ? [c] : [];
  });
  const chosen: Cell[] = [];
  for (const c of candidates.sort((a, b) => (b.level - b.centre!) - (a.level - a.centre!))) {
    if (chosen.some(other => Math.abs(other.at - c.at) < 120)) continue;
    chosen.push(c);
    (c.segment.culverts ??= []).push({ at: (c.from + c.to) / 2, mouths: [mouth(c, -1), mouth(c, 1)] });
  }
}

/** The class of a road that gets structures and painted slopes; undefined for any other spline. */
export function structureClasses({ recipe }: DitchRequest) {
  const classes = new Map(recipe.plan.roadGraph.edges.map(edge => [edge.id, edge.roadClass]));
  return (road: TerrainSpline): "collector" | "local" | "track" | undefined => {
    const cls = classes.get(recipe.generatedBy.splines[road.id]?.edge ?? "");
    return road.coordinateSpace === "world" && (cls === "collector" || cls === "local" || cls === "track") ? cls : undefined;
  };
}

export function withRoadStructures(input: DitchRequest, splines: readonly TerrainSpline[]): { splines: TerrainSpline[]; warnings: string[] } {
  const classOf = structureClasses(input);
  const obstacles = clearance(input), warnings: string[] = [];
  const roads = splines.map(road => {
    const cls = classOf(road);
    if (!cls) return road;
    const copy = { ...road, segments: road.segments.map(segment => ({ ...segment })) };
    for (const segment of copy.segments) {
      delete segment.structures;
      delete segment.culverts;
    }
    const cells = roadStations(copy, input.natural), block = obstacles(road), line = barrierLine(cells), refused = new Map<string, number>();
    for (const side of sides) placeSide(cells, line, side, cls === "track", cls === "local", block, refused);
    culverts(cells, block);
    if (refused.size) warnings.push("roads: " + road.id + " " + [...refused].map(([why, length]) => Math.round(length) + " m " + why).join(", "));
    return copy;
  });
  return { splines: roads, warnings };
}
