import sharp from "sharp";
import { SNOW_WALK } from "../../src/engine/environment/snowWalk.ts";
import { TRACK_SIZE } from "../../src/engine/environment/snowTrackMap.ts";
import { smoothstep } from "../../src/engine/environment/surfaceResponse.ts";
import { createStream } from "../../src/engine/procgen/random.ts";

const [width, length] = SNOW_WALK.size;
const size = TRACK_SIZE * 2, dx = width / size, dy = length / size;
const random = createStream(3, "snow/walks");
const tau = Math.PI * 2;
const wrap = (i: number, n: number) => (i + n) % n;
const mix = (a: number, b: number, t: number) => a + (b - a) * t;

/** Separable box filter on a torus. */
function blur(field: Float32Array, cols: number, rx: number, ry: number) {
  const rows = field.length / cols, temp = new Float32Array(field.length);
  const pass = (src: Float32Array, dst: Float32Array, n: number, step: number, lines: number, stride: number, r: number) => {
    for (let line = 0; line < lines; line++) {
      const start = line * stride;
      let sum = 0;
      for (let j = -r; j <= r; j++) sum += src[start + wrap(j, n) * step]!;
      for (let i = 0; i < n; i++) {
        dst[start + i * step] = sum / (2 * r + 1);
        sum += src[start + wrap(i + r + 1, n) * step]! - src[start + wrap(i - r, n) * step]!;
      }
    }
  };
  pass(field, temp, cols, 1, rows, cols, rx);
  pass(temp, field, rows, cols, cols, 1, ry);
}

function sample(data: Float32Array, cols: number, x: number, y: number) {
  const i = Math.floor(x), j = Math.floor(y), a = j * cols, b = (j + 1) % (data.length / cols) * cols;
  const next = (i + 1) % cols;
  return mix(mix(data[a + i]!, data[a + next]!, x - i), mix(data[b + i]!, data[b + next]!, x - i), y - j);
}

const grey = async (name: string) => sharp(`tools/snow/art/${name}.png`).greyscale().raw().toBuffer();
const boot = await grey("boot"), deepest = 128 - boot.reduce((low, v) => Math.min(low, v), 128);
const print = Float32Array.from(boot, v => (v - 128) / deepest);
const cover = print.map(h => Math.abs(h) > .025 ? 1 : 0);
blur(cover, 256, 10, 10);
blur(cover, 256, 6, 6);
// The whole sole sinks, its lugs deepest.
for (let i = 0; i < cover.length; i++) {
  print[i] = .4 * print[i]! - .6 * smoothstep(.3, .6, cover[i]!);
  cover[i] = smoothstep(.02, .36, cover[i]!);
}

function stamp(field: Float32Array, x: number, y: number, angle: number, left: boolean, metres: number, depth: number) {
  // The sole spans 390 source pixels. The toe points towards decreasing rows.
  const scale = 390 / metres, c = Math.cos(angle) * scale, s = Math.sin(angle) * scale;
  const r = 288 / scale;
  for (let j = Math.floor((y - r) / dy); j <= (y + r) / dy; j++) {
    const v = (j + .5) * dy - y;
    for (let i = Math.floor((x - r) / dx); i <= (x + r) / dx; i++) {
      const u = (i + .5) * dx - x;
      const a = 127.5 + (left ? 1 : -1) * (c * u + s * v), b = 255.5 + c * v - s * u;
      if (a < 0 || a >= 255 || b < 0 || b >= 511) continue;
      const k = wrap(j, size) * size + wrap(i, size);
      field[k] = mix(field[k]!, depth * sample(print, 256, a, b), sample(cover, 256, a, b));
    }
  }
}

function walker(field: Float32Array, offset: number, crossing = false) {
  const direction = random.next() < .5 ? 1 : -1, phase = random.next() * tau;
  const amplitude = crossing ? .55 : random.range(.04, .14);
  const frequency = tau / length * (crossing ? 1 : random.int(1, 2));
  const start = random.next() * length, metres = random.range(.27, .31);
  for (let i = 0; i < 10; i++) {
    const left = i % 2 === 0, side = left ? -1 : 1;
    const y = start - direction * i * length / 10 + random.range(-.035, .035);
    const wave = y * frequency + phase;
    const x = width / 2 + offset + amplitude * Math.sin(wave) + direction * side * .09 + random.range(-.018, .018);
    const heading = (direction > 0 ? 0 : Math.PI) - Math.atan(amplitude * frequency * Math.cos(wave));
    stamp(field, x, y, heading + side * random.range(3, 11) * Math.PI / 180, left, metres, random.range(.7, 1));
  }
}

const dense = new Float32Array(size ** 2), single = new Float32Array(size ** 2);
for (let i = 0; i < 44; i++) {
  if (i % 3 === 2) blur(dense, size, 1, 1);
  for (let k = 0; k < dense.length; k++) dense[k] = dense[k]! * .97;
  const normal = Math.sqrt(-2 * Math.log(1 - random.next())) * Math.cos(tau * random.next());
  walker(dense, .34 * normal);
}
walker(single, -.72);
walker(single, .7);
walker(single, 0, true);

const tile = Float32Array.from(await grey("trampled"));
const low = tile.slice();
blur(low, 512, 12, 12);
blur(low, 512, 8, 8);
const high = tile.map((v, i) => v - low[i]!);
const contrast = .3 / Math.sqrt(high.reduce((sum, v) => sum + v * v, 0) / high.length);
const light = new Float32Array(size ** 2);
for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
  const i = y * size + x;
  light[i] = contrast * sample(high, 512, x % 512, ((y + .5) * 2.5 - .5) % 512);
  dense[i] = dense[i]! + .25 * light[i]!;
}

const rgba = Buffer.alloc(TRACK_SIZE ** 2 * 4, 255);
for (const [channel, field] of [dense, single, light].entries()) {
  let min = 255, max = 0, sum = 0;
  for (let y = 0; y < TRACK_SIZE; y++) for (let x = 0; x < TRACK_SIZE; x++) {
    const i = 2 * (y * size + x);
    const h = (field[i]! + field[i + 1]! + field[i + size]! + field[i + size + 1]!) / 4;
    const value = Math.round(128 + 127 * Math.max(-1, Math.min(1, h)));
    rgba[(y * TRACK_SIZE + x) * 4 + channel] = value;
    min = Math.min(min, value);
    max = Math.max(max, value);
    sum += value;
  }
  console.log("RGB"[channel], { min, mean: sum / TRACK_SIZE ** 2, max });
}
await sharp(rgba, { raw: { width: TRACK_SIZE, height: TRACK_SIZE, channels: 4 } })
  .png({ compressionLevel: 9 }).toFile("src/render/materials/snow-walks.png");
