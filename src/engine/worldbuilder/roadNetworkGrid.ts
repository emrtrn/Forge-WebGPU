/** The collector search unwinds the map along a ray. A shortest path
 * from one lip of the cut to the other must circle the interior. */
import { BRIDGE_BANK_REACH } from "./bridges.ts";
import { cellCenter, createField, gridSpecForBounds, slopeField } from "./field.ts";
import type { WorldPoint } from "./normalize.ts";
import type { CoverName, Landform } from "./randomWorld.ts";
import type { RoadNetworkRequest } from "./roadNetwork.ts";
import { LAKE_ROAD_CLEARANCE, WATER_COST } from "./route.ts";
import { MinHeap } from "./routeQueue.ts";

const CELL_M = 10;
const MAX_CELLS = 100_000;
const SPACING_M: Record<Landform, number> = {
  plain: 520, valley: 550, island: 550, hills: 600, coast: 600, mountains: 800,
};
const COVER_SCALE: Record<CoverName, number> = {
  farmland: .85, forest: 1, meadow: 1, steppe: 1.15, alpine: 1.2, desert: 1.3,
};

export function distance(a: WorldPoint, b: WorldPoint): number {
  return Math.hypot(b[0] - a[0], b[1] - a[1]);
}

export function mix(a: WorldPoint, b: WorldPoint, t: number): WorldPoint {
  return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
}

export function clearance({ land, limits }: RoadNetworkRequest, [x, z]: WorldPoint) {
  const width = Math.max(limits.collector.width, limits.local.width, limits.track.width);
  return Math.min(land.lake?.(x, z) ?? Infinity, (land.shore?.(x, z) ?? Infinity) - width / 2) - LAKE_ROAD_CLEARANCE;
}

// Sample only nearby course segments. A road can cross the bed on a deck,
// but must be clear of the entire carved bank at each end of that deck.
function waterIndex(request: RoadNetworkRequest) {
  type Piece = { a: WorldPoint; dx: number; dz: number; rr: number; radius: number };
  const blocks = new Map<number, Piece[]>();
  const bin = (x: number) => Math.floor(x / 32);
  for (const r of request.rivers) for (let k = 1; k < r.points.length; k++) {
    const a = r.points[k - 1]!, b = r.points[k]!, dx = b[0] - a[0], dz = b[1] - a[1];
    const piece = { a, dx, dz, rr: dx * dx + dz * dz || 1, radius: r.halfWidth };
    const pad = piece.radius + BRIDGE_BANK_REACH + 3;
    for (let z = bin(Math.min(a[1], b[1]) - pad); z <= bin(Math.max(a[1], b[1]) + pad); z++)
      for (let x = bin(Math.min(a[0], b[0]) - pad); x <= bin(Math.max(a[0], b[0]) + pad); x++) {
        const id = x + z * 65536;
        if (!blocks.has(id)) blocks.set(id, []);
        blocks.get(id)!.push(piece);
      }
  }
  return ([x, z]: WorldPoint) => {
    const pieces = blocks.get(bin(x) + bin(z) * 65536);
    if (!pieces) return Infinity;
    let best = Infinity;
    for (const { a, dx, dz, rr, radius } of pieces) {
      const u = x - a[0], v = z - a[1], t = Math.max(0, Math.min(1, (u * dx + v * dz) / rr));
      best = Math.min(best, Math.sqrt((u - dx * t) ** 2 + (v - dz * t) ** 2) - radius);
    }
    return best;
  };
}

// An irregular polygon sets the preferred corridor, not mandatory stops.
// Alternating radii leave broad lobes and recesses. A nearby lake or
// river can draw a corner towards a dry shore or an accessible crossing.
function outline(grid: Grid, phase: number, cx: number, cz: number, rx: number, rz: number) {
  let seed = Math.floor(phase * 1e8);
  const random = () => ((seed = Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296;
  const count = 8 + 2 * Math.floor(random() * 3);
  const vertices = Array.from({ length: count }, (_, i) => {
    const theta = phase + (i + .42 * (random() - .5)) * 2 * Math.PI / count;
    const radius = i % 2 === 0 ? .93 + random() * .06 : .49 + random() * .25;
    const scale = radius / Math.max(Math.abs(Math.cos(theta)), Math.abs(Math.sin(theta)));
    let x = scale * Math.cos(theta), z = scale * Math.sin(theta);
    let best = Infinity;
    const tx = cx + x * rx, tz = cz + z * rz;
    for (const j of grid.cells) {
      const p = grid.points[j]!;
      const d = ((p[0] - tx) / rx) ** 2 + ((p[1] - tz) / rz) ** 2;
      if (d > .04) continue;
      const cost = d + .002 * grid.slope[j]! + .00035 * Math.min(100, grid.river[j]!, grid.wall[j]!);
      if (cost < best) { best = cost; x = (p[0] - cx) / rx; z = (p[1] - cz) / rz; }
    }
    return { x, z, theta };
  });
  return (u: number, v: number) => {
    let angle = Math.atan2(v, u);
    while (angle < vertices[0]!.theta) angle += 2 * Math.PI;
    while (angle >= vertices[0]!.theta + 2 * Math.PI) angle -= 2 * Math.PI;
    let i = 0;
    while (i + 1 < count && vertices[i + 1]!.theta < angle) i++;
    const a = vertices[i]!, b = vertices[(i + 1) % count]!;
    const dx = b.x - a.x, dz = b.z - a.z;
    const t = Math.max(0, Math.min(1, ((u - a.x) * dx + (v - a.z) * dz) / (dx * dx + dz * dz)));
    return (u - a.x - t * dx) ** 2 + (v - a.z - t * dz) ** 2;
  };
}

// Only lower distances in the corridor touched by the new polyline.
// The same field can then serve all the remaining faces.
export function stamp(grid: { points: WorldPoint[]; step: number; width: number }, field: Float32Array, line: readonly WorldPoint[], reach: number, radius = 0) {
  const { points, width, step } = grid;
  const [x0, z0] = points[0]!;
  const pad = reach + radius;
  for (let k = 1; k < line.length; k++) {
    const a = line[k - 1]!, b = line[k]!, dx = b[0] - a[0], dz = b[1] - a[1];
    const d = dx * dx + dz * dz || 1;
    const left = Math.max(0, Math.ceil((Math.min(a[0], b[0]) - pad - x0) / step));
    const right = Math.min(width - 1, Math.floor((Math.max(a[0], b[0]) + pad - x0) / step));
    const top = Math.max(0, Math.ceil((Math.min(a[1], b[1]) - pad - z0) / step));
    const bottom = Math.min(points.length / width - 1, Math.floor((Math.max(a[1], b[1]) + pad - z0) / step));
    for (let row = top; row <= bottom; row++)for (let i = row * width + left; i <= row * width + right; i++) {
      const p = points[i]!, x = p[0], z = p[1];
      const t = Math.max(0, Math.min(1, ((x - a[0]) * dx + (z - a[1]) * dz) / d));
      const u = x - (a[0] + dx * t), v = z - (a[1] + dz * t);
      if (u * u + v * v < (field[i]! + radius) ** 2) field[i] = Math.max(0, Math.sqrt(u * u + v * v) - radius);
    }
  }
}

export type Grid = ReturnType<typeof networkGrid>;

export function networkGrid(request: RoadNetworkRequest, band: number) {
  const { bounds: { min, max }, land, landform, cover, limits, rivers } = request;
  const spanX = max[0] - min[0], spanZ = max[1] - min[1], side = Math.min(spanX, spanZ);
  const step = Math.max(CELL_M, Math.sqrt(spanX * spanZ / MAX_CELLS));
  const spec = gridSpecForBounds(request.bounds, step);
  const { width, depth } = spec;
  const count = width * depth;
  const points = Array.from({ length: count }, (_, i) => cellCenter(spec, i % width, Math.floor(i / width)));
  const heights = createField(spec, NaN);
  const h = heights.values;
  const river = new Float32Array(count).fill(120);
  for (const r of rivers) stamp({ points, width, step }, river, r.points, 120, r.halfWidth);
  const wall = new Float32Array(count).fill(-Infinity);
  const shore = new Float32Array(count);
  for (let i = 0; i < count; i++) {
    const p = points[i]!, [x, z] = p;
    if (Math.min(x - min[0], z - min[1], max[0] - x, max[1] - z) < band) continue;
    const coast = land.shore?.(x, z) ?? Infinity;
    shore[i] = coast;
    wall[i] = Math.min(land.lake?.(x, z) ?? Infinity, coast - Math.max(limits.collector.width, limits.local.width, limits.track.width) / 2) - LAKE_ROAD_CLEARANCE;
    if (wall[i]! < 0) continue;
    h[i] = land.height(x, z);
  }
  const past = waterIndex(request);
  const roadHeight = (p: WorldPoint) => {
    if (past(p) > BRIDGE_BANK_REACH) return land.height(...p);
    // Estimate the crossing elevation from the banks during search.
    let y = -Infinity;
    for (const [x, z] of [[18, 0], [-18, 0], [0, 18], [0, -18]] as const) {
      const v: WorldPoint = [p[0] + x, p[1] + z];
      if (past(v) > 8) y = Math.max(y, land.height(...v));
    }
    return Number.isFinite(y) ? y : land.height(...p);
  };
  const slope = slopeField(heights).values;
  const spacing = SPACING_M[landform] * Math.sqrt(Math.max(1, side / 2048)) * (cover ? COVER_SCALE[cover] : 1);
  const track = Math.tan(limits.track.maxSlopeDeg * Math.PI / 180);
  const seen = new Uint8Array(count);
  let landCells: number[] = [];
  for (let i = 0; i < count; i++) {
    if (seen[i] || !Number.isFinite(h[i])) continue;
    const cells = [i];
    seen[i] = 1;
    for (const v of cells) for (const d of [-width, width, 1, -1, -width - 1, -width + 1, width - 1, width + 1]) {
      const j = v + d;
      if (seen[j] || !Number.isFinite(h[j])) continue;
      if (Math.abs(h[j]! - h[v]!) > track * distance(points[j]!, points[v]!)) continue;
      cells.push(j);
      seen[j] = 1;
    }
    if (cells.length > landCells.length) landCells = cells;
  }
  const open = new Uint8Array(count);
  let west = Infinity, north = Infinity, east = -Infinity, south = -Infinity;
  for (const i of landCells) {
    const p = points[i]!;
    west = Math.min(west, p[0]); east = Math.max(east, p[0]);
    north = Math.min(north, p[1]); south = Math.max(south, p[1]);
  }
  const cells: number[] = [];
  for (let i = 0; i < count; i++) {
    if (!Number.isFinite(h[i])) continue;
    const p = points[i]!;
    if (Math.min(p[0] - min[0], p[1] - min[1], max[0] - p[0], max[1] - p[1]) < band + 1.2) continue;
    if (wall[i]! < Math.min(12, step * .7)) continue;
    if (river[i]! < BRIDGE_BANK_REACH && rivers.some(r => distance(p, r.points[0]!) < 95)) continue;
    open[i] = 1;
    cells.push(i);
  }
  for (const i of cells) if (river[i]! < BRIDGE_BANK_REACH) h[i] = roadHeight(points[i]!);
  const moves: { offset: number; length: number; mid: number; x: number; z: number }[] = [];
  for (let z = -3; z <= 3; z++) for (let x = -3; x <= 3; x++) {
    const span = Math.hypot(x, z);
    if (span < 2 || span > 3.65) continue;
    moves.push({ x: x / span, z: z / span, offset: x + z * width, length: step * span,
      mid: Math.round(x / 3) + width * Math.round(z / 3) });
  }
  // Heading costs depend only on the incoming and outgoing grid moves.
  const turns = moves.map(a => moves.map(b => {
    const dot = a.x * b.x + a.z * b.z;
    return 60 * (1 - dot) + 5000 * Math.max(0, .70 - dot) ** 2;
  }));
  const costs = new Float32Array(count * moves.length);
  const grade = Math.tan(limits.collector.maxSlopeDeg * Math.PI / 180);
  for (const i of cells) {
    for (let k = 0; k < moves.length; k++) {
      const { offset, length, mid } = moves[k]!, j = i + offset;
      if (!open[j] || !open[i + mid] || !open[j - mid]) continue;
      const g = Math.abs(h[j]! - h[i]!) / (length * grade * (landform === "mountains" ? (side < 1500 ? .67 : .86) : 1));
      const wet = Math.min(river[i]!, river[j]!, river[i + mid]!, river[j - mid]!) < BRIDGE_BANK_REACH;
      costs[i * moves.length + k] = length * (1 + .35 * g ** 2 + 12 * Math.max(0, g - .92) ** 2
        + 120 * Math.max(0, g - 1.38) ** 2 + (wet ? WATER_COST * .55 : 0));
    }
  }
  const index = ([x, z]: WorldPoint) => Math.floor((x - min[0]) / step) + width * Math.floor((z - min[1]) / step);
  // The centre of the bounding box may be in a bay or between islands.
  let centre: WorldPoint = [(west + east) / 2, (north + south) / 2], radius = 0;
  for (const i of landCells) {
    const p = points[i]!;
    const r = Math.min(wall[i]!, river[i]! < 120 ? river[i]! - BRIDGE_BANK_REACH : Infinity,
      Math.min(p[0] - min[0], p[1] - min[1], max[0] - p[0], max[1] - p[1]) - band);
    if (r > radius) { centre = p; radius = r; }
  }
  // A narrow bar of land may fall between adjacent cell centres.
  // Refine only along the clearance contour if no usable cell was found.
  if (radius < 7) {
    for (let i = 0; i < count; i++) {
      if (wall[i]! < -step || river[i]! < BRIDGE_BANK_REACH + step) continue;
      const p = points[i]!;
      for (let u = -step / 2; u < step / 2; u += 2) for (let v = -step / 2; v < step / 2; v += 2) {
        const q: WorldPoint = [p[0] + u, p[1] + v];
        const inset = Math.min(q[0] - min[0], q[1] - min[1], max[0] - q[0], max[1] - q[1]) - band;
        const r = Math.min(inset, clearance(request, q));
        if (r > radius) { centre = q; radius = r; }
      }
    }
  }
  const buffers = {
    score: new Float64Array(count), parent: new Int32Array(count), heading: new Int32Array(count),
    closed: new Uint8Array(count), weights: new Float32Array(count)
  };
  return {
    turns, buffers, centre, radius, past, roadHeight, band, spec, request, step, side, width, spacing, points, cells, landCells, h, slope, wall, shore, open, river, index,
    west, north, east, south, moves, costs, area: landCells.length * step ** 2
  };
}

export function search(grid: Grid, start: number, goal: number, weight: Float32Array,
  cut?: (i: number, j: number) => boolean, trail = false) {
  const { points, moves, costs, h } = grid;
  const { score, parent, closed, heading } = grid.buffers;
  score.fill(Infinity);
  parent[start] = -1;
  closed.fill(0);
  heading[start] = -1;
  const heap = new MinHeap();
  score[start] = 0;
  heap.push(0, start);
  while (heap.size) {
    const i = heap.pop();
    if (closed[i]) continue;
    if (i === goal) {
      const path = [];
      for (let p = goal; p !== -1; p = parent[p]!) path.push(points[p]!);
      return path.reverse();
    }
    closed[i] = 1;
    const turn = grid.turns[heading[i]!];
    for (let k = 0; k < moves.length; k++) {
      let cost = costs[i * moves.length + k]!;
      if (!cost) continue;
      const move = moves[k]!, j = i + move.offset;
      if (closed[j] || !weight[j] || cut?.(i, j)) continue;
      if (trail) {
        const ratio = Math.abs(h[i]! - h[j]!) / move.length / .32;
        cost = move.length * (1 + ratio * ratio + 25 * Math.max(0, ratio - 1) ** 2
          + (Math.min(grid.river[i]!, grid.river[j]!) < BRIDGE_BANK_REACH ? WATER_COST : 0));
      }
      if (turn) cost += turn[k]!;
      const next = score[i]! + cost * (weight[i]! + weight[j]!) * .5;
      if (next >= score[j]!) continue;
      score[j] = next;
      parent[j] = i;
      heading[j] = k;
      heap.push(next + (cut ? 0 : distance(points[j]!, points[goal]!)), j);
    }
  }
  return [];
}

export function circuit(grid: Grid, attempt: number): WorldPoint[] {
  const { west, east, north, south, points, open, cells, request, width, step } = grid;
  const valley = request.landform === "valley", island = request.landform === "island";
  const mountain = request.landform === "mountains";
  const phase = ((Math.imul(request.seed, 0x9e3779b1) >>> 0) / 4294967296 + attempt * .618) * 2 * Math.PI;
  const pocket = island && attempt >= 5;
  const jitter = mountain ? (grid.side < 1500 ? .29 : .21) : request.landform === "coast" ? .14 : .04;
  const cx = pocket ? grid.centre[0] : (west + east) / 2 + (east - west) * Math.sin(phase) * jitter;
  const cz = pocket ? grid.centre[1] : (south + north) / 2 + (south - north) * Math.cos(phase) * (mountain ? (grid.side < 1500 ? .27 : .20) : .05);
  const rx = pocket ? Math.max(grid.radius, 50) : (east - west) * (valley ? .19 : .5), rz = pocket ? rx : (south - north) * .5;
  const axis = attempt % 2, sign = attempt % 4 < 2 ? 1 : -1;
  const split = axis ? cx : cz;
  const offset = axis ? 1 : width;
  const weights = grid.buffers.weights.fill(0);
  let start = -1, best = Infinity;
  const smallRange = mountain && grid.side < 1500 && attempt >= 12;
  const shaped = request.landform === "plain" || request.landform === "hills";
  const corridor = shaped ? outline(grid, phase, cx, cz, rx, rz) : null;
  const target = (mountain ? .72 : island ? .81 : .84) + .055 * Math.sin(phase * 3);
  for (const i of cells) {
    const [x, z] = points[i]!;
    const u = (x - cx) / rx, v = (z - cz) / rz;
    const r = (u ** 4 + v ** 4) ** .25;
    if (r < (mountain ? (grid.side < 1500 ? .16 : .24) : .23)) continue;
    const dev = r - target - .045 * Math.cos(3 * Math.atan2(v, u) + phase);
    let w = 1 + Math.min(6, dev ** 2 * (mountain ? 16 : 18));
    if (corridor) w = 1 + Math.min(12, corridor(u, v) * (request.landform === "plain" ? 270 : 85));
    if (pocket) w = 1 + Math.min(26, Math.max(0, (grid.shore[i]! - 45) / 35) ** 2);
    else if (island) w *= 1 + Math.min(3, Math.max(0, grid.shore[i]! - 65) / 70);
    if (mountain && attempt % 3 !== 0) {
      const relief = grid.h[i]!;
      w *= 1 + Math.max(0, 1 - relief / 65) ** 2 * 16;
    } else if (attempt % 3 === 1) w *= 1 + Math.min(3, grid.slope[i]! ** 2 / 800);
    if (smallRange) {
      const level = 40 + 120 * ((attempt * .382) % 1);
      w = 1 + .1 * w + Math.min(60, ((grid.h[i]! - level) / 20) ** 2);
    }
    weights[i] = w;
    const across = axis ? x : z;
    if (across >= split || across + step < split || (axis ? v : u) * sign <= 0 || !open[i + offset]) continue;
    const cost = w + grid.slope[i]! * .019 + (grid.river[i]! < 25 ? 2 : 0);
    if (cost < best) { start = i; best = cost; }
  }
  if (start < 0 || !weights[start + offset]) return [];
  const path = search(grid, start, start + offset, weights, (i, j) =>
    (points[i]![1 - axis]! < split) !== (points[j]![1 - axis]! < split)
    && (points[i]![axis]! - (axis ? cz : cx)) * sign > 0);
  if (path.length) path.push(path[0]!);
  return path;
}
