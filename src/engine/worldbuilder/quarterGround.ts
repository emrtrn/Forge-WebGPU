/**
 * The ground a settlement's roads enclose, for its old quarter (PSL.11): which
 * pools there are, how far from the roads each cell lies, and the cheapest ways
 * through one.
 *
 * Roads and blocked ground are walls on a grid; what a flood from the world's
 * edge does not reach is a pool. The walls are a little thicker than the roads,
 * so two that nearly meet still close it. Pure; dependency-free.
 */
import { cellCenter, createField, distanceField, fieldAt, gridSpecForBounds, heightField, type Field, type GridSpec } from "./field.ts";
import type { StreetLine } from "./masks.ts";
import { fbm } from "./noise.ts";
import type { WorldPoint } from "./normalize.ts";
import { MinHeap } from "./routeQueue.ts";

const CELL = 4;
/** Roads whose edges come this close enclose a pool between them, metres. */
const CLOSED_GAP = 6;
/** Distances from the roads are exact up to here, and go on from cell to cell, metres. */
const EXACT = 12;
/** Metres over which the seeded field that makes a street wander changes, and how dear its worst ground is. */
const WANDER_SPAN = 34, WANDER_COST = 5;
/** What a street's steepest allowed grade costs, and a cross slope of one in four, against a level metre. */
const GRADE_COST = 3, CROSS_COST = 3;
const NEIGHBOURS = [[1, 0], [0, 1], [-1, 0], [0, -1], [1, 1], [-1, 1], [-1, -1], [1, -1]] as const;

export interface Pool {
  spec: GridSpec;
  /** 1 for the pool's cells. */
  cells: Uint8Array;
  /** Metres from each cell to the enclosing roads' edges. */
  inside: Field;
  heights: Field;
  areaM2: number;
}

/** The pools between `lines`, in the order the grid meets them. `blocked` says where nothing can be built. */
export function enclosedPools(lines: readonly StreetLine[], bounds: { min: WorldPoint; max: WorldPoint },
  sampleHeight: (x: number, z: number) => number | null, blocked: (point: WorldPoint) => boolean): Pool[] {
  const spec = gridSpecForBounds(bounds, CELL), { width, depth } = spec;
  const inside = distanceField(spec, lines.map(({ points, halfWidths }) => ({ kind: "polyline", points, radii: halfWidths })), EXACT);
  carryOn(inside);
  const heights = heightField(spec, sampleHeight);
  // 0 not seen, 1 wall, 2 open country, 3 and up a pool.
  const mark = new Uint16Array(width * depth);
  for (let cell = 0; cell < mark.length; cell++) {
    if (inside.values[cell]! <= CLOSED_GAP / 2 || Number.isNaN(heights.values[cell]!) || blocked(centreOf(spec, cell))) mark[cell] = 1;
  }
  const flood = (from: number[], value: number): number => {
    let count = 0;
    for (const cell of from) if (!mark[cell]) mark[cell] = value;
    const open = from.filter((cell) => mark[cell] === value);
    while (open.length) {
      const cell = open.pop()!;
      count++;
      for (const next of around(spec, cell, 4)) if (!mark[next]) {
        mark[next] = value;
        open.push(next);
      }
    }
    return count;
  };
  const edge: number[] = [];
  for (let i = 0; i < width; i++) edge.push(i, (depth - 1) * width + i);
  for (let j = 0; j < depth; j++) edge.push(j * width, j * width + width - 1);
  flood(edge, 2);
  const pools: Pool[] = [];
  for (let cell = 0; cell < mark.length; cell++) if (!mark[cell]) {
    const value = pools.length + 3;
    const count = flood([cell], value);
    pools.push({ spec, cells: Uint8Array.from(mark, (m) => (m === value ? 1 : 0)), inside, heights, areaM2: count * CELL * CELL });
  }
  return pools;
}

/** Distances past `EXACT`, from neighbour to neighbour in two sweeps: a few percent long at odd angles. */
function carryOn({ width, depth, cellSize, values }: Field): void {
  for (let cell = 0; cell < values.length; cell++) if (values[cell]! >= EXACT) values[cell] = 1e6;
  const straight = cellSize, slant = cellSize * Math.SQRT2;
  const sweep = (cell: number, way: 1 | -1) => {
    const i = cell % width, j = Math.floor(cell / width), row = j - way >= 0 && j - way < depth, before = i - way >= 0 && i - way < width;
    let least = values[cell]!;
    if (before) least = Math.min(least, values[cell - way]! + straight);
    if (row) {
      least = Math.min(least, values[cell - way * width]! + straight);
      if (before) least = Math.min(least, values[cell - way * width - way]! + slant);
      if (i + way >= 0 && i + way < width) least = Math.min(least, values[cell - way * width + way]! + slant);
    }
    values[cell] = least;
  };
  for (let cell = 0; cell < values.length; cell++) sweep(cell, 1);
  for (let cell = values.length - 1; cell >= 0; cell--) sweep(cell, -1);
}

export const centreOf = (spec: GridSpec, cell: number): WorldPoint => cellCenter(spec, cell % spec.width, Math.floor(cell / spec.width));

export function cellAt({ origin, cellSize, width, depth }: GridSpec, [x, z]: WorldPoint): number {
  const i = Math.floor((x - origin[0]) / cellSize), j = Math.floor((z - origin[1]) / cellSize);
  return i >= 0 && j >= 0 && i < width && j < depth ? j * width + i : -1;
}

export function around({ width, depth }: GridSpec, cell: number, count: 4 | 8 = 8): number[] {
  const i = cell % width, j = Math.floor(cell / width), found: number[] = [];
  for (let n = 0; n < count; n++) {
    const a = i + NEIGHBOURS[n]![0], b = j + NEIGHBOURS[n]![1];
    if (a >= 0 && b >= 0 && a < width && b < depth) found.push(b * width + a);
  }
  return found;
}

/** Cells of `cells` that hang together, largest first. */
export function patches(spec: GridSpec, cells: (cell: number) => boolean): number[][] {
  const seen = new Uint8Array(spec.width * spec.depth), found: number[][] = [];
  for (let start = 0; start < seen.length; start++) {
    if (seen[start] || !cells(start)) continue;
    const patch = [start];
    seen[start] = 1;
    for (let at = 0; at < patch.length; at++) for (const next of around(spec, patch[at]!, 4)) if (!seen[next] && cells(next)) {
      seen[next] = 1;
      patch.push(next);
    }
    found.push(patch);
  }
  return found.sort((a, b) => b.length - a.length || a[0]! - b[0]!);
}

/** What a metre of street costs on each cell, apart from its grade: Infinity where none may run. */
export function streetCost(pool: Pool, seed: number, own: (cell: number) => number): Field {
  const { spec, cells } = pool, cost = createField(spec, Infinity);
  for (let cell = 0; cell < cells.length; cell++) {
    if (!cells[cell]) continue;
    const extra = own(cell);
    if (extra === Infinity) continue;
    const [x, z] = centreOf(spec, cell);
    cost.values[cell] = 1 + extra + WANDER_COST * Math.max(0, fbm(x / WANDER_SPAN, z / WANDER_SPAN, 2, seed) + 0.25);
  }
  return cost;
}

export interface Ways {
  /** Cost to each cell, Infinity where no street reaches. */
  cost: Float64Array;
  /** Cells from the start to `cell`. */
  to: (cell: number) => number[];
}

/** The cheapest ways from a cell to all others no dearer than `most`. A grade past `maxGrade` is taken only as a last resort. */
export function waysFrom(start: number, ground: Field, heights: Field, maxGrade: number, most = Infinity): Ways {
  const { width, cellSize } = ground, size = ground.values.length;
  const cost = new Float64Array(size).fill(Infinity), parent = new Int32Array(size).fill(-1), done = new Uint8Array(size);
  const queue = new MinHeap();
  cost[start] = 0;
  queue.push(0, start);
  while (queue.size) {
    const cell = queue.pop();
    if (done[cell]) continue;
    done[cell] = 1;
    for (const next of around(ground, cell)) {
      const metre = ground.values[next]!;
      if (done[next] || metre === Infinity) continue;
      const diagonal = next % width !== cell % width && Math.floor(next / width) !== Math.floor(cell / width);
      const run = diagonal ? cellSize * Math.SQRT2 : cellSize;
      const grade = Math.abs(heights.values[next]! - heights.values[cell]!) / run / maxGrade;
      const cross = crossSlope(heights, cell, next);
      const total = cost[cell]! + run * (metre + GRADE_COST * grade * grade * (grade > 1.4 ? 4 : 1) + CROSS_COST * Math.min(2, cross * 4) ** 2);
      if (total >= cost[next]! || total > most) continue;
      cost[next] = total;
      parent[next] = cell;
      queue.push(total, next);
    }
  }
  return { cost, to: (cell) => {
    const path = [cell];
    while (parent[path.at(-1)!]! >= 0) path.push(parent[path.at(-1)!]!);
    return path.reverse();
  } };
}

/** Slope of the ground across the step between two cells. */
function crossSlope(heights: Field, cell: number, next: number): number {
  const { width } = heights, di = next % width - cell % width, dj = Math.floor(next / width) - Math.floor(cell / width);
  const [x, z] = centreOf(heights, cell), reach = 2 * heights.cellSize, length = Math.hypot(di, dj);
  const a = fieldAt(heights, x - dj / length * reach, z + di / length * reach), b = fieldAt(heights, x + dj / length * reach, z - di / length * reach);
  return Number.isNaN(a) || Number.isNaN(b) ? 0 : Math.abs(a - b) / (2 * reach);
}
