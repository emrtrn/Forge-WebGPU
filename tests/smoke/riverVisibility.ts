// PRE-07a / PRE-09b. Measurements are in metres, milliseconds and fractions unless named otherwise.
import type { Pose } from "./lakeMeasurePage.ts";

export const thresholds = {
  ride: { submersion: 0.003, underShare: 0.01, absLagMs: 100, trackingRms: 0.003, medianClearance: 0.015 },
  crest: { submersion: 0.003, underShare: 0.01, largestClearance: 0.050 },
  stem: { maxGap: 0.010, maxBurial: 0.030, slip: 0.002, topClearanceExclusive: 0 },
  stone: { maxGap: 0, maxBuriedFraction: 0.5 },
  visibility: { padding: 6, rgbFloor: 8, controlQuantile: 0.999, margin: 4, pixels: 4 },
} as const;
export const kinds = ["leaf", "stem", "stone"] as const;
export const views = ["bank", "waterline", "above"] as const;
export const distances = [2, 3, 4, 6, 8, 10, 12, 15, 18, 22, 26, 30, 35, 40, 45, 50, 60, 70, 80, 100, 120, 150, 180];
export type Kind = typeof kinds[number];
export type View = typeof views[number];
export type Mode = "ride" | "crest" | "still";
export type XZ = [number, number];
type Vec = Pose["position"];
export const assets = {
  leaf: { name: "LakeWaterLily_11", type: "ast_f64a2a77d69307ac1682fca5c5b3e2d5", folder: "procgen/grass/LakeWaterLily", scale: 1 },
  stem: { name: "LakeMilfoil_7", type: "ast_4597d7a114430b691215cc596aee9f2c", folder: "procgen/grass/LakeMilfoil", scale: 1 },
  stone: { name: "RiverCobble_1", type: "ast_be19e66095795eae9adbdcfbe0f940d8", folder: "ecosystems/stones", scale: 0.16 },
};
export function piecesAt(id: "G2" | "G3") {
  const points: Record<Kind, XZ> = id === "G2"
    ? { leaf: [-76.4, -296.99], stem: [-74.93, -297.63], stone: [-75.92, -295.58] }
    : { leaf: [-85.78, -379.63], stem: [-84.78, -381.24], stone: [-86.56, -377.61] };
  return kinds.map(kind => ({ id: kind, kind, type: assets[kind].type, x: points[kind][0], z: points[kind][1], scale: assets[kind].scale, yaw: 0 }));
}

// The single stem reads as loose specks: the same place with a dense bed of the four milfoil variants around it.
export const clump = {
  count: 40, radius: 0.5,
  types: ["ast_4597d7a114430b691215cc596aee9f2c", "ast_77ffccc60039aa8667c4f7c1d895811f",
    "ast_eafb265472012c6137bacda161b1d9ff", "ast_374e1f811d14e896a9d4ef8c25e4e312"],
} as const;
export function clumpAt(id: "G2" | "G3") {
  const stem = piecesAt(id).find(p => p.id === "stem")!;
  // Sunflower spacing: even cover, no grid, the same plants on every run. Scale inside the type's 0.8-1.22.
  return Array.from({ length: clump.count - 1 }, (_, i) => {
    const n = i + 1, angle = n * 2.39996, r = clump.radius * Math.sqrt(n / (clump.count - 1));
    return { ...stem, id: "stem-" + n, group: "stem", type: clump.types[n % clump.types.length]!, yaw: n * 1.7,
      x: stem.x + r * Math.cos(angle), z: stem.z + r * Math.sin(angle), scale: 0.8 + 0.42 * ((n * 0.618) % 1) };
  });
}

export interface Installed {
  id: Kind; x: number; y: number; z: number; level: number; terrainHeight: number; terrainDepth: number;
  ribbonDepth: number; radius: number; travel: number; lateral: number; speed: number;
}
type Grid = (number | null)[];
export interface Probe {
  liveRest?: Grid | null;
  size: number; pixels: number; water: Grid; waterMean: Grid; piece: Grid; pieceRest: Grid;
  bed: Grid | null; root: { x: number; y: number; z: number; slip: number } | null;
}

// Self-contained for evaluate(). Sample the bed bilinearly between pixel centres (even grids straddle the origin).
export function contact(p: Installed, data: Probe) {
  const { pixels: n, size, bed, root, piece } = data;
  if (!bed || !root) throw new Error(p.id + ": incomplete bed or underside");
  const cell = size / n;
  const height = (x: number, z: number) => {
    const u = (x - p.x) / cell + (n - 1) / 2, v = (z - p.z) / cell + (n - 1) / 2;
    const i = Math.floor(u), j = Math.floor(v);
    const at = (col: number, row: number) => {
      const y = bed[row * n + col];
      if (col < 0 || col >= n || y == null) throw new Error(p.id + ": missing drawn bed");
      return y;
    };
    const line = (row: number) => at(i, row) * (1 - u + i) + at(i + 1, row) * (u - i);
    return line(j) * (1 - v + j) + line(j + 1) * (v - j);
  };
  let left = n, right = -1, first = n, last = -1, top = -Infinity;
  piece.forEach((y, i) => {
    if (y === null) return;
    const col = i % n, row = Math.floor(i / n);
    left = Math.min(left, col); right = Math.max(right, col);
    first = Math.min(first, row); last = Math.max(last, row);
    top = Math.max(top, y);
  });
  if (!Number.isFinite(top) || !left || !first || right === n - 1 || last === n - 1) throw new Error(p.id + ": missing or clipped model");
  const min: Vec = [p.x + (left - n / 2) * cell, root.y, p.z + (first - n / 2) * cell];
  const max: Vec = [p.x + (right + 1 - n / 2) * cell, top, p.z + (last + 1 - n / 2) * cell];
  const bedAtRoot = height(root.x, root.z);
  return { ...p, drawnBed: height(p.x, p.z), depthDelta: p.ribbonDepth - p.terrainDepth, root, bedAtRoot,
    gap: root.y - bedAtRoot, height: top - root.y, box: { min, max } };
}
export type Contact = ReturnType<typeof contact>;

// Serialized once to the page. Keep only the covered leaf samples for the second, per-pixel pass.
export function waveAccumulator(stepMs: number, level: number, limits: typeof thresholds) {
  const quantile = (sorted: number[], q: number) => {
    const t = (sorted.length - 1) * q, lo = Math.floor(t);
    return sorted[lo]! + (sorted[Math.ceil(t)]! - sorted[lo]!) * (t - lo);
  };
  const stats = (values: number[]) => {
    if (!values.length) throw new Error("No water/model overlap");
    values.sort((a, b) => a - b);
    return { min: values[0]!, p05: quantile(values, .05), median: quantile(values, .5), p95: quantile(values, .95), max: values.at(-1)! };
  };
  const mean = (v: number[]) => v.reduce((a, b) => a + b, 0) / v.length;
  const range = (v: number[]) => Math.max(...v) - Math.min(...v);
  // Pearson correlation on the overlap only. Positive shift means the piece follows later.
  function lag(w: number[], p: number[]) {
    const bound = Math.round(1000 / stepMs), scores = [];
    for (let k = -bound; k <= bound; k++) {
      const start = Math.max(0, -k), end = w.length - Math.max(0, k);
      const a = mean(w.slice(start, end)), b = mean(p.slice(start + k, end + k));
      let ww = 0, pp = 0, wp = 0;
      for (let i = start; i < end; i++) {
        const x = w[i]! - a, y = p[i + k]! - b;
        ww += x * x; pp += y * y; wp += x * y;
      }
      scores.push(ww * pp ? wp / Math.sqrt(ww * pp) : -Infinity);
    }
    const peak = Math.max(...scores);
    if (!Number.isFinite(peak)) return null;
    const i = scores.indexOf(peak), a = scores[i - 1], c = scores[i + 1];
    const curvature = (a ?? 0) - 2 * peak + (c ?? 0);
    const offset = a !== undefined && c !== undefined && Number.isFinite(curvature) && curvature < 0
      ? 0.5 * (a - c) / curvature : 0;
    return (i - bound + offset) * stepMs;
  }
  function leaf(ride: boolean) {
    const sums = new Float64Array(128 * 128), counts = new Uint16Array(sums.length);
    const all: number[] = [], seats: number[] = [];
    const samples: { indices: number[]; values: number[]; water: number; piece: number; under: number; seat: ReturnType<typeof stats> }[] = [];
    return {
      add(data: Probe) {
        const indices = [], values = [], start = seats.length;
        let water = 0, piece = 0, under = 0;
        for (let i = 0; i < data.piece.length; i++) {
          const y = data.piece[i], w = data.water[i];
          if (y == null || w == null) continue;
          const rest = data.pieceRest[i], base = data.waterMean[i];
          if (rest == null || base == null) throw new Error("Missing reference at leaf pixel");
          const d = y - w;
          seats.push((y - rest) + (level - w));
          indices.push(i); values.push(d); all.push(d);
          sums[i] = sums[i]! + d; counts[i] = counts[i]! + 1;
          water += w - base; piece += y - rest;
          if (d < 0) under++;
        }
        if (!values.length) throw new Error("No leaf coverage");
        samples.push({ indices, values, water: water / values.length, piece: piece / values.length, under, seat: stats(seats.slice(start)) });
      },
      finish() {
        let squared = 0, worst = 0;
        const frames = samples.map(({ indices, values, water, piece, under, seat }, j) => {
          let sum = 0, peak = 0;
          indices.forEach((i, k) => {
            const error = values[k]! - sums[i]! / counts[i]!;
            sum += error * error; peak = Math.max(peak, Math.abs(error));
          });
          squared += sum; worst = Math.max(worst, peak);
          const clearance = stats(values);
          return { ms: (j + 1) * stepMs, pixels: values.length, clearance, seat, underShare: under / values.length,
            submersion: Math.max(0, -clearance.min), water, piece, trackingRms: Math.sqrt(sum / values.length), trackingWorst: peak };
        });
        const w = frames.map(f => f.water), p = frames.map(f => f.piece), waterRange = range(w);
        if (!(waterRange > 0)) throw new Error("No wave signal");
        const clearance = stats(all), submersion = stats(frames.map(f => f.submersion));
        const seat = stats(seats);
        const seatChecks = ride
          ? { submersion: -seat.min <= limits.ride.submersion, medianClearance: seat.median <= limits.ride.medianClearance }
          : { submersion: -seat.min <= limits.crest.submersion, largestClearance: seat.max <= limits.crest.largestClearance };
        return { frames, seat, seatChecks, waterRange, pieceRange: range(p), amplitudeRatio: range(p) / waterRange,
          lagMs: ride ? lag(w, p) : null, worstSubmersion: submersion.max, p95Submersion: submersion.p95,
          pixelP95Submersion: Math.max(0, -clearance.p05), medianClearance: clearance.median, largestClearance: clearance.max,
          underShare: samples.reduce((n, s) => n + s.under, 0) / all.length, worstUnderShare: Math.max(...frames.map(f => f.underShare)),
          trackingRms: Math.sqrt(squared / all.length), trackingWorst: worst };
      },
    };
  }
  const ride = leaf(true), crest = leaf(false);
  const frames: { ms: number; clearance: ReturnType<typeof stats>; slip: number; pixels: number }[] = [];
  return {
    ride, crest,
    stem(data: Probe) {
      if (!data.root) throw new Error("Missing stem underside");
      const values: number[] = [];
      data.piece.forEach((y, i) => {
        const w = data.water[i];
        if (y !== null && w != null) values.push(w - y);
      });
      frames.push({ ms: (frames.length + 1) * stepMs, clearance: stats(values), slip: data.root.slip, pixels: values.length });
    },
    finish() {
      return { ride: ride.finish(), crest: crest.finish(), stem: { frames,
        minClearance: Math.min(...frames.map(f => f.clearance.min)), worstSlip: Math.max(...frames.map(f => f.slip)) } };
    },
  };
}

export type Waves = ReturnType<ReturnType<typeof waveAccumulator>["finish"]>;
export function verdicts(w: Waves, stem: Contact, stone: Contact) {
  const { ride, crest } = w, t = thresholds;
  const verdict = (checks: Record<string, boolean>) => ({ checks, pass: Object.values(checks).every(Boolean) });
  const leafRide = verdict({
    submersion: ride.worstSubmersion <= t.ride.submersion, underShare: ride.underShare <= t.ride.underShare,
    absLagMs: ride.lagMs !== null && Math.abs(ride.lagMs) <= t.ride.absLagMs, trackingRms: ride.trackingRms <= t.ride.trackingRms,
    medianClearance: ride.medianClearance <= t.ride.medianClearance,
  });
  const leafCrest = verdict({
    submersion: crest.worstSubmersion <= t.crest.submersion, underShare: crest.underShare <= t.crest.underShare,
    largestClearance: crest.largestClearance <= t.crest.largestClearance,
  });
  return {
    leaf: { ride: leafRide, crest: leafCrest, pass: leafRide.pass && leafCrest.pass },
    stem: verdict({ maxGap: stem.gap <= t.stem.maxGap, maxBurial: -stem.gap <= t.stem.maxBurial,
      slip: Math.max(stem.root.slip, w.stem.worstSlip) <= t.stem.slip, topClearanceExclusive: w.stem.minClearance > t.stem.topClearanceExclusive }),
    stone: verdict({ maxGap: stone.gap <= t.stone.maxGap, maxBuriedFraction: -stone.gap <= stone.height * t.stone.maxBuriedFraction }),
  };
}

export const rayStep = 0.5;
export type Surface = (x: number, z: number) => number | null;
const aim = (p: Contact): Vec => [p.x, (p.box.min[1] + p.box.max[1]) / 2, p.z];
const towards = (p: Contact, pose: Pose) => Math.atan2(pose.position[2] - p.z, pose.position[0] - p.x);
const point = (p: Contact, angle: number, d: number): XZ => [p.x + d * Math.cos(angle), p.z + d * Math.sin(angle)];

export function closeViews(p: Contact, pose: Pose, ground: Surface, water: Surface): Record<View, Pose> {
  const target = aim(p), start = towards(p, pose);
  const angles = Array.from({ length: 64 }, (_, i) => start + i * Math.PI / 32)
    .sort((a, b) => Math.cos(b - start) - Math.cos(a - start));
  let bank: Pose | undefined, waterline: Pose | undefined;
  for (let i = 1; i <= 400 && !bank; i++) {
    for (const angle of angles) {
      const [x, z] = point(p, angle, i * .05), y = ground(x, z);
      if (y !== null && water(x, z) === null) {
        bank = { id: "bank", position: [x, y + 1.6, z], target };
        break;
      }
    }
  }
  for (const angle of angles) {
    const [x, z] = point(p, angle, 2.5), level = water(x, z);
    if (level !== null) {
      waterline = { id: "waterline", position: [x, level + .25, z], target };
      break;
    }
  }
  if (!bank || !waterline) throw new Error(p.id + ": missing dry bank or wet waterline eye");
  const pitch = 65 * Math.PI / 180, [x, z] = point(p, start, 3 * Math.cos(pitch));
  return { bank, waterline, above: { id: "above", position: [x, target[1] + 3 * Math.sin(pitch), z], target } };
}

const bearings = Array.from({ length: 16 }, (_, i) => i * Math.PI / 8);
export function rayPoints(p: Contact) {
  return bearings.map(a => Array.from({ length: 1 + distances.at(-1)! / rayStep }, (_, i) => point(p, a, i * rayStep)));
}

export function distanceViews(p: Contact, pose: Pose, kind: View, heights: (number | null)[], water: Surface) {
  const target = aim(p), preferred = towards(p, pose);
  const candidates = rayPoints(p).map((points, index) => {
    const angle = bearings[index]!;
    const ground = heights.slice(index * points.length, (index + 1) * points.length);
    if (ground.length !== points.length || ground.some(y => y === null)) throw new Error(p.id + ": incomplete terrain ray " + index);
    const levels = points.map(([x, z]) => water(x, z));
    const eyes = ground.map((y, i) => Math.max(y!, levels[i] ?? -Infinity) + (kind === "bank" ? 1.6 : .3));
    const shots = distances.map(distance => {
      // Solve for eye-to-target distance on the sampled ground/water profile.
      let horizontal = distance / Math.SQRT2, y = target[1] + horizontal;
      if (kind !== "above") {
        const eye = (d: number) => {
          const t = d / rayStep, i = Math.floor(t);
          return eyes[i]! + ((eyes[i + 1] ?? eyes[i]!) - eyes[i]!) * (t - i);
        };
        let low = 0, high = distance;
        for (let i = 0; i < 24; i++) {
          const d = (low + high) / 2;
          if (Math.hypot(d, eye(d) - target[1]) < distance) low = d;
          else high = d;
        }
        horizontal = high; y = eye(high);
      }
      const [x, z] = point(p, angle, horizontal);
      const blocked = ground.some((h, i) => {
        const d = i * rayStep;
        if (!i || d > horizontal || (d <= 3 && levels[i] !== null && h! < levels[i]!)) return false;
        return h! >= target[1] + (y - target[1]) * d / horizontal;
      });
      const camera: Pose = { id: kind, position: [x, y, z], target };
      return { distance, horizontal, eyeDistance: Math.hypot(horizontal, y - target[1]), blocked, camera };
    });
    const firstBlock = shots.findIndex(s => s.blocked);
    return { angle, clearSteps: firstBlock < 0 ? shots.length : firstBlock, shots };
  });
  const best = candidates.sort((a, b) => b.clearSteps - a.clearSteps ||
    Math.cos(b.angle - preferred) - Math.cos(a.angle - preferred))[0];
  if (!best) throw new Error(p.id + ": no complete terrain ray");
  return { ...best, bearingsMeasured: candidates.length };
}

// Runs on the decoded, equally cropped RGBA images in the page.
export function difference(on: Uint8ClampedArray, off: Uint8ClampedArray, repeat: Uint8ClampedArray, t: typeof thresholds.visibility) {
  if (!on.length || on.length !== off.length || on.length !== repeat.length) throw new Error("Invalid visibility images");
  const rgb = (a: Uint8ClampedArray, b: Uint8ClampedArray, i: number) =>
    Math.hypot(a[i]! - b[i]!, a[i + 1]! - b[i + 1]!, a[i + 2]! - b[i + 2]!);
  const control = new Float64Array(on.length / 4);
  for (let i = 0; i < on.length; i += 4) control[i / 4] = rgb(off, repeat, i);
  control.sort();
  const p999 = control[Math.ceil(control.length * t.controlQuantile) - 1]!;
  const threshold = Math.max(t.rgbFloor, p999 + t.margin);
  let count = 0, peak = 0;
  for (let i = 0; i < on.length; i += 4) {
    const delta = rgb(on, off, i);
    if (delta > threshold) count++;
    peak = Math.max(peak, delta);
  }
  return { count, peak, controlP999: p999, threshold, seen: count >= t.pixels };
}

export function visibility(samples: { distance: number; seen: boolean }[]) {
  let last = -1;
  samples.forEach((s, i) => { if (s.seen) last = i; });
  return { farthestSeen: samples[last]?.distance ?? null, neverSeenFrom: samples[last + 1]?.distance ?? null };
}

type VisibilitySample = { distance: number; count: number; blocked: boolean };

export function visibilityRun(samples: VisibilitySample[], cullEnd: number, cullScale: number,
  pose: { cullEnd: number; distances: { samples: VisibilitySample[] }[] }[]) {
  const culled = (list: VisibilitySample[], end: number) => list.filter(s => s.distance > end * cullScale).map(s => s.count);
  const own = culled(samples, cullEnd);
  const noisePixels = Math.max(...(own.length ? own : pose.flatMap(p => p.distances.flatMap(v => culled(v.samples, p.cullEnd)))));
  if (!Number.isFinite(noisePixels)) throw new Error("No culled samples for visibility noise");
  let seenTo: number | null = null;
  for (const s of samples) {
    if (s.blocked || s.count <= noisePixels || s.count < thresholds.visibility.pixels) break;
    seenTo = s.distance;
  }
  return { noisePixels, seenTo };
}
