import { lakeOutline, LAKE_TRANSITION } from "./briefTerrain.ts";
import { CellHeap } from "./cellHeap.ts";
import { insidePolygon } from "./field.ts";
import type { WorldPoint } from "./normalize.ts";

export const BASIN_SHORE_POINTS = 64;

export interface BasinRequest {
  /** Finished relief without water, world XZ. */
  ground: (x: number, z: number) => number;
  /** A point at or near the bottom of the basin on the drainage grid. */
  start: WorldPoint;
  /** Sample spacing, metres (4 for worlds up to 2 km, 8 above). */
  cell: number;
  /** Most water area wanted, m². */
  area: number;
  /** Least water area worth a lake, m². */
  leastArea: number;
  /** Least depth of the basin below its shore, metres. */
  leastDepth: number;
  /** Longest bounding-box side the shore may have, metres. */
  span: number;
  /** Places the lake and its bank may not reach. */
  closed: (x: number, z: number) => boolean;
}

export interface BasinLake {
  /** Shore in world XZ, rounded by lakeOutline in the brief. */
  polygon: WorldPoint[];
  /** Ground height of the shore contour. */
  shore: number;
  /** Depth of the deepest ground below shore, metres. */
  depth: number;
  /** Area inside the rounded shore, m². */
  area: number;
  /** Full to just under the spill, unless area, span or a closed cell stopped it. */
  full: boolean;
}

const distance = (a: WorldPoint, b: WorldPoint) => Math.hypot(a[0] - b[0], a[1] - b[1]);

function simple(line: WorldPoint[]): boolean {
  const turn = (a: WorldPoint, b: WorldPoint, c: WorldPoint) =>
    (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);
  for (let i = 0; i < line.length; i++) {
    const a = line[i]!, b = line[(i + 1) % line.length]!;
    if (!distance(a, b)) return false;
    for (let j = i + 2; j < line.length; j++) {
      if (!i && j === line.length - 1) continue;
      const c = line[j]!, d = line[(j + 1) % line.length]!;
      if (Math.max(a[0], b[0]) < Math.min(c[0], d[0]) || Math.max(c[0], d[0]) < Math.min(a[0], b[0])
        || Math.max(a[1], b[1]) < Math.min(c[1], d[1]) || Math.max(c[1], d[1]) < Math.min(a[1], b[1])) continue;
      if (turn(a, b, c) * turn(a, b, d) <= 0 && turn(c, d, a) * turn(c, d, b) <= 0) return false;
    }
  }
  return true;
}

function bounds(line: WorldPoint[]) {
  let left = Infinity, right = -Infinity, top = Infinity, bottom = -Infinity;
  for (const [x, z] of line) {
    left = Math.min(left, x);
    right = Math.max(right, x);
    top = Math.min(top, z);
    bottom = Math.max(bottom, z);
  }
  return { top, bottom, cx: (left + right) / 2, cz: (top + bottom) / 2, span: Math.max(right - left, bottom - top) };
}

// Keep the last crossing of each ray from the centre of the box.
function envelope(line: WorldPoint[]): WorldPoint[] {
  const { cx, cz } = bounds(line);
  const count = BASIN_SHORE_POINTS * 6;
  const scale = count / (2 * Math.PI);
  const radii = new Float64Array(count);
  for (const [i, a] of line.entries()) {
    const b = line[(i + 1) % line.length]!;
    const x = a[0] - cx, z = a[1] - cz;
    const dx = b[0] - a[0], dz = b[1] - a[1];
    const cross = x * dz - z * dx;
    if (cross <= 0) continue; // Only crossings from wet to dry can be the last.
    const start = Math.atan2(z, x) * scale;
    const end = Math.atan2(b[1] - cz, b[0] - cx) * scale;
    for (let k = Math.ceil(start); k <= (end < start ? end + count : end); k++) {
      const j = (k + count) % count;
      const r = cross / (Math.cos(k / scale) * dz - Math.sin(k / scale) * dx);
      radii[j] = Math.max(radii[j]!, r);
    }
  }
  const ring: WorldPoint[] = [];
  for (const [i, r] of radii.entries()) {
    if (r > 0 && Number.isFinite(r)) ring.push([cx + r * Math.cos(i / scale), cz + r * Math.sin(i / scale)]);
  }
  return ring;
}

function resample(line: WorldPoint[]): WorldPoint[] {
  const lengths = line.map((p, i) => distance(p, line[(i + 1) % line.length]!));
  const total = lengths.reduce((a, b) => a + b, 0);
  if (!Number.isFinite(total)) return [];
  const count = Math.min(BASIN_SHORE_POINTS, Math.ceil(total / 6));
  const points: WorldPoint[] = [];
  let edge = 0, along = 0;
  for (let i = 0; i < count; i++) {
    const at = total * i / count;
    while (along + lengths[edge]! <= at) along += lengths[edge++]!;
    const a = line[edge]!, b = line[(edge + 1) % line.length]!;
    const t = (at - along) / lengths[edge]!;
    points.push([a[0] + t * (b[0] - a[0]), a[1] + t * (b[1] - a[1])]);
  }
  // Round inlets outwards. A chord across the end of a wet arm would drain the lake.
  return points.map(([x, z], i) => {
    const a = points[(i + count - 1) % count]!, b = points[(i + 1) % count]!;
    const length = distance(a, b) || 1;
    const nx = (b[1] - a[1]) / length, nz = (a[0] - b[0]) / length;
    const bend = (a[0] - x) * nx + (a[1] - z) * nz;
    const out = Math.min(3, 0.35 + Math.max(bend * 0.65, -bend * 0.2));
    return [x + out * nx, z + out * nz];
  });
}

function check(request: BasinRequest, line: WorldPoint[], shore: number): number | "limited" | null {
  if (!simple(line)) return null;
  const { cx, cz, span } = bounds(line);
  if (span > request.span) return "limited";
  let area = 0;
  for (const [i, a] of line.entries()) {
    const b = line[(i + 1) % line.length]!;
    area += (a[0] - cx) * (b[1] - cz) - (a[1] - cz) * (b[0] - cx);
  }
  area /= 2;
  if (area < request.leastArea) return null;
  if (area > 1.1 * request.area) return "limited";

  // Include waterLake's 4 m samples and their midpoints. Leave a little
  // headroom for the ground between them and rounding in the brief.
  for (const [i, a] of line.entries()) {
    const b = line[(i + 1) % line.length]!;
    const steps = 2 * Math.ceil(distance(a, b) / 4);
    for (let k = 0; k < steps; k++) {
      const x = a[0] + (b[0] - a[0]) * k / steps, z = a[1] + (b[1] - a[1]) * k / steps;
      const out = Math.hypot(x - cx, z - cz) || 1;
      for (let reach = 0; reach <= LAKE_TRANSITION; reach += LAKE_TRANSITION / 4) {
        const px = x + (x - cx) / out * reach, pz = z + (z - cz) / out * reach;
        if (request.closed(px, pz)) return "limited";
        if (reach % (LAKE_TRANSITION / 2)) continue;
        const h = request.ground(px, pz);
        if (!(h >= shore - 0.70) || (!reach && h > shore + 5.9)) return null;
      }
    }
  }
  return area;
}

export function basinLake(request: BasinRequest): BasinLake | null {
  const { cell, start, span, ground, closed } = request;
  const walk = 48;
  const radius = Math.ceil((span + walk) / cell) + 4;
  if (!(cell > 0 && span > 0 && request.area > 0 && radius <= 2048) || closed(...start)) return null;
  const side = 2 * radius + 1;
  const x = (i: number) => start[0] + (i % side - radius) * cell;
  const z = (i: number) => start[1] + (Math.floor(i / side) - radius) * cell;
  const height = new Float64Array(side * side).fill(NaN);
  const sample = (i: number) => {
    if (Number.isNaN(height[i])) height[i] = closed(x(i), z(i)) ? Infinity : ground(x(i), z(i));
    return height[i]!;
  };
  // Closing a bay may enclose a dry patch or another hollow. Include both
  // in the depth and exclusion checks, reusing the flood's samples.
  function floor(line: WorldPoint[]): number {
    const { top, bottom } = bounds(line);
    let lowest = Infinity;
    for (let row = Math.ceil((top - start[1]) / cell); start[1] + row * cell < bottom; row++) {
      const at = start[1] + row * cell;
      const cuts: number[] = [];
      for (const [i, a] of line.entries()) {
        const b = line[(i + 1) % line.length]!;
        if ((a[1] > at) !== (b[1] > at)) cuts.push(a[0] + (at - a[1]) * (b[0] - a[0]) / (b[1] - a[1]));
      }
      cuts.sort((a, b) => a - b);
      for (let k = 0; k < cuts.length; k += 2) {
        for (let col = Math.ceil((cuts[k]! - start[0]) / cell); start[0] + col * cell < cuts[k + 1]!; col++) {
          const h = sample((row + radius) * side + col + radius);
          if (!Number.isFinite(h)) return Infinity;
          lowest = Math.min(lowest, h);
        }
      }
    }
    return lowest;
  }

  const neighbours = [1, -1, side, -side, side + 1, side - 1, 1 - side, -1 - side];
  let bottom = radius * (side + 1);
  for (;;) {
    let low = bottom;
    for (const step of neighbours) if (sample(bottom + step) < sample(low)) low = bottom + step;
    if (low === bottom) break;
    bottom = low;
    if (Math.max(Math.abs(x(low) - start[0]), Math.abs(z(low) - start[1])) > walk) return null;
  }

  // A saddle within the basin merely holds the level steady whilst the next
  // hollow fills. Only a descent which runs out of room is a spill.
  const heap = new CellHeap(height);
  const seen = new Uint8Array(height.length);
  heap.push(bottom);
  seen[bottom] = 1;
  const order: number[] = [];
  let left = x(bottom), right = left, top = z(bottom), base = top;
  let level = sample(bottom), low = level;
  flood: while (heap.size) {
    const i = heap.pop();
    if (height[i]! > level) low = level = height[i]!;
    low = Math.min(low, height[i]!);
    left = Math.min(left, x(i));
    right = Math.max(right, x(i));
    top = Math.min(top, z(i));
    base = Math.max(base, z(i));
    if (order.length * cell * cell >= request.area || Math.max(right - left, base - top) >= span) break;
    order.push(i);
    for (const step of neighbours) {
      const j = i + step;
      if (seen[j]) continue;
      seen[j] = 1;
      if (!Number.isFinite(sample(j))) break flood;
      heap.push(j);
    }
  }

  const spill = low < level - 0.1;
  const rise = level - height[bottom]!;
  if (!(rise > 0)) return null;
  const margin = spill ? Math.min(0.35, rise * 0.06) : 0;
  let limited = !spill;
  const wet = new Uint8Array(height.length);
  const directions = [-side, 1, side, -1];
  // Start near the saddle and take larger steps as the lake retreats.
  for (const fraction of [0, 0.015, 0.03, 0.07, 0.12, 0.19, 0.25, 0.31, 0.39, 0.49, 0.60, 0.72, 0.84, 0.94]) {
    const shore = level - margin - fraction * rise;
    wet.fill(0);
    let first = bottom, deepest = bottom;
    // The prefix before the first higher cell is precisely the connected water.
    for (const i of order) {
      if (height[i]! >= shore) break;
      wet[i] = 1;
      first = Math.min(first, i);
      if (height[i]! < height[deepest]!) deepest = i;
    }
    if (shore - height[deepest]! < request.leastDepth || !wet[first]) break;

    // Walk the outside edge clockwise, turning across diagonal joins.
    const line: WorldPoint[] = [];
    let i = first, face = 0;
    do {
      const across = directions[face]!, forward = directions[(face + 1) % 4]!;
      const t = (shore - height[i]!) / (height[i + across]! - height[i]!);
      line.push([x(i) + t * (x(i + across) - x(i)), z(i) + t * (z(i + across) - z(i))]);
      if (wet[i + forward + across]) {
        i += forward + across;
        face = (face + 3) % 4;
      } else if (wet[i + forward]) i += forward;
      else face = (face + 1) % 4;
    } while (i !== first || face !== 0);

    const polygon = resample(envelope(line));
    if (polygon.length < 3 || !simple(polygon)) continue;
    const rounded = lakeOutline(polygon);
    if (!insidePolygon(x(deepest), z(deepest), rounded)) continue;
    const area = check(request, rounded, shore);
    if (area === null) continue;
    if (area === "limited") {
      limited = true;
      continue;
    }
    const depth = shore - floor(rounded);
    if (depth < request.leastDepth) {
      limited = true;
      continue;
    }
    // Only the first few contours count as close to the spill.
    return { polygon, shore, depth, area, full: !limited && fraction <= 0.12 };
  }
  return null;
}
