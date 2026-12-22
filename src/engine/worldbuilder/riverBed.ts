/** Cross-sections in downstream order. The fitted course and water level stay fixed. */
import { BRIDGE_BANK_REACH } from "./bridges.ts";
import { geologyHash, gradientNoise } from "./noise.ts";
import type { WorldPoint } from "./normalize.ts";
import type { RiverFall } from "./riverCourse.ts";

export const WATER_BED_MARGIN = 1;
export const WATER_BANK = 7;

export interface RiverBedSections {
  /** Arc metres, from zero to the course length at uniform spacing. */
  distance: number[];
  /** Half beds and the slopes beyond them, metres. */
  left: number[];
  right: number[];
  leftBank: number[];
  rightBank: number[];
  /** Deepest line, metres towards downstream right (-tz, tx). */
  axis: number[];
  /** Depths as shares of the fitted surface minus the plain bed. */
  deep: number[];
  leftEdge: number[];
  rightEdge: number[];
  /** One keeps the plain channel. */
  hold: number[];
}

type Section = { [K in keyof RiverBedSections]: number };

export interface BedInput {
  points: readonly WorldPoint[];
  arc: readonly number[];
  surface: readonly number[];
  bed: readonly number[];
  level: readonly number[];
  falls: readonly RiverFall[];
  width: number;
  seed: number;
  ground(x: number, z: number): number;
  /** Arc distances of tributaries and start of the protected mouth or ocean leg. */
  joints: readonly number[];
  mouth: number;
}

export const mix = (a: number, b: number, t: number): number => a + (b - a) * t;
const clamp = (v: number): number => Math.max(0, Math.min(1, v));
export function ease(value: number): number {
  const t = clamp(value);
  return t * t * (3 - 2 * t);
}

export function riverDistances(points: readonly WorldPoint[]): number[] {
  let length = 0;
  return points.map(([x, z], i) => {
    const prev = points[i - 1];
    if (prev) length += Math.hypot(x - prev[0], z - prev[1]);
    return length;
  });
}

export function riverBedAt(s: RiverBedSections, distance: number): Section {
  const last = s.distance.length - 1;
  const station = clamp(distance / (s.distance[last] || 1)) * last;
  const nearest = Math.round(station);
  const at = s.distance[nearest] === distance ? nearest : station;
  const i = Math.floor(at);
  const read = (a: number[]) => mix(a[i]!, a[i + 1] ?? a[i]!, at - i);
  return {
    distance, left: read(s.left), right: read(s.right), leftBank: read(s.leftBank), rightBank: read(s.rightBank),
    axis: read(s.axis), deep: read(s.deep), leftEdge: read(s.leftEdge), rightEdge: read(s.rightEdge), hold: read(s.hold),
  };
}

export function riverDepthShare(s: Section, offset: number): number {
  const right = offset >= s.axis;
  const edge = right ? s.right : -s.left;
  const share = right ? s.rightEdge : s.leftEdge;
  const t = (offset - s.axis) / (edge - s.axis);
  return t >= 1 ? share : mix(s.deep, share, ease((t - .23) / .77));
}

export interface Station {
  x: number;
  z: number;
  nx: number;
  nz: number;
  surface: number;
  freeboard: number;
  depth: number;
}

/** Signed turn between two chords. Positive bends have the shelf on the right. */
function turn(rows: Station[], i: number, span: number): number {
  const a = rows[Math.max(0, i - span)]!, b = rows[i]!, c = rows[Math.min(rows.length - 1, i + span)]!;
  const dx = b.x - a.x, dz = b.z - a.z, ex = c.x - b.x, ez = c.z - b.z;
  return Math.atan2(dx * ez - dz * ex, dx * ex + dz * ez);
}

/** Distance transform: ease back from each constraint over the given reach. */
export function spread(values: number[], step: number, reach: number): void {
  const change = step / reach;
  for (let i = 1; i < values.length; i++) values[i] = Math.min(values[i]!, values[i - 1]! + change);
  for (let i = values.length - 2; i >= 0; i--) values[i] = Math.min(values[i]!, values[i + 1]! + change);
}

function freedom(input: BedInput, rows: Station[], distance: number[], step: number) {
  const { arc, width, mouth } = input;
  const last = rows.length - 1;
  const free = distance.map<number>(() => 1);
  const falls = free.slice();
  function protect(start: number, end: number, values = free): void {
    values.fill(0, Math.max(0, Math.floor(start / step)), Math.ceil(end / step) + 1);
  }
  protect(0, 16);
  protect(Math.min(mouth, distance[last]! - 24), distance[last]!);
  for (const fall of input.falls) protect(arc[fall.top]! - 12, arc[fall.bottom]! + 16, falls);
  for (const at of input.joints) protect(at - 24, at + 24);
  const reach = width / 2 + BRIDGE_BANK_REACH;
  const grade = rows.map((_, i) => {
    // Inside a sharp corner the closest segment can switch across the bed.
    const curvature = Math.abs(turn(rows, i, 2)) / (2 * step);
    if (curvature * reach >= 0.75) protect(distance[i]! - reach, distance[i]! + reach);
    const a = Math.max(0, i - 3), b = Math.min(last, i + 3);
    const slope = (rows[a]!.surface - rows[b]!.surface) / ((b - a) * step);
    return clamp((0.10 - slope) / 0.06);
  });
  spread(free, step, 28);
  spread(falls, step, 20);
  spread(grade, step, 16);
  return { free: free.map((v, i) => ease(Math.min(v, falls[i]!))), variation: grade.map(v => .45 + .55 * ease(v)) };
}

export interface Form { at: number; depth: number; width: number; riffle?: boolean }

/** Pick a crossing or a bend near a seeded target. */
function bedforms(bends: number[], step: number, wet: number, seed: number): Form[] {
  const forms: Form[] = [];
  let unit = 0;
  const random = (channel: number) => geologyHash(seed, unit, 0, channel) / 2 ** 32;
  const bend = (at: number) => Math.abs(bends[Math.round(at / step)] ?? 0);
  const choose = (lo: number, hi: number, weight: number, channel: number) => {
    const target = mix(lo, hi, random(channel));
    let best = target, cost = Infinity;
    for (let i = Math.ceil(lo / step); i * step <= hi && i < bends.length; i++) {
      const score = weight * Math.abs(bends[i]!) + Math.abs(target - i * step) / (hi - lo);
      if (score < cost) { best = i * step; cost = score; }
    }
    return best;
  };
  const run = (at: number, channel: number) => ({
    at, depth: .85 + .3 * random(channel), width: .8 + .25 * ease((random(channel + 1) - .32) / .32),
  });
  const riffle = (at: number) => {
    const turn = bend(at);
    if (random(1) < .12 + .5 * turn) return { at, riffle: true, depth: .85 + .1 * random(2), width: 1.27 + .14 * random(3) };
    return { at, riffle: true, depth: .4 + .2 * (.65 * turn + .35 * random(2)), width: 1.45 - .2 * (.65 * turn + .35 * random(3)) };
  };
  let start = choose(0, Math.min(3 * wet, (bends.length - 1) * step), 1, 0);
  forms.push(riffle(start));
  while (start < bends.length * step) {
    unit++;
    // A skipped unit leaves a long run on one side of the pool.
    const gap = random(4) < .2 ? 4 * wet : 0;
    const end = choose(start + Math.max(53, 5 * wet) + gap, start + 8 * wet + gap, .9, 0);
    const early = random(5) < .5;
    const pool = choose(start + 26 + (early ? 0 : gap), end - 26 - (early ? gap : 0), -1.6, 6);
    const turn = bend(pool);
    const weak = random(7) < .5 * (1 - turn);
    const depth = weak ? 1.03 + .12 * random(8) : 1.35 + .25 * (.7 * turn + .3 * random(8));
    const width = weak ? .92 + .13 * random(9) : 1.2 - .3 * random(9) ** 2;
    const floor = Math.min(pool - start - 24, end - pool - 24, 18 * random(10) ** 2);
    const enter = start + Math.min(pool - floor - start - 12, 16 + random(11) * 18);
    const leave = end - Math.min(end - pool - floor - 12, 16 + random(12) * 18);
    forms.push(run(enter, 13));
    if (pool - floor - enter > 40) forms.push(run(pool - floor - 18, 17));
    forms.push({ at: pool - floor, depth, width }, { at: pool + floor, depth, width });
    if (leave - pool - floor > 40) forms.push(run(pool + floor + 18, 19));
    forms.push(run(leave, 15), riffle(end));
    start = end;
  }
  return forms;
}

/** Fraction of the bank below water, the inverse of the smoothstep used for carving. */
function submerged(depth: number, freeboard: number): number {
  return .5 - Math.sin(Math.asin(1 - 2 * depth / (depth + freeboard)) / 3);
}

/** Uphill banks pinch the bed. Read the slope every fourth station. */
function bankRoom(input: BedInput, rows: Station[], sign: number, nominal: number): number[] {
  const room: number[] = [];
  let previous = 0;
  for (let i = 0; ; i = Math.min(rows.length - 1, i + 4)) {
    const { x, z, nx, nz } = rows[i]!;
    const at = (out: number) => input.ground(x + nx * sign * out, z + nz * sign * out);
    const slope = (at(nominal + WATER_BANK) - at(nominal)) / WATER_BANK;
    room[i] = ease((slope - .16) / .34);
    for (let j = previous + 1; j < i; j++) room[j] = mix(room[previous]!, room[i]!, (j - previous) / (i - previous));
    if (i === rows.length - 1) return room;
    previous = i;
  }
}

/** Reject expansion on a low bank and taper neighbouring sections towards it. */
function fitBank(input: BedInput, rows: Station[], sign: number, half: number[], bank: number[], step: number): void {
  const nominal = input.width / 2 + WATER_BED_MARGIN;
  const safe = (i: number, bed: number, slope: number) => {
    if (bed <= nominal && slope <= WATER_BANK) return true;
    const { x, z, nx, nz, surface } = rows[i]!;
    const out = sign * (bed + slope);
    return input.ground(x + nx * out, z + nz * out) >= surface + .1;
  };
  // Bound the change per metre before checking the final bank position.
  spread(bank, step, 3);
  spread(half, step, 2.8);
  const room = half.map<number>((bed, i) => safe(i, bed, bank[i]!) ? 1 : 0);
  if (!room.includes(0)) return;
  spread(room, step, 22);
  room.forEach((value, i) => {
    if (value === 1) return;
    const t = ease(value);
    const bed = mix(nominal, half[i]!, t), slope = mix(WATER_BANK, bank[i]!, t);
    const fits = safe(i, bed, slope);
    half[i] = fits ? bed : nominal;
    bank[i] = fits ? slope : WATER_BANK;
  });
}

/** The sections with what they were drawn from; riverShape.ts goes on from here. */
export interface BedPlan {
  sections: RiverBedSections;
  /** Per station, `step` metres apart. */
  rows: Station[];
  /** Turn of the course, -1..1: positive keeps the shelf on the right. */
  bends: number[];
  step: number;
  /** Riffles, runs and pools downstream. */
  forms: Form[];
}

export function riverBedSections(input: BedInput): RiverBedSections {
  return riverBedPlan(input).sections;
}

export function riverBedPlan(input: BedInput): BedPlan {
  const { points, arc, width, seed } = input;
  const length = arc.at(-1)!;
  const count = Math.max(1, Math.ceil(length / 2)), step = length / count || 2;
  const distance = Array.from({ length: count + 1 }, (_, i) => i === count ? length : i * step);
  let segment = 0;
  const rows = distance.map(d => {
    while (segment + 2 < arc.length && arc[segment + 1]! < d) segment++;
    const t = (d - arc[segment]!) / (arc[segment + 1]! - arc[segment]! || 1);
    const a = points[segment]!, b = points[segment + 1]!;
    const dx = b[0] - a[0], dz = b[1] - a[1], span = Math.hypot(dx, dz) || 1;
    const surface = mix(input.surface[segment]!, input.surface[segment + 1]!, t);
    return { x: a[0] + t * dx, z: a[1] + t * dz, nx: -dz / span, nz: dx / span, surface,
      freeboard: Math.max(0, mix(input.level[segment]!, input.level[segment + 1]!, t) - surface),
      depth: surface - mix(input.bed[segment]!, input.bed[segment + 1]!, t) };
  });
  const nominal = width / 2 + WATER_BED_MARGIN, wet = width + 8;
  const limit = width / 2 + BRIDGE_BANK_REACH;
  const span = Math.round(1.25 * wet / step);
  const turns = rows.map((_, i) => {
    const curvature = turn(rows, i, span) / (span * step);
    return Math.tanh(5 * wet * curvature);
  });
  const bends = turns.map((v, i) => (2 * v + (turns[i - 2] ?? v) + (turns[i + 2] ?? v)) / 4);
  const { free, variation } = freedom(input, rows, distance, step);
  const forms = bedforms(bends, step, wet, seed);
  const result: RiverBedSections = {
    distance, hold: free.map(v => 1 - v), left: [], right: [], leftBank: [], rightBank: [],
    deep: [], leftEdge: [], rightEdge: [], axis: [],
  };
  const leftSlope = bankRoom(input, rows, -1, nominal), rightSlope = bankRoom(input, rows, 1, nominal);
  let form = 0;
  distance.forEach((d, i) => {
    while (forms[form + 1]!.at < d) form++;
    const a = forms[form]!, b = forms[form + 1]!;
    const t = ease((d - a.at) / (b.at - a.at));
    const bend = bends[i]!, scale = free[i]!, { depth, freeboard } = rows[i]!;
    const strength = scale * variation[i]!;
    const plainWet = nominal + WATER_BANK * submerged(depth, freeboard);
    const skew = .14 * bend + .16 * (1 - Math.abs(bend)) * gradientNoise(d / (2 * wet), .5, seed);
    // The bed opens before a riffle and stays broad beyond the shallowest point.
    const ramp = Math.max(12, (b.at - a.at) * .75);
    const widthT = b.riffle ? ease((d - a.at) / ramp) : a.riffle ? 1 - ease((b.at - d) / ramp) : t;
    const widthShare = mix(a.width, b.width, widthT);
    const asymmetry = Math.sign(skew) * Math.min(Math.abs(skew), widthShare - .8, 1.45 - widthShare);
    const deep = mix(1, mix(a.depth, b.depth, t), strength);
    result.deep.push(scale === 0 ? 1 : Math.max(deep, .35 / depth));
    function side(sign: number, slope: number, half: number[], bank: number[], edge: number[]): void {
      const inner = sign * bend;
      const share = widthShare + sign * asymmetry;
      if (!scale) {
        half.push(nominal);
        bank.push(WATER_BANK);
        edge.push(1);
        return;
      }
      const shelf = (.16 + .04 * gradientNoise(d / wet, .5, seed + 2)) / depth;
      const edgeDepth = inner > 0 ? mix(.32, shelf, ease(inner * 1.6)) : .32 - .42 * inner;
      const edgeShare = mix(1, Math.min(edgeDepth, deep * .9), scale);
      edge.push(edgeShare);

      // Fit the dry part of the slope inside the bridge corridor.
      const wanted = plainWet * mix(1, mix(share, .8, slope), strength);
      const fraction = submerged(depth * edgeShare, freeboard);
      const minimum = 4.5 + 2.5 * ease(inner / .4);
      const preferred = WATER_BANK + 2.4 * inner * scale;
      const slopeWidth = Math.max(minimum, Math.min(preferred, (limit - wanted) / Math.max(.001, 1 - fraction)));
      bank.push(slopeWidth);
      half.push(Math.max(nominal * .5, Math.min(limit - slopeWidth, wanted - fraction * slopeWidth)));
    }
    side(-1, leftSlope[i]!, result.left, result.leftBank, result.leftEdge);
    side(1, rightSlope[i]!, result.right, result.rightBank, result.rightEdge);
  });
  fitBank(input, rows, -1, result.left, result.leftBank, step);
  fitBank(input, rows, 1, result.right, result.rightBank, step);
  result.axis = distance.map((d, i) => {
    if (!free[i]) return 0;
    const bend = bends[i]!;
    const drift = Math.max(-.25, Math.min(.25, .4 * gradientNoise(d / (2.5 * wet), .5, seed + 1)));
    const offset = free[i]! * variation[i]! * (-.55 * bend + drift * (1 - ease(Math.abs(bend) * 3)));
    return offset * (offset < 0 ? result.left[i]! : result.right[i]!);
  });
  // Ease the axis through crossings, keeping its sign and outer-bank limit.
  const travel = result.axis.map(Math.abs);
  for (let i = 1; i < travel.length; i++) {
    if (result.axis[i - 1]! * result.axis[i]! < 0) {
      travel[i - 1] = Math.min(travel[i - 1]!, step / 6);
      travel[i] = Math.min(travel[i]!, step / 6);
    }
  }
  spread(travel, step, 3);
  result.axis = travel.map((v, i) => Math.sign(result.axis[i]!) * v);
  return { sections: result, rows, bends, step, forms };
}
