import { sampleOceanCoverage, type OceanCoverage } from "./oceanCoverage.ts";

const MAX_DEPTH = 14;
const MAX_TRAVEL = 24;
/** Metres of dry beach that keep the nearest water's travel time (the swash's run-up). */
const SWASH_REACH = 6;
const FAR = 1000;

export interface OceanShoreField {
  readonly width: number;
  readonly height: number;
  readonly travel: Float32Array;
  /** PLE-11: metres from the water line, negative in the water; far (1000) on dry land past the swash's reach. */
  readonly reach: Float32Array;
}

/** Coastal travel time, independent of the exact coverage and bounded to shallow water.
 * Fast sweeping solves |gradient(time)| = 1 / shallow-water wave speed. */
export function* oceanShoreSteps(coverage: OceanCoverage): Generator<void, OceanShoreField> {
  const { nx, nz, body, spacing } = coverage;
  const stride = Math.max(2, Math.ceil(Math.max(nx, nz) / 512));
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
  // The water line lies between a wet and a dry texel centre: half a cell from each, so it filters to 0.
  const reach = new Float32Array(count);
  for (let index = 0; index < count; index++) reach[index] = depths[index]! >= 0 ? -cell * 0.5 : FAR;
  for (let ring = 0; ring < rings; ring++) {
    const previous = travel.slice();
    for (let z = 0; z < height; z++) {
      for (let x = 0; x < width; x++) {
        const index = z * width + x;
        if (depths[index]! >= 0 || previous[index]! < MAX_TRAVEL) continue;
        const nearest = Math.min(x > 0 ? previous[index - 1]! : MAX_TRAVEL, x + 1 < width ? previous[index + 1]! : MAX_TRAVEL,
          z > 0 ? previous[index - width]! : MAX_TRAVEL, z + 1 < height ? previous[index + width]! : MAX_TRAVEL);
        if (nearest < MAX_TRAVEL) { travel[index] = nearest; reach[index] = (ring + 0.5) * cell; }
      }
      yield;
    }
  }
  return { width, height, travel, reach };
}
