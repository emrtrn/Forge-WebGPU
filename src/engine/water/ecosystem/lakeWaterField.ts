import { finishWork } from "../../work/cooperativeWork.ts";

export interface LakeWaterFieldInput {
  /** World X/Z of grid vertex (0, 0), as in LakeGeometry.coverage. */
  readonly min: readonly [number, number];
  /** Cells per axis; vertices are (nx + 1) × (nz + 1). */
  readonly nx: number;
  readonly nz: number;
  readonly spacing: number;
  /** Vertex heights in world metres, row-major (Z then X). */
  readonly heights: ArrayLike<number>;
  /** Lake surface level, world metres. */
  readonly level: number;
  /** Two triangles per cell, numbered as in LakeGeometry.coverage. For top-left vertex a and
   * row width w, the triangles are (a, a + w, a + 1) and (a + 1, a + w, a + w + 1). Nonzero is wet. */
  readonly wet: Uint8Array;
  /** Shore segments in world X/Z, four floats each (x0, z0, x1, z1), including island shores. */
  readonly shore: Float32Array;
  /** Distance clamp in metres (default 64). */
  readonly maxDistance?: number;
  /** Maximum open water per shelter ray in metres (default 160). */
  readonly maxFetch?: number;
  /** Shelter sample spacing in vertices, with bilinear fill in between (default 4). */
  readonly shelterStride?: number;
}

export interface LakeWaterField {
  readonly min: readonly [number, number];
  readonly nx: number;
  readonly nz: number;
  readonly spacing: number;
  readonly level: number;
  readonly maxDistance: number;
  /** Clamped signed shore distance per vertex in metres, positive in connected water. */
  readonly distance: Float32Array;
  /** Shelter per vertex, from 0 exposed to 1 sheltered. */
  readonly shelter: Float32Array;
}

export interface LakeWaterSample {
  /** Signed shore distance in metres, positive in water. */
  readonly distance: number;
  readonly shelter: number;
}

const BATCH_SIZE = 4096;
/** A ray walks up to (maxDistance + maxFetch) / spacing samples: far more work than a vertex, so fewer per slice. */
const RAY_BATCH = 512;
/** A vertex's distance tests every shore segment within maxDistance: a smaller batch than plain vertex work. */
const DISTANCE_BATCH = 1024;
const RAY_COUNT = 16;
const RAYS = Array.from({ length: RAY_COUNT }, (_, i) => {
  const angle = i * 2 * Math.PI / RAY_COUNT;
  // Keep the cardinal rays on their grid lines.
  return [i % 8 === 4 ? 0 : Math.cos(angle), i % 8 === 0 ? 0 : Math.sin(angle)] as const;
});

type ShoreBuckets = Map<number, Map<number, number[]>>;

function nearestShore(x: number, z: number, localX: number, localZ: number, shore: Float32Array,
  buckets: ShoreBuckets, bucketSize: number, radius: number): number {
  if (buckets.size === 0 || radius === 0) return radius;
  let nearestSquared = radius * radius;
  const bucketX = localX / bucketSize, bucketZ = localZ / bucketSize, reach = radius / bucketSize;
  const lastZ = Math.floor(bucketZ + reach);
  const firstX = Math.floor(bucketX - reach), lastX = Math.floor(bucketX + reach);
  for (let bz = Math.floor(bucketZ - reach); bz <= lastZ; bz++) {
    const row = buckets.get(bz);
    if (!row) continue;
    for (let bx = firstX; bx <= lastX; bx++) {
      const bucket = row.get(bx);
      if (!bucket) continue;
      for (let i = 0; i < bucket.length; i++) {
        const offset = bucket[i]!;
        const dx = shore[offset + 2]! - shore[offset]!;
        const dz = shore[offset + 3]! - shore[offset + 1]!;
        const px = x - shore[offset]!, pz = z - shore[offset + 1]!;
        const lengthSquared = dx * dx + dz * dz;
        const t = lengthSquared === 0 ? 0 : Math.min(1, Math.max(0, (px * dx + pz * dz) / lengthSquared));
        const ex = px - t * dx, ez = pz - t * dz;
        nearestSquared = Math.min(nearestSquared, ex * ex + ez * ez);
      }
    }
  }
  return Math.sqrt(nearestSquared);
}

/** Coordinates are in grid units and already known to be inside the grid. Shared edges
 * belong to both incident faces, so either face can cover a ray sample on an edge. */
function wetAt(input: LakeWaterFieldInput, incidentWet: Uint8Array, x: number, z: number): boolean {
  const { nx, nz, wet } = input;
  const cx = Math.floor(x), cz = Math.floor(z);
  const fx = x - cx, fz = z - cz;
  const triangle = (cz * nx + cx) * 2;
  if (fx === 0 && fz === 0) return !!incidentWet[cz * (nx + 1) + cx];
  if (fx === 0) return (cx < nx && !!wet[triangle]) || (cx > 0 && !!wet[triangle - 1]);
  if (fz === 0) return (cz < nz && !!wet[triangle]) || (cz > 0 && !!wet[triangle - 2 * nx + 1]);
  // Diagonal rays can land on the shared edge to within floating-point rounding.
  const diagonal = fx + fz;
  return (diagonal <= 1 + 1e-10 && !!wet[triangle]) || (diagonal >= 1 - 1e-10 && !!wet[triangle + 1]);
}

function rayFetch(input: LakeWaterFieldInput, incidentWet: Uint8Array, x: number, z: number,
  dx: number, dz: number, maxDistance: number, maxFetch: number): number {
  const { nx, nz, spacing } = input;
  let fetch = 0;
  let firstWet = -1;
  for (let step = 0; ; step++) {
    if (firstWet < 0 && step * spacing > maxDistance) return 0;
    const rayX = x + step * dx, rayZ = z + step * dz;
    if (rayX < 0 || rayZ < 0 || rayX > nx || rayZ > nz) return fetch;
    if (wetAt(input, incidentWet, rayX, rayZ)) {
      if (firstWet < 0) firstWet = step;
      // Each consecutive wet sample contributes one step of fetch, including the first.
      fetch = (step - firstWet + 1) * spacing;
      if (fetch >= maxFetch) return maxFetch;
    } else if (firstWet >= 0) {
      return fetch;
    }
  }
}

function bilinear(values: Float32Array, width: number, x0: number, z0: number, x1: number, z1: number,
  tx: number, tz: number): number {
  const a = values[z0 * width + x0]!, b = values[z0 * width + x1]!;
  const c = values[z1 * width + x0]!, d = values[z1 * width + x1]!;
  const top = a + (b - a) * tx, bottom = c + (d - c) * tx;
  return top + (bottom - top) * tz;
}

/** Build the shore index once, then query distances in metres from the grid origin. */
export function* shoreDistanceSteps({ min: [minX, minZ], nx, nz, spacing, shore, maxDistance = 64 }:
  Pick<LakeWaterFieldInput, "min" | "nx" | "nz" | "spacing" | "shore" | "maxDistance">) {
  const buckets: ShoreBuckets = new Map();
  const bucketSize = Math.max(spacing, maxDistance / 2);
  const reach = maxDistance / bucketSize;
  const firstBucket = Math.floor(-reach);
  const lastBucketX = Math.floor(nx * spacing / bucketSize + reach);
  const lastBucketZ = Math.floor(nz * spacing / bucketSize + reach);
  let work = 0;
  for (let offset = 0; offset < shore.length; offset += 4) {
    const x0 = shore[offset]!, z0 = shore[offset + 1]!, x1 = shore[offset + 2]!, z1 = shore[offset + 3]!;
    if (!Number.isFinite(x0) || !Number.isFinite(z0) || !Number.isFinite(x1) || !Number.isFinite(z1)) {
      throw new Error("Lake water field shore coordinates must be finite");
    }
    // A segment can be found in every bucket its bounds cover, including across bucket seams.
    const firstX = Math.max(firstBucket, Math.floor((Math.min(x0, x1) - minX) / bucketSize));
    const firstZ = Math.max(firstBucket, Math.floor((Math.min(z0, z1) - minZ) / bucketSize));
    const lastX = Math.min(lastBucketX, Math.floor((Math.max(x0, x1) - minX) / bucketSize));
    const lastZ = Math.min(lastBucketZ, Math.floor((Math.max(z0, z1) - minZ) / bucketSize));
    if (firstX <= lastX) for (let bz = firstZ; bz <= lastZ; bz++) {
      let row = buckets.get(bz);
      if (!row) buckets.set(bz, row = new Map());
      for (let bx = firstX; bx <= lastX; bx++) {
        const bucket = row.get(bx);
        if (bucket) bucket.push(offset);
        else row.set(bx, [offset]);
        if (++work % BATCH_SIZE === 0) yield;
      }
    }
    if (++work % BATCH_SIZE === 0) yield;
  }

  return (localX: number, localZ: number) =>
    nearestShore(minX + localX, minZ + localZ, localX, localZ, shore, buckets, bucketSize, maxDistance);
}

/** Builds the field in bounded batches of vertices, triangles, shore entries and rays. */
export function* lakeWaterFieldSteps(input: LakeWaterFieldInput): Generator<void, LakeWaterField> {
  const { min, nx, nz, spacing, heights, level, wet, shore, maxDistance = 64, maxFetch = 160, shelterStride = 4 } = input;
  const [minX, minZ] = min;
  if (!Number.isSafeInteger(nx) || !Number.isSafeInteger(nz) || nx < 1 || nz < 1) {
    throw new Error("Lake water field nx and nz must be positive integers");
  }
  if (!Number.isFinite(spacing) || spacing <= 0) throw new Error("Lake water field spacing must be finite and positive");
  if (![minX, minZ, minX + nx * spacing, minZ + nz * spacing, level].every(Number.isFinite)) {
    throw new Error("Lake water field bounds and level must be finite");
  }
  if (!Number.isFinite(maxDistance) || maxDistance < 0) throw new Error("Lake water field maxDistance must be finite and nonnegative");
  if (!Number.isFinite(maxFetch) || maxFetch <= 0) throw new Error("Lake water field maxFetch must be finite and positive");
  if (!Number.isSafeInteger(shelterStride) || shelterStride < 1) throw new Error("Lake water field shelterStride must be a positive integer");
  const width = nx + 1, vertexCount = width * (nz + 1);
  if (heights.length !== vertexCount) throw new Error("Lake water field heights length must match the vertex grid");
  if (wet.length !== nx * nz * 2) throw new Error("Lake water field wet length must be two triangles per cell");
  if (shore.length % 4 !== 0) throw new Error("Lake water field shore length must be a multiple of four");

  const distanceAt = yield* shoreDistanceSteps(input);
  let work = 0;
  const incidentWet = new Uint8Array(vertexCount);
  for (let z = 0; z < nz; z++) for (let x = 0; x < nx; x++) {
    const a = z * width + x, t = (z * nx + x) * 2;
    if (wet[t]) incidentWet[a] = incidentWet[a + width] = incidentWet[a + 1] = 1;
    if (wet[t + 1]) incidentWet[a + 1] = incidentWet[a + width] = incidentWet[a + width + 1] = 1;
    if (++work % BATCH_SIZE === 0) yield;
  }

  const distance = new Float32Array(vertexCount), shelter = new Float32Array(vertexCount);
  for (let z = 0; z <= nz; z++) for (let x = 0; x <= nx; x++) {
    const index = z * width + x, height = heights[index]!;
    if (!Number.isFinite(height)) throw new Error(`Lake water field height at vertex ${index} must be finite`);
    const localX = x * spacing, localZ = z * spacing;
    const unsigned = distanceAt(localX, localZ);
    distance[index] = height < level && incidentWet[index] ? unsigned : -unsigned;
    if (index % DISTANCE_BATCH === DISTANCE_BATCH - 1) yield;
  }

  let rays = 0;
  for (let z = 0; ; z = Math.min(z + shelterStride, nz)) {
    for (let x = 0; ; x = Math.min(x + shelterStride, nx)) {
      let fetch = 0;
      for (let i = 0; i < RAY_COUNT; i++) {
        const ray = RAYS[i]!;
        fetch += rayFetch(input, incidentWet, x, z, ray[0], ray[1], maxDistance, maxFetch) / maxFetch;
        if (++rays % RAY_BATCH === 0) yield;
      }
      shelter[z * width + x] = Math.min(1, Math.max(0, 1 - fetch / RAY_COUNT));
      if (x === nx) break;
    }
    if (z === nz) break;
  }

  for (let z = 0; z <= nz; z++) {
    const z0 = z === nz ? nz : z - z % shelterStride;
    const z1 = Math.min(z0 + shelterStride, nz);
    const tz = z0 === z1 ? 0 : (z - z0) / (z1 - z0);
    for (let x = 0; x <= nx; x++) {
      const x0 = x === nx ? nx : x - x % shelterStride;
      if (x !== x0 || z !== z0) {
        const x1 = Math.min(x0 + shelterStride, nx);
        const tx = x0 === x1 ? 0 : (x - x0) / (x1 - x0);
        shelter[z * width + x] = bilinear(shelter, width, x0, z0, x1, z1, tx, tz);
      }
      if (++work % BATCH_SIZE === 0) yield;
    }
  }
  return { min: [minX, minZ], nx, nz, spacing, level, maxDistance, distance, shelter };
}

/** Runs the same steps to completion on the calling thread. */
export function buildLakeWaterField(input: LakeWaterFieldInput): LakeWaterField {
  return finishWork(lakeWaterFieldSteps(input));
}

/** Bilinear sampling in world X/Z, with null outside the grid. */
export function sampleLakeWaterField(field: LakeWaterField, x: number, z: number): LakeWaterSample | null {
  const { min, nx, nz, spacing, distance, shelter } = field;
  if (!(x >= min[0] && x <= min[0] + nx * spacing && z >= min[1] && z <= min[1] + nz * spacing)) return null;
  const gx = (x - min[0]) / spacing, gz = (z - min[1]) / spacing;
  const nearestX = Math.round(gx), nearestZ = Math.round(gz);
  // Round-trip exact world vertices even when division by a fractional spacing drifts.
  const sx = x === min[0] + nearestX * spacing ? nearestX : Math.min(gx, nx);
  const sz = z === min[1] + nearestZ * spacing ? nearestZ : Math.min(gz, nz);
  const x0 = Math.floor(sx), z0 = Math.floor(sz);
  const x1 = Math.min(x0 + 1, nx), z1 = Math.min(z0 + 1, nz);
  if (sx === x0 && sz === z0) {
    const index = z0 * (nx + 1) + x0;
    return { distance: distance[index]!, shelter: shelter[index]! };
  }
  return {
    distance: bilinear(distance, nx + 1, x0, z0, x1, z1, sx - x0, sz - z0),
    shelter: bilinear(shelter, nx + 1, x0, z0, x1, z1, sx - x0, sz - z0),
  };
}

/** Bytes held by the two field arrays. */
export function lakeWaterFieldBytes(field: LakeWaterField): number {
  return field.distance.byteLength + field.shelter.byteLength;
}

/** World +Y yaw that turns local +X toward wetter ground, or null where the shore field has no gradient. */
export function shoreInwardYaw(
  x: number, z: number, distance: number, shoreAt: (x: number, z: number) => number | undefined,
): number | null {
  const step = 0.5;
  const difference = (positive: number | undefined, negative: number | undefined) => {
    if (positive === undefined) return negative === undefined ? 0 : distance - negative;
    return negative === undefined ? positive - distance : (positive - negative) * 0.5;
  };
  const dx = difference(shoreAt(x + step, z), shoreAt(x - step, z));
  const dz = difference(shoreAt(x, z + step), shoreAt(x, z - step));
  return Math.hypot(dx, dz) < 1e-5 ? null : Math.atan2(-dz, dx);
}
