// Ported from Forge WebGL engine/worldbuilder/randomWater.ts @ forge-webgl-final (04b5fb23); docs/PORT_LOG.md §2.
/**
 * Random rivers and lakes (RANDOM_WORLD_PLAN step 3), added to a random world
 * brief on a separate random stream before random roads and settlements.
 * Callers supplying existing sites receive the original clearance checks.
 *
 * The first river crosses the map, from one side to the opposite one, through
 * a pass in the boundary ridge at each end (user decision 2026-12-28). Where
 * the ground has no such way, it rises inside the map and still leaves it.
 * Further rivers run into the first. Lakes keep off the rivers: they fill
 * natural basins, and any still missing are carved on gentle ground.
 *
 * Pure and deterministic; dependency-free.
 */
import { CellHeap } from "./cellHeap.ts";
import { createBriefTerrain, LAKE_SURFACE_DEPTH, LAKE_TRANSITION, WATER_BANK, WATER_BED_MARGIN } from "./briefTerrain.ts";
import { rimWidth } from "./edgeRim.ts";
import { lakeDistance, naturalLake, planLake, roundLake, type RandomLake } from "./randomLakes.ts";
import type { WorldPoint } from "./normalize.ts";
import { briefGate, gatePlaces, gatePoint, gateScore, openGate, type GatePlace } from "./rimGates.ts";
import { courseAcross, type CrossingEnd } from "./riverCrossing.ts";
import { briefToWorld, briefWorldBounds, normalizeWorldBrief, type BriefRimGate, type BriefWater, type WorldBrief } from "./worldBrief.ts";
import { worldToMetric } from "./metricFrame.ts";
import { gradientNoise } from "./noise.ts";
import { oceanLandDistance } from "./island.ts";
import { centreline, RIVER_REACH, riverProfiles, type RiverLine } from "./riverCourse.ts";

const SMALL_RIVER = { width: 6, bedDepth: 2, surfaceDepth: 0.9 } as const;
const MEDIUM_RIVER = { width: 8, bedDepth: 2.2, surfaceDepth: 1 } as const;
const LARGE_RIVER = { width: 10, bedDepth: 2.5, surfaceDepth: 1.1 } as const;
/** River width, bed and water depth by world size, metres; 4 km and larger share the largest river. */
export const RIVER_SIZES = { "1km": SMALL_RIVER, "2km": MEDIUM_RIVER, "4km": LARGE_RIVER, "8km": LARGE_RIVER, "16km": LARGE_RIVER } as const;
/** Lake shore radius range by world size, metres; 4 km and larger share the largest. */
export const LAKE_RADII = { "1km": [80, 140], "2km": [110, 220], "4km": [150, 320], "8km": [150, 320], "16km": [150, 320] } as const;
/** Shares of the wanted radius a lake tries, largest first, where the full one does not fit; 0 is the smallest lake. */
const FIT_SCALES = [1, 0.8, 0.65, 0.5, 0.35, 0] as const;
/** Lake bed depth below its surface, metres. */
export const RANDOM_LAKE_DEPTH = 4;
/**
 * Water keeps this far from a settlement's centre: `share` of its radius plus
 * `river` (or `lake`), metres. The site selector counts flat ground within
 * 200 m of a river (100 m of a lake) as flood-prone (`siteSelection.ts`), so a
 * settlement needs most of that between it and the water. Among mountains and
 * in a valley the ground climbs from the river at once (`mountainRiver`).
 */
export const SETTLEMENT_WATER_GAP = { share: 0.5, river: 170, mountainRiver: 60, lake: 100 };
/**
 * Most the ground may rise round a lake's shore, metres: the level is set by the
 * ring's lowest point. If no lake fits, try 12 m and grade the higher bank.
 */
export const LAKE_RING_RISE = 6;
/** Rivers do not reach the map edge this close to a road leaving it, metres. */
export const EXIT_GAP = 80;

export type RandomWaterSize = keyof typeof RIVER_SIZES;

/** Most rivers, and most lakes, a random world of this size asks for: more leave a 1 km world no room for settlements. */
export const maxRandomWater = (size: RandomWaterSize): number => (size === "1km" ? 1 : 3);

export interface RandomWaterOptions {
  rivers: number;
  lakes: number;
  seed: number;
  size: RandomWaterSize;
  /** Every lake's shallow shore shelf (the ground cover's, `randomWorld.ts`); none: the bed falls from the shore. */
  shelf?: { width: number; depth: number };
}

/** Cells along each side of the drainage grid: about `GRID_CELL` metres each, within these limits. */
const GRID_MIN = 128;
const GRID_MAX = 384;
const GRID_CELL = 16;
/** A river's cell path is averaged over this far each way, metres. */
const SMOOTH_REACH = 60;
/** River line points are about this far apart, metres. */
const LINE_STEP = 24;
/** Deepest cut of a river's course into the ground, metres. */
const MAX_CUT = 14;
/** Water hangs over ground this much lower beside it, metres, this far from its middle (from, to). */
const HANG_DROP = 3;
const HANG_REACH = [12, 30] as const;
/** Share of its length a river across the map may hang over a hillside: gladly, and at most. Past that it is no valley. */
const HANG_EASY = 0.08;
const HANG_MOST = 0.2;
/** Cuts allowed to the ways drawn across the map, metres, until one hangs no more than gladly: a deep cut parts the land. */
const CROSSING_CUTS = [4, 7, 10, ...Array<number>(6).fill(MAX_CUT)] as const;
/** Even where less would do, a course may cut this deep to keep to its valley, metres. */
const EASY_CUT = 3;
/** Tightest bend, in river widths: on a slope a sharper one lets the river's own bed below undercut its inner bank. */
const BEND_RADIUS = 3;
/** A river enters and leaves the ridge's passes straight, from this share of the ridge's width inside it. */
const GATE_REACH = 0.25;
/** A metre dug in a pass costs a river this many metres of course. */
const DIG_COST = 20;
/** Falls and all, a river that rises inside the map cuts no deeper than this, metres. */
const MAX_STEEP_CUT = 22;
/** Passes tried for a river that rises inside the map. */
const GATE_TRIES = 6;
/**
 * What the course of a river rising inside the map may ask of the ground, tried in turn until enough rivers are
 * found: the deepest cut out of a basin (metres), the least length (share of the map) and how high it starts
 * (share of the open ground below it).
 */
const COURSES = [
  { cut: 8, length: 0.4, above: 0.65 },
  { cut: MAX_CUT, length: 0.4, above: 0.65 },
  { cut: MAX_CUT, length: 0.25, above: 0.4 },
] as const;
/** Sources drawn for each river; the gentlest course wins. */
const SOURCE_DRAWS = 6;
/** A pit this deep counts as a basin, metres. */
const PIT_DEPTH = 0.3;

type Raw = Record<string, unknown>;
type WaterEntry = Omit<BriefWater, "source">;

function random(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let mixed = Math.imul(state ^ (state >>> 15), state | 1);
    mixed ^= mixed + Math.imul(mixed ^ (mixed >>> 7), mixed | 61);
    return ((mixed ^ (mixed >>> 14)) >>> 0) / 4294967296;
  };
}

interface Course {
  line: WorldPoint[];
  points: WorldPoint[];
  bounds: { left: number; right: number; top: number; bottom: number };
}

/** Where a course ends: a pass through the ridge, or another river. */
interface Ends { from?: GatePlace; to?: GatePlace; joins?: number }

/** Which way the ground drains: the cell each one runs to, and what the water has to fill on its way. */
interface Drainage {
  filled: Float64Array;
  down: Int32Array;
  length: Float64Array;
  done: Uint8Array;
  order: number[];
}

const distance = (a: WorldPoint, b: WorldPoint): number => Math.hypot(a[0] - b[0], a[1] - b[1]);

function nearCourse(course: Course, x: number, z: number, gap: number): boolean {
  const { left, right, top, bottom } = course.bounds;
  return x >= left - gap && x <= right + gap && z >= top - gap && z <= bottom + gap
    && course.points.some(([rx, rz]) => (rx - x) ** 2 + (rz - z) ** 2 < gap ** 2);
}

function samples(line: WorldPoint[]): WorldPoint[] {
  return line.flatMap((a, i) => {
    const b = line[i + 1];
    if (!b) return [a];
    const steps = Math.max(1, Math.ceil(distance(a, b) / 2));
    return Array.from({ length: steps }, (_, k): WorldPoint =>
      [a[0] + (b[0] - a[0]) * k / steps, a[1] + (b[1] - a[1]) * k / steps]);
  });
}

/** Draws in every bend tighter than `radius`, metres; the ends stay. */
function easeBends(points: WorldPoint[], radius: number): void {
  for (let pass = 0, tight = true; tight && pass < 200; pass += 1) {
    tight = false;
    for (let k = 1; k < points.length - 1; k += 1) {
      const [a, b, c] = [points[k - 1]!, points[k]!, points[k + 1]!];
      const [ux, uz, vx, vz] = [b[0] - a[0], b[1] - a[1], c[0] - b[0], c[1] - b[1]];
      const turn = Math.abs(Math.atan2(ux * vz - uz * vx, ux * vx + uz * vz));
      if (turn * radius <= (Math.hypot(ux, uz) + Math.hypot(vx, vz)) / 2) continue;
      points[k] = [(a[0] + 2 * b[0] + c[0]) / 4, (a[1] + 2 * b[1] + c[1]) / 4];
      tight = true;
    }
  }
}

export interface RandomWater {
  water: Raw[];
  /** The rivers' passes through the boundary ridge, for its brief; none without a ridge or a river. */
  gates?: BriefRimGate[];
}

/** Lowers values until neighbours differ by no more than `step`. */
function even(values: number[], step: (index: number) => number): void {
  for (let k = 1; k < values.length; k += 1) values[k] = Math.min(values[k]!, values[k - 1]! + step(k));
  for (let k = values.length - 2; k >= 0; k -= 1) values[k] = Math.min(values[k]!, values[k + 1]! + step(k + 1));
}

/** Rivers and lakes for a random world brief (raw, before normalization); appends to `notes`. */
export function randomWater(raw: Raw, options: RandomWaterOptions, notes: string[]): RandomWater {
  const most = maxRandomWater(options.size);
  const rivers = Math.min(most, Math.max(0, Math.floor(options.rivers)));
  const lakeCount = Math.min(most, Math.max(0, Math.floor(options.lakes)));
  if (rivers === 0 && lakeCount === 0) return { water: [] };
  const { brief: normalized, issues } = normalizeWorldBrief(structuredClone(raw));
  if (!normalized) throw new Error(`random water: the brief is invalid: ${issues.join("; ")}`);
  const brief = normalized as WorldBrief;
  const next = random((options.seed ^ 0x5bd1e995) >>> 0);
  // Closed ground until a river has its passes.
  let terrain = createBriefTerrain(brief);
  const bounds = briefWorldBounds(brief);
  const extent = Math.min(bounds.max[0] - bounds.min[0], bounds.max[1] - bounds.min[1]);
  const GRID = Math.min(GRID_MAX, Math.max(GRID_MIN, Math.round(extent / GRID_CELL)));
  const cell = extent / GRID;
  const side = GRID + 1;
  const count = side * side;
  const at = (index: number): WorldPoint => [bounds.min[0] + (index % side) * cell, bounds.min[1] + Math.floor(index / side) * cell];
  const toBrief = (point: WorldPoint): [number, number] => {
    const [east, north] = worldToMetric(point, brief.frame);
    return [Math.round(east * 10) / 10, Math.round(north * 10) / 10];
  };
  const edgeGap = (index: number): number => {
    const [i, j] = [index % side, Math.floor(index / side)];
    return Math.min(i, j, GRID - i, GRID - j) * cell;
  };

  // 1. The ground, and where water may not go.
  const height = Float64Array.from({ length: count }, (_, index) => terrain.ground(...at(index)));
  const keepOff = brief.settlements.map((settlement) => ({
    at: briefToWorld(brief, settlement.center),
    base: SETTLEMENT_WATER_GAP.share * (settlement.radius ?? 150),
  }));
  /** Distance past the gap a settlement asks of `kind` water; negative inside it. */
  const settlementGap = ([x, z]: WorldPoint, kind: "river" | "lake"): number =>
    keepOff.reduce((least, { at: [cx, cz], base }) => Math.min(least, Math.hypot(x - cx, z - cz) - base - SETTLEMENT_WATER_GAP[kind]), Infinity);
  const exits = brief.roads.nodes.filter((node) => node.kind === "end").map((node) => briefToWorld(brief, node.at));
  const blocked = new Uint8Array(count);
  for (let index = 0; index < count; index += 1) {
    const point = at(index);
    if (settlementGap(point, "river") < 0 || exits.some(([x, z]) => Math.hypot(point[0] - x, point[1] - z) < EXIT_GAP)) blocked[index] = 1;
  }

  const drain = (seeds: ReadonlyMap<number, number>, open: (index: number) => boolean): Drainage => {
    const filled = new Float64Array(count).fill(Infinity);
    const down = new Int32Array(count).fill(-1);
    const length = new Float64Array(count);
    const done = new Uint8Array(count);
    const order: number[] = [];
    const heap = new CellHeap(filled);
    for (const [index, level] of seeds) {
      filled[index] = level;
      heap.push(index);
    }
    while (heap.size > 0) {
      const current = heap.pop();
      if (done[current]) continue;
      done[current] = 1;
      order.push(current);
      const [ci, cj] = [current % side, Math.floor(current / side)];
      for (let dj = -1; dj <= 1; dj += 1) {
        for (let di = -1; di <= 1; di += 1) {
          const [ni, nj] = [ci + di, cj + dj];
          if ((di === 0 && dj === 0) || ni < 0 || nj < 0 || ni > GRID || nj > GRID) continue;
          const neighbour = nj * side + ni;
          if (done[neighbour] || !open(neighbour)) continue;
          const value = Math.max(height[neighbour]!, filled[current]! + 1e-4);
          if (value < filled[neighbour]!) {
            filled[neighbour] = value;
            down[neighbour] = current;
            length[neighbour] = length[current]! + Math.hypot(di, dj) * cell;
            heap.push(neighbour);
          }
        }
      }
    }
    return { filled, down, length, done, order };
  };

  const [minRadius, maxRadius] = LAKE_RADII[options.size];
  const { width, bedDepth, surfaceDepth } = RIVER_SIZES[options.size];
  const saved = (point: WorldPoint) => briefToWorld(brief, toBrief(point));
  const lakes: RandomLake[] = [];
  const courses: Course[] = [];
  const roads = brief.roads.nodes.map(node => briefToWorld(brief, node.at));
  const mapGap = ([x, z]: WorldPoint) =>
    Math.min(x - bounds.min[0], bounds.max[0] - x, z - bounds.min[1], bounds.max[1] - z) - 0.08 * extent;
  const bankGap = RIVER_REACH + LAKE_TRANSITION + 2;
  const closed = (x: number, z: number): boolean =>
    mapGap([x, z]) < 0.1
    || settlementGap([x, z], "lake") < 0.1
    || roads.some(([rx, rz]) => (rx - x) ** 2 + (rz - z) ** 2 < 60.1 ** 2)
    || lakes.some(lake => lakeDistance(lake, x, z, 80.1) > -80.1)
    || (terrain.ocean !== undefined && oceanLandDistance(terrain.ocean, x, z) <= 40.1);
  const basinAt = (start: WorldPoint): RandomLake | null => {
    const wanted = minRadius + next() * (maxRadius - minRadius);
    const clear = (x: number, z: number): boolean => closed(x, z)
      || courses.some(course => nearCourse(course, x, z, bankGap));
    return naturalLake(start, wanted, minRadius, extent <= 2048 ? 4 : 8, terrain.ground, clear, saved, options.size === "1km" ? 480 : 900);
  };

  /** How much the ground rises round a shore of `radius` (its irregular outline reaches 1.25 × radius). */
  const ringRise = ([cx, cz]: WorldPoint, radius: number, limit = LAKE_RING_RISE): number => {
    let [low, high] = [Infinity, -Infinity];
    for (let k = 0; k < 24; k += 1) {
      const angle = (k / 24) * Math.PI * 2;
      for (const reach of [0.85 * radius, 1.25 * radius + LAKE_TRANSITION]) {
        const value = terrain.ground(cx + reach * Math.cos(angle), cz + reach * Math.sin(angle));
        [low, high] = [Math.min(low, value), Math.max(high, value)];
        if (high - low > limit) return high - low;
      }
    }
    return high - low;
  };
  const lakeFits = (centre: WorldPoint, radius: number): boolean => {
    const shore = radius * 1.3 + 0.1;
    return mapGap(centre) >= shore
      && settlementGap(centre, "lake") >= shore
      && lakes.every(lake => lakeDistance(lake, ...centre, shore + 80) <= -shore - 80)
      && roads.every(point => distance(point, centre) >= shore + 60)
      && (!terrain.ocean || oceanLandDistance(terrain.ocean, ...centre) > shore + LAKE_TRANSITION + 40)
      && courses.every(course => !nearCourse(course, ...centre, shore + bankGap));
  };

  const riverCells = new Map<number, { river: number; level: number }>();
  const reach = Math.max(2, Math.round(SMOOTH_REACH / cell));
  const lakeEntry = (lake: RandomLake, index: number): WaterEntry => ({
    id: `lake-${index + 1}`, kind: "lake", polygon: lake.polygon.map(toBrief), bedDepth: RANDOM_LAKE_DEPTH,
    ...(lake.surfaceDepth > LAKE_SURFACE_DEPTH ? { surfaceDepth: lake.surfaceDepth } : {}),
    ...(options.shelf ? { shelf: { ...options.shelf } } : {}),
  });
  const riverEntry = (course: Course, index: number): WaterEntry => ({
    id: `river-${index + 1}`, kind: "river", line: course.line.map(toBrief), width, bedDepth, surfaceDepth,
  });

  function makeCourse(cells: readonly number[], { from, to, joins }: Ends): Course | null {
    const inside = cells.map(at);
    if (from) inside[0] = gatePoint(from, -GATE_REACH);
    if (to) inside[inside.length - 1] = gatePoint(to, -GATE_REACH);
    const pass = (place: GatePlace): WorldPoint[] => {
      const steps = Math.ceil((1 + GATE_REACH) * Math.abs(place.inward) / cell);
      return Array.from({ length: steps }, (_, k) => gatePoint(place, (k + 1) / steps * (1 + GATE_REACH) - GATE_REACH));
    };
    // The cells' steps are averaged out, over a shorter reach where a corner would cut into higher ground.
    const windows = inside.map((_, k) => Math.min(reach, k, inside.length - 1 - k));
    const highest = (k: number): number => Math.max(levels[k]! + EASY_CUT, height[cells[k]!]! + 1);
    const averaged = (k: number, window: number): WorldPoint => {
      let sx = 0, sz = 0;
      for (let j = k - window; j <= k + window; j++) {
        sx += inside[j]![0];
        sz += inside[j]![1];
      }
      return [sx / (2 * window + 1), sz / (2 * window + 1)];
    };
    const levels: number[] = [];
    for (const [k, index] of cells.entries()) {
      levels.push(Math.min(levels[k - 1] ?? Infinity, height[index]!));
      while (windows[k]! > 1 && terrain.ground(...averaged(k, windows[k]!)) > highest(k)) windows[k]! -= 1;
    }
    even(windows, () => 1);
    const middle = inside.map((point, k): WorldPoint => {
      const mean = averaged(k, windows[k]!);
      return settlementGap(mean, "river") < 1 ? point : mean;
    });
    // On gentle ground the river swings from side to side; a slope or a bank holds it.
    const swing = 16 * width + 34, along = [0];
    for (let k = 1; k < middle.length; k++) along.push(along[k - 1]! + distance(middle[k]!, middle[k - 1]!));
    const aside = (k: number, offset: number): WorldPoint => {
      const [a, b] = [middle[Math.max(0, k - 2)]!, middle[Math.min(middle.length - 1, k + 2)]!], reach = distance(a, b) || 1;
      return [middle[k]![0] - (b[1] - a[1]) / reach * offset, middle[k]![1] + (b[0] - a[0]) / reach * offset];
    };
    const phase = next() * 1000;
    const bend = along.map((s) => Math.sin(2 * Math.PI * s / swing + 2.5 * gradientNoise(s / (2 * swing), phase, brief.seed)));
    const reaches = along.map((s, k) => {
      let most = 0.17 * swing * (0.75 + 0.6 * gradientNoise(s / (3 * swing), phase + 7, brief.seed)) * Math.min(1, s / swing, (along.at(-1)! - s) / swing);
      for (let tries = 0; tries < 10; tries++, most *= 0.7) {
        const point = aside(k, most * bend[k]!), ground = terrain.ground(...point);
        if (ground <= highest(k) && ground >= levels[k]! - 1 && settlementGap(point, "river") >= 1) return most;
      }
      return 0;
    });
    even(reaches, (k) => 0.12 * (along[k]! - along[k - 1]!));
    const smooth = [...(from ? pass(from).reverse() : []), ...middle.map((_, k) => aside(k, reaches[k]! * bend[k]!)), ...(to ? pass(to) : [])];
    if (smooth.length < 2) return null;
    easeBends(smooth, BEND_RADIUS * width);
    const fine = centreline(smooth).points;
    const total = fine.reduce((sum, point, k) => k ? sum + distance(point, fine[k - 1]!) : sum, 0);
    const stride = Math.max(1, Math.round(LINE_STEP / (total / Math.max(1, fine.length - 1))));
    let line = fine.filter((_, k) => (k % stride === 0 && fine.length - 1 - k >= stride / 2) || k === fine.length - 1)
      .map(([x, z]): WorldPoint => [Math.min(bounds.max[0] - 2, Math.max(bounds.min[0] + 2, x)),
        Math.min(bounds.max[1] - 2, Math.max(bounds.min[1] + 2, z))]);
    if (joins !== undefined && line.length > 1) {
      const end = line.at(-1)!;
      const joined = courses[joins]!.line;
      const joint = joined.reduce((best, point) => distance(point, end) < distance(best, end) ? point : best);
      if (distance(joint, line.at(-2)!) < 8) line.pop();
      if (distance(joint, line.at(-1)!) < 8) line.pop();
      line.push(joint);
    }
    line = line.map(saved);
    if (line.length < 2 || line.some((p, i) => i > 0 && distance(p, line[i - 1]!) < 4)) return null;
    const points = samples(centreline(line).points);
    if (points.some(point => settlementGap(point, "river") < 1)) return null;
    const xs = points.map(p => p[0]), zs = points.map(p => p[1]);
    return { line, points, bounds: { left: Math.min(...xs), right: Math.max(...xs), top: Math.min(...zs), bottom: Math.max(...zs) } };
  }

  // 2. The rivers. Between their passes they keep off the ridge.
  const ridge = rimWidth(brief);
  const gates: BriefRimGate[] = [];
  // A pass is dug into the ground under the ridge.
  const { ground: bare } = !rivers || !ridge ? terrain
    : createBriefTerrain({ ...brief, terrain: { ...brief.terrain, relief: { ...brief.terrain.relief!, rim: { height: 0, width: ridge } } } });
  const opened = ({ from, to }: Ends): { terrain: typeof terrain; gates: BriefRimGate[] } => {
    if (!ridge || (!from && !to)) return { terrain, gates: [] };
    const own = [...(from ? [briefGate(brief, from, true)] : []), ...(to ? [briefGate(brief, to, false)] : [])];
    const { relief } = brief.terrain;
    return { gates: own, terrain: createBriefTerrain({ ...brief, terrain: { ...brief.terrain, relief: { ...relief!, rim: { ...relief!.rim!, gates: own } } } }) };
  };
  const openPasses = (ends: Ends): void => {
    const open = opened(ends);
    if (!open.gates.length) return;
    gates.push(...open.gates);
    terrain = open.terrain;
    for (let index = 0; index < count; index += 1) height[index] = terrain.ground(...at(index));
  };
  const inland = (index: number): boolean => !blocked[index] && edgeGap(index) >= (1 + GATE_REACH) * ridge - cell;
  const inlandCells = Uint8Array.from({ length: count }, (_, index) => Number(inland(index)));
  /** The passes a river could take on one side, each with the cell it reaches the open ground at. */
  const passes = (vertical: boolean, far: boolean, inlet: boolean): Array<CrossingEnd & { place: GatePlace; score: number }> =>
    gatePlaces(bounds, ridge || cell, vertical, far).flatMap((place) => {
      const gate = openGate(place, bare, inlet), score = gateScore(gate, bare);
      const [x, z] = gatePoint(place, -GATE_REACH), [ex, ez] = gatePoint(place, 1);
      const index = Math.round((z - bounds.min[1]) / cell) * side + Math.round((x - bounds.min[0]) / cell);
      if (!inland(index) || exits.some((exit) => distance(exit, [ex, ez]) < EXIT_GAP)) return [];
      // Higher ground in the pass, or on the way to it, is dug down to the river.
      const highest = Math.max(score, bare(...gatePoint(place, -GATE_REACH / 2))), start = Math.min(gate.start, height[index]!);
      return highest - start > MAX_CUT ? [] : [{ place, score, cell: index, ground: inlet ? start : highest, cost: inlet ? DIG_COST * (highest - start) : 0, dig: DIG_COST }];
    });
  /** How a new river would lie in the ground: its deepest cut, metres, and the share of its length that hangs over lower ground. */
  const lie = (course: Course, ends: Ends): { cut: number; hanging: number } => {
    const halfBed = width / 2 + WATER_BED_MARGIN, { ground } = opened(ends).terrain;
    const { points, level } = riverProfiles([...courses, course].map(({ line }): RiverLine => ({ line, smooth: true, halfWidth: width / 2, halfBed, flat: WATER_BANK, surfaceDepth })),
      ground).at(-1)!;
    let cut = 0, hanging = 0;
    for (const [i, [x, z]] of points.entries()) {
      cut = Math.max(cut, ground(x, z) - level[i]!);
      const [ax, az] = points[Math.max(0, i - 1)]!, [bx, bz] = points[Math.min(points.length - 1, i + 1)]!, span = Math.hypot(bx - ax, bz - az) || 1;
      let lowest = Infinity;
      for (let d = HANG_REACH[0]; d <= HANG_REACH[1]; d += 6) {
        for (const off of [d, -d]) lowest = Math.min(lowest, ground(x - (bz - az) / span * off, z + (bx - ax) / span * off));
      }
      if (level[i]! - surfaceDepth - lowest > HANG_DROP) hanging += 1;
    }
    return { cut, hanging: hanging / points.length };
  };
  const addRiver = (cells: readonly number[], course: Course | null): boolean => {
    if (!course) return false;
    // Its level along the way, for the rivers that join it.
    let level = Infinity;
    for (const index of cells) {
      level = Math.min(level, height[index]!);
      if (!riverCells.has(index)) riverCells.set(index, { river: courses.length, level });
    }
    courses.push(course);
    return true;
  };
  const cross = (): boolean => {
    const grid = { side, cell, height, open: inlandCells };
    const ways = [true, false].flatMap((vertical) => [true, false].map((far) => ({ inlets: passes(vertical, !far, true), outlets: passes(vertical, far, false) })));
    type Way = { course: Course; cells: number[]; from: GatePlace; to: GatePlace; cost: number; hanging: number };
    let best: Way | undefined;
    for (const [draw, cut] of CROSSING_CUTS.entries()) {
      if (best && best.hanging <= HANG_EASY) break;
      const found = ways.flatMap(({ inlets, outlets }): Way[] => {
        const way = courseAcross(grid, inlets, outlets, cut, (options.seed ^ 0x7269766d) + 101 * draw);
        const ends = way && { from: way.from.place, to: way.to.place };
        const course = ends && makeCourse(way.cells, ends);
        return course ? [{ ...ends, course, cells: way.cells, cost: way.cost, hanging: lie(course, ends).hanging }] : [];
      });
      // The easiest that keeps to a valley, or else the one that does most.
      best = found.filter(({ hanging }) => hanging <= HANG_EASY).sort((a, b) => a.cost - b.cost)[0]
        ?? (best ? [best, ...found] : found).sort((a, b) => a.hanging - b.hanging)[0];
    }
    if (!best || best.hanging > HANG_MOST || !addRiver(best.cells, best.course)) return false;
    openPasses(best);
    return true;
  };
  /** A river from high ground inside the map to `seeds`; `ends` says what a course reaching them ends in. */
  const descend = (seeds: ReadonlyMap<number, number>, wanted: (typeof COURSES)[number], ends: (last: number) => Ends, most: number, hang: number): Ends | null => {
    const { filled, down, length, order } = drain(seeds, inland);
    const open = order.filter((index) => edgeGap(index) >= Math.max(0.15 * extent, (1 + GATE_REACH) * ridge));
    const heights = open.map((index) => height[index]!).sort((a, b) => a - b);
    const cut = new Float64Array(count), mouth = new Int32Array(count);
    for (const index of order) {
      const to = down[index]!;
      cut[index] = to < 0 ? 0 : Math.max(filled[index]! - height[index]!, cut[to]!);
      mouth[index] = to < 0 ? index : mouth[to]!;
    }
    const high = heights[Math.floor(wanted.above * heights.length)] ?? Infinity;
    // A tributary's length is how far it starts from the others: on a plain the drainage itself wanders for miles.
    const longEnough = (index: number): boolean => courses.length
      ? courses.every((course) => !nearCourse(course, ...at(index), wanted.length * extent / 2)) : length[index]! >= wanted.length * extent;
    const sources = open.filter((index) => height[index]! >= high && cut[index]! <= wanted.cut
      && longEnough(index) && picked.every((point) => distance(point, at(index)) >= 0.25 * extent))
      .sort((a, b) => a - b);
    const grade = (index: number): number => (height[index]! - height[mouth[index]!]!) / Math.max(cell, length[index]!);
    for (let attempt = 0; attempt < 12 && sources.length; attempt += 1) {
      const draws = Array.from({ length: SOURCE_DRAWS }, () => sources[Math.floor(next() * sources.length)]!);
      const source = draws.reduce((best, index) => (grade(index) < grade(best) ? index : best));
      let cells: number[] = [];
      for (let current = source; current >= 0; current = down[current]!) cells.push(current);
      if (courses.length) {
        const joints = [...seeds].map(([index, level]) => ({ cell: index, ground: level + wanted.cut, cost: 0, dig: 0 }));
        const start = { cell: source, ground: height[source]!, cost: 0, dig: 0 };
        cells = courseAcross({ side, cell, height, open: inlandCells }, [start], joints, wanted.cut, options.seed ^ courses.length)?.cells ?? [];
        // It comes to the river from the side, not along it.
        const apart = cells.slice(0, -Math.ceil(0.1 * extent / cell));
        if (!apart.length || apart.some((index) => courses.some((course) => nearCourse(course, ...at(index), 0.05 * extent)))) continue;
      }
      const to = ends(cells.at(-1)!);
      const course = makeCourse(cells, to);
      if (!course) continue;
      const { cut: deepest, hanging } = most < Infinity || hang < Infinity ? lie(course, to) : { cut: 0, hanging: 0 };
      if (deepest > most || hanging > hang || !addRiver(cells, course)) continue;
      picked.push(at(source));
      return to;
    }
    return null;
  };
  const picked: WorldPoint[] = [];
  if (rivers > 0 && !cross()) {
    const outlets = [true, false].flatMap((vertical) => [true, false].flatMap((far) => passes(vertical, far, false)))
      .sort((a, b) => a.score - b.score);
    const apart = outlets.filter((outlet, i) => outlets.findIndex((other) => distance(at(other.cell), at(outlet.cell)) < 0.2 * extent) === i)
      .slice(0, GATE_TRIES);
    const rise = (): boolean => ([[MAX_STEEP_CUT, HANG_EASY], [MAX_STEEP_CUT, HANG_MOST], [MAX_STEEP_CUT, Infinity], [Infinity, Infinity]] as const).some(([most, hang]) => COURSES.some((wanted) => apart.some(({ cell: end, place }) => {
      if (!descend(new Map([[end, height[end]!]]), wanted, () => ({ to: place }), most, hang)) return false;
      openPasses({ to: place });
      return true;
    })));
    notes.push(rise() ? "river 1: rises inside the map, no way across it keeps to a valley" : "rivers: no course to the map edge cuts less than 14 m");
  }
  while (courses.length > 0 && courses.length < rivers) {
    const seeds = new Map([...riverCells].map(([index, { level }]) => [index, level]));
    if (!COURSES.some((wanted) => descend(seeds, wanted, (last) => ({ joins: riverCells.get(last)!.river }), MAX_STEEP_CUT, HANG_MOST))) break;
  }
  if (courses.length > 0 && courses.length < rivers) {
    notes.push(`rivers: ${courses.length} of ${rivers}; no other high ground drains to the first without cutting through a ridge`);
  }

  // 3. Lakes, off the rivers.
  const outside = new Map<number, number>();
  for (let index = 0; index < count; index += 1) {
    if ((terrain.ocean ? terrain.ocean.distance(...at(index)) <= -12 : edgeGap(index) === 0) && !blocked[index]) outside.set(index, height[index]!);
  }
  const { filled, done, order } = drain(lakeCount ? outside : new Map(), (index) => !blocked[index]);
  // Group the drainage pits and keep their deepest cells.
  const pitAt = new Int32Array(count).fill(-1);
  const pits: Array<{ bottom: number; score: number }> = [];
  if (lakeCount) {
    const mostArea = Math.PI * maxRadius ** 2;
    for (const start of order) {
      if (pitAt[start]! >= 0 || filled[start]! - height[start]! < PIT_DEPTH) continue;
      const stack = [start];
      pitAt[start] = pits.length;
      let cells = 0, depth = 0, bottom = start;
      while (stack.length) {
        const current = stack.pop()!;
        cells++;
        const d = filled[current]! - height[current]!;
        if (d > depth) [depth, bottom] = [d, current];
        const [ci, cj] = [current % side, Math.floor(current / side)];
        for (const [di, dj] of [[1, 0], [-1, 0], [0, 1], [0, -1]] as const) {
          const [ni, nj] = [ci + di, cj + dj];
          if (ni < 0 || nj < 0 || ni > GRID || nj > GRID) continue;
          const neighbour = nj * side + ni;
          if (!done[neighbour] || pitAt[neighbour]! >= 0 || filled[neighbour]! - height[neighbour]! < PIT_DEPTH) continue;
          pitAt[neighbour] = pits.length;
          stack.push(neighbour);
        }
      }
      pits.push({ bottom, score: depth * Math.sqrt(Math.min(cells * cell * cell, mostArea)) });
    }
    for (const pit of [...pits].sort((a, b) => b.score - a.score || a.bottom - b.bottom)) {
      if (lakes.length >= lakeCount) break;
      const lake = basinAt(at(pit.bottom));
      if (lake) lakes.push(lake);
    }
  }

  // Carve a lake only if the natural basins left room in the request.
  if (lakes.length < lakeCount) {
    const every = Math.max(1, Math.round(GRID / GRID_MIN));
    const gentle = order
      .filter(index => !riverCells.has(index) && index % side % every === 0 && Math.floor(index / side) % every === 0)
      .sort((a, b) => height[a]! - height[b]! || a - b);
    while (lakes.length < lakeCount) {
      const wanted = minRadius + next() * (maxRadius - minRadius) * 0.5;
      const place = (centre: WorldPoint, radius: number, limit: number): RandomLake | null => {
        if (!lakeFits(centre, radius) || ringRise(centre, radius, limit) > limit) return null;
        const lake = planLake(roundLake(centre, radius, next), terrain.ground, saved);
        return lake.surfaceDepth < RANDOM_LAKE_DEPTH ? lake : null;
      };
      const onGround = (limit: number): boolean => FIT_SCALES.some(scale => gentle.some(index => {
        const lake = place(at(index), Math.max(0.35 * minRadius, wanted * scale), limit);
        if (!lake) return false;
        lakes.push(lake);
        return true;
      }));
      if (![LAKE_RING_RISE, 12].some(onGround)) break;
    }
  }
  if (lakes.length < lakeCount) notes.push(`lakes: room for ${lakes.length} of ${lakeCount}${courses.length ? " beside the rivers" : ""}`);

  return { water: [...courses.map(riverEntry), ...lakes.map(lakeEntry)], ...(gates.length ? { gates } : {}) };
}
