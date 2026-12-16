/**
 * River levels and valleys taken from the finished macro ground (`briefTerrain.ts`).
 *
 * The level follows the ground under the line and its banks and never rises
 * downstream. Ground steeper than `RIVER_GRADE` is taken in steps: the river
 * cuts in on its own grade until it lies a fall's height below the ground, then
 * stands on the ground again above that fall. The falls are listed
 * (`RiverFall`), so a waterfall can be built on them. A tributary comes down to
 * the river it joins. The level runs between the line's points exactly as the
 * saved water spline does, so the water lies in the bed carved for it; a fall
 * gets points of its own.
 *
 * The valley opens from the river's own level: a narrow flat along the water,
 * then sides whose width grows with the cut. Carving only lowers the ground.
 *
 * Pure and deterministic; dependency-free.
 */
import { geologyHash } from "./noise.ts";
import type { WorldPoint } from "./normalize.ts";

type Height = (x: number, z: number) => number;

/** Steepest grade of the water between two falls. */
export const RIVER_GRADE = 0.15;
/** A fall is at least this high, up to twice as much by place; a cliff makes a higher one. Metres. */
export const RIVER_FALL_HEIGHT = 5;
/** Horizontal run of a fall, metres: two terrain quads of a generated world. */
const FALL_RUN = 4;
/** Ground steeper than this is a cliff: the fall stands at its head, unless it is already this high. */
const CLIFF_GRADE = 0.7;
const CLIFF_FALL = 20;
/** Least distance from a fall to the next one and to either end of the river, metres. */
const FALL_GAP = 44;
/** On steep ground falls this high follow each other closer, as a cascade. */
const CASCADE_FALL = 10;
const CASCADE_GAP = 16;
/** The spline's own points before and after a fall, metres from it. */
const FALL_POINTS = [8, 28] as const;
/** Points of the line this close to a fall's are left out, metres. */
const POINT_GAP = 8;
/** The bank is read this far outside the bed on both sides, metres. */
const BANK_SAMPLE = 4;
/** Steps in the ground are averaged over this far each way along the course, metres. */
const LEVEL_SMOOTH = 12;
/** The cut that sets the valley's width is averaged over this far each way, metres. */
const CUT_SMOOTH = 30;
/** Spacing of the ground samples along a course, metres. */
const SAMPLE = 2;
/** Length of the shallow approach to a set mouth, metres. */
export const RIFFLE = 40;
/** Passes that lower the line's points until the water between them stays under the bank. */
const FIT_PASSES = 24;
/** Narrowest valley side, and its width for each metre of cut. */
const VALLEY_SIDE_MIN = 20;
const VALLEY_SIDE_PER_CUT = 3;
/** A river's valley reaches at most this far from its centreline, metres. */
export const RIVER_REACH = 64;
/** Neighbouring falls differ at most this many times, so the curve between the points never rises. */
const FALL_RATIO = 5;

export interface RiverLine {
  /** The line's points in flow order. */
  line: readonly WorldPoint[];
  /** Catmull-Rom through the points; otherwise straight. */
  smooth: boolean;
  /** Half the bed's width, metres. */
  halfBed: number;
  /** Half the water's width, metres. */
  halfWidth: number;
  /** Flat ground between the bed and the valley side, metres. */
  flat: number;
  /** Wanted water height at the end, if the banks allow it. */
  mouth?: number;
  /** Normal distance from bank to water, metres. */
  surfaceDepth?: number;
}

/** A step in a river's level, to carry a waterfall. */
export interface RiverFall {
  /** Index in the course's `points` of its lip and of its foot. */
  top: number;
  bottom: number;
  /** Drop of the water between them, metres. */
  height: number;
}

export interface RiverProfile {
  /** Centreline in flow order. */
  points: WorldPoint[];
  /** Index in `points` of each point the saved spline passes through. */
  anchors: number[];
  falls: RiverFall[];
  /** Bank height along `points`; the water lies below it. */
  level: number[];
  /** Water height along `points`. */
  surface: number[];
  /** Width of the valley sides along `points`, metres. */
  side: number[];
}

/** Samples along a line: a position, and where it lies between two anchors. */
interface Track {
  points: WorldPoint[];
  anchors: number[];
  at: WorldPoint[];
  segment: number[];
  t: number[];
  /** Distance along the course. */
  distance: number[];
  /** Highest level allowed here. */
  level: number[];
  /** Highest ground across the bed and its banks. */
  ground: number[];
}

const smoothstep = (value: number): number => {
  const t = Math.min(1, Math.max(0, value));
  return t * t * (3 - 2 * t);
};

function catmullRom(a: number, b: number, c: number, d: number, t: number): number {
  return 0.5 * (2 * b + (c - a) * t + (2 * a - 5 * b + 4 * c - d) * t * t + (3 * b - a - 3 * c + d) * t * t * t);
}

/** Centreline through the line's points, sampled every `SAMPLE` metres: the curve its saved spline draws, ends included. */
export function centreline(line: readonly WorldPoint[]): { points: WorldPoint[]; anchors: number[] } {
  const points: WorldPoint[] = [];
  const anchors: number[] = [];
  const last = line.length - 1;
  const reflected = (end: WorldPoint, inner: WorldPoint): WorldPoint => [2 * end[0] - inner[0], 2 * end[1] - inner[1]];
  const at = (index: number): WorldPoint => index < 0 ? reflected(line[0]!, line[1]!)
    : index > last ? reflected(line[last]!, line[last - 1]!) : line[index]!;
  for (let segment = 0; segment < last; segment += 1) {
    anchors.push(points.length);
    const [a, b, c, d] = [at(segment - 1), at(segment), at(segment + 1), at(segment + 2)];
    const steps = Math.max(1, Math.ceil(Math.hypot(c[0] - b[0], c[1] - b[1]) / SAMPLE));
    for (let step = 0; step < steps; step += 1) {
      const t = step / steps;
      points.push([catmullRom(a[0], b[0], c[0], d[0], t), catmullRom(a[1], b[1], c[1], d[1], t)]);
    }
  }
  anchors.push(points.length);
  points.push(line[last]!);
  return { points, anchors };
}

/** Ground along the centreline and both banks. */
function readGround(samples: Track, reach: number, ground: Height): void {
  samples.level = [];
  samples.ground = [];
  samples.at.forEach(([x, z], index) => {
    const [a, b] = [samples.at[Math.max(0, index - 1)]!, samples.at[Math.min(samples.at.length - 1, index + 1)]!];
    const length = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
    const [sx, sz] = [-(b[1] - a[1]) / length * reach, (b[0] - a[0]) / length * reach];
    const across = [ground(x, z), ground(x + sx, z + sz), ground(x - sx, z - sz)];
    samples.ground.push(Math.max(...across));
    samples.level.push(Math.min(...across));
  });
}

function track(line: RiverLine, through: readonly WorldPoint[], ground: Height): Track {
  const { points, anchors } = line.smooth ? centreline(through) : { points: [...through], anchors: through.map((_, index) => index) };
  const result: Track = { points, anchors, at: [], segment: [], t: [], distance: [], level: [], ground: [] };
  const add = (at: WorldPoint, segment: number, t: number): void => {
    const previous = result.at.at(-1);
    result.distance.push(previous ? result.distance.at(-1)! + Math.hypot(at[0] - previous[0], at[1] - previous[1]) : 0);
    result.at.push(at);
    result.segment.push(segment);
    result.t.push(t);
  };
  for (let segment = 0; segment < anchors.length - 1; segment += 1) {
    const [from, to] = [anchors[segment]!, anchors[segment + 1]!];
    for (let index = from; index < to; index += 1) {
      const [a, b] = [points[index]!, points[index + 1]!];
      const steps = Math.max(1, Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1]) / SAMPLE));
      for (let step = 0; step < steps; step += 1) {
        const t = step / steps;
        add([a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t], segment, (index - from + t) / (to - from));
      }
    }
  }
  add(points.at(-1)!, Math.max(0, anchors.length - 2), 1);
  readGround(result, line.halfBed + BANK_SAMPLE, ground);
  return result;
}

/** Mean within `reach` metres each way; the window narrows evenly towards the ends. */
function smoothed(values: readonly number[], distance: readonly number[], reach: number): number[] {
  const spacing = (distance.at(-1)! - distance[0]!) / Math.max(1, values.length - 1);
  const half = spacing > 0 ? Math.round(reach / spacing) : 0;
  const sums = [0];
  for (const value of values) sums.push(sums.at(-1)! + value);
  return values.map((_, index) => {
    const window = Math.min(half, index, values.length - 1 - index);
    return (sums[index + window + 1]! - sums[index - window]!) / (2 * window + 1);
  });
}

function neverRise(level: number[]): void {
  for (let index = 1; index < level.length; index += 1) level[index] = Math.min(level[index]!, level[index - 1]!);
}

/** Keep each fall within `FALL_RATIO` of the one before and after it, lowering only. */
function evenFalls(levels: number[], last: number): void {
  for (let index = 1; index < last; index += 1) {
    levels[index + 1] = Math.min(levels[index + 1]!, levels[index]! - (levels[index - 1]! - levels[index]!) / FALL_RATIO);
  }
  for (let index = levels.length - 2; index > 0; index -= 1) {
    levels[index] = Math.min(levels[index]!, (FALL_RATIO * levels[index - 1]! + levels[index + 1]!) / (FALL_RATIO + 1));
  }
}

/** Leave room for the curve to flatten out before a fixed end. */
function easeToMouth(levels: number[], mouth: number): void {
  for (let i = 1; i < levels.length - 1; i++) {
    levels[i] = Math.max(levels[i]!, mouth + (levels[i - 1]! - mouth) / FALL_RATIO);
  }
}

/** The saved spline rounds to millimetres. A rounded flat step beside a drop would turn uphill. */
function roundDrops(levels: number[]): void {
  if (levels[0] === levels.at(-1)) return;
  const drops = levels.slice(1).map((y, i) => Math.max(1, Math.round((levels[i]! - y) * 1000)));
  for (let i = 1; i < drops.length; i++) drops[i] = Math.max(drops[i]!, Math.ceil(drops[i - 1]! / FALL_RATIO));
  for (let i = drops.length - 1; i >= 0; i--) {
    if (i + 1 < drops.length) drops[i] = Math.max(drops[i]!, Math.ceil(drops[i + 1]! / FALL_RATIO));
    levels[i] = levels[i + 1]! + drops[i]! / 1000;
  }
}

interface Step { top: number; bottom: number }

/** Takes ground steeper than the river in steps, from the mouth up; changes `level` and returns the falls' distances along the course. */
function stepUp(samples: Track, level: number[], lastFall: number): Step[] {
  const { distance, at } = samples;
  const limit = [...level];
  const falls: Step[] = [];
  const mouth = Math.min(distance.at(-1)! - FALL_GAP, lastFall);
  let foot = Infinity;
  for (let sample = level.length - 2; sample >= 0; sample -= 1) {
    const here = distance[sample]!;
    level[sample] = Math.min(limit[sample]!, level[sample + 1]! + RIVER_GRADE * (distance[sample + 1]! - here));
    const drop = limit[sample]! - level[sample]!;
    if (here > mouth || here < FALL_GAP + FALL_RUN || drop < RIVER_FALL_HEIGHT) continue;
    if (foot - here < (drop >= CASCADE_FALL ? CASCADE_GAP : FALL_GAP)) continue;
    const spread = geologyHash(0x66616c6c, Math.round(at[sample]![0]), Math.round(at[sample]![1]), 0) / 2 ** 32;
    if (drop < RIVER_FALL_HEIGHT * (1 + spread)) continue;
    // On a cliff the foot cuts in to its head, so it makes one high fall.
    let above = sample;
    while (above > 0 && here - distance[above]! < FALL_RUN) above -= 1;
    if (drop < CLIFF_FALL && limit[above]! - limit[sample]! > CLIFF_GRADE * (here - distance[above]!)) continue;
    const top = here - FALL_RUN;
    falls.push({ top, bottom: here });
    foot = top;
    const lip = limit[sample]!;
    while (sample > 0 && distance[sample - 1]! > top - 1e-6) {
      sample -= 1;
      level[sample] = lip;
    }
  }
  return falls.reverse();
}

/** The distances along the course its spline passes through: the line's own points, with those round a fall replaced by the fall's. */
function splinePoints(samples: Track, falls: readonly Step[]): number[] {
  const own = samples.distance.filter((_, index) => samples.t[index] === 0 || samples.t[index] === 1);
  if (!falls.length) return own;
  const end = samples.distance.at(-1)!;
  const placed = falls.flatMap(({ top, bottom }) => [top, bottom]);
  const clear = (at: number): boolean => at >= POINT_GAP && end - at >= POINT_GAP && placed.every((other) => Math.abs(other - at) >= POINT_GAP - 1e-6);
  for (const [near, far] of [FALL_POINTS]) for (const { top, bottom } of falls) {
    for (const at of [top - near, bottom + near, top - far, bottom + far]) if (clear(at)) placed.push(at);
  }
  const inFall = (at: number): boolean => falls.some(({ top, bottom }) => at > top - FALL_POINTS[1] && at < bottom + FALL_POINTS[1]);
  for (const at of own.slice(1, -1)) if (!inFall(at) && clear(at)) placed.push(at);
  return [0, ...placed.sort((a, b) => a - b), end];
}

/** Value along the course at `distance`, between the samples. */
function along(samples: Track, distance: number, values: readonly number[]): number {
  let index = samples.distance.findIndex((value) => value >= distance - 1e-9);
  if (index <= 0) index = index < 0 ? values.length - 1 : 0;
  if (index === 0) return values[0]!;
  const [from, to] = [samples.distance[index - 1]!, samples.distance[index]!];
  const t = to > from ? Math.min(1, (distance - from) / (to - from)) : 1;
  return values[index - 1]! + (values[index]! - values[index - 1]!) * t;
}

/**
 * Levels at the spline's points, from `levels`, whose curve stays on or below `limit`, read back at each sample;
 * a confluence keeps its level.
 */
function throughAnchors(line: RiverLine, samples: Track, levels: number[], limit: readonly number[], confluence: boolean): number[] {
  const count = samples.anchors.length;
  if (count === 2 && levels[0] === levels[1]) return limit.map(() => levels[0]!);
  const at = (index: number): number => index < 0 ? 2 * levels[0]! - levels[1]!
    : index >= count ? 2 * levels[count - 1]! - levels[count - 2]! : levels[index]!;
  const read = (index: number): number => {
    const segment = samples.segment[index]!, t = samples.t[index]!;
    const [b, c] = [at(segment), at(segment + 1)];
    if (!line.smooth) return b + (c - b) * t;
    const [a, d] = [at(segment - 1), at(segment + 2)];
    return catmullRom(a, b, c, d, t);
  };
  const mouth = confluence ? levels[count - 1]! : -Infinity;
  const hold = (): void => levels.forEach((value, index) => { levels[index] = Math.max(value, mouth); });
  for (let pass = 0; pass < FIT_PASSES; pass += 1) {
    let worst = 0;
    for (let index = 0; index < limit.length; index += 1) {
      const over = read(index) - limit[index]!;
      if (over <= 0.01) continue;
      worst = Math.max(worst, over);
      const segment = samples.segment[index]!, t = samples.t[index]!;
      if (confluence && segment === count - 2) {
        levels[segment] = Math.max(levels[count - 1]!, levels[segment]! - over);
        continue;
      }
      const share = over / ((1 - t) ** 2 + t ** 2);
      levels[segment] = levels[segment]! - share * (1 - t);
      levels[segment + 1] = levels[segment + 1]! - share * t;
    }
    hold();
    neverRise(levels);
    if (line.smooth) {
      if (line.mouth !== undefined) easeToMouth(levels, mouth);
      evenFalls(levels, count - (confluence ? 2 : 1));
    }
    hold();
    if (worst === 0) break;
  }
  if (line.mouth !== undefined) {
    if (line.smooth) roundDrops(levels);
    const surface = limit.map((_, i) => read(i));
    // A bend moved by a fall or the last few millimetres of fit can find a lower bank.
    const over = surface.reduce((drop, y, i) => Math.max(drop, y - limit[i]!), 0);
    return surface.map(y => y - over);
  }
  // Below a fall close to the mouth the curve sags a little; the river does not lie lower than its mouth.
  return limit.map((_, index) => Math.max(read(index), mouth));
}

/** The river each one ends in: its last point lies in the other's water. Two rivers with one mouth name each other. */
function joins(lines: readonly RiverLine[], tracks: readonly Track[]): Array<{ river: number; point: WorldPoint } | null> {
  return lines.map((line, index) => {
    if (line.mouth !== undefined) return null;
    const end = line.line.at(-1)!;
    let best: { river: number; point: WorldPoint; distance: number } | null = null;
    lines.forEach((other, river) => {
      if (river === index) return;
      for (const point of tracks[river]!.at) {
        const distance = Math.hypot(point[0] - end[0], point[1] - end[1]);
        if (distance <= other.halfWidth && (!best || distance < best.distance)) best = { river, point, distance };
      }
    });
    return best;
  });
}

const nearest = (points: readonly WorldPoint[], [x, z]: WorldPoint): number => points.reduce((best, point, index) =>
  (Math.hypot(point[0] - x, point[1] - z) < Math.hypot(points[best]![0] - x, points[best]![1] - z) ? index : best), 0);

/** A river's level and valley side at the closest of its samples, for the ground a later river reads. */
function valleyGround(line: RiverLine, samples: Track, level: readonly number[], side: readonly number[], ground: Height): Height {
  const xs = samples.at.map(([x]) => x), zs = samples.at.map(([, z]) => z);
  const [left, right, top, bottom] = [Math.min(...xs), Math.max(...xs), Math.min(...zs), Math.max(...zs)];
  return (x, z) => {
    const height = ground(x, z);
    if (x < left - RIVER_REACH || x > right + RIVER_REACH || z < top - RIVER_REACH || z > bottom + RIVER_REACH) return height;
    const index = nearest(samples.at, [x, z]);
    const distance = Math.hypot(samples.at[index]![0] - x, samples.at[index]![1] - z);
    return distance < RIVER_REACH ? riverValley(height, level[index]!, distance - line.halfBed, line.flat, side[index]!) : height;
  };
}

/** Every river's level and valley width, with the confluences agreed between them. */
export function riverProfiles(lines: readonly RiverLine[], ground: Height): RiverProfile[] {
  const tracks = lines.map((line) => track(line, line.line, ground));
  tracks.forEach(({ level }) => neverRise(level));
  const into = joins(lines, tracks);
  // Mouth before source: every river is settled after the one it runs into. A ring of rivers is left as drawn.
  const order: number[] = [];
  const state = new Uint8Array(lines.length);
  const visit = (index: number): void => {
    if (state[index]) return;
    state[index] = 1;
    const target = into[index];
    if (target && state[target.river] === 1) into[index] = null;
    else if (target) visit(target.river);
    state[index] = 2;
    order.push(index);
  };
  lines.forEach((_, index) => visit(index));
  // A river lies no higher at a confluence than the water that reaches it.
  for (const index of [...order].reverse()) {
    const target = into[index];
    if (!target) continue;
    const main = tracks[target.river]!;
    const joint = nearest(main.at, target.point);
    main.level[joint] = Math.min(main.level[joint]!, tracks[index]!.level.at(-1)!);
    neverRise(main.level);
  }
  const settled: number[][] = [], surfaces: number[][] = [], sides: number[][] = [], steps: Step[][] = [];
  let carved = ground;
  for (const index of order) {
    const line = lines[index]!, drawn = tracks[index]!;
    const target = into[index];
    // The main river already lies no higher than this one's own ground, so the mouth is the lowest point of the course.
    const depth = line.surfaceDepth ?? 0;
    const joint = target ? nearest(tracks[target.river]!.at, target.point) : 0;
    const mouth = target && (lines[target.river]!.mouth === undefined
      ? settled[target.river]![joint]! : surfaces[target.river]![joint]! + depth);
    const bounded = (level: number[]): number[] => {
      neverRise(level);
      if (mouth === null || mouth === undefined) return level;
      const result = level.map((value) => Math.max(value, mouth));
      result[result.length - 1] = mouth;
      return result;
    };
    // The valleys already opened lower the ground this river crosses.
    const agreed = drawn.level;
    if (carved !== ground) readGround(drawn, line.halfBed + BANK_SAMPLE, carved);
    const banks = bounded(drawn.level.map((value, sample) => Math.min(value, agreed[sample]!)));
    // Fit the water itself at a set mouth. A low bank can leave less than the usual freeboard.
    const end = drawn.distance.at(-1)!;
    const freeboard = Math.min(depth, 0.05);
    if (line.mouth !== undefined) {
      const goal = Math.min(line.mouth, banks.at(-1)! - freeboard);
      banks.forEach((bank, i) => {
        const t = end > 0 ? smoothstep((end - drawn.distance[i]!) / Math.min(end, RIFFLE)) : 0;
        banks[i] = goal + Math.max(0, bank - depth - goal) * t;
      });
    }
    const level = smoothed(banks, drawn.distance, LEVEL_SMOOTH).map((value, sample) => Math.min(value, banks[sample]!));
    neverRise(level);
    // A straight last leg is a channel to the sea: no fall on it.
    const lastLeg = line.smooth ? Infinity : drawn.distance[drawn.segment.indexOf(drawn.anchors.length - 2)]! - FALL_GAP;
    const falls = stepUp(drawn, level, lastLeg);
    const through = splinePoints(drawn, falls);
    const xs = drawn.at.map(([x]) => x), zs = drawn.at.map(([, z]) => z);
    const samples = falls.length ? track(line, through.map((at): WorldPoint => [along(drawn, at, xs), along(drawn, at, zs)]), carved) : drawn;
    const { distance } = samples;
    const limit = line.mouth !== undefined ? samples.level.map(y => y - freeboard)
      : falls.length ? bounded(samples.level.map((value, sample) =>
      Math.min(value, along(drawn, distance[sample]! / distance.at(-1)! * drawn.distance.at(-1)!, banks) + 0.5))) : level;
    tracks[index] = samples;
    const fitted = throughAnchors(line, samples, through.map((at) => along(drawn, at, level)), limit, !!target || line.mouth !== undefined);
    neverRise(fitted);
    surfaces[index] = line.mouth === undefined ? fitted.map(y => y - depth) : fitted;
    settled[index] = line.mouth === undefined ? fitted : fitted.map((y, i) => Math.min(samples.level[i]!, y + depth));
    if (line.mouth !== undefined) neverRise(settled[index]!);
    steps[index] = falls.map(({ top, bottom }) => ({ top: through.indexOf(top), bottom: through.indexOf(bottom) }));
    sides[index] = smoothed(samples.ground.map((height, sample) => Math.max(0, height - settled[index]![sample]!)), distance, CUT_SMOOTH)
      .map((cut) => Math.min(RIVER_REACH - line.halfBed - line.flat, Math.max(VALLEY_SIDE_MIN, VALLEY_SIDE_PER_CUT * cut)));
    carved = valleyGround(line, samples, settled[index]!, sides[index]!, carved);
  }
  return lines.map((_, index) => {
    const samples = tracks[index]!, level = settled[index]!;
    const { points, anchors } = samples;
    const result: RiverProfile = { points, anchors, falls: [], level: [], surface: [], side: [] };
    // Samples include every centreline point, in order.
    let sample = 0;
    for (const point of points) {
      while (sample < samples.at.length - 1 && (samples.at[sample]![0] !== point[0] || samples.at[sample]![1] !== point[1])) sample += 1;
      result.level.push(level[sample]!);
      result.surface.push(surfaces[index]![sample]!);
      result.side.push(sides[index]![sample]!);
    }
    result.falls = steps[index]!.map(({ top, bottom }) => ({
      top: anchors[top]!, bottom: anchors[bottom]!, height: result.surface[anchors[top]!]! - result.surface[anchors[bottom]!]!,
    }));
    return result;
  });
}

/**
 * Ground at `distance` outside the bed of a river whose bank stands at `level`:
 * flat for `flat` metres, then rising to the uncut ground over `side`.
 */
export function riverValley(ground: number, level: number, distance: number, flat: number, side: number): number {
  return ground <= level ? ground : level + (ground - level) * smoothstep((distance - flat) / side);
}
