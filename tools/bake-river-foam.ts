// Bakes the river's foam pattern (src/render/water/river-foam.png): `node tools/bake-river-foam.ts`.
//
// Red orders the surface: the share of it that is foam is exactly the share of texels above one minus that share, so
// one threshold gives specks, torn threads, a net of bubbles and a sheet with holes. Green and blue are the slope of
// the foam's own relief along X and Z. It repeats, and the same numbers come out every time.
import { writeFileSync } from "node:fs";
import { deflateSync } from "node:zlib";

const N = 512, TAU = 2 * Math.PI;
let seed = 7;
const random = (): number => {
  seed = (seed + 0x6d2b79f5) | 0;
  let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
};

/** A smooth repeating field of unit variance: waves of `low` to `high` cycles, weaker as they get shorter. */
function waves(power: number, low: number, high: number, count = 160): Float64Array {
  const field = new Float64Array(N * N);
  for (let w = 0; w < count; w++) {
    let x = 0, y = 0, length = 0;
    while (length < low || length > high) {
      // Even over the octaves.
      const r = low * (high / low) ** random(), a = random() * TAU;
      x = Math.round(r * Math.cos(a)); y = Math.round(r * Math.sin(a)); length = Math.hypot(x, y);
    }
    const amplitude = length ** -(power - 1), phase = random() * TAU;
    const cx = Array.from({ length: N }, (_, i) => TAU * x * i / N), cy = Array.from({ length: N }, (_, i) => TAU * y * i / N + phase);
    for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) field[j * N + i]! += amplitude * Math.cos(cx[i]! + cy[j]!);
  }
  const scale = 1 / Math.sqrt(field.reduce((a, v) => a + v * v, 0) / field.length);
  return field.map((v) => v * scale);
}

const wrap = (d: number): number => d - N * Math.round(d / N);
const bendX = waves(2.2, 2, 24), bendY = waves(2.2, 2, 24);

/** 1 on the walls between `count` bubbles, thick where three meet, 0 in the middle of one. Small ones crowd together. */
function net(count: number): Float64Array {
  const crowd = waves(1.5, 1, 6), points: [number, number][] = [];
  while (points.length < count) {
    const x = random() * N, y = random() * N;
    if (random() < Math.min(1, Math.exp(0.8 * crowd[(y | 0) * N + (x | 0)]!) / 6)) points.push([x, y]);
  }
  const side = Math.max(1, Math.floor(Math.sqrt(count / 2))), size = N / side;
  let bins: number[][] = [];
  const fill = (): void => {
    bins = Array.from({ length: side * side }, () => []);
    points.forEach(([x, y], i) => bins[Math.min(side - 1, (y / size) | 0) * side + Math.min(side - 1, (x / size) | 0)]!.push(i));
  };
  /** The three nearest, nearest first. */
  const nearest = (x: number, y: number): [number, number, number, number] => {
    let a = Infinity, b = Infinity, c = Infinity, first = 0;
    const bx = (x / size) | 0, by = (y / size) | 0;
    for (let ring = 0; ring <= side / 2 + 1; ring++) {
      if (c <= ((ring - 1) * size) ** 2 && ring > 1) break;
      for (let j = -ring; j <= ring; j++) for (let i = -ring; i <= ring; i++) {
        if (Math.max(Math.abs(i), Math.abs(j)) !== ring) continue;
        for (const p of bins[((by + j + 4 * side) % side) * side + ((bx + i + 4 * side) % side)]!) {
          const d = wrap(points[p]![0] - x) ** 2 + wrap(points[p]![1] - y) ** 2;
          if (d < a) { c = b; b = a; a = d; first = p; } else if (d < b && p !== first) { c = b; b = d; } else if (d < c && p !== first) c = d;
        }
      }
    }
    return [Math.sqrt(a), Math.sqrt(b), Math.sqrt(c), first];
  };
  // Twice towards the middle of its own ground: round bubbles instead of slivers.
  for (let round = 0; round < 2; round++) {
    fill();
    const sum = points.map(() => [0, 0, 0] as [number, number, number]);
    for (let s = 0; s < count * 30; s++) {
      const x = random() * N, y = random() * N, p = nearest(x, y)[3], to = sum[p]!;
      to[0] += wrap(x - points[p]![0]); to[1] += wrap(y - points[p]![1]); to[2]++;
    }
    points.forEach((point, i) => { const [x, y, n] = sum[i]!; if (n) for (const [c, d] of [[0, x], [1, y]] as const) point[c] = (point[c] + 0.6 * d / n + N) % N; });
  }
  fill();
  const field = new Float64Array(N * N), typical = N / Math.sqrt(count);
  for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
    const k = j * N + i, [a, b, c] = nearest((i + bendX[k]! * 6 + 8 * N) % N, (j + bendY[k]! * 6 + 8 * N) % N);
    const inside = -Math.log(Math.exp(-6 * (b - a) / typical) + Math.exp(-6 * (c - a) / typical)) / 6;
    field[k] = 1 - Math.max(0, Math.min(1, inside / 0.95));
  }
  return field;
}

const nets = [60, 330, 1700, 7000].map(net), drifts = waves(1.9, 2, 60);
const mixed = drifts.map((drift, k) => 0.36 * nets[0]![k]! ** 1.3 + 0.36 * nets[1]![k]! ** 1.2 + 0.22 * nets[2]![k]! + 0.12 * nets[3]![k]! + 0.07 * drift);
const order = new Float64Array(N * N);
Array.from(mixed.keys()).sort((a, b) => mixed[a]! - mixed[b]!).forEach((k, rank) => { order[k] = (rank + 0.5) / order.length; });

let relief: Float64Array = order;
for (let pass = 0; pass < 2; pass++) for (const step of [1, N]) {
  const from = relief;
  const at = (k: number, d: number): number => step === 1 ? from[((k / N) | 0) * N + ((k % N) + d + N) % N]! : from[(k + d * N + N * N) % (N * N)]!;
  relief = from.map((_, k) => at(k, -2) * 0.0625 + at(k, -1) * 0.25 + at(k, 0) * 0.375 + at(k, 1) * 0.25 + at(k, 2) * 0.0625);
}
/** A slope of 1 is this much relief over a texel. */
const SLOPE = 0.16;
const byte = (v: number): number => Math.max(0, Math.min(255, Math.round(v * 255)));
const stride = 1 + N * 3, rows = Buffer.alloc(N * stride);
for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
  const at = (x: number, y: number): number => relief[((y + N) % N) * N + (x + N) % N]!, o = j * stride + 1 + i * 3;
  rows[o] = byte(order[j * N + i]!);
  rows[o + 1] = byte(0.5 + (at(i + 1, j) - at(i - 1, j)) / 2 / SLOPE / 2);
  rows[o + 2] = byte(0.5 + (at(i, j + 1) - at(i, j - 1)) / 2 / SLOPE / 2);
}
const table = Uint32Array.from({ length: 256 }, (_, i) => { let c = i; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; return c >>> 0; });
const chunk = (type: string, data: Buffer): Buffer => {
  const body = Buffer.concat([Buffer.from(type, "ascii"), data]), head = Buffer.alloc(4), tail = Buffer.alloc(4);
  let crc = 0xffffffff;
  for (const value of body) crc = table[(crc ^ value) & 255]! ^ (crc >>> 8);
  head.writeUInt32BE(data.length); tail.writeUInt32BE((crc ^ 0xffffffff) >>> 0);
  return Buffer.concat([head, body, tail]);
};
const header = Buffer.alloc(13);
header.writeUInt32BE(N, 0); header.writeUInt32BE(N, 4); header[8] = 8; header[9] = 2;
const file = new URL("../src/render/water/river-foam.png", import.meta.url);
writeFileSync(file, Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk("IHDR", header), chunk("IDAT", deflateSync(rows, { level: 9 })), chunk("IEND", Buffer.alloc(0))]));
console.log(`wrote ${file.pathname}`);
