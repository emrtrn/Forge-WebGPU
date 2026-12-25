// The current near the camera: how the water runs round stones, bars and banks, and the foam it makes and carries.
//
// A river's ribbon knows one direction per cross section. Here its water is laid on a square grid, stones take depth
// away from it, and the part of the current that would run into a bank, a bar or a stone is taken out of it (the
// pressure of water that does not pile up). Foam is made where that current is quick over a shallow bed, where it is
// stopped and where it shears past something; it is carried along, thins out and gathers in slack water. All of it is
// steady: the shader gives it life by carrying a pattern through it.

import type { RiverObstacle } from "./riverObstacles.ts";
import type { RiverWaterRibbonData } from "./riverRibbon.ts";

export interface RiverCurrentWindow { readonly size: number; readonly step: number; readonly left: number; readonly back: number }

export interface RiverCurrentSource {
  readonly ribbon: Pick<RiverWaterRibbonData, "positions" | "bedDepths" | "flowDirections" | "indices" | "plunge">;
  readonly origin: readonly [number, number, number];
  /** riverFoamState: rapids and speed of each vertex. */
  readonly state: Float32Array;
  readonly flowSpeed: number;
  readonly bankFoam: number;
  readonly obstacleFoam: number;
}

/** A cell holds how fast the foam's pattern drifts in metres a second (x, z), fresh foam and the thin foam it leaves (0â€“1). */
export const RIVER_CURRENT_CHANNELS = 4;
/** Seconds until fresh and thin foam have fallen to a third. */
const FRESH = 1.1, THIN = 6;
/** Metres to either side over which the pattern's own speed is evened out. */
const PATTERN = 0.75;
/** Water shallower than this is a film that carries nothing, and one below `FILM` deep is slowed by its bed. */
const DRY = 0.02, FILM = 0.18;
const COARSE = 4, COARSE_SWEEPS = 140, SWEEPS = 26;

const saturate = (x: number) => Math.max(0, Math.min(1, x));
const ramp = (a: number, b: number, x: number) => { const t = saturate((x - a) / (b - a)); return t * t * (3 - 2 * t); };

/** Takes out of (u, v) what does not go round: returns the pressure that does it, starting from `p`. */
function settle(size: number, step: number, depth: Float32Array, u: Float32Array, v: Float32Array, sweeps: number, p: Float32Array) {
  const n = size * size, right = new Float32Array(n), down = new Float32Array(n), fu = new Float32Array(n), fv = new Float32Array(n);
  const pass = (h: number) => h * Math.min(1, h / FILM);
  for (let j = 0, k = 0; j < size; j++) for (let i = 0; i < size; i++, k++) {
    if (!depth[k]) continue;
    if (i + 1 < size && depth[k + 1]) { right[k] = pass(Math.min(depth[k]!, depth[k + 1]!)); fu[k] = (u[k]! + u[k + 1]!) / 2; }
    if (j + 1 < size && depth[k + size]) { down[k] = pass(Math.min(depth[k]!, depth[k + size]!)); fv[k] = (v[k]! + v[k + size]!) / 2; }
  }
  // The pressure is zero on the window's rim: water enters and leaves there as the river has it.
  const cells: [number[], number[]] = [[], []], share = new Float32Array(n), rest = new Float32Array(n);
  for (let j = 1; j < size - 1; j++) for (let i = 1; i < size - 1; i++) {
    const k = j * size + i, sum = right[k]! + right[k - 1]! + down[k]! + down[k - size]!;
    if (sum <= 0) { p[k] = 0; continue; }
    share[k] = 1 / sum;
    rest[k] = (right[k]! * fu[k]! - right[k - 1]! * fu[k - 1]! + down[k]! * fv[k]! - down[k - size]! * fv[k - size]!) * step;
    cells[(i + j) & 1]!.push(k);
  }
  const order = cells.map((list) => Int32Array.from(list));
  for (let sweep = 0; sweep < sweeps; sweep++) for (const list of order) {
    for (let m = 0; m < list.length; m++) {
      const k = list[m]!;
      const next = (right[k]! * p[k + 1]! + right[k - 1]! * p[k - 1]! + down[k]! * p[k + size]! + down[k - size]! * p[k - size]! - rest[k]!) * share[k]!;
      p[k] = p[k]! + 1.86 * (next - p[k]!);
    }
  }
  return { right, down, fu, fv };
}

/** Rasterizes the ribbon's water, its current and its rapids. */
function readRibbon(source: RiverCurrentSource, { size, step, left, back }: RiverCurrentWindow) {
  const n = size * size, depth = new Float32Array(n), level = new Float32Array(n), u = new Float32Array(n), v = new Float32Array(n), rapids = new Float32Array(n);
  const { positions, bedDepths, flowDirections, indices, plunge } = source.ribbon, { state } = source;
  const ox = source.origin[0] - left, oz = source.origin[2] - back, span = size * step;
  for (let t = 0; t < indices.length; t += 3) {
    const a = indices[t]!, b = indices[t + 1]!, c = indices[t + 2]!;
    const ax = positions[3 * a]! + ox, bx = positions[3 * b]! + ox, cx = positions[3 * c]! + ox;
    if (Math.max(ax, bx, cx) < 0 || Math.min(ax, bx, cx) > span) continue;
    const az = positions[3 * a + 2]! + oz, bz = positions[3 * b + 2]! + oz, cz = positions[3 * c + 2]! + oz;
    if (Math.max(az, bz, cz) < 0 || Math.min(az, bz, cz) > span) continue;
    if (bedDepths[a]! <= 0 && bedDepths[b]! <= 0 && bedDepths[c]! <= 0) continue;
    const det = (bx - ax) * (cz - az) - (bz - az) * (cx - ax);
    if (Math.abs(det) < 1e-9) continue;
    const x0 = Math.max(0, Math.ceil(Math.min(ax, bx, cx) / step - 0.5)), x1 = Math.min(size - 1, Math.floor(Math.max(ax, bx, cx) / step - 0.5));
    const z0 = Math.max(0, Math.ceil(Math.min(az, bz, cz) / step - 0.5)), z1 = Math.min(size - 1, Math.floor(Math.max(az, bz, cz) / step - 0.5));
    for (let j = z0; j <= z1; j++) for (let i = x0; i <= x1; i++) {
      const x = (i + 0.5) * step - ax, z = (j + 0.5) * step - az;
      const wb = (x * (cz - az) - z * (cx - ax)) / det, wc = ((bx - ax) * z - (bz - az) * x) / det, wa = 1 - wb - wc;
      if (wa < -1e-6 || wb < -1e-6 || wc < -1e-6) continue;
      const at = (values: ArrayLike<number>, stride: number, k: number) => wa * values[stride * a + k]! + wb * values[stride * b + k]! + wc * values[stride * c + k]!;
      const h = at(bedDepths, 1, 0), k = j * size + i;
      // The ribbon folds on the inside of a sharp bend: the deeper sheet is the river.
      if (h <= Math.max(DRY, depth[k]!)) continue;
      const speed = at(state, 4, 1) * source.flowSpeed;
      depth[k] = h;
      level[k] = at(positions, 3, 1) + source.origin[1];
      u[k] = at(flowDirections, 2, 0) * speed;
      v[k] = at(flowDirections, 2, 1) * speed;
      rapids[k] = Math.max(at(state, 4, 0), plunge.length ? at(plunge, 1, 0) : 0);
    }
  }
  return { depth, level, u, v, rapids };
}

/** A stone takes the water's depth away; one that stands out of it leaves slack water that runs back a little.
 * Returns how close to a stone each cell is (0â€“1). */
function placeObstacles(water: { depth: Float32Array; level: Float32Array; u: Float32Array; v: Float32Array }, obstacles: Iterable<RiverObstacle>,
  { size, step, left, back }: RiverCurrentWindow) {
  const { depth, level, u, v } = water, slack = new Float32Array(size * size), near = new Float32Array(size * size);
  for (const { x, z, c, s, a, b, top, bottom, round } of obstacles) {
    const radius = Math.hypot(a, b);
    if (radius < 0.15 || radius > 24) continue;
    const box = (reach: number) => [Math.max(0, Math.floor((x - left - reach) / step)), Math.min(size - 1, Math.ceil((x - left + reach) / step)),
      Math.max(0, Math.floor((z - back - reach) / step)), Math.min(size - 1, Math.ceil((z - back + reach) / step))] as const;
    const place = (i: number, j: number) => {
      const dx = left + (i + 0.5) * step - x, dz = back + (j + 0.5) * step - z;
      return { dx, dz, p: (dx * c + dz * s) / a, q: (dz * c - dx * s) / b };
    };
    // A log or a boulder can stand on a dry bar with one end in the water: take the current at its deepest wet cell.
    const [x0, x1, z0, z1] = box(radius);
    let wet = -1;
    for (let j = z0; j <= z1; j++) for (let i = x0; i <= x1; i++) {
      const k = j * size + i;
      if (!depth[k] || (wet >= 0 && depth[k]! <= depth[wet]!)) continue;
      const { p, q } = place(i, j);
      if (round ? p * p + q * q < 1.3 : Math.max(Math.abs(p), Math.abs(q)) < 1.15) wet = k;
    }
    if (wet < 0 || bottom > level[wet]!) continue;
    const surface = level[wet]!, speed = Math.hypot(u[wet]!, v[wet]!) || 1, fx = u[wet]! / speed, fz = v[wet]! / speed;
    const out = saturate((top - surface) / 0.15 + 0.3), width = Math.max(0.1, Math.abs(c * fz - s * fx) * a + Math.abs(c * fx + s * fz) * b);
    const run = 5 * width, [i0, i1, j0, j1] = box(radius + (out > 0 ? run : 0.6));
    for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) {
      const k = j * size + i;
      if (!depth[k]) continue;
      const { dx, dz, p, q } = place(i, j), rr = round ? p * p + q * q : Math.max(p * p, q * q);
      const along = dx * fx + dz * fz, side = Math.abs(dz * fx - dx * fz);
      if (rr < 1) depth[k] = Math.min(depth[k]!, Math.max(0, level[k]! - (round ? bottom + (top - bottom) * Math.sqrt(1 - rr) : top)));
      if (depth[k]! < DRY) depth[k] = 0;
      near[k] = Math.max(near[k]!, saturate(1 - (Math.sqrt(rr) - 1) * Math.min(a, b) / 0.6), along > 0 ? saturate(1 - along / run) * saturate(1.6 - side / width) : 0);
      if (out > 0 && along > 0) slack[k] = Math.max(slack[k]!, out * saturate(1.15 - side / width * (1 - 0.5 * along / run)) * saturate(1 - along / run));
    }
  }
  const open = Float32Array.from(u, (value, k) => Math.hypot(value, v[k]!));
  for (let k = 0; k < slack.length; k++) if (slack[k]) { const kept = 1 - 1.15 * slack[k]!; u[k] = u[k]! * kept; v[k] = v[k]! * kept; }
  return { near, open };
}

/** The mean over `reach` wet cells to either side, along X (`d` 1) or Z (`d` the size). */
function average(values: Float32Array, wet: Float32Array, size: number, d: number, reach: number) {
  const line = new Float32Array(size), other = d === 1 ? size : 1;
  for (let row = 0; row < size; row++) {
    const start = row * other;
    let sum = 0, count = 0;
    for (let i = -reach; i < size; i++) {
      const enter = i + reach, leave = i - reach - 1;
      if (enter < size && wet[start + enter * d]) { sum += values[start + enter * d]!; count++; }
      if (leave >= 0 && wet[start + leave * d]) { sum -= values[start + leave * d]!; count--; }
      if (i >= 0) line[i] = count ? sum / count : 0;
    }
    for (let i = 0; i < size; i++) if (wet[start + i * d]) values[start + i * d] = line[i]!;
  }
}

/** Gives dry cells the values of the wet ones beside them, so a smooth read at the waterline does not fade to nothing. */
function spread(field: Float32Array, wet: Float32Array, size: number, rings: number) {
  const known = Uint8Array.from(wet, (h) => h > 0 ? 1 : 0);
  let edge: number[] = [];
  const around = [1, -1, size, -size];
  for (let k = size; k < known.length - size; k++) if (!known[k] && around.some((d) => known[k + d])) edge.push(k);
  for (let ring = 0; ring < rings; ring++) {
    const next = new Set<number>();
    for (const k of edge) {
      let count = 0;
      const sum = [0, 0, 0, 0];
      for (const d of around) if (known[k + d] === 1) { count++; for (let c = 0; c < 4; c++) sum[c] = sum[c]! + field[(k + d) * 4 + c]!; }
      if (count) for (let c = 0; c < 4; c++) field[k * 4 + c] = sum[c]! / count;
    }
    for (const k of edge) known[k] = 1;
    for (const k of edge) for (const d of around) { const q = k + d; if (q >= size && q < known.length - size && !known[q]) next.add(q); }
    edge = [...next];
  }
}

/** The whole field, `RIVER_CURRENT_CHANNELS` numbers a cell: a fifth of a second of work, for a worker. */
export function riverCurrent(source: RiverCurrentSource, window: RiverCurrentWindow, obstacles: Iterable<RiverObstacle>): Float32Array {
  const { size, step } = window, n = size * size, field = new Float32Array(n * RIVER_CURRENT_CHANNELS);
  const water = readRibbon(source, window), { depth, u, v, rapids } = water;
  if (!depth.some(Boolean)) return field;
  const { near, open } = placeObstacles(water, obstacles, window);

  // A coarse grid finds the way round the large things, the fine one the stones.
  const small = size / COARSE, sum = [0, 1, 2].map(() => new Float32Array(small * small)), count = new Uint8Array(small * small);
  for (let j = 0, k = 0; j < size; j++) for (let i = 0; i < size; i++, k++) {
    if (!depth[k]) continue;
    const q = ((j / COARSE) | 0) * small + ((i / COARSE) | 0);
    count[q] = count[q]! + 1;
    [depth, u, v].forEach((from, m) => { sum[m]![q] = sum[m]![q]! + from[k]!; });
  }
  for (let q = 0; q < count.length; q++) for (const values of sum) values[q] = count[q]! * 2 >= COARSE ** 2 ? values[q]! / count[q]! : 0;
  const rough = new Float32Array(small * small), pressure = new Float32Array(n);
  settle(small, step * COARSE, sum[0]!, sum[1]!, sum[2]!, COARSE_SWEEPS, rough);
  for (let j = 1; j < size - 1; j++) for (let i = 1; i < size - 1; i++) {
    const k = j * size + i;
    if (!depth[k]) continue;
    const x = (i + 0.5) / COARSE - 0.5, z = (j + 0.5) / COARSE - 0.5, x0 = Math.floor(x), z0 = Math.floor(z);
    let value = 0, weight = 0;
    for (const [cx, cz] of [[x0, z0], [x0 + 1, z0], [x0, z0 + 1], [x0 + 1, z0 + 1]] as const) {
      const q = cz * small + cx;
      if (cx < 0 || cz < 0 || cx >= small || cz >= small || !sum[0]![q]) continue;
      const w = (1 - Math.abs(x - cx)) * (1 - Math.abs(z - cz));
      value += w * rough[q]!; weight += w;
    }
    if (weight > 0) pressure[k] = value / weight;
  }
  const { right, down, fu, fv } = settle(size, step, depth, u, v, SWEEPS, pressure);

  const cells: number[] = [], speed = new Float32Array(n);
  const across = (k: number) => right[k] ? fu[k]! - (pressure[k + 1]! - pressure[k]!) / step : 0;
  const along = (k: number) => down[k] ? fv[k]! - (pressure[k + size]! - pressure[k]!) / step : 0;
  for (let j = 1; j < size - 1; j++) for (let i = 1; i < size - 1; i++) {
    const k = j * size + i;
    if (!depth[k]) continue;
    const base = Math.hypot(u[k]!, v[k]!), slow = Math.min(1, depth[k]! / FILM);
    let x = (across(k) + across(k - 1)) / 2 * slow, z = (along(k) + along(k - size)) / 2 * slow;
    // A gap one cell wide would squeeze the whole river through it.
    const now = Math.hypot(x, z), most = Math.max(base * 1.8, source.flowSpeed * 1.8);
    if (now > most) { x *= most / now; z *= most / now; }
    field[k * 4] = x; field[k * 4 + 1] = z;
    speed[k] = Math.min(now, most);
    cells.push(k);
  }

  // Where foam is made, a share of the water a second.
  const made = new Float32Array(n);
  const slope = (values: Float32Array, stride: number, offset: number, k: number, d: number) => {
    const a = depth[k + d] ? k + d : k, b = depth[k - d] ? k - d : k;
    return a === b ? 0 : (values[a * stride + offset]! - values[b * stride + offset]!) / ((a - b) / d * step);
  };
  for (const k of cells) {
    const fast = speed[k]!, lively = ramp(0.5, 1.4, fast), strong = ramp(0.6, 1.5, open[k]!);
    if (lively <= 0 && strong <= 0) continue;
    const x = field[k * 4]!, z = field[k * 4 + 1]!;
    const stopped = Math.max(0, -(x * slope(speed, 1, 0, k, 1) + z * slope(speed, 1, 0, k, size)) / Math.max(fast, 0.2));
    const shear = Math.abs(slope(field, 4, 1, k, 1) - slope(field, 4, 0, k, size));
    // Quicker than its own waves can run upstream: it breaks.
    const shallow = ramp(0.8, 1.55, fast / Math.sqrt(9.8 * depth[k]!));
    const edge = source.bankFoam + (source.obstacleFoam - source.bankFoam) * near[k]!;
    made[k] = 3 * saturate(Math.max(lively * Math.max(0.8 * shallow, 0.9 * rapids[k]!), strong * edge * Math.max(0.9 * ramp(0.35, 1.8, stopped), 0.65 * ramp(0.8, 3, shear))));
  }

  // Follow the water back a moment and take the foam it had there, until nothing changes.
  const carry = (channel: 2 | 3, dt: number, rounds: number, change: (k: number, before: number) => number) => {
    const from = new Int32Array(cells.length), weights = new Float32Array(cells.length * 4);
    for (let m = 0; m < cells.length; m++) {
      const k = cells[m]!, x = Math.max(0, Math.min(size - 1.001, k % size - field[k * 4]! * dt / step)), z = Math.max(0, Math.min(size - 1.001, ((k / size) | 0) - field[k * 4 + 1]! * dt / step));
      const i = x | 0, j = z | 0, fx = x - i, fz = z - j, q = j * size + i;
      from[m] = q;
      const w = [(1 - fx) * (1 - fz), fx * (1 - fz), (1 - fx) * fz, fx * fz].map((value, c) => depth[q + [0, 1, size, size + 1][c]!] ? value : 0);
      const all = w[0]! + w[1]! + w[2]! + w[3]!;
      for (let c = 0; c < 4; c++) weights[m * 4 + c] = all > 0 ? w[c]! / all : 0;
    }
    let now = new Float32Array(n), next = new Float32Array(n);
    for (let round = 0; round < rounds; round++) {
      for (let m = 0; m < cells.length; m++) {
        const q = from[m]!, w = m * 4;
        next[cells[m]!] = change(cells[m]!, now[q]! * weights[w]! + now[q + 1]! * weights[w + 1]! + now[q + size]! * weights[w + 2]! + now[q + size + 1]! * weights[w + 3]!);
      }
      [now, next] = [next, now];
    }
    for (const k of cells) field[k * 4 + channel] = now[k]!;
  };
  carry(2, 0.2, 24, (k, before) => (before + made[k]! * 0.2) / (1 + (made[k]! + 1 / FRESH) * 0.2));
  carry(3, 0.4, 48, (k, before) => { const gain = field[k * 4 + 2]! * 1.1; return (before + gain * 0.4) / (1 + (gain + 1 / THIN) * 0.4); });
  // The shader draws the pattern out by the difference in speed across it. The foam above went with the water's own
  // current; its pattern goes with the current of the metre around, or it smears along every bank and stone.
  const drawn = new Float32Array(n);
  for (const channel of [0, 1]) {
    for (let k = 0; k < n; k++) drawn[k] = field[k * 4 + channel]!;
    for (let pass = 0; pass < 2; pass++) for (const d of [1, size]) average(drawn, depth, size, d, Math.round(PATTERN / step));
    for (const k of cells) field[k * 4 + channel] = drawn[k]!;
  }
  spread(field, depth, size, 3);
  return field;
}

/** Half floats for a texture. The field holds nothing above a few metres a second: no infinities, small values become 0. */
export function packHalfFloats(values: Float32Array): Uint16Array<ArrayBuffer> {
  const bits = new Uint32Array(values.buffer, values.byteOffset, values.length), packed = new Uint16Array(values.length);
  for (let i = 0; i < bits.length; i++) {
    const value = bits[i]!, exponent = ((value >>> 23) & 0xff) - 112;
    if (exponent > 0) packed[i] = ((value >>> 16) & 0x8000) | (Math.min(exponent, 30) << 10) | ((value >>> 13) & 0x3ff);
  }
  return packed;
}
