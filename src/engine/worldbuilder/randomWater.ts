// Ported from Forge WebGL engine/worldbuilder/randomWater.ts @ forge-webgl-final (04b5fb23); docs/PORT_LOG.md §2.
/**
 * Random rivers and lakes (RANDOM_WORLD_PLAN step 3), added to a random world
 * brief on a separate random stream before random roads and settlements.
 * Callers supplying existing sites receive the original clearance checks.
 *
 * Drain the ground grid, then fill natural basins. Rivers run to these lakes,
 * the map edge, the Ocean or an earlier river. A deep basin can take a lake
 * of its own. Any lakes still missing are carved on a lower river course or
 * on gentle ground.
 *
 * Pure and deterministic; dependency-free.
 */
import { CellHeap } from "./cellHeap.ts";
import { createBriefTerrain, LAKE_SURFACE_DEPTH, LAKE_TRANSITION, WATER_BANK, WATER_BED_MARGIN } from "./briefTerrain.ts";
import { lakeDistance, lakeMouth, naturalLake, planLake, roundLake, type RandomLake } from "./randomLakes.ts";
import type { WorldPoint } from "./normalize.ts";
import { briefToWorld, briefWorldBounds, normalizeWorldBrief, type BriefWater, type WorldBrief } from "./worldBrief.ts";
import { worldToMetric } from "./metricFrame.ts";
import { oceanLandDistance } from "./island.ts";
import { centreline, RIVER_REACH } from "./riverCourse.ts";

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
/**
 * What a river's course may ask of the ground, tried in turn until enough rivers are found:
 * the deepest cut out of a basin (metres), the least length (share of the map) and how high it
 * starts (share of the open ground below it).
 */
const COURSES = [
  { cut: 8, length: 0.4, above: 0.65 },
  { cut: 14, length: 0.4, above: 0.65 },
  { cut: 14, length: 0.25, above: 0.4 },
  { cut: 14, length: 0.25, above: 0.1, basin: true },
] as const;
/** Sources drawn for each river; the gentlest course wins. */
const SOURCE_DRAWS = 6;
const MAX_LAKES = 8;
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

type End = "edge" | "lake" | "river" | "ocean";
interface Course {
  cells: number[];
  endsIn: End;
  joins: number | undefined;
  lake: RandomLake | undefined;
  line: WorldPoint[];
  points: WorldPoint[];
  bounds: { left: number; right: number; top: number; bottom: number };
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

/** Rivers and lakes for a random world brief (raw, before normalization); appends to `notes`. */
export function randomWater(raw: Raw, options: RandomWaterOptions, notes: string[]): Raw[] {
  const most = maxRandomWater(options.size);
  const rivers = Math.min(most, Math.max(0, Math.floor(options.rivers)));
  const lakeCount = Math.min(most, Math.max(0, Math.floor(options.lakes)));
  if (rivers === 0 && lakeCount === 0) return [];
  const { brief: normalized, issues } = normalizeWorldBrief(structuredClone(raw));
  if (!normalized) throw new Error(`random water: the brief is invalid: ${issues.join("; ")}`);
  const brief = normalized as WorldBrief;
  const next = random((options.seed ^ 0x5bd1e995) >>> 0);
  // Before there are any saved lines, reserve their outlets on the same ground as the build.
  const terrain = createBriefTerrain(brief, { rivers });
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
  const height = new Float64Array(count);
  for (let index = 0; index < count; index += 1) height[index] = terrain.ground(...at(index));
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
    // A new Coast's mouth must keep its full live-width ribbon on native terrain,
    // including the supported 10x edit. Otherwise edge clipping leaves an inlet hole.
    if (brief.terrain.coast?.beachWidth !== undefined && edgeGap(index) < RIVER_SIZES[options.size].width * 10 + 2) blocked[index] = 1;
  }

  // 2. Drainage: a priority flood from the edge; `down` is the cell each one drains to.
  const filled = new Float64Array(count).fill(Infinity);
  const down = new Int32Array(count).fill(-1);
  const length = new Float64Array(count);
  const order: number[] = [];
  const heap = new CellHeap(filled);
  for (let index = 0; index < count; index += 1) {
    if ((terrain.ocean ? terrain.ocean.distance(...at(index)) <= -12 : edgeGap(index) === 0) && !blocked[index]) {
      filled[index] = height[index]!;
      heap.push(index);
    }
  }
  const done = new Uint8Array(count);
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
        if (done[neighbour] || blocked[neighbour]) continue;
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
  const lakeFits = (centre: WorldPoint, radius: number, inlet?: Course): boolean => {
    const shore = radius * 1.3 + 0.1;
    return mapGap(centre) >= shore
      && settlementGap(centre, "lake") >= shore
      && lakes.every(lake => lakeDistance(lake, ...centre, shore + 80) <= -shore - 80)
      && roads.every(point => distance(point, centre) >= shore + 60)
      && (!terrain.ocean || oceanLandDistance(terrain.ocean, ...centre) > shore + LAKE_TRANSITION + 40)
      && courses.every(course => course === inlet || !nearCourse(course, ...centre, shore + bankGap));
  };

  // Group the drainage pits and keep their deepest cells.
  const pitAt = new Int32Array(count).fill(-1);
  const pits: Array<{ bottom: number; score: number }> = [];
  if (lakeCount || rivers) {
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

  const insideLake = (point: WorldPoint): RandomLake | undefined =>
    lakes.find(lake => lakeDistance(lake, ...point, 0) > 0);
  const riverCells = new Map<number, number>();
  const reach = Math.max(2, Math.round(SMOOTH_REACH / cell));
  const clearLine = (points: WorldPoint[], inlet?: RandomLake): boolean =>
    points.every(point => settlementGap(point, "river") >= 1
      && lakes.every(lake => lake === inlet || lakeDistance(lake, ...point, bankGap) < -bankGap));
  const lakeEntry = (lake: RandomLake, index: number): WaterEntry => ({
    id: `lake-${index + 1}`, kind: "lake", polygon: lake.polygon.map(toBrief), bedDepth: RANDOM_LAKE_DEPTH,
    ...(lake.surfaceDepth > LAKE_SURFACE_DEPTH ? { surfaceDepth: lake.surfaceDepth } : {}),
    ...(options.shelf ? { shelf: { ...options.shelf } } : {}),
  });
  const riverEntry = (course: Pick<Course, "line" | "endsIn">, index: number): WaterEntry => ({
    id: `river-${index + 1}`, kind: "river", line: course.line.map(toBrief), width, bedDepth, surfaceDepth,
    ...(course.endsIn === "ocean" ? { outlet: "ocean" } : {}),
  });

  function holdsInlet(lake: RandomLake, course: Course, replaced?: Course): boolean {
    const feeding = [...courses.filter(other => other !== replaced && other.lake === lake), course];
    const water = [...feeding.map(riverEntry), lakeEntry(lake, 0)].map(entry => ({ ...entry, source: "manual" as const }));
    const preview = createBriefTerrain({ ...brief, water }, { rivers });
    const surface = preview.lakes[0]!.surface;
    // Only the reaches carved below the lake's level can open its bank.
    const low = preview.courses.flatMap(river => river.points.slice(1).flatMap(([x, z], i) => {
      const [ax, az] = river.points[i]!;
      const reach = Math.min(river.level[i]!, river.level[i + 1]!) < surface ? RIVER_REACH
        : Math.min(river.bed[i]!, river.bed[i + 1]!) < surface ? width / 2 + WATER_BED_MARGIN + WATER_BANK : 0;
      if (!reach || lakeDistance(lake, x, z, reach + LAKE_TRANSITION + 8) < -reach - LAKE_TRANSITION - 8) return [];
      return [{ left: Math.min(x, ax) - reach, right: Math.max(x, ax) + reach,
        top: Math.min(z, az) - reach, bottom: Math.max(z, az) + reach }];
    }));
    if (!low.length) return true;
    for (const [i, [x, z]] of lake.outline.entries()) {
      const [bx, bz] = lake.outline[(i + 1) % lake.outline.length]!;
      const near = low.filter(box => Math.min(x, bx) - LAKE_TRANSITION <= box.right
        && Math.max(x, bx) + LAKE_TRANSITION >= box.left && Math.min(z, bz) - LAKE_TRANSITION <= box.bottom
        && Math.max(z, bz) + LAKE_TRANSITION >= box.top);
      if (!near.length) continue;
      const length = Math.hypot(bx - x, bz - z);
      const steps = Math.ceil(length);
      for (let k = 0; k < steps; k++) {
        const px = x + (bx - x) * k / steps, pz = z + (bz - z) * k / steps;
        for (let r = 0.5; r <= LAKE_TRANSITION; r += 0.5) {
          const a = px + (bz - z) / length * r, b = pz - (bx - x) / length * r;
          if (near.some(box => a >= box.left && a <= box.right && b >= box.top && b <= box.bottom)
            && lakeDistance(lake, a, b, 0) < 0 && preview.height(a, b) < surface) return false;
        }
      }
    }
    return true;
  }

  function makeCourse(cells: number[], endsIn: End, lake?: RandomLake, joins?: number, replaced?: Course): Course | null {
    if (cells.length < 2) return null;
    const raw = cells.map(at);
    const smooth = raw.map((point, k): WorldPoint => {
      const window = Math.min(reach, k, raw.length - 1 - k);
      if (window === 0) return point;
      let sx = 0, sz = 0;
      for (let j = k - window; j <= k + window; j++) {
        sx += raw[j]![0];
        sz += raw[j]![1];
      }
      const mean: WorldPoint = [sx / (2 * window + 1), sz / (2 * window + 1)];
      return settlementGap(mean, "river") < 1 ? point : mean;
    });
    const fine = centreline(smooth).points;
    const total = fine.reduce((sum, point, k) => k ? sum + distance(point, fine[k - 1]!) : sum, 0);
    const stride = Math.max(1, Math.round(LINE_STEP / (total / Math.max(1, fine.length - 1))));
    let line = fine.filter((_, k) => (k % stride === 0 && fine.length - 1 - k >= stride / 2) || k === fine.length - 1)
      .map(([x, z]): WorldPoint => [Math.min(bounds.max[0] - 2, Math.max(bounds.min[0] + 2, x)),
        Math.min(bounds.max[1] - 2, Math.max(bounds.min[1] + 2, z))]);
    if (line.length < 2) return null;
    if (endsIn === "ocean") {
      const ocean = terrain.ocean!;
      let shore = line.length - 1;
      while (shore >= 0 && ocean.distance(...line[shore]!) < 4) shore--;
      if (shore < 0 || shore === line.length - 1) return null;
      let a = line[shore]!, b = line[shore + 1]!;
      for (let step = 0; step < 20; step++) {
        const mid: WorldPoint = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
        if (ocean.distance(...mid) > 4) a = mid; else b = mid;
      }
      // The Ocean mouth has a straight reach through the inlet.
      let inletStart = shore;
      while (inletStart >= 0 && ocean.distance(...line[inletStart]!) < 80) inletStart--;
      if (inletStart < 0) return null;
      line = [...line.slice(0, inletStart + 1), [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2]];
    }
    if (joins !== undefined) {
      const end = line.at(-1)!;
      const joined = courses[joins]!.line;
      const joint = joined.reduce((best, point) => distance(point, end) < distance(best, end) ? point : best);
      if (distance(joint, line.at(-2)!) < 8) line.pop();
      if (distance(joint, line.at(-1)!) < 8) line.pop();
      line.push(joint);
    }
    if (lake) {
      const clipped = lakeMouth(line, lake);
      if (!clipped) return null;
      line = clipped;
    }
    line = line.map(saved);
    if (line.length < 2 || line.some((p, i) => i > 0 && distance(p, line[i - 1]!) < 4)) return null;
    const points = samples(endsIn === "ocean" ? line : centreline(line).points);
    if (!clearLine(points, lake)) return null;
    if (lake) {
      let entered = false;
      for (const point of points) {
        const inside = lakeDistance(lake, ...point, 0) >= 0;
        if (entered && !inside) return null;
        entered ||= inside;
      }
      if (!entered) return null;
    }
    const xs = points.map(p => p[0]), zs = points.map(p => p[1]);
    const course = { cells, endsIn, joins, lake, line, points,
      bounds: { left: Math.min(...xs), right: Math.max(...xs), top: Math.min(...zs), bottom: Math.max(...zs) } };
    return lake && !holdsInlet(lake, course, replaced) ? null : course;
  }

  if (rivers > 0) {
    const open = order.filter((index) => edgeGap(index) >= 0.15 * extent && (!terrain.ocean || oceanLandDistance(terrain.ocean, ...at(index)) > 100));
    const heights = open.map((index) => height[index]!).sort((a, b) => a - b);
    const cut = new Float64Array(count), mouth = new Int32Array(count);
    const sinks = new Map<number, RandomLake>();
    const updateDrainage = () => {
      sinks.clear();
      for (const index of order) {
        const to = down[index]!;
        const lake = insideLake(at(index));
        if (lake) sinks.set(index, lake);
        const ends = to < 0 || lake !== undefined;
        cut[index] = ends ? 0 : Math.max(filled[index]! - height[index]!, cut[to]!);
        mouth[index] = ends ? index : mouth[to]!;
      }
    };
    updateDrainage();
    const grade = (index: number): number =>
      (height[index]! - height[mouth[index]!]!) / Math.max(cell, length[index]! - length[mouth[index]!]!);
    const picked: WorldPoint[] = [];
    const basinLakes = new Map<number, RandomLake | null>();
    for (const wanted of COURSES) {
      const basin = "basin" in wanted;
      const high = heights[Math.floor(wanted.above * heights.length)] ?? Infinity;
      const least = wanted.length * (terrain.ocean ? 0.45 : 1) * extent;
      const sources = open.filter(index => height[index]! >= high && (basin || cut[index]! <= wanted.cut)
        && length[index]! >= least).sort((a, b) => a - b);
      for (let attempt = 0; attempt < (basin ? 80 : 40) && courses.length < rivers && sources.length; attempt++) {
        const draws = Array.from({ length: SOURCE_DRAWS }, () => sources[Math.floor(next() * sources.length)]!).filter(index =>
          !sinks.has(index) && picked.every(point => distance(point, at(index)) >= 0.25 * extent));
        if (!draws.length) continue;
        const source = draws.reduce((best, index) => grade(index) < grade(best) ? index : best);
        const cells: number[] = [];
        let endsIn: End = "edge";
        let joins: number | undefined, lake: RandomLake | undefined;
        let ownLake = false, deepPit = -1;
        for (let current = source; current >= 0; current = down[current]!) {
          cells.push(current);
          if (terrain.ocean && terrain.ocean.distance(...at(current)) <= -12) { endsIn = "ocean"; break; }
          lake = sinks.get(current);
          if (lake) { endsIn = "lake"; break; }
          if (cells.length > 3) {
            const ci = current % side, cj = Math.floor(current / side);
            for (let dj = -1; dj <= 1 && joins === undefined; dj++) {
              for (let di = -1; di <= 1 && joins === undefined; di++) {
                if (ci + di >= 0 && ci + di <= GRID && cj + dj >= 0 && cj + dj <= GRID) {
                  joins = riverCells.get(current + dj * side + di);
                }
              }
            }
            if (joins !== undefined) { endsIn = "river"; break; }
          }
          if (filled[current]! - height[current]! > wanted.cut) {
            if (!basin || lakes.length >= (options.size === "1km" ? most : MAX_LAKES)) break;
            deepPit = pitAt[current]!;
            if (deepPit < 0) break;
            const bottom = pits[deepPit]!.bottom;
            if (!basinLakes.has(deepPit)) basinLakes.set(deepPit, basinAt(at(bottom)));
            lake = basinLakes.get(deepPit) ?? undefined;
            if (!lake) break;
            while (current >= 0 && pitAt[current] === deepPit && lakeDistance(lake, ...at(current), 2) < 2) {
              current = down[current]!;
              if (current >= 0 && pitAt[current] === deepPit) cells.push(current);
            }
            if (current < 0 || pitAt[current] !== deepPit) { lake = undefined; break; }
            endsIn = "lake";
            ownLake = true;
            break;
          }
        }
        const last = cells.at(-1)!;
        if (endsIn === "edge" && down[last]! >= 0) continue;
        if (cells.length * cell < (terrain.ocean ? 0.14 : 0.25) * extent && endsIn !== "lake") continue;
        const course = makeCourse(cells, endsIn, lake, joins);
        if (!course) continue;
        const index = courses.length;
        if (ownLake) {
          if (lakes.length >= lakeCount) notes.push(`river ${index + 1}: ends in a lake of its own, its basin has no low way out`);
          lakes.push(lake!);
          updateDrainage();
        }
        picked.push(at(source));
        basinLakes.clear();
        // Cells past a clipped mouth cannot take tributaries.
        const end = course.line.at(-1)!;
        let lastCell = 0;
        for (let k = 1; k < cells.length; k++) if (distance(at(cells[k]!), end) < distance(at(cells[lastCell]!), end)) lastCell = k;
        for (const cellIndex of cells.slice(0, lastCell + 1)) riverCells.set(cellIndex, index);
        courses.push(course);
      }
    }
    if (courses.length < rivers) notes.push(`rivers: ${courses.length} of ${rivers} found a course from high ground that does not cut through a ridge`);
  }

  // Carve a lake only if the natural basins left room in the request.
  if (lakes.length < lakeCount) {
    const every = Math.max(1, Math.round(GRID / GRID_MIN));
    const gentle = order
      .filter(index => !riverCells.has(index) && index % side % every === 0 && Math.floor(index / side) % every === 0)
      .sort((a, b) => height[a]! - height[b]! || a - b);
    while (lakes.length < lakeCount) {
      const wanted = minRadius + next() * (maxRadius - minRadius) * 0.5;
      const place = (centre: WorldPoint, radius: number, limit: number, inlet?: Course): RandomLake | null => {
        if (!lakeFits(centre, radius, inlet) || ringRise(centre, radius, limit) > limit) return null;
        const lake = planLake(roundLake(centre, radius, next), terrain.ground, saved);
        return lake.surfaceDepth < RANDOM_LAKE_DEPTH ? lake : null;
      };
      const byRiver = (limit: number): boolean => courses.some((course, courseIndex) => {
        if (course.endsIn !== "edge" || courses.some(other => other.joins === courseIndex)) return false;
        return FIT_SCALES.some(scale => [0.6, 0.5, 0.7, 0.4].some(share => {
          const centre = at(course.cells[Math.floor(share * course.cells.length)]!);
          const lake = place(centre, Math.max(0.35 * minRadius, 0.9 * wanted * scale), limit, course);
          if (!lake) return false;
          const clipped = makeCourse(course.cells, "lake", lake, undefined, course);
          if (!clipped) return false;
          courses[courseIndex] = clipped;
          lakes.push(lake);
          return true;
        }));
      });
      const onGround = (limit: number): boolean => FIT_SCALES.some(scale => gentle.some(index => {
        const lake = place(at(index), Math.max(0.35 * minRadius, wanted * scale), limit);
        if (!lake) return false;
        lakes.push(lake);
        return true;
      }));
      if (![LAKE_RING_RISE, 12].some(limit => byRiver(limit) || onGround(limit))) break;
    }
  }
  if (lakes.length < lakeCount) notes.push(`lakes: room for ${lakes.length} of ${lakeCount}`);

  return [...courses.map(riverEntry), ...lakes.map(lakeEntry)];
}
