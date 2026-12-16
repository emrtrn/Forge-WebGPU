// Ported from Forge WebGL engine/worldbuilder/randomWater.ts @ forge-webgl-final (04b5fb23); docs/PORT_LOG.md §2.
/**
 * Random rivers and lakes (RANDOM_WORLD_PLAN step 3), added to a random world
 * brief on a separate random stream before random roads and settlements.
 * Callers supplying existing sites receive the original clearance checks.
 *
 * Order:
 * 1. The brief's ground without water (`createBriefTerrain`: valley, hills,
 *    mountains) is sampled on a grid.
 * 2. Water drains over it (priority flood from the map edge): every cell knows
 *    the cell it flows to, and the pits it would fill. Settlements, with a
 *    margin, are not ground water may cross, so rivers flow round them.
 * 3. Lakes take the deepest pits first; a pit too small leaves its lake to a
 *    river (on its lower course) or, without one, to the lowest gentle ground.
 * 4. Rivers start on high ground away from the edge and flow downhill to the
 *    map edge, into a lake, or into a river drawn before them. A course that
 *    would have to cut out of a deep basin is left out. Steep ground is no
 *    obstacle: the river takes it in falls (`riverCourse.ts`).
 *
 * The builder lays the water on that same ground: a river takes its level from
 * it and opens its own valley (`riverCourse.ts`), and each lake's level comes
 * from the ground round it.
 *
 * Pure and deterministic; dependency-free.
 */
import { CellHeap } from "./cellHeap.ts";
import { createBriefTerrain, LAKE_TRANSITION } from "./briefTerrain.ts";
import { insidePolygon } from "./field.ts";
import type { WorldPoint } from "./normalize.ts";
import { briefToWorld, briefWorldBounds, normalizeWorldBrief, type WorldBrief } from "./worldBrief.ts";
import { worldToMetric } from "./metricFrame.ts";
import { oceanLandDistance } from "./island.ts";
import { centreline } from "./riverCourse.ts";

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
 * settlement needs most of that between it and the water. Among mountains the
 * ground climbs from the river at once (`mountainRiver`).
 */
export const SETTLEMENT_WATER_GAP = { share: 0.5, river: 170, mountainRiver: 60, lake: 100 };
/**
 * Most the ground may rise round a lake's shore, metres: the level is set by the
 * ring's lowest point, so a lake against a slope gets a cut bank on its high side.
 */
export const LAKE_RING_RISE = 6;
/** Rivers do not reach the map edge this close to a road leaving it, metres. */
export const EXIT_GAP = 80;
/** Most rivers and lakes a random world asks for. */
export const MAX_RANDOM_WATER = 3;

export type RandomWaterSize = keyof typeof RIVER_SIZES;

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
  { cut: 24, length: 0.25, above: 0.1 },
  { cut: 40, length: 0.25, above: 0.1 },
] as const;
/** Sources drawn for each river; the gentlest course wins. */
const SOURCE_DRAWS = 6;
/** A pit this deep counts as a basin, metres. */
const PIT_DEPTH = 0.3;

type Raw = Record<string, unknown>;

function random(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let mixed = Math.imul(state ^ (state >>> 15), state | 1);
    mixed ^= mixed + Math.imul(mixed ^ (mixed >>> 7), mixed | 61);
    return ((mixed ^ (mixed >>> 14)) >>> 0) / 4294967296;
  };
}

interface Lake {
  id: string;
  centre: WorldPoint;
  radius: number;
  polygon: WorldPoint[];
}

/** Rivers and lakes for a random world brief (raw, before normalization); appends to `notes`. */
export function randomWater(raw: Raw, options: RandomWaterOptions, notes: string[]): Raw[] {
  const rivers = Math.min(MAX_RANDOM_WATER, Math.max(0, Math.floor(options.rivers)));
  const lakeCount = Math.min(MAX_RANDOM_WATER, Math.max(0, Math.floor(options.lakes)));
  if (rivers === 0 && lakeCount === 0) return [];
  const { brief: normalized, issues } = normalizeWorldBrief(structuredClone(raw));
  if (!normalized) throw new Error(`random water: the brief is invalid: ${issues.join("; ")}`);
  const brief = normalized as WorldBrief;
  const next = random((options.seed ^ 0x5bd1e995) >>> 0);
  const terrain = createBriefTerrain(brief);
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
  const lakes: Lake[] = [];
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
  /** The largest radius from `radius` down (by `scales`) that fits here, or null. */
  const fitRadius = (centre: WorldPoint, radius: number, scales: readonly number[] = FIT_SCALES): number | null => {
    for (const scale of scales) {
      const r = Math.max(0.35 * minRadius, radius * scale);
      if (lakeFits(centre, r) && ringRise(centre, r) <= LAKE_RING_RISE) return r;
    }
    return null;
  };
  const lakeFits = (centre: WorldPoint, radius: number): boolean =>
    settlementGap(centre, "lake") >= radius
    && (!terrain.ocean || oceanLandDistance(terrain.ocean, ...centre) > radius * 1.3 + LAKE_TRANSITION + 40)
    && Math.min(centre[0] - bounds.min[0], bounds.max[0] - centre[0], centre[1] - bounds.min[1], bounds.max[1] - centre[1]) >= radius + 0.08 * extent
    && lakes.every((lake) => Math.hypot(lake.centre[0] - centre[0], lake.centre[1] - centre[1]) >= lake.radius + radius + 80)
    && brief.roads.nodes.every((node) => {
      const [x, z] = briefToWorld(brief, node.at);
      return Math.hypot(x - centre[0], z - centre[1]) >= radius + 60;
    });
  const addLake = (centre: WorldPoint, radius: number): void => {
    // Two lobe waves and a little noise; the terrain rounds the points into a curve (`lakeOutline`).
    // The fit check uses the nominal radius. A lobe must not enter
    // the settlement gap even when the nominal circle just fits.
    const clearance = settlementGap(centre, "lake");
    const phase = next() * Math.PI * 2;
    const lobes = 2 + Math.floor(next() * 3);
    const detailPhase = next() * Math.PI * 2;
    const detail = lobes + 2 + Math.floor(next() * 2);
    const polygon = Array.from({ length: 16 }, (_, k): WorldPoint => {
      const angle = (k / 16) * Math.PI * 2;
      const r = Math.min(clearance, radius * (1 + 0.14 * Math.sin(lobes * angle + phase)
        + 0.06 * Math.sin(detail * angle + detailPhase) + 0.08 * (next() - 0.5)));
      return [centre[0] + r * Math.cos(angle), centre[1] + r * Math.sin(angle)];
    });
    lakes.push({ id: `lake-${lakes.length + 1}`, centre, radius, polygon });
  };

  // 3a. Lakes in the deepest pits.
  if (lakeCount > 0) {
    const seen = new Uint8Array(count);
    const pits: Array<{ centre: WorldPoint; area: number; depth: number }> = [];
    for (let start = 0; start < count; start += 1) {
      if (seen[start] || blocked[start] || filled[start]! - height[start]! < PIT_DEPTH) continue;
      const stack = [start];
      seen[start] = 1;
      let [cells, depth, sx, sz, deepest] = [0, 0, 0, 0, start];
      while (stack.length) {
        const current = stack.pop()!;
        cells += 1;
        const [x, z] = at(current);
        sx += x;
        sz += z;
        const d = filled[current]! - height[current]!;
        if (d > depth) [depth, deepest] = [d, current];
        const [ci, cj] = [current % side, Math.floor(current / side)];
        for (const [di, dj] of [[1, 0], [-1, 0], [0, 1], [0, -1]] as const) {
          const [ni, nj] = [ci + di, cj + dj];
          if (ni < 0 || nj < 0 || ni > GRID || nj > GRID) continue;
          const neighbour = nj * side + ni;
          if (seen[neighbour] || blocked[neighbour] || filled[neighbour]! - height[neighbour]! < PIT_DEPTH) continue;
          seen[neighbour] = 1;
          stack.push(neighbour);
        }
      }
      // The centre leans to the deepest point, so a long pit's lake sits in its bottom.
      const centroid: WorldPoint = [sx / cells, sz / cells];
      const low = at(deepest);
      pits.push({ centre: [(centroid[0] + low[0]) / 2, (centroid[1] + low[1]) / 2], area: cells * cell * cell, depth });
    }
    pits.sort((a, b) => b.depth * Math.sqrt(b.area) - a.depth * Math.sqrt(a.area));
    for (const pit of pits) {
      if (lakes.length >= lakeCount) break;
      // A pit a quarter of the smallest lake's area still takes one: the lake is carved larger than the pit.
      if (pit.area < 0.1 * Math.PI * minRadius * minRadius) continue;
      const radius = fitRadius(pit.centre, Math.min(maxRadius, Math.max(minRadius, Math.sqrt(pit.area / Math.PI))));
      if (radius !== null) addLake(pit.centre, radius);
    }
  }

  // 4. Rivers, from high ground to the edge, a lake or an earlier river.
  /** A river ends on the shore of the lake it reaches: its bed holds the lake's water in (`briefTerrain.ts`). */
  const insideLake = (point: WorldPoint): Lake | null =>
    lakes.find((lake) => insidePolygon(point[0], point[1], lake.polygon)) ?? null;
  /** River cells and the course each belongs to. */
  const riverCells = new Map<number, number>();
  const courses: Array<{ cells: number[]; endsIn: "edge" | "lake" | "river" | "ocean"; joins?: number }> = [];
  if (rivers > 0) {
    const open = order.filter((index) => !blocked[index] && edgeGap(index) >= 0.15 * extent && (!terrain.ocean || oceanLandDistance(terrain.ocean, ...at(index)) > 100));
    const heights = open.map((index) => height[index]!).sort((a, b) => a - b);
    // Downstream first: the deepest cut a course needs before it ends, and where it ends.
    const cut = new Float64Array(count), mouth = new Int32Array(count);
    for (const index of order) {
      const to = down[index]!;
      const ends = to < 0 || insideLake(at(index)) !== null;
      cut[index] = ends ? 0 : Math.max(filled[index]! - height[index]!, cut[to]!);
      mouth[index] = ends ? index : mouth[to]!;
    }
    const run = (index: number): number => length[index]! - length[mouth[index]!]!;
    const grade = (index: number): number => (height[index]! - height[mouth[index]!]!) / Math.max(cell, run(index));
    const picked: WorldPoint[] = [];
    const free = (index: number): boolean => {
      const start = at(index);
      return !insideLake(start) && picked.every((point) => Math.hypot(point[0] - start[0], point[1] - start[1]) >= 0.25 * extent);
    };
    for (const wanted of COURSES) {
      const high = heights[Math.floor(wanted.above * heights.length)] ?? Infinity;
      const least = wanted.length * (terrain.ocean ? 0.45 : 1) * extent;
      const sources = open.filter((index) => height[index]! >= high && cut[index]! <= wanted.cut
        && length[index]! >= least).sort((a, b) => a - b);
      for (let attempt = 0; attempt < 40 && courses.length < rivers && sources.length; attempt += 1) {
        const draws = Array.from({ length: SOURCE_DRAWS }, () => sources[Math.floor(next() * sources.length)]!).filter(free);
        if (!draws.length) continue;
        const source = draws.reduce((best, index) => (grade(index) < grade(best) ? index : best));
        const start = at(source);
        const cells: number[] = [];
        let endsIn: "edge" | "lake" | "river" | "ocean" = "edge";
        let joins: number | undefined;
        for (let current = source; current >= 0; current = down[current]!) {
          const [ci, cj] = [current % side, Math.floor(current / side)];
          if (cells.length > 2) {
            for (let dj = -1; dj <= 1 && joins === undefined; dj += 1) {
              for (let di = -1; di <= 1 && joins === undefined; di += 1) joins = riverCells.get((cj + dj) * side + ci + di);
            }
          }
          cells.push(current);
          if (terrain.ocean && terrain.ocean.distance(...at(current)) <= -12) { endsIn = "ocean"; break; }
          if (joins !== undefined) {
            endsIn = "river";
            break;
          }
          if (insideLake(at(current))) {
            // The water ends on the shore; its bed carries on into the lake (bank and bed margin).
            if (cells.length > 2) cells.pop();
            endsIn = "lake";
            break;
          }
        }
        if (cells.length * cell < (terrain.ocean ? 0.14 : 0.25) * extent && endsIn !== "lake") continue;
        picked.push(start);
        for (const index of cells) riverCells.set(index, courses.length);
        courses.push({ cells, endsIn, ...(joins === undefined ? {} : { joins }) });
      }
    }
    if (courses.length < rivers) notes.push(`rivers: ${courses.length} of ${rivers} found a course from high ground that does not cut through a ridge`);
  }

  // 3b. Lakes still missing: on a river's lower course (the river ends in it), else on the lowest gentle ground.
  courses.forEach((course, courseIndex) => {
    if (lakes.length >= lakeCount || course.endsIn !== "edge") return;
    // A river another one flows into keeps its whole course.
    if (courses.some((other) => other.joins === courseIndex)) return;
    const wanted = minRadius + next() * (maxRadius - minRadius) * 0.6;
    FIT_SCALES.some((scale) => [0.6, 0.5, 0.7, 0.4].some((share) => {
      const index = Math.floor(share * course.cells.length);
      const centre = at(course.cells[index]!);
      const radius = fitRadius(centre, wanted, [scale]);
      if (radius === null) return false;
      addLake(centre, radius);
      const lake = lakes[lakes.length - 1]!;
      const shore = course.cells.findIndex((cellIndex) => insideLake(at(cellIndex)) === lake);
      course.cells.length = Math.max(2, shore < 0 ? index + 1 : shore);
      course.endsIn = "lake";
      return true;
    }));
  });
  if (lakes.length < lakeCount) {
    // A finer grid does not need more lake centres.
    const every = Math.max(1, Math.round(GRID / GRID_MIN));
    const gentle = order
      .filter((index) => !blocked[index] && !riverCells.has(index) && index % side % every === 0 && Math.floor(index / side) % every === 0)
      .sort((a, b) => height[a]! - height[b]! || a - b);
    // Every spot is tried at full size before any at a smaller one, so a lake shrinks only where none fits.
    while (lakes.length < lakeCount) {
      const wanted = minRadius + next() * (maxRadius - minRadius) * 0.5;
      const place = (centre: WorldPoint, scale: number) => {
        const radius = fitRadius(centre, wanted, [scale]);
        if (radius === null || !courses.every((course) => course.cells.every((index) => {
          const [x, z] = at(index);
          return Math.hypot(x - centre[0], z - centre[1]) >= radius + 30;
        }))) return false;
        addLake(centre, radius);
        return true;
      };
      let placed = FIT_SCALES.some(scale => gentle.some(index => place(at(index), scale)));
      // A natural basin can lie between drainage cells. Refine only near misses
      // at the existing minimum radius, retaining the full shore-rise test.
      if (!placed && brief.terrain.relief?.hills && !brief.terrain.relief.mountains && !terrain.ocean) {
        const radius = .35 * minRadius;
        const near = LAKE_RING_RISE + cell / 4;
        placed = gentle.some(index => {
          const centre = at(index);
          if (!lakeFits(centre, radius) || ringRise(centre, radius, near) > near) return false;
          for (let i = -4; i < 4; i++) for (let j = -4; j < 4; j++) {
            if (place([centre[0] + i * cell / 8, centre[1] + j * cell / 8], 0)) return true;
          }
          return false;
        });
      }
      if (!placed) break;
    }
  }
  if (lakes.length < lakeCount) notes.push(`lakes: room for ${lakes.length} of ${lakeCount}`);

  // Brief entries: a river's cells thinned to a line, in flow order.
  const { width, bedDepth, surfaceDepth } = RIVER_SIZES[options.size];
  const water: Raw[] = [];
  const reach = Math.max(2, Math.round(SMOOTH_REACH / cell));
  const lines: Array<Array<[number, number]>> = [];
  courses.forEach((course, index) => {
    // The cell path turns in 45° steps: a running mean rounds it, ends kept; a point the mean pulls into a settlement's gap stays put.
    const raw = course.cells.map(at);
    const smooth = raw.map((point, k): WorldPoint => {
      const window = Math.min(reach, k, raw.length - 1 - k);
      if (window === 0) return point;
      let [sx, sz] = [0, 0];
      for (let j = k - window; j <= k + window; j += 1) [sx, sz] = [sx + raw[j]![0], sz + raw[j]![1]];
      const mean: WorldPoint = [sx / (2 * window + 1), sz / (2 * window + 1)];
      return settlementGap(mean, "river") < 0 ? point : mean;
    });
    // Close points let the saved spline follow a steep course's level.
    const fine = centreline(smooth).points;
    const total = fine.reduce((sum, point, k) => (k ? sum + Math.hypot(point[0] - fine[k - 1]![0], point[1] - fine[k - 1]![1]) : 0), 0);
    const stride = Math.max(1, Math.round(LINE_STEP / (total / Math.max(1, fine.length - 1))));
    let line = fine.filter((_, k) => (k % stride === 0 && fine.length - 1 - k >= stride / 2) || k === fine.length - 1).map(([x, z]) => {
      // The edge cell sits on the area's border; keep the line just inside it.
      return toBrief([Math.min(bounds.max[0] - 2, Math.max(bounds.min[0] + 2, x)), Math.min(bounds.max[1] - 2, Math.max(bounds.min[1] + 2, z))]);
    });
    if (course.endsIn === "ocean") {
      // Join inside the shoreline channel, rather than projecting a flat ribbon
      // into open sea. The end lies where the uncarved ground is just above sea.
      let shore = line.length - 1;
      while (shore >= 0 && terrain.ocean!.distance(...briefToWorld(brief, line[shore]!)) < 4) shore--;
      if (shore < 0 || shore === line.length - 1) { notes.push(`river ${index + 1}: no shoreline crossing`); return; }
      let a = briefToWorld(brief, line[shore]!), b = briefToWorld(brief, line[shore + 1]!);
      for (let step = 0; step < 20; step++) {
        const mid: WorldPoint = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
        if (terrain.ocean!.distance(...mid) > 4) a = mid; else b = mid;
      }
      const end = toBrief([(a[0] + b[0]) / 2, (a[1] + b[1]) / 2]);
      const endpoint = briefToWorld(brief, end);
      let inletStart = line.length - 1;
      while (inletStart >= 0 && terrain.ocean!.distance(...briefToWorld(brief, line[inletStart]!)) < 80) inletStart--;
      if (inletStart < 0) { notes.push(`river ${index + 1}: no safe terminal reach to the Ocean`); return; }
      const start = briefToWorld(brief, line[inletStart]!);
      let safe = true;
      for (let step = 0; step <= 32; step++) {
        const point: WorldPoint = [start[0] + (endpoint[0] - start[0]) * step / 32, start[1] + (endpoint[1] - start[1]) * step / 32];
        if (settlementGap(point, "river") < 0 || insideLake(point)) safe = false;
      }
      if (!safe) { notes.push(`river ${index + 1}: Ocean mouth would enter a settlement or lake; left out`); return; }
      line = [...line.slice(0, inletStart + 1), end];
    }
    // A tributary ends on the line of the river it joins.
    const joined = course.joins === undefined ? undefined : lines[course.joins];
    if (joined) {
      const end = line[line.length - 1]!;
      line.push(joined.reduce((best, point) =>
        (Math.hypot(point[0] - end[0], point[1] - end[1]) < Math.hypot(best[0] - end[0], best[1] - end[1]) ? point : best)));
    }
    lines[index] = line;
    if (line.length >= 2) water.push({ id: `river-${index + 1}`, kind: "river", line, width, bedDepth, surfaceDepth, ...(course.endsIn === "ocean" ? { outlet: "ocean" } : {}) });
  });
  for (const lake of lakes) {
    water.push({ id: lake.id, kind: "lake", polygon: lake.polygon.map(toBrief), bedDepth: RANDOM_LAKE_DEPTH, ...(options.shelf ? { shelf: { ...options.shelf } } : {}) });
  }
  return water;
}
