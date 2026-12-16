import { fieldAt, type Field, type GridSpec } from "./field.ts";
import type { WorldPoint } from "./normalize.ts";
import { MinHeap } from "./routeQueue.ts";

const HEADINGS = 36;
const HEADING_STEP = 2 * Math.PI / HEADINGS;
const EXPANSION_LIMIT = 350_000;
const POINT_LIMIT = 256;

type Grid = { spec: GridSpec; water: Field; blocked: Field; guide?: Field };
type Pose = { x: number; z: number; heading: number; parent: number; cost: number; key: number; low: number; high: number };
type Request = { from: WorldPoint; to: WorldPoint; minTurnRadius: number; maxSlopeDeg: number; maxEarthworkM?: number };

/** A* over position and heading. Successors move forward on a straight line
 * or tangent arc, so a grid shortcut cannot introduce a tight hairpin. */
export function findCurvedRoute(grid: Grid, heights: Field, request: Request, accept?: (points: WorldPoint[]) => boolean): WorldPoint[] | null {
  const { spec, blocked, water } = grid;
  // Allow for the rounding of serialized spline points.
  const radius = request.minTurnRadius * 1.05;
  const turnSteps = Math.min(3, Math.max(1, Math.ceil(Math.max(8, spec.cellSize * 1.5) / (radius * HEADING_STEP))));
  const step = Math.max(8, spec.cellSize * 1.5, radius * turnSteps * HEADING_STEP);
  const targetGrade = Math.tan(request.maxSlopeDeg * Math.PI / 180);
  const earthwork = request.maxEarthworkM === undefined ? Infinity : request.maxEarthworkM + 0.35;
  const queue = new MinHeap();
  const best = new Float64Array(spec.width * spec.depth * HEADINGS).fill(Infinity);
  const poses: Pose[] = [];

  const cell = (x: number, z: number) => {
    const i = Math.floor((x - spec.origin[0]) / spec.cellSize);
    const j = Math.floor((z - spec.origin[1]) / spec.cellSize);
    return i >= 0 && j >= 0 && i < spec.width && j < spec.depth ? j * spec.width + i : -1;
  };
  const toGoal = (x: number, z: number) => Math.hypot(request.to[0] - x, request.to[1] - z);
  const potential = remainingTravel(grid, heights, cell(...request.to), targetGrade);

  function enqueue(x: number, z: number, heading: number, parent: number, cost: number, low: number, high: number) {
    const at = cell(x, z);
    if (at < 0) return;
    const key = at * HEADINGS + heading;
    if (cost >= best[key]!) return;
    best[key] = cost;
    const left = potential[at]!;
    queue.push(cost + 1.55 * (Number.isFinite(left) ? left : toGoal(x, z)), poses.length);
    poses.push({ x, z, heading, parent, cost, key, low, high });
  }

  const sample = (x: number, z: number) => {
    const at = cell(x, z);
    if (at < 0 || blocked.values[at]! >= 0.5) return null;
    const sampled = fieldAt(heights, x, z);
    const height = Number.isFinite(sampled) ? sampled : heights.values[at]!;
    return Number.isFinite(height) ? { height, wet: water.values[at]! >= 0.5 } : null;
  };

  function legCost(pose: Pose, length: number, turn: number) {
    const pieces = Math.max(2, Math.ceil(length / (spec.cellSize * 0.8)));
    let previous = sample(pose.x, pose.z);
    if (!previous) return null;
    let cost = 0.35 * radius * Math.abs(turn);
    const run = length / pieces;
    const rise = targetGrade * run;
    let { low, high } = pose;
    for (let i = 1; i <= pieces; i++) {
      const [x, z] = advance(pose, length, turn, i / pieces);
      const next = sample(x, z);
      if (!next) return null;
      low = Math.max(low - rise, next.height - earthwork);
      high = Math.min(high + rise, next.height + earthwork);
      if (low > high) return null;
      cost += terrainTravel(run, next.height - previous.height, targetGrade, next.wet);
      if (grid.guide) cost += run * grid.guide.values[cell(x, z)]! / 8;
      previous = next;
    }
    return { cost, low, high };
  }

  const start = sample(...request.from);
  if (!start) return null;
  for (let heading = 0; heading < HEADINGS; heading++) {
    enqueue(...request.from, heading, -1, 0, start.height - earthwork, start.height + earthwork);
  }
  for (let n = 0; queue.size && n < EXPANSION_LIMIT; n++) {
    const index = queue.pop();
    const pose = poses[index]!;
    if (pose.cost !== best[pose.key]) continue;
    const dx = request.to[0] - pose.x, dz = request.to[1] - pose.z;
    const span = Math.hypot(dx, dz);
    if (span < step * 1.9) {
      const [dot, cross] = [dx * Math.cos(pose.heading * HEADING_STEP) + dz * Math.sin(pose.heading * HEADING_STEP),
        dz * Math.cos(pose.heading * HEADING_STEP) - dx * Math.sin(pose.heading * HEADING_STEP)];
      const angle = Math.atan2(cross, dot);
      const turn = 2 * angle;
      const arcRadius = span / (2 * Math.abs(Math.sin(angle)));
      const length = Math.abs(turn) < 1e-6 ? span : arcRadius * Math.abs(turn);
      if (span < 1e-6 || (dot > 0 && Math.abs(angle) < Math.PI / 3 && arcRadius >= radius
        && legCost(pose, length, turn))) {
        const path: WorldPoint[] = [];
        for (let i = index; i >= 0; i = poses[i]!.parent) path.push([poses[i]!.x, poses[i]!.z]);
        path.reverse();
        if (path.length + 2 > POINT_LIMIT) continue;
        if (span > 3 && Math.abs(turn) > HEADING_STEP) path.push(advance(pose, length, turn, 0.5));
        if (span > 1e-6) path.push(request.to);
        if (!accept || accept(path)) return path;
      }
    }

    for (const change of [0, turnSteps, -turnSteps]) {
      const turn = change * HEADING_STEP;
      const [x, z] = advance(pose, step, turn, 1);
      const leg = legCost(pose, step, turn);
      if (leg) enqueue(x, z, (pose.heading + change + HEADINGS) % HEADINGS, index, pose.cost + leg.cost, leg.low, leg.high);
    }
  }
  return null;
}

/** A reverse terrain search guides the heading search through passes while
 * leaving it room to choose where a full-radius turn fits. */
function remainingTravel(grid: Grid, heights: Field, goal: number, grade: number): Float64Array {
  const { width, depth, cellSize } = grid.spec;
  const remaining = new Float64Array(width * depth).fill(Infinity);
  if (goal < 0 || !Number.isFinite(heights.values[goal]!)) return remaining;
  const visited = new Uint8Array(remaining.length);
  const queue = new MinHeap();
  remaining[goal] = 0;
  queue.push(0, goal);
  const moves = [[1, 0], [0, 1], [-1, 0], [0, -1], [1, 1], [1, -1], [-1, 1], [-1, -1]] as const;
  while (queue.size) {
    const current = queue.pop();
    if (visited[current]) continue;
    visited[current] = 1;
    const x = current % width, z = Math.floor(current / width);
    for (const [dx, dz] of moves) {
      const a = x + dx, b = z + dz;
      if (a < 0 || b < 0 || a >= width || b >= depth) continue;
      const next = b * width + a;
      if (visited[next] || grid.blocked.values[next]! >= 0.5) continue;
      const rise = heights.values[next]! - heights.values[current]!;
      if (!Number.isFinite(rise)) continue;
      const run = cellSize * (dx && dz ? Math.SQRT2 : 1);
      const cost = remaining[current]! + terrainTravel(run, rise, grade, grid.water.values[current]! >= 0.5)
        + (grid.guide ? run * grid.guide.values[current]! / 8 : 0);
      if (cost >= remaining[next]!) continue;
      remaining[next] = cost;
      queue.push(cost, next);
    }
  }
  return remaining;
}

function terrainTravel(distance: number, rise: number, grade: number, wet: boolean): number {
  const ratio = Math.abs(rise) / (distance * grade);
  const excess = Math.max(0, ratio - 0.8);
  return distance * (1 + 0.35 * ratio + 7 * excess * excess + (wet ? 14 : 0));
}

function advance(pose: Pose, distance: number, turn: number, fraction: number): WorldPoint {
  const h = pose.heading * HEADING_STEP;
  if (!turn) return [pose.x + distance * fraction * Math.cos(h), pose.z + distance * fraction * Math.sin(h)];
  const end = h + turn * fraction;
  const r = distance / turn;
  return [pose.x + r * (Math.sin(end) - Math.sin(h)), pose.z + r * (Math.cos(h) - Math.cos(end))];
}
