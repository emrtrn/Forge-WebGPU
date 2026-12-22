/**
 * Version 2 river beds: what version 1 leaves out because its bed is a flat floor between two slopes.
 * The top of each bank becomes a notched lip over a short steep scarp. Between the scarp's toe and the
 * water lies gravel: a point bar inside a bend, a narrow margin along a straight, nothing at the outer
 * bank, where the water stands against the scarp. Long dry lenses divide the stream where it runs wide.
 *
 * The course, the levels and the lengths of pools and riffles come from version 1. One function,
 * `riverRise`, gives the ground of a cross-section, for the 2 m carve and the saved 0.5 m detail alike.
 */
import { BRIDGE_BANK_REACH } from "./bridges.ts";
import { geologyHash, gradientNoise } from "./noise.ts";
import { ease, mix, riverBedAt, spread, WATER_BANK, WATER_BED_MARGIN, type BedInput, type BedPlan } from "./riverBed.ts";

/** Every column is metres; positions across are signed, towards downstream right (-tz, tx). */
export interface RiverShape {
  distance: number[];
  /** Top of each bank, and the foot of its scarp. */
  leftLip: number[];
  rightLip: number[];
  leftToe: number[];
  rightToe: number[];
  /** Water's edge in the open channel. Beyond the toe where the bank is cut: the water is still deep there. */
  leftShore: number[];
  rightShore: number[];
  /** Gravel over the water: its crest, and its height at the toe, below zero for a wet back channel. */
  leftCrest: number[];
  rightCrest: number[];
  leftBack: number[];
  rightBack: number[];
  /** Deepest line and its share of the fitted depth. */
  axis: number[];
  deep: number[];
  /** A dry lens inside the channel: centre, half width at the water and crest. The crest sinks below the bed at either end. */
  isle: number[];
  isleHalf: number[];
  isleTop: number[];
  /** One keeps the plain channel. */
  hold: number[];
}

export type RiverShapeRow = { [K in keyof RiverShape]: number };

const STEP = 1;
/** The 2 m terrain draws no bank shorter than this without a saw edge. */
export const COARSE_BANK = 3.4;
/** The detail runs on past the lip until the coarse triangles have met the ground again. */
export const RIVER_LIP_MARGIN = 2.5;
/** Least ground over the water that can stand as a scarp. */
const LIP_RISE = 0.45;
/** Fall of a lens from its crest to its half width, metres. */
const LENS_DROP = .3;
const clamp = (v: number, lo = 0, hi = 1): number => Math.max(lo, Math.min(hi, v));

export function riverShapeAt(s: RiverShape, distance: number): RiverShapeRow {
  const last = s.distance.length - 1;
  const at = clamp(distance / (s.distance[last] || 1)) * last;
  const i = Math.floor(at), t = at - i;
  const row = {} as RiverShapeRow;
  for (const key of Object.keys(s) as (keyof RiverShape)[]) {
    const values = s[key];
    row[key] = mix(values[i]!, values[i + 1] ?? values[i]!, t);
  }
  row.distance = distance;
  return row;
}

/** Ground over the water surface at an offset within the toes; `depth` is the fitted one. */
export function riverRise(s: RiverShapeRow, offset: number, depth: number): number {
  const right = offset >= s.axis;
  const shore = right ? s.rightShore : s.leftShore, toe = right ? s.rightToe : s.leftToe;
  const x = (offset - s.axis) / (shore - s.axis);
  let rise: number;
  if (x < 1) {
    // Full in the middle; the water's edge still meets the gravel at a slope.
    rise = -depth * s.deep * (1 - x ** 2.4);
  } else {
    const crest = right ? s.rightCrest : s.leftCrest, back = right ? s.rightBack : s.leftBack;
    const t = clamp((offset - shore) / (toe - shore || 1));
    rise = t < .6 ? crest * (1 - (1 - t / .6) ** 1.6) : mix(crest, back, ease((t - .6) / .4));
  }
  if (s.isleHalf > 0 && s.isleTop > -2) {
    const r = Math.abs(offset - s.isle) / s.isleHalf;
    const lens = s.isleTop - LENS_DROP * (r < 1 ? r ** 4 : 4 * r - 3);
    // Flat-topped, with short sides and a soft crease where they meet the bed.
    const gap = clamp(.5 + (lens - rise) / .12);
    rise = mix(rise, lens, gap) + .03 * gap * (1 - gap);
  }
  return mix(rise, -depth, s.hold);
}

interface Isle { start: number; length: number; half: number; top: number; side: number }

/** One lens on most riffles and now and then a second beyond it, never where a bend already has its bar. */
function isles(plan: BedPlan, length: number, seed: number, bendAt: (d: number) => number, holdAt: (d: number) => number): Isle[] {
  const result: Isle[] = [];
  let end = 0;
  for (const [n, form] of plan.forms.entries()) {
    const random = (channel: number): number => geologyHash(seed, n, 1, 40 + channel) / 2 ** 32;
    // Riffles nearly always; the runs between now and then.
    if (random(0) > (form.riffle ? .75 : form.depth < 1.2 ? .22 : 0)) continue;
    let start = form.at - 16 + 12 * random(1);
    for (let k = 0; k < (random(2) < .45 ? 2 : 1); k++) {
      const span = 26 + 30 * random(3 + 4 * k);
      const middle = start + span / 2;
      if (start < Math.max(end + 3, 20) || start + span > length - 20 || holdAt(start) > .2 || holdAt(start + span) > .2) break;
      const bend = bendAt(middle);
      // It splits off the inner bank's water in a bend; a straight reach takes either side.
      const side = Math.abs(bend) > .25 ? Math.sign(bend) : random(4 + 4 * k) < .5 ? -1 : 1;
      result.push({ start, length: span, half: (2.3 + 2.4 * random(5 + 4 * k)) * (1 - .3 * Math.abs(bend)), top: .13 + .13 * random(6 + 4 * k), side });
      end = start + span;
      start = end + 4 + 8 * random(12);
    }
  }
  return result;
}

/** Furthest safe top of a bank: the ground out to it stands over the water. */
function lipRoom(input: BedInput, plan: BedPlan, i: number, sign: number, fitted: number, limit: number): number {
  const { x, z, nx, nz, surface } = plan.rows[i]!;
  const rise = (out: number): number => input.ground(x + sign * nx * out, z + sign * nz * out) - surface;
  let room = fitted;
  if (rise(room) < LIP_RISE) return fitted;
  while (room < limit && rise(Math.min(limit, room + 1)) >= LIP_RISE) room = Math.min(limit, room + 1);
  return room;
}

export function riverShape(input: BedInput, plan: BedPlan): RiverShape {
  const { sections, rows, bends, step } = plan;
  const { seed } = input;
  const length = sections.distance.at(-1)!;
  const count = Math.max(1, Math.round(length / STEP)), spacing = length / count;
  const nominal = input.width / 2 + WATER_BED_MARGIN;
  const limit = input.width / 2 + BRIDGE_BANK_REACH;
  const wet = input.width + 8;
  const read = (values: readonly number[], d: number): number => {
    const at = clamp(d / length) * (values.length - 1), i = Math.floor(at);
    return mix(values[i]!, values[i + 1] ?? values[i]!, at - i);
  };
  const bendAt = (d: number): number => read(bends, d);
  const holdAt = (d: number): number => read(sections.hold, d);
  const noise = (d: number, wavelength: number, channel: number): number => 1.4 * gradientNoise(d / wavelength, .5, seed + channel);
  const lenses = isles(plan, length, seed, bendAt, holdAt);

  const room = [-1, 1].map(sign => {
    const half = sign < 0 ? sections.left : sections.right, bank = sign < 0 ? sections.leftBank : sections.rightBank;
    const values = rows.map((_, i) => lipRoom(input, plan, i, sign, half[i]! + bank[i]!, limit));
    spread(values, step, 2.5);
    return values;
  });

  const s: RiverShape = {
    distance: [], leftLip: [], rightLip: [], leftToe: [], rightToe: [], leftShore: [], rightShore: [], leftCrest: [], rightCrest: [],
    leftBack: [], rightBack: [], axis: [], deep: [], isle: [], isleHalf: [], isleTop: [], hold: [],
  };
  let lens = 0;
  for (let i = 0; i <= count; i++) {
    const d = i === count ? length : i * spacing;
    const base = riverBedAt(sections, d), hold = base.hold, free = 1 - hold;
    const row = rows[Math.min(rows.length - 1, Math.round(d / step))]!;
    // The bar of a bend trails a little downstream of its sharpest point.
    const bend = bendAt(d - .5 * wet);
    const lean = clamp(1.25 * bend + (1 - Math.abs(bend)) * .75 * noise(d, 4.5 * wet, 11), -1, 1);
    const cut = [ease((lean - .15) / .6), ease((-lean - .15) / .6)];

    const lip: number[] = [], toe: number[] = [];
    for (const k of [0, 1]) {
      const channel = 20 + 10 * k;
      // Slumps leave cusps pointing at the water: ridged noise, stronger where the stream cuts.
      const cusp = (wavelength: number, c: number): number => 1 - Math.min(1, 2.2 * Math.abs(noise(d, wavelength, channel + c)));
      const bays = 1.6 * (.5 + noise(d, 31, channel)) + mix(.6, 1, cut[k]!) * (2.3 * cusp(19, 1) ** 2 + 1.1 * cusp(7.5, 2) ** 2);
      const top = Math.max(nominal + 1.5, read(room[k]!, d) - Math.max(0, bays));
      // Turf holds a nearly upright edge over the water; a slumped bank lies back.
      const slump = clamp(.35 + noise(d, 23, channel + 3));
      const run = mix(mix(1.1, 3, slump ** 2), mix(.8, 1.2, slump), cut[k]!);
      lip.push(mix(top, nominal + WATER_BANK, hold));
      toe.push(mix(Math.max(nominal * .8, top - run), nominal, hold));
    }

    // The fitted width of the water, moved over against the bank it cuts.
    const total = .88 * (base.left + base.right + .45 * (base.leftBank + base.rightBank));
    while (lens < lenses.length && lenses[lens]!.start + lenses[lens]!.length < d) lens++;
    const isle = lenses[lens];
    const u = isle ? (d - isle.start) / isle.length : -1;
    // The banks give way over the whole lens, not at its blunt head.
    const swell = u <= 0 || u >= 1 ? 0 : Math.sin(Math.PI * u) ** 2 * free;
    const open = Math.min(total + (isle ? 1.9 * isle.half * swell : 0), lip[0]! + lip[1]! - 3);
    const against = Math.sign(lean) * ease(Math.abs(lean) * 1.5);
    const outer = against > 0 ? toe[0]! : toe[1]!;
    const shift = against * Math.max(0, outer + 1.1 - open / 2);
    const shore = [open / 2 + shift + .9 * noise(d, 19, 41) + .35 * noise(d, 6, 42), open / 2 - shift + .9 * noise(d, 19, 43) + .35 * noise(d, 6, 44)]
      .map((v, k) => mix(Math.max(2.2 + (lens < lenses.length ? 0 : .3), Math.min(v, toe[k]! + 1.4)), nominal, hold));

    const middle = (shore[1]! - shore[0]!) / 2, reach = (shore[0]! + shore[1]!) / 2;
    let axis = middle - .3 * against * reach, centre = middle;
    if (isle && swell > 0) {
      centre = middle + isle.side * .22 * reach + .3 * isle.half * noise(d, 15, 52);
      // The main stream passes on the wider side.
      const main = isle.side > 0 ? (centre - isle.half - shore[0]!) / 2 : (centre + isle.half + shore[1]!) / 2;
      axis = mix(axis, main, ease(3 * swell));
    }
    axis = clamp(axis, -.8 * shore[0]!, .8 * shore[1]!) * free;

    const crest: number[] = [], back: number[] = [];
    for (const k of [0, 1]) {
      const bar = Math.max(0, toe[k]! - shore[k]!);
      const height = Math.min(.34 * row.freeboard, .05 + .035 * bar) * (1 + .35 * noise(d, 27, 60 + k));
      // Floods keep a way open behind a broad bar; in places it still holds water.
      const swale = ease((bar - 3.5) / 3) * (.75 + .9 * noise(d, 38, 62 + k));
      crest.push(Math.max(.03, height) * free);
      back.push((height * mix(.95, 0, clamp(swale)) - .16 * ease((swale - .8) / .4)) * free);
    }
    const deep = Math.max(base.deep * mix(1, 1.08, free), .35 / row.depth), sunk = -Math.min(2.2, row.depth * deep + .2);
    const values: RiverShapeRow = {
      distance: d, leftLip: lip[0]!, rightLip: lip[1]!, leftToe: toe[0]!, rightToe: toe[1]!, leftShore: -shore[0]!, rightShore: shore[1]!,
      leftCrest: crest[0]!, rightCrest: crest[1]!, leftBack: back[0]!, rightBack: back[1]!, axis, deep,
      isle: centre,
      // Blunt towards the current, drawn out behind it.
      isleHalf: isle ? isle.half * (u < .3 ? mix(.6, 1.1, ease(u / .3)) : mix(1.1, .25, clamp((u - .3) / .7) ** 1.2)) * (1 + .3 * noise(d, 8, 51)) : 1,
      isleTop: isle ? mix(sunk, isle.top, Math.min(ease(.15 + u / .33), ease(.35 + (1 - u) / .5)) * free) : -2.2, hold,
    };
    for (const key of Object.keys(values) as (keyof RiverShape)[]) s[key].push(values[key]);
  }
  // The deepest line swings past a lens over the lens's own length.
  const window = Math.round(8 / spacing);
  const travel = s.axis.slice();
  for (let i = 0; i <= count; i++) {
    let sum = 0, weight = 0;
    for (let j = -window; j <= window; j++) {
      const w = window + 1 - Math.abs(j);
      sum += w * travel[clamp(i + j, 0, count)]!;
      weight += w;
    }
    s.axis[i] = clamp(sum / weight, .8 * s.leftShore[i]!, .8 * s.rightShore[i]!) * (1 - s.hold[i]!);
  }
  // Toes are stored signed like every other position across.
  s.leftToe = s.leftToe.map(v => -v);
  s.leftLip = s.leftLip.map(v => -v);
  return s;
}
