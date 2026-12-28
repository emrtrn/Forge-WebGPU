// node tools/terrain-surfaces/snowGrain.ts
// LT_Snow's normal map: a heap of clods with ice plates, needles and grains dropped on it, as a tiling
// height field. Seen at two repeats by the terrain and static snow (src/render/materials/snowGrain.ts), so one tile
// serves both the clods and the crystals. The idea and the mix of shapes: github.com/dxu/wobble-fx (snow, MIT).
import { fileURLToPath } from "node:url";
import sharp from "sharp";

const OUT = fileURLToPath(new URL("../../content/packs/starter/starter-content/Textures/LT_Snow_N.webp", import.meta.url));
const SIZE = 1024;
/** Drawn at twice the size: the edges of the crystals stay smooth. */
const FINE = SIZE * 2;
/** Clod height, in tile widths. */
const CLOD_HEIGHT = 0.026;
const MAX_SLOPE = 1.6;
/** Relief kept in the map: a painted snow layer draws it as it is, at a metre-wide repeat. The weather's snow turns it up. */
const RELIEF = 0.4;

function seeded(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Raises `field` to `shape` around a centre (tile widths), wrapping at the edges; NaN is outside the shape. */
function drop(field: Float32Array, x: number, y: number, reach: number, shape: (dx: number, dy: number) => number): void {
  const wrap = (v: number) => ((v % FINE) + FINE) % FINE;
  const x0 = Math.floor((x - reach) * FINE), x1 = Math.ceil((x + reach) * FINE);
  const y0 = Math.floor((y - reach) * FINE), y1 = Math.ceil((y + reach) * FINE);
  for (let py = y0; py <= y1; py += 1) {
    for (let px = x0; px <= x1; px += 1) {
      const height = shape((px + 0.5) / FINE - x, (py + 0.5) / FINE - y);
      const at = wrap(py) * FINE + wrap(px);
      if (height > field[at]!) field[at] = height;
    }
  }
}

/** Clods piled on each other: rounded lumps, each stretched, leaning and with a wavy outline. */
function clods(across: number, seed: number): Float32Array {
  const random = seeded(seed), field = new Float32Array(FINE * FINE);
  for (let cy = 0; cy < across; cy += 1) for (let cx = 0; cx < across; cx += 1) {
    const x = (cx + 0.1 + 0.8 * random()) / across, y = (cy + 0.1 + 0.8 * random()) / across;
    const radius = 0.3 + 0.55 * random() ** 1.6, stretch = 0.7 + 0.6 * random(), turn = 2 * Math.PI * random();
    const tall = 0.35 + 0.65 * random(), slant = 0.5 * (random() - 0.5), phase = 2 * Math.PI * random();
    const c = Math.cos(turn), s = Math.sin(turn);
    drop(field, x, y, (radius * 1.7) / across, (dx, dy) => {
      const u = (dx * c + dy * s) * across * stretch, v = (dy * c - dx * s) * across, angle = Math.atan2(v, u);
      const edge = radius * (1 + 0.14 * Math.sin(3 * angle + phase) + 0.08 * Math.sin(5 * angle + 2 * phase));
      return tall * radius * Math.max(0, 1 - (u * u + v * v) / (edge * edge)) ** 0.7 * (1 + (slant * (u + v)) / radius);
    });
  }
  return field;
}

/** Flat pieces of ice, each at its own tilt. */
function crystals(): Float32Array {
  const random = seeded(7), field = new Float32Array(FINE * FINE).fill(-0.004);
  const inPlate = (u: number, v: number) => Math.max(Math.abs(v), Math.abs(u) * 0.866 + Math.abs(v) * 0.5) <= 0.866;
  const inNeedle = (u: number, v: number) => Math.abs(u) <= 1 && Math.abs(v) <= 0.2;
  const inGrain = (u: number, v: number) => u * u + v * v <= 1;
  const kinds = [[inPlate, 3200, 0.0025, 0.006], [inNeedle, 900, 0.003, 0.006], [inGrain, 16000, 0.0016, 0.0048]] as const;
  for (const [inside, count, small, large] of kinds) {
    for (let i = 0; i < count; i += 1) {
      const x = random(), y = random(), base = (random() - 0.5) * 0.01, size = small + (large - small) * random() ** 2.2;
      const turn = 2 * Math.PI * random(), c = Math.cos(turn), s = Math.sin(turn);
      const tiltU = Math.tan((random() - 0.5) * 1.7), tiltV = Math.tan((random() - 0.5) * 1.7);
      // How far the tilt shortens the piece, seen from above.
      const shortU = Math.hypot(1, tiltU), shortV = Math.hypot(1, tiltV);
      drop(field, x, y, size, (dx, dy) => {
        const u = dx * c + dy * s, v = dy * c - dx * s, a = (u * shortU) / size, b = (v * shortV) / size;
        if (!inside(a, b)) return Number.NaN;
        return base + (inside === inGrain ? size * 0.9 * Math.sqrt(Math.max(0, 1 - a * a - b * b)) : u * tiltU + v * tiltV);
      });
    }
  }
  return field;
}

const height = crystals();
for (const [across, weight, seed] of [[22, 0.62, 11], [47, 0.34, 12], [103, 0.19, 13], [219, 0.1, 14]] as const) {
  const layer = clods(across, seed);
  for (let i = 0; i < height.length; i += 1) height[i]! += layer[i]! * weight * CLOD_HEIGHT;
}

const at = (x: number, y: number) => height[((y + FINE) % FINE) * FINE + ((x + FINE) % FINE)]!;
const clampSlope = (v: number) => Math.min(MAX_SLOPE, Math.max(-MAX_SLOPE, v));
const pixels = Buffer.alloc(SIZE * SIZE * 3);
let total = 0;
for (let y = 0; y < SIZE; y += 1) for (let x = 0; x < SIZE; x += 1) {
  let sx = 0, sy = 0;
  for (const [ox, oy] of [[0, 0], [1, 0], [0, 1], [1, 1]] as const) {
    const px = x * 2 + ox, py = y * 2 + oy;
    sx += clampSlope(((at(px + 1, py) - at(px - 1, py)) * FINE) / 2) / 4;
    sy += clampSlope(((at(px, py + 1) - at(px, py - 1)) * FINE) / 2) / 4;
  }
  sx *= RELIEF;
  sy *= RELIEF;
  total += Math.hypot(sx, sy);
  // Image rows run down and the texture's V runs up: the slope along V is -sy, the normal's green its opposite.
  const long = Math.hypot(sx, sy, 1);
  [-sx / long, sy / long, 1 / long].forEach((v, c) => { pixels[(y * SIZE + x) * 3 + c] = Math.round(127.5 + 127.5 * v); });
}
await sharp(pixels, { raw: { width: SIZE, height: SIZE, channels: 3 } }).webp({ nearLossless: true, quality: 60 }).toFile(OUT);
console.log(`${OUT}: mean slope ${(total / (SIZE * SIZE)).toFixed(3)}`);
