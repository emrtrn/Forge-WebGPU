import { selectReachableHeights, tightenProfileBounds } from "./roadProfileBounds.ts";

export interface SmoothProfileInput {
  /** Distance along the road at each point, metres, increasing. */
  station: readonly number[];
  ground: readonly number[];
  /** Hard heights and maximum rise from the previous point (step[0] = 0). */
  lower: readonly number[];
  upper: readonly number[];
  step: readonly number[];
  /** An undulation of wavelength 2*pi*smoothM is halved. */
  smoothM: number;
  /** Fixed samples beyond the road ends, for continuing grades. */
  before?: { distance: number; height: number };
  after?: { distance: number; height: number };
}

const ITERATIONS = 256;
const RELAXATION = 1.6;
const HEIGHT_PENALTY = 20;
const RISE_PENALTY = 5;

class ProfileMatrix {
  readonly diagonal: Float64Array;
  readonly first: Float64Array;
  readonly second: Float64Array;

  constructor(n: number) {
    this.diagonal = new Float64Array(n);
    this.first = new Float64Array(n);
    this.second = new Float64Array(n);
  }

  add(i: number, j: number, value: number): void {
    (i === j ? this.diagonal : i - j === 1 ? this.first : this.second)[i]! += value;
  }

  /** In-place Cholesky, storing reciprocal pivots for the repeated solves. */
  factor(): boolean {
    const { diagonal, first, second } = this;
    for (let i = 0; i < diagonal.length; i++) {
      const c = second[i]! * (diagonal[i - 2] ?? 0);
      const b = (first[i]! - c * (first[i - 1] ?? 0)) * (diagonal[i - 1] ?? 0);
      const pivot = diagonal[i]! - b * b - c * c;
      if (!(pivot > 0)) return false;
      second[i] = c;
      first[i] = b;
      diagonal[i] = 1 / Math.sqrt(pivot);
    }
    return true;
  }

  solve(rhs: Float64Array, out: Float64Array): void {
    const { diagonal, first, second } = this;
    out[0] = rhs[0]! * diagonal[0]!;
    if (out.length === 1) {
      out[0]! *= diagonal[0]!;
      return;
    }
    out[1] = (rhs[1]! - first[1]! * out[0]!) * diagonal[1]!;
    for (let i = 2; i < out.length; i++) {
      out[i] = (rhs[i]! - first[i]! * out[i - 1]! - second[i]! * out[i - 2]!) * diagonal[i]!;
    }
    const last = out.length - 1;
    out[last]! *= diagonal[last]!;
    out[last - 1] = (out[last - 1]! - first[last]! * out[last]!) * diagonal[last - 1]!;
    for (let i = last - 2; i >= 0; i--) {
      out[i] = (out[i]! - first[i + 1]! * out[i + 1]! - second[i + 2]! * out[i + 2]!) * diagonal[i]!;
    }
  }
}

/** Minimise the ground error and squared changes in grade inside the construction envelope. */
export function smoothRoadProfile(input: SmoothProfileInput): number[] {
  const lower = [...input.lower], upper = [...input.upper];
  if (!tightenProfileBounds(lower, upper, input.step)) throw new Error("road profile bounds are infeasible");
  return smoothReachableRoadProfile({ ...input, lower, upper });
}

/** The network already has tightened intervals from its feasibility check. */
export function smoothReachableRoadProfile({ station, ground, lower, upper, step, smoothM, before, after }: SmoothProfileInput): number[] {
  if (station.length === 0) return [];
  const finish = (preferred: ArrayLike<number>) => selectReachableHeights(preferred, { lower, upper, step });

  // Zero-rise steps share a height. Coincident stations also share a curvature sample.
  let n = 0;
  const indices: number[] = [], samples: number[] = [];
  const low: number[] = [], high: number[] = [], rise: number[] = [], run: number[] = [];
  for (let i = 0; i < station.length; i++) {
    const length = i === 0 ? 0 : station[i]! - station[i - 1]!;
    if (i === 0 || (step[i]! > 0 && length > 0)) {
      low.push(lower[i]!);
      high.push(upper[i]!);
      rise.push(step[i]!);
      run.push(length);
      n++;
    } else {
      low[n - 1] = Math.max(low[n - 1]!, lower[i]!);
      high[n - 1] = Math.min(high[n - 1]!, upper[i]!);
    }
    indices.push(n - 1);
    if (i === 0 || length > 0) samples.push(i);
  }
  const span = station.at(-1)! - station[0]!;
  const mean = ground.reduce((sum, y) => sum + y / ground.length, 0);
  const spacing = span > 0 ? span / (samples.length - 1) : 1;
  const matrix = new ProfileMatrix(n);
  const rhs = new Float64Array(n);
  const fixed = low.map((lo, i) => lo >= high[i]! ? lo - mean : undefined);
  for (let i = 0; i < n; i++) {
    low[i]! -= mean;
    high[i]! -= mean;
  }
  for (let i = 0; i < station.length; i++) {
    const k = indices[i]!;
    const width = span === 0 ? 1 / station.length
      : ((station[i + 1] ?? station[i]!) - (station[i - 1] ?? station[i]!)) / (2 * spacing);
    matrix.diagonal[k]! += width;
    rhs[k]! += width * (ground[i]! - mean);
  }

  for (let s = 0; s < samples.length; s++) {
    const prev = samples[s - 1], i = samples[s]!, next = samples[s + 1];
    const left = prev === undefined ? before?.distance ?? 0 : station[i]! - station[prev]!;
    const right = next === undefined ? after?.distance ?? 0 : station[next]! - station[i]!;
    if (left <= 0 || right <= 0) continue;
    // A bridge's level leg takes no share of the bend at its end: all of it lies on the side that can still move.
    const held = (j: number | undefined): boolean => j !== undefined && fixed[indices[j]!] !== undefined;
    const width = held(i) && held(prev) !== held(next) ? (held(prev) ? right : left) : (left + right) / 2;
    const weight = smoothM ** 2 / Math.sqrt(width * spacing);
    const a = weight / left, c = weight / right;
    const row = [-a, a + c, -c];
    const columns = [prev === undefined ? -1 : indices[prev]!, indices[i]!, next === undefined ? -1 : indices[next]!];
    // Subtract fixed samples from the curvature row before forming its outer product.
    let target = 0;
    for (let j = 0; j < 3; j++) {
      const col = columns[j]!;
      const value = col < 0 ? (j === 0 ? before! : after!).height - mean : fixed[col];
      if (value === undefined) continue;
      target -= row[j]! * value;
      row[j] = 0;
    }
    for (let j = 1; j < 3; j++) {
      if (columns[j] !== columns[j - 1]) continue;
      row[j]! += row[j - 1]!;
      row[j - 1] = 0;
    }
    for (let j = 0; j < 3; j++) {
      if (row[j] === 0) continue;
      const col = columns[j]!;
      rhs[col]! += row[j]! * target;
      for (let k = 0; k <= j; k++) {
        if (row[k] === 0) continue;
        matrix.add(col, columns[k]!, row[j]! * row[k]!);
      }
    }
  }
  for (let i = 0; i < n; i++) {
    if (fixed[i] === undefined) continue;
    matrix.diagonal[i] = 1;
    rhs[i] = fixed[i]!;
  }

  const x = new Float64Array(n);
  const free = new ProfileMatrix(n);
  free.diagonal.set(matrix.diagonal);
  free.first.set(matrix.first);
  free.second.set(matrix.second);
  if (free.factor()) {
    free.solve(rhs, x);
    if (x.every((y, i) => y >= low[i]! && y <= high[i]! && (i === 0 || Math.abs(y - x[i - 1]!) <= rise[i]!))) {
      return finish(indices.map(i => x[i]! + mean));
    }
  }

  // Split the height and rise inequalities into interval projections. Scale
  // the rise penalty so it acts at the same length scale as the ground term.
  const box = Float64Array.from(low, (lo, i) =>
    fixed[i] === undefined && (Number.isFinite(lo) || Number.isFinite(high[i])) ? HEIGHT_PENALTY : 0);
  const slope = Float64Array.from(rise, (limit, i) => i > 0 && Number.isFinite(limit)
    && fixed[i] === undefined && fixed[i - 1] === undefined
    ? Math.max(2, RISE_PENALTY * (smoothM / Math.max(run[i]!, spacing / 2)) ** 2) : 0);
  for (let i = 0; i < n; i++) {
    matrix.diagonal[i]! += box[i]! + slope[i]! + (slope[i + 1] ?? 0);
    matrix.first[i]! -= slope[i]!;
  }
  if (!matrix.factor()) return finish(ground);

  const boxDual = new Float64Array(n), slopeDual = new Float64Array(n);
  const boxZ = new Float64Array(n), slopeZ = new Float64Array(n);
  const rightHandSide = new Float64Array(n);
  for (let i = 0; i < n; i++) {
    boxZ[i] = Math.max(low[i]!, Math.min(high[i]!, x[i]!));
    if (i > 0) slopeZ[i] = Math.max(-rise[i]!, Math.min(rise[i]!, x[i]! - x[i - 1]!));
  }
  for (let iteration = 0; iteration < ITERATIONS; iteration++) {
    let along = 0;
    for (let i = 0; i < n - 1; i++) {
      const next = slope[i + 1]! * (slopeZ[i + 1]! - slopeDual[i + 1]!);
      rightHandSide[i] = rhs[i]! + box[i]! * (boxZ[i]! - boxDual[i]!) + along - next;
      along = next;
    }
    rightHandSide[n - 1] = rhs[n - 1]! + box[n - 1]! * (boxZ[n - 1]! - boxDual[n - 1]!) + along;
    matrix.solve(rightHandSide, x);
    let prev = x[0]!;
    for (let i = 0; i < n; i++) {
      const height = RELAXATION * x[i]! + (1 - RELAXATION) * boxZ[i]! + boxDual[i]!;
      boxZ[i] = Math.max(low[i]!, Math.min(high[i]!, height));
      boxDual[i] = height - boxZ[i]!;
      const diff = RELAXATION * (x[i]! - prev) + (1 - RELAXATION) * slopeZ[i]! + slopeDual[i]!;
      slopeZ[i] = Math.max(-rise[i]!, Math.min(rise[i]!, diff));
      slopeDual[i] = diff - slopeZ[i]!;
      prev = x[i]!;
    }
  }
  return finish(indices.map((i, k) => Number.isFinite(x[i]) ? x[i]! + mean : ground[k]!));
}
