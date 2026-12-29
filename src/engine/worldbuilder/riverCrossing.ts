/**
 * The way a river takes across the whole map, from one side to the opposite one (user decision 2026-12-28).
 *
 * Water never rises downstream, so a course is judged by how deep it has to cut: carried from the inlet, its level
 * falls to the lowest ground it has met, and any higher ground after that is cut through. `courseAcross` draws
 * one within a limit on that cut that keeps to the valley floors and wanders. Pure and deterministic; dependency-free.
 */
import { CellHeap } from "./cellHeap.ts";
import { gradientNoise } from "./noise.ts";

/** Square grid of ground heights; a river keeps to the `open` cells. */
export interface CrossingGrid {
  side: number;
  cell: number;
  height: Float64Array;
  open: Uint8Array;
}

/** Where a course may start or end. */
export interface CrossingEnd {
  cell: number;
  /** The level the water brings in at a start; the highest ground it still has to cut through beyond an end. */
  ground: number;
  /** What choosing it costs, metres of course. */
  cost: number;
  /** What each metre cut beyond an end adds to that. */
  dig: number;
}

const STEPS = [[-1, -1], [0, -1], [1, -1], [-1, 0], [1, 0], [-1, 1], [0, 1], [1, 1]] as const;

function* neighbours({ side, open }: CrossingGrid, index: number): Generator<[number, number]> {
  const i = index % side, j = (index - i) / side;
  for (const [di, dj] of STEPS) {
    const ni = i + di, nj = j + dj;
    if (ni < 0 || nj < 0 || ni >= side || nj >= side) continue;
    const next = nj * side + ni;
    if (open[next]) yield [next, di && dj ? Math.SQRT2 : 1];
  }
}

/**
 * The lowest level water can have in each cell and still reach an outlet without cutting deeper than `cut`;
 * infinite where no water does. It stands no higher than the ground it crosses.
 */
function neededLevel(grid: CrossingGrid, outlets: readonly CrossingEnd[], cut: number): Float64Array {
  const { height } = grid;
  const level = new Float64Array(height.length).fill(Infinity);
  const heap = new CellHeap(level), done = new Uint8Array(level.length);
  for (const { cell, ground } of outlets) {
    level[cell] = Math.min(level[cell]!, Math.max(ground, height[cell]!) - cut);
    heap.push(cell);
  }
  while (heap.size > 0) {
    const current = heap.pop();
    if (done[current]) continue;
    done[current] = 1;
    // Too low for what lies ahead of it.
    if (level[current]! > height[current]!) continue;
    for (const [next] of neighbours(grid, current)) {
      if (done[next]) continue;
      const value = Math.max(height[next]! - cut, level[current]!);
      if (value >= level[next]!) continue;
      level[next] = value;
      heap.push(next);
    }
  }
  return level.map((value, cell) => value > height[cell]! ? Infinity : value);
}

/** Mean ground within `reach` cells, from a summed table. */
function meanGround({ side, height }: CrossingGrid, reach: number): Float64Array {
  const sums = new Float64Array((side + 1) ** 2);
  for (let j = 0; j < side; j += 1) {
    for (let i = 0, row = 0; i < side; i += 1) {
      row += height[j * side + i]!;
      sums[(j + 1) * (side + 1) + i + 1] = sums[j * (side + 1) + i + 1]! + row;
    }
  }
  return height.map((_, index) => {
    const i = index % side, j = (index - i) / side;
    const [left, right, top, bottom] = [Math.max(0, i - reach), Math.min(side, i + reach + 1), Math.max(0, j - reach), Math.min(side, j + reach + 1)];
    const at = (x: number, z: number): number => sums[z * (side + 1) + x]!;
    return (at(right, bottom) - at(left, bottom) - at(right, top) + at(left, top)) / ((right - left) * (bottom - top));
  });
}

/**
 * Water runs down a hillside, not along it: ground lower than the river this far to its side, metres, is dear.
 * The first metre is free, for a plain is never level; every `PERCH_DROP` metres past it cost `PERCH_COST` times
 * the course's own length, up to `PERCH_MOST` of them.
 */
const PERCH_REACH = 32;
const PERCH_EASE = 1;
const PERCH_DROP = 4;
const PERCH_COST = 30;
const PERCH_MOST = 8;

/** Levels kept for one cell: dearer ways in count only if they bring the water in higher. */
const LEVEL_STEP = 0.5;

/** The cells of a course from an inlet to an outlet that cuts no deeper than `cut`, in flow order, and how hard it goes. */
export function courseAcross<End extends CrossingEnd>(
  grid: CrossingGrid, inlets: readonly End[], outlets: readonly End[], cut: number, seed: number,
): { cells: number[]; from: End; to: End; cost: number } | null {
  const { side, cell, height } = grid;
  const need = neededLevel(grid, outlets, cut);
  const extent = (side - 1) * cell;
  // Low ground by its near surroundings and by the country round it: a stream's bed, and the valley it lies in.
  const near = meanGround(grid, Math.max(2, Math.round(110 / cell))), country = meanGround(grid, Math.round(0.25 * extent / cell));
  // Bends come at two sizes: the way across the map, and the river's own.
  const wide = 0.3 * extent, own = Math.min(260, 0.2 * extent);
  const ease = Float64Array.from(height, (ground, index) => {
    const x = index % side * cell, z = Math.floor(index / side) * cell;
    // The sides of the map are no place for its river.
    const border = Math.min(x, z, extent - x, extent - z) / (0.25 * extent);
    const wander = 4 * Math.max(0, 1 - border) + 2 * gradientNoise(x / wide, z / wide, seed) + 1.8 * gradientNoise(x / own, z / own, seed + 1);
    return Math.exp(wander + 1.1 * Math.tanh((ground - near[index]!) / 3.5) + 1.6 * Math.tanh((ground - country[index]!) / 12));
  });
  // The lower of the banks a step passes between.
  const reachBeside = Math.max(1, Math.round(PERCH_REACH / cell));
  const beside = (place: number, next: number): number => {
    const i = next % side, j = Math.floor(next / side), di = i - place % side, dj = j - Math.floor(place / side);
    let lowest = Infinity;
    for (let k = 1; k <= reachBeside; k += 1) {
      for (const sign of [k, -k]) {
        const [x, z] = [i - dj * sign, j + di * sign];
        if (x >= 0 && z >= 0 && x < side && z < side) lowest = Math.min(lowest, height[z * side + x]!);
      }
    }
    return lowest;
  };
  const goal = new Map<number, End[]>();
  for (const outlet of outlets) goal.set(outlet.cell, [...goal.get(outlet.cell) ?? [], outlet]);
  // One label a way in: its cost, the level it brings, the label before it and the end it starts from or stops at.
  const cost: number[] = [], level: number[] = [], at: number[] = [], from: number[] = [], ends: Array<End | undefined> = [];
  const heap = new CellHeap(cost);
  const add = (value: number, water: number, place: number, before: number, end?: End): void => {
    cost.push(value);
    level.push(water);
    at.push(place);
    from.push(before);
    ends.push(end);
    heap.push(cost.length - 1);
  };
  for (const inlet of inlets) if (inlet.ground >= need[inlet.cell]!) add(inlet.cost, inlet.ground, inlet.cell, -1, inlet);
  const reached = new Float64Array(height.length).fill(-Infinity);
  while (heap.size > 0) {
    const label = heap.pop(), place = at[label]!, water = level[label]!;
    const to = ends[label];
    if (to && from[label]! >= 0) {
      const cells: number[] = [];
      let first = label;
      for (let step = from[label]!; step >= 0; step = from[step]!) {
        cells.push(at[step]!);
        first = step;
      }
      return { cells: cells.reverse(), from: ends[first]!, to, cost: cost[label]! };
    }
    if (water <= reached[place]! + (reached[place]! > -Infinity ? LEVEL_STEP : 0)) continue;
    reached[place] = water;
    for (const end of goal.get(place) ?? []) {
      if (end.ground - water <= cut) add(cost[label]! + end.cost + end.dig * Math.max(0, end.ground - water), water, place, label, end);
    }
    for (const [next, reach] of neighbours(grid, place)) {
      const carried = Math.min(water, height[next]!);
      if (carried < need[next]! || carried <= reached[next]!) continue;
      const depth = (height[next]! - carried) / Math.max(1, cut);
      const perch = Math.min(PERCH_MOST, Math.max(0, carried - beside(place, next) - PERCH_EASE) / PERCH_DROP);
      add(cost[label]! + reach * cell * ease[next]! * (1 + 4 * depth * depth + PERCH_COST * perch), carried, next, label);
    }
  }
  return null;
}
