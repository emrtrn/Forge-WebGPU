import type { Vec3 } from "../../core/schema/fields.ts";
import type { FoliageTouches } from "./foliageRingHost.ts";

/** Centre X/Z, axis X/Z, half extents along/across, ellipse flag. */
export const FOLIAGE_OBSTACLE_STRIDE = 7;

/** Adds a model box's footprint under a world matrix; `round`: the ellipse in it. */
export function writeFoliageObstacle(out: number[], min: Vec3, max: Vec3, matrix: ArrayLike<number>, round: boolean): void {
  // A projected line can pick up a tiny width when turned into the footprint axes.
  const spansArea = (i: number, j: number) => min[i] !== max[i] && min[j] !== max[j]
    && matrix[4 * i]! * matrix[4 * j + 2]! !== matrix[4 * j]! * matrix[4 * i + 2]!;
  if (!spansArea(0, 2) && !spansArea(0, 1) && !spansArea(1, 2)) return;

  let c = matrix[0]!, s = matrix[2]!, length = Math.hypot(c, s);
  if (length < 1e-8) {
    c = matrix[10]!;
    s = -matrix[8]!;
    length = Math.hypot(c, s);
  }
  if (length < 1e-8) { c = 1; s = 0; }
  else { c /= length; s /= length; }

  let u0 = Infinity, v0 = Infinity, u1 = -Infinity, v1 = -Infinity;
  for (let i = 0; i < 8; i++) {
    const x = i & 1 ? max[0] : min[0], y = i & 2 ? max[1] : min[1], z = i & 4 ? max[2] : min[2];
    const dx = matrix[0]! * x + matrix[4]! * y + matrix[8]! * z;
    const dz = matrix[2]! * x + matrix[6]! * y + matrix[10]! * z;
    const u = dx * c + dz * s, v = dz * c - dx * s;
    u0 = Math.min(u0, u); u1 = Math.max(u1, u);
    v0 = Math.min(v0, v); v1 = Math.max(v1, v);
  }
  const u = (u0 + u1) / 2, v = (v0 + v1) / 2;
  const x = matrix[12]! + u * c - v * s, z = matrix[14]! + u * s + v * c;
  const a = (u1 - u0) / 2, b = (v1 - v0) / 2;
  if (Math.fround(a) > 0 && Math.fround(b) > 0 && [x, z, a, b].every(n => Number.isFinite(Math.fround(n)))) {
    out.push(x, z, c, s, a, b, round ? 1 : 0);
  }
}

function footprint(data: Float32Array, i: number) {
  const x = data[i]!, z = data[i + 1]!, length = Math.hypot(data[i + 2]!, data[i + 3]!);
  const c = data[i + 2]! / length, s = data[i + 3]! / length;
  const a = data[i + 4]!, b = data[i + 5]!, round = data[i + 6] === 1;
  const dx = round ? Math.hypot(c * a, s * b) : Math.abs(c) * a + Math.abs(s) * b;
  const dz = round ? Math.hypot(s * a, c * b) : Math.abs(s) * a + Math.abs(c) * b;
  return { x, z, c, s, a, b, round, dx, dz };
}

type Footprint = ReturnType<typeof footprint>;

function hits(list: Footprint[], x: number, z: number, radius: number): boolean {
  for (const p of list) {
    const dx = x - p.x, dz = z - p.z;
    const u = Math.abs(dx * p.c + dz * p.s), v = Math.abs(dz * p.c - dx * p.s);
    if (p.round) {
      if ((u / (p.a + radius)) ** 2 + (v / (p.b + radius)) ** 2 <= 1) return true;
    } else if (Math.max(0, u - p.a) ** 2 + Math.max(0, v - p.b) ** 2 <= radius * radius) return true;
  }
  return false;
}

const SIZE = 8, MAX_BUCKETS = 256;

export function foliageObstacleQuery(obstacles: Float32Array): (x: number, z: number, radius: number) => boolean {
  const rows = new Map<number, Map<number, Footprint[]>>();
  const all: Footprint[] = [], large: Footprint[] = [];
  for (let i = 0; i < obstacles.length; i += FOLIAGE_OBSTACLE_STRIDE) {
    const p = footprint(obstacles, i);
    all.push(p);
    const x0 = Math.floor((p.x - p.dx) / SIZE), x1 = Math.floor((p.x + p.dx) / SIZE);
    const z0 = Math.floor((p.z - p.dz) / SIZE), z1 = Math.floor((p.z + p.dz) / SIZE);
    // Keep a single large structure from filling the grid.
    if ((x1 - x0 + 1) * (z1 - z0 + 1) > MAX_BUCKETS) { large.push(p); continue; }
    for (let iz = 0; iz <= z1 - z0; iz++) {
      let row = rows.get(z0 + iz);
      if (!row) rows.set(z0 + iz, row = new Map());
      for (let ix = 0; ix <= x1 - x0; ix++) {
        const bucket = row.get(x0 + ix);
        if (bucket) bucket.push(p);
        else row.set(x0 + ix, [p]);
      }
    }
  }
  return (x, z, radius) => {
    const x0 = Math.floor((x - radius) / SIZE), x1 = Math.floor((x + radius) / SIZE);
    const z0 = Math.floor((z - radius) / SIZE), z1 = Math.floor((z + radius) / SIZE);
    if ((x1 - x0 + 1) * (z1 - z0 + 1) > MAX_BUCKETS) return hits(all, x, z, radius);
    for (let iz = 0; iz <= z1 - z0; iz++) {
      const row = rows.get(z0 + iz);
      if (!row) continue;
      for (let ix = 0; ix <= x1 - x0; ix++) {
        const bucket = row.get(x0 + ix);
        if (bucket && hits(bucket, x, z, radius)) return true;
      }
    }
    return hits(large, x, z, radius);
  };
}

function byFootprint(data: Float32Array | null) {
  const set = new Map<string, Footprint>();
  if (data) for (let i = 0; i < data.length; i += FOLIAGE_OBSTACLE_STRIDE) {
    set.set(data.subarray(i, i + FOLIAGE_OBSTACLE_STRIDE).join(), footprint(data, i));
  }
  return set;
}

/** A blocked or freed rock takes the stones round it along: they stand this far past the obstacle at most, metres. */
const DEPENDENT_REACH = 8;

/** Where the planting changes between two sets; null when they are the same. */
export function diffFoliageObstacles(previous: Float32Array | null, next: Float32Array | null): FoliageTouches | null {
  if (previous === next) return null;
  const before = byFootprint(previous), after = byFootprint(next);
  for (const key of after.keys()) if (before.delete(key)) after.delete(key);
  if (!before.size && !after.size) return null;
  const changed = [...before.values(), ...after.values()];
  return (minX, minZ, maxX, maxZ) => changed.some(({ x, z, dx, dz }) =>
    minX <= x + dx + DEPENDENT_REACH && maxX >= x - dx - DEPENDENT_REACH
    && minZ <= z + dz + DEPENDENT_REACH && maxZ >= z - dz - DEPENDENT_REACH);
}
