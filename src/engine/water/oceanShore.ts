import { sampleOceanCoverage, type OceanCoverage } from "./oceanCoverage.ts";

const MAX_DEPTH = 14;
const MAX_TRAVEL = 24;
/** Metres of dry beach that keep the nearest water's travel time (the swash's run-up). */
const SWASH_REACH = 6;

export interface OceanShoreField {
  readonly width: number;
  readonly height: number;
  readonly travel: Float32Array;
  /** Signed horizontal distance to the connected water line, clamped beyond the swash's reach. */
  readonly reach: Float32Array;
}

/** Stamp distances to actual sea-level intersections of the connected terrain triangles. */
function* oceanShoreReach(coverage: OceanCoverage, width: number, height: number,
  stepX: number, stepZ: number, depths: Float32Array): Generator<void, Float32Array> {
  const { nx, nz, heights, triangles, spacing, body } = coverage;
  const limit = SWASH_REACH + Math.hypot(stepX, stepZ);
  const distances = new Float32Array(width * height).fill(limit ** 2);
  // Work relative to the terrain origin for stable distances at large world coordinates.
  const stamp = (ax: number, az: number, bx: number, bz: number) => {
    const dx = bx - ax, dz = bz - az, length2 = dx * dx + dz * dz || 1;
    const x0 = Math.max(0, Math.ceil((Math.min(ax, bx) - limit) / stepX - 0.5));
    const x1 = Math.min(width - 1, Math.floor((Math.max(ax, bx) + limit) / stepX - 0.5));
    const z0 = Math.max(0, Math.ceil((Math.min(az, bz) - limit) / stepZ - 0.5));
    const z1 = Math.min(height - 1, Math.floor((Math.max(az, bz) + limit) / stepZ - 0.5));
    for (let z = z0; z <= z1; z++) {
      const pz = (z + 0.5) * stepZ - az;
      for (let x = x0; x <= x1; x++) {
        const px = (x + 0.5) * stepX - ax;
        const t = Math.max(0, Math.min(1, (px * dx + pz * dz) / length2));
        const index = z * width + x;
        distances[index] = Math.min(distances[index]!, (px - t * dx) ** 2 + (pz - t * dz) ** 2);
      }
    }
  };
  const clip = (i: number, j: number, k: number) => {
    const indices = [i, j, k];
    const points: number[] = [];
    for (let edge = 0; edge < 3; edge++) {
      const a = indices[edge]!, b = indices[(edge + 1) % 3]!;
      const from = heights[a]! - body.surfaceLevel, to = heights[b]! - body.surfaceLevel;
      if ((from < 0) === (to < 0)) continue;
      const t = from / (from - to);
      const stride = nx + 1;
      const x = a % stride, z = Math.floor(a / stride);
      points.push((x + (b % stride - x) * t) * spacing, (z + (Math.floor(b / stride) - z) * t) * spacing);
    }
    if (points.length === 4) stamp(points[0]!, points[1]!, points[2]!, points[3]!);
  };
  for (let z = 0; z < nz; z++) {
    for (let x = 0; x < nx; x++) {
      const mask = triangles[z * nx + x]!;
      if (!mask) continue;
      const a = z * (nx + 1) + x, b = a + 1, c = a + nx + 1, d = c + 1;
      if (Math.max(heights[a]!, heights[b]!, heights[c]!, heights[d]!) < body.surfaceLevel) continue;
      if (mask & 1) clip(a, b, c);
      if (mask & 2) clip(b, d, c);
    }
    yield;
  }
  for (let z = 0; z < height; z++) {
    for (let x = 0; x < width; x++) {
      const index = z * width + x;
      distances[index] = Math.sqrt(distances[index]!) * (depths[index]! > 0 ? -1 : 1);
    }
    yield;
  }
  return distances;
}

/** Coastal travel time, independent of the exact coverage and bounded to shallow water.
 * Fast sweeping solves |gradient(time)| = 1 / shallow-water wave speed. */
export function* oceanShoreSteps(coverage: OceanCoverage): Generator<void, OceanShoreField> {
  const { nx, nz, body, spacing } = coverage;
  // Keep 4 m shore samples on 4 km islands too. An 8 m step would exceed
  // the full swash reach. Preserve the original sizing on older rectangular grids.
  const stride = nx * nz > 1024 * 1024 ? 2 : Math.max(2, Math.ceil(Math.max(nx, nz) / 512));
  const width = Math.ceil(nx / stride), height = Math.ceil(nz / stride);
  const count = width * height;
  const travel = new Float32Array(count).fill(MAX_TRAVEL);
  const depths = new Float32Array(count);
  const widths = (body.bounds.max[0] - body.bounds.min[0]) / width;
  const heights = (body.bounds.max[1] - body.bounds.min[1]) / height;
  for (let z = 0; z < height; z++) {
    for (let x = 0; x < width; x++) {
      const point = sampleOceanCoverage(coverage, body.bounds.min[0] + (x + 0.5) * widths, body.bounds.min[1] + (z + 0.5) * heights);
      depths[z * width + x] = point.status === "wet" ? point.depth : -1;
    }
    yield;
  }

  for (let z = 0; z < height; z++) {
    for (let x = 0; x < width; x++) {
      const index = z * width + x, depth = depths[index]!;
      if (depth <= 0 || depth > MAX_DEPTH) continue;
      const dry = (x > 0 && depths[index - 1]! < 0) || (x + 1 < width && depths[index + 1]! < 0)
        || (z > 0 && depths[index - width]! < 0) || (z + 1 < height && depths[index + width]! < 0);
      if (dry) travel[index] = spacing / Math.sqrt(9.81 * Math.max(0.2, depth));
    }
    yield;
  }

  for (let cycle = 0; cycle < 2; cycle++) for (const [xStep, zStep] of [[1, 1], [-1, 1], [1, -1], [-1, -1]] as const) {
    for (let row = 0; row < height; row++) {
      const z = zStep > 0 ? row : height - 1 - row;
      for (let column = 0; column < width; column++) {
        const x = xStep > 0 ? column : width - 1 - column;
        const index = z * width + x, depth = depths[index]!;
        if (depth <= 0 || depth > MAX_DEPTH) continue;
        const a = Math.min(x > 0 ? travel[index - 1]! : MAX_TRAVEL, x + 1 < width ? travel[index + 1]! : MAX_TRAVEL);
        const b = Math.min(z > 0 ? travel[index - width]! : MAX_TRAVEL, z + 1 < height ? travel[index + width]! : MAX_TRAVEL);
        const cost = Math.min(widths, heights) / Math.sqrt(9.81 * Math.max(0.2, depth));
        const delta = Math.abs(a - b);
        const next = delta >= cost ? Math.min(a, b) + cost : (a + b + Math.sqrt(2 * cost * cost - delta * delta)) * 0.5;
        travel[index] = Math.min(travel[index]!, next);
      }
      yield;
    }
  }
  // PLE-11: the shore wave runs up the beach, so its clock reaches a few metres into the dry cells beside the water.
  const cell = Math.min(widths, heights);
  const rings = Math.min(4, Math.ceil(SWASH_REACH / Math.max(1e-6, cell)));
  for (let ring = 0; ring < rings; ring++) {
    const previous = travel.slice();
    for (let z = 0; z < height; z++) {
      for (let x = 0; x < width; x++) {
        const index = z * width + x;
        if (depths[index]! >= 0 || previous[index]! < MAX_TRAVEL) continue;
        const nearest = Math.min(x > 0 ? previous[index - 1]! : MAX_TRAVEL, x + 1 < width ? previous[index + 1]! : MAX_TRAVEL,
          z > 0 ? previous[index - width]! : MAX_TRAVEL, z + 1 < height ? previous[index + width]! : MAX_TRAVEL);
        if (nearest < MAX_TRAVEL) travel[index] = nearest;
      }
      yield;
    }
  }
  const reach = yield* oceanShoreReach(coverage, width, height, widths, heights, depths);
  return { width, height, travel, reach };
}
