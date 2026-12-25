// The ripples on a river or a lake: a small tile of random waves, made once and laid over the water four times.
//
// Real water is a sum of very many waves. A handful of sines bends a reflection into a row of equal teeth; a tile
// with a whole spectrum in it breaks the same reflection up. The four layers ride at different speeds, so the pattern
// keeps changing instead of sliding past like a sheet, and are turned and bent so the tiles never line up.

const TAU = 2 * Math.PI;
export const RIPPLE_TILE = 256;

/** Two slope fields a tile holds: `a` long and leaning across the flow, `b` short and alike in every direction. */
const FIELDS = {
  a: { from: 2, to: 24, fall: 0.6, lean: 0.55 },
  b: { from: 3, to: 48, fall: 0.35, lean: 0 },
} as const;

export interface RiverRippleLayer {
  readonly field: keyof typeof FIELDS;
  /** Metres the tile covers. */
  readonly size: number;
  readonly turn: number;
  /** Speed along the current: `carried` of the water's own, plus `own` and `across` in m/s. */
  readonly carried: number;
  readonly own: number;
  readonly across: number;
  /** RMS slope along either axis. */
  readonly slope: number;
}

export const RIVER_RIPPLE_LAYERS: readonly RiverRippleLayer[] = [
  // Waves the bed holds in place while the water runs through them.
  { field: "a", size: 5.3, turn: 0.21, carried: 0, own: 0, across: 0, slope: 0.018 },
  // What the current carries along.
  { field: "a", size: 4.1, turn: 0.6, carried: 1, own: 0, across: 0, slope: 0.016 },
  // Free ripples running down and up the river over the moving water.
  { field: "b", size: 2.17, turn: -0.45, carried: 1, own: 0.45, across: 0.12, slope: 0.02 },
  { field: "b", size: 1.31, turn: 2.1, carried: 1, own: -0.4, across: -0.1, slope: 0.02 },
];
/** The one layer of a calm pocket, drifting at the pocket's own pace. */
export const RIVER_CALM_LAYER: RiverRippleLayer = { field: "b", size: 2.9, turn: 0.9, carried: 0.2, own: 0.05, across: 0.02, slope: 0.02 };

/** A lake's, in wind-blown water: `carried` in m/s down the wind, about as fast as waves that long run. */
export const LAKE_RIPPLE_LAYERS: readonly RiverRippleLayer[] = [
  { field: "a", size: 8.7, turn: 0.17, carried: 1.15, own: 0, across: 0.05, slope: 0.016 },
  { field: "a", size: 4.9, turn: -0.52, carried: 0.85, own: 0, across: -0.12, slope: 0.018 },
  { field: "b", size: 2.3, turn: 0.95, carried: 0.55, own: 0, across: 0.1, slope: 0.02 },
  { field: "b", size: 1.27, turn: -1.4, carried: 0.38, own: 0, across: -0.06, slope: 0.018 },
];

/** How far the bed's waves sway about their place, in metres. */
const SWAY = 0.035;

/** Where a layer's tile lies at `seconds`, as a share of the tile: kept in 0–1, so the shader's numbers stay small. */
export function riverRippleOffset(layer: RiverRippleLayer, flowSpeed: number, seconds: number): [number, number] {
  let x = (layer.carried * flowSpeed + layer.own) * seconds, y = layer.across * seconds;
  if (!layer.carried) { x += SWAY * Math.sin(seconds * 2.3); y += SWAY * Math.sin(seconds * 1.7 + 0.8); }
  const c = Math.cos(layer.turn), s = Math.sin(layer.turn);
  const share = (value: number) => { const at = value / layer.size; return at - Math.floor(at); };
  return [share(c * x - s * y), share(s * x + c * y)];
}

/** The share of a layer's slope variance waves longer than the pixel keep: `kept` = clamp(cells^power·gain − offset). */
export function riverRippleFilter(layer: RiverRippleLayer): { power: number; gain: number; offset: number } {
  const { from, to, fall } = FIELDS[layer.field], power = 2 - 2 * fall;
  const gain = 1 / (to ** power - from ** power);
  return { power, gain, offset: from ** power * gain };
}

function random(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = state + 0x6d2b79f5 >>> 0;
    let t = Math.imul(state ^ state >>> 15, 1 | state);
    t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t;
    return ((t ^ t >>> 14) >>> 0) / 4294967296;
  };
}

/** Slope along and across the flow, RMS 1 each, over one tile: a sum of whole waves, so its edges meet. */
function slopeField(field: keyof typeof FIELDS, seed: number): [Float32Array, Float32Array] {
  const size = RIPPLE_TILE, { from, to, fall, lean } = FIELDS[field], next = random(seed);
  const waves: { nx: number; ny: number; re: number; im: number }[] = [];
  // Half the plane: the other half only repeats it in a real field.
  for (let ny = 0; ny <= to; ny++) for (let nx = ny ? -to : 1; nx <= to; nx++) {
    const n = Math.hypot(nx, ny);
    if (n < from || n > to) continue;
    const radius = Math.sqrt(-2 * Math.log(1 - next())), angle = next() * TAU;
    const amplitude = n ** (-fall - 1) * (1 - lean + lean * (nx / n) ** 2) * radius;
    waves.push({ nx, ny, re: amplitude * Math.cos(angle), im: amplitude * Math.sin(angle) });
  }
  const cos = Float64Array.from({ length: size }, (_, i) => Math.cos(TAU * i / size));
  const sin = Float64Array.from({ length: size }, (_, i) => Math.sin(TAU * i / size));
  // Sum along x first for every row wave, then along y: the tile is small enough not to need an FFT.
  const rows = to + 1, sums = new Float64Array(rows * size * 4);
  for (const { nx, ny, re, im } of waves) for (let x = 0; x < size; x++) {
    const k = (nx * x % size + size) % size, c = cos[k]!, s = sin[k]!, at = (ny * size + x) * 4;
    // i·(re + i·im)·e^(iθ): the slope of the wave.
    const real = -(re * s + im * c), imaginary = re * c - im * s;
    sums[at] = sums[at]! + nx * real; sums[at + 1] = sums[at + 1]! + nx * imaginary;
    sums[at + 2] = sums[at + 2]! + ny * real; sums[at + 3] = sums[at + 3]! + ny * imaginary;
  }
  const along = new Float32Array(size * size), across = new Float32Array(size * size);
  let alongPower = 0, acrossPower = 0;
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    let u = 0, v = 0;
    for (let ny = 0; ny < rows; ny++) {
      const k = ny * y % size, c = cos[k]!, s = sin[k]!, at = (ny * size + x) * 4;
      u += sums[at]! * c - sums[at + 1]! * s;
      v += sums[at + 2]! * c - sums[at + 3]! * s;
    }
    along[y * size + x] = u; across[y * size + x] = v;
    alongPower += u * u; acrossPower += v * v;
  }
  const count = size * size, alongGain = 1 / Math.sqrt(alongPower / count), acrossGain = 1 / Math.sqrt(acrossPower / count);
  for (let i = 0; i < count; i++) { along[i] = along[i]! * alongGain; across[i] = across[i]! * acrossGain; }
  return [along, across];
}

export interface RippleLevel { readonly size: number; readonly data: Float32Array }

/** The tile, four numbers a texel (field a along / across, field b along / across), with its averaged smaller levels. */
export function riverRippleLevels(): RippleLevel[] {
  const a = slopeField("a", 11), b = slopeField("b", 37);
  const first = new Float32Array(RIPPLE_TILE * RIPPLE_TILE * 4);
  for (let i = 0; i < RIPPLE_TILE * RIPPLE_TILE; i++) {
    first[i * 4] = a[0][i]!; first[i * 4 + 1] = a[1][i]!;
    first[i * 4 + 2] = b[0][i]!; first[i * 4 + 3] = b[1][i]!;
  }
  const levels: RippleLevel[] = [{ size: RIPPLE_TILE, data: first }];
  for (let size = RIPPLE_TILE / 2; size >= 1; size /= 2) {
    const from = levels.at(-1)!, data = new Float32Array(size * size * 4);
    for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) for (let c = 0; c < 4; c++) {
      const at = (y * 2 * from.size + x * 2) * 4 + c, below = at + from.size * 4;
      data[(y * size + x) * 4 + c] = (from.data[at]! + from.data[at + 4]! + from.data[below]! + from.data[below + 4]!) / 4;
    }
    levels.push({ size, data });
  }
  return levels;
}
