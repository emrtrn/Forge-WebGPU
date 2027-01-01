import { MAX_GEOLOGY_LANDFORMS, type GeologyBench } from "../terrain/terrainGeology.ts";
import { DEG, smoothstep, type Box, type Height, type LandformPlanning } from "./geologyLandformMath.ts";
import type { BenchProfile } from "./geologyProfile.ts";
import { fbm, geologyHash } from "./noise.ts";
import type { WorldPoint } from "./normalize.ts";

const NODE_SPACING = 6;
const BLUR_PASSES = 3;

export interface BenchFootprint {
  bench: GeologyBench;
  c: number;
  s: number;
  reachX: number;
  reachZ: number;
}

export function benchFootprint(bench: GeologyBench): BenchFootprint {
  const c = Math.cos(bench.downhill), s = Math.sin(bench.downhill);
  const [contour, slope] = bench.radii;
  return { bench, c, s, reachX: Math.hypot(c * slope, s * contour), reachZ: Math.hypot(s * slope, c * contour) };
}

export function benchBox({ bench: { center: [x, z] }, reachX, reachZ }: BenchFootprint): Box {
  return { left: x - reachX, right: x + reachX, top: z - reachZ, bottom: z + reachZ };
}

function blur(source: Float64Array, target: Float64Array, width: number, rows: number, stride: number, radius: number, fringe: number): void {
  const scale = 1 / (2 * radius + 1 + 2 * fringe);
  const rowStride = stride === 1 ? width : 1;
  for (let j = 0; j < rows; j += 1) {
    const start = j * rowStride;
    let sum = 0;
    for (let i = 0; i <= 2 * radius; i += 1) sum += source[start + stride * (i + 1)]!;
    for (let i = radius + 1; i < width - radius - 1; i += 1) {
      const left = start + stride * (i - radius - 1), right = start + stride * (i + radius + 1);
      target[start + stride * i] = (sum + fringe * (source[left]! + source[right]!)) * scale;
      sum += source[right]! - source[left + stride]!;
    }
  }
}

export interface BenchPatch {
  sample(x: number, z: number, result: Float64Array): void;
}

/** Samples height and its X/Z derivatives into caller-owned storage. */
export function createBenchPatch(box: Box, smooth: number, height: Height): BenchPatch {
  // Split the last tap to match the requested variance after three box passes and the spline.
  const variance = ((smooth / NODE_SPACING) ** 2 - 0.25) / BLUR_PASSES;
  const radius = Math.floor((Math.sqrt(1 + 12 * variance) - 1) / 2);
  const fringe = (2 * radius + 1) * (variance - radius * (radius + 1) / 3) / (2 * ((radius + 1) ** 2 - variance));
  const margin = BLUR_PASSES * (radius + 1) + 2;
  const x0 = Math.floor(box.left / NODE_SPACING) - margin;
  const z0 = Math.floor(box.top / NODE_SPACING) - margin;
  const width = Math.ceil(box.right / NODE_SPACING) - x0 + margin + 1;
  const rows = Math.ceil(box.bottom / NODE_SPACING) - z0 + margin + 1;
  const values = new Float64Array(width * rows);
  const scratch = new Float64Array(values.length);
  for (let j = 0; j < rows; j += 1) {
    for (let i = 0; i < width; i += 1) values[j * width + i] = height((x0 + i) * NODE_SPACING, (z0 + j) * NODE_SPACING);
  }
  for (let pass = 0; pass < BLUR_PASSES; pass += 1) {
    blur(values, scratch, width, rows, 1, radius, fringe);
    blur(scratch, values, rows, width, width, radius, fringe);
  }
  return {
    sample(x, z, result) {
      const u = x / NODE_SPACING - x0, v = z / NODE_SPACING - z0;
      const i = Math.floor(u + 0.5), j = Math.floor(v + 0.5);
      const f = u - i, g = v - j;
      const a = 0.5 * (0.5 - f) ** 2, b = 0.75 - f * f, c = 0.5 * (0.5 + f) ** 2;
      let h = 0, dx = 0, dz = 0;
      for (let row = -1; row <= 1; row += 1) {
        const index = (j + row) * width + i;
        const left = values[index - 1]!, mid = values[index]!, right = values[index + 1]!;
        const y = a * left + b * mid + c * right;
        const d = g - row;
        const weight = row === 0 ? 0.75 - g * g : 0.5 * (1.5 - Math.abs(d)) ** 2;
        h += weight * y;
        dx += weight * ((f - 0.5) * left - 2 * f * mid + (f + 0.5) * right);
        dz += (row === 0 ? -2 * g : row * (1.5 - Math.abs(d))) * y;
      }
      result[0] = h;
      result[1] = dx / NODE_SPACING;
      result[2] = dz / NODE_SPACING;
    },
  };
}

export interface SampledBench extends BenchFootprint {
  patch: BenchPatch;
  sample: Float64Array;
}

export function prepareBench(shape: BenchFootprint, height: Height): SampledBench {
  return { ...shape, patch: createBenchPatch(benchBox(shape), shape.bench.smooth, height), sample: new Float64Array(3) };
}

function thicknessNoise(q: number, seed: number): number {
  const i = Math.floor(q), t = q - i;
  const a = (geologyHash(seed, i, 0, 117) & 1) === 0 ? t : -t;
  const b = (geologyHash(seed, i + 1, 0, 117) & 1) === 0 ? t - 1 : 1 - t;
  return a + (b - a) * smoothstep(t);
}

export function benchOffset(shape: SampledBench, x: number, z: number, height: number, seed: number): number {
  const { bench, c, s, patch, sample } = shape;
  const dx = x - bench.center[0], dz = z - bench.center[1];
  const contour = bench.radii[0], across = bench.radii[1];
  const u = (c * dx + s * dz) / across, v = (c * dz - s * dx) / contour;
  const r2 = u * u + v * v;
  if (r2 >= 1) return 0;
  const r = Math.sqrt(r2) + Math.min(0.3, Math.max(0, fbm(x / 46, z / 46, 2, seed + 113)));
  const edge = smoothstep((1 - r) * Math.min(contour, across) / bench.transition);
  if (edge === 0) return 0;
  patch.sample(x, z, sample);
  const hs = sample[0]!;
  const slope = Math.atan(Math.hypot(sample[1]!, sample[2]!)) / DEG;
  const window = smoothstep((slope - bench.slope[0]) / 3) * (1 - smoothstep((slope - bench.slope[1]) / 8));
  if (window === 0) return 0;
  let q = hs - (bench.dip[0] * x + bench.dip[1] * z) - bench.phase + bench.warp * fbm(x / 45, z / 45, 3, seed + 107);
  // The noise derivative is bounded by 2.5, so this changes thickness without reversing the beds.
  q = q / bench.step + 0.4 * thicknessNoise(q / (2.2 * bench.step), seed);
  const bed = Math.floor(q), f = q - bed;
  const g = 0.12 * f + 0.88 * smoothstep((f - (1 - bench.riser) / 2) / bench.riser);
  // Each bed weakens and dies out in its own places. The terrace term is zero between beds, so the change of bed leaves no step.
  const strength = 0.1 + 0.9 * smoothstep(0.45 + 2.6 * fbm(x / 60 + 7.3 * bed, z / 60 - 11.9 * bed, 2, seed + 119));
  return (bench.step * (g - f) * strength - 0.65 * (height - hs)) * edge * window;
}

function overlaps(a: BenchFootprint, b: BenchFootprint): boolean {
  const dx = b.bench.center[0] - a.bench.center[0], dz = b.bench.center[1] - a.bench.center[1];
  if (Math.abs(dx) >= a.reachX + b.reachX || Math.abs(dz) >= a.reachZ + b.reachZ) return false;
  if (Math.hypot(dx, dz) < Math.min(...a.bench.radii) + Math.min(...b.bench.radii)) return true;
  // A separating projection proves disjointness. Treat near tangencies conservatively.
  const bearing = Math.atan2(dz, dx);
  const support = (shape: BenchFootprint, c: number, s: number): number => Math.hypot(
    shape.bench.radii[0] * (shape.c * s - shape.s * c), shape.bench.radii[1] * (shape.c * c + shape.s * s),
  );
  for (let i = 0; i < 24; i += 1) {
    const angle = bearing + i * (Math.PI / 24);
    const c = Math.cos(angle), s = Math.sin(angle);
    if (Math.abs(dx * c + dz * s) >= support(a, c, s) + support(b, c, s)) return false;
  }
  return true;
}

function fitBench(shape: SampledBench, clearance: Height): number {
  const { bench: { center: [x, z], radii: [contour, across], slope }, c, s, patch, sample } = shape;
  let good = 0, open = 0, count = 0, sum = 0;
  for (let j = -4; j <= 4; j += 1) {
    for (let i = -4; i <= 4; i += 1) {
      if (i * i + j * j > 16) continue;
      const u = across * i / 4, v = contour * j / 4;
      const px = x + c * u - s * v, pz = z + s * u + c * v;
      patch.sample(px, pz, sample);
      const angle = Math.atan(Math.hypot(sample[1]!, sample[2]!)) / DEG;
      if (angle >= slope[0] && angle <= slope[1]) good += 1;
      if (clearance(px, pz) > 0) open += 1;
      sum += angle;
      count += 1;
    }
  }
  return good >= 0.55 * count && open >= 0.7 * count ? Math.tan(sum / count * DEG) : 0;
}

// Shrinking, moving and retrying a bench reuses many of the same 6 m
// nodes. Keep a bounded window across the current band of candidate rows.
function benchHeightCache(height: Height): Height {
  const side = 512;
  const xs = new Float64Array(side * side).fill(NaN);
  const zs = new Float64Array(xs.length);
  const values = new Float64Array(xs.length);
  return (x, z) => {
    const k = ((z / NODE_SPACING) & (side - 1)) * side + ((x / NODE_SPACING) & (side - 1));
    if (xs[k] !== x || zs[k] !== z) {
      xs[k] = x;
      zs[k] = z;
      values[k] = height(x, z);
    }
    return values[k]!;
  };
}

/** `local` replaces the profile and density cell by cell; the bed grid (cell size, bed height, dip) stays `profile`'s. */
export function planBenches(
  plan: LandformPlanning, profile: BenchProfile, density: number,
  local: (x: number, z: number) => { profile: BenchProfile; density: number } = () => ({ profile, density }),
): SampledBench[] {
  const { bounds: { min, max }, height, clearance, seed, spacing } = plan;
  const { cellSize, baseStep, aspect, slope, riser } = profile;
  const accepted: SampledBench[] = [];
  if (density <= 0 || profile.radius * aspect < 12 * spacing || Math.min(riser, 1 - riser) * 3 * baseStep < 2 * spacing * Math.tan(slope[0] * DEG)) return accepted;
  const cached = benchHeightCache(height);
  const direction = (geologyHash(seed, 0, 0, 80) / 2 ** 32) * 2 * Math.PI;
  const grade = Math.tan(profile.dip * (geologyHash(seed, 0, 0, 81) / 2 ** 32) * DEG);
  const dip: WorldPoint = [grade * Math.cos(direction), grade * Math.sin(direction)];
  const phase = baseStep * (geologyHash(seed, 0, 0, 82) / 2 ** 32);
  for (let j = Math.floor(min[1] / cellSize); j * cellSize < max[1]; j += 1) {
    for (let i = Math.floor(min[0] / cellSize); i * cellSize < max[0]; i += 1) {
      if (accepted.length === MAX_GEOLOGY_LANDFORMS) return accepted;
      const roll = (channel: number): number => geologyHash(seed, i, j, channel) / 2 ** 32;
      const left = Math.max(i * cellSize, min[0]), right = Math.min((i + 1) * cellSize, max[0]);
      const top = Math.max(j * cellSize, min[1]), bottom = Math.min((j + 1) * cellSize, max[1]);
      const here = local((left + right) / 2, (top + bottom) / 2);
      if (roll(16) >= here.density) continue;
      const { aspect, slope, riser, smooth, transition, warp, run, radius: reach } = here.profile;
      for (let attempt = 0; attempt < 4; attempt += 1) {
        const x = left + (right - left) * (0.2 + 0.6 * roll(18 + 2 * attempt));
        const z = top + (bottom - top) * (0.2 + 0.6 * roll(19 + 2 * attempt));
        if (clearance(x, z) <= 0) continue;
        const gx = (height(x + 28, z) - height(x - 28, z)) / 56;
        const gz = (height(x, z + 28) - height(x, z - 28)) / 56;
        const angle = Math.atan(Math.hypot(gx, gz)) / DEG;
        if (angle < slope[0] * 0.35 || angle > slope[1] + 12) continue;
        let radius = reach * (0.87 + 0.13 * roll(17));
        let found = false;
        for (let shrink = 0; shrink <= 2 && radius * aspect >= 12 * spacing; shrink += 1, radius *= 0.8) {
          const bench: GeologyBench = {
            kind: "bench", priority: 2, center: [x, z], radii: [radius, radius * aspect],
            downhill: Math.atan2(-gz, -gx), step: baseStep, phase, dip, riser, smooth, slope, transition, warp,
          };
          const ellipse = benchFootprint(bench);
          if (accepted.some((other) => overlaps(ellipse, other))) continue;
          const shape = prepareBench(ellipse, cached);
          const grade = fitBench(shape, clearance);
          if (grade === 0) continue;
          bench.step = baseStep * Math.round(Math.max(1, Math.min(3, run * grade / baseStep)));
          if (Math.min(riser, 1 - riser) * bench.step / grade < 2 * spacing) continue;
          accepted.push(shape);
          found = true;
          break;
        }
        if (found) break;
      }
    }
  }
  return accepted;
}
