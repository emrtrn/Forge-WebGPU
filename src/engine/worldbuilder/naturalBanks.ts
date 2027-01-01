import type { GeologyGully } from "../terrain/terrainGeology.ts";
import { gradientNoise } from "./noise.ts";
import { unit } from "./geologyLandformMath.ts";

interface Leg {
  x: number; z: number; dx: number; dz: number; divisor: number; start: number; end: number;
}
interface Run {
  left: number; right: number; top: number; bottom: number; legs: Leg[];
}

// Keep the original 75 m square around the start of each segment, including
// for long segments in saved plans. Beyond 72 m every distance fade is zero.
const WINDOW = 75;
const TILE = 32;
const RUN = 8;

export function indexBeds(
  gullies: readonly GeologyGully[], seed: number, x0: number, z0: number, w: number, step: number,
  distance: Float32Array, banks: Float32Array,
) {
  if (!gullies.length) return () => {};
  const cols = Math.floor((w - 1) * step / TILE) + 1;
  const tiles: Run[][] = Array.from({ length: cols * cols }, () => []);
  const tile = (a: number) => Math.max(0, Math.min(cols - 1, Math.floor(a / TILE)));
  for (const { points } of gullies) {
    for (let first = 1; first < points.length; first += RUN) {
      const legs: Leg[] = [];
      let left = Infinity, top = Infinity, right = -Infinity, bottom = -Infinity;
      for (let i = first; i < Math.min(points.length, first + RUN); i++) {
        const a = points[i - 1]!, b = points[i]!;
        const [x, z] = a.at, [u, v] = b.at, dx = u - x, dz = v - z;
        const divisor = dx * dx + dz * dz || 1;
        legs.push({ x, z, dx, dz, divisor, start: a.depth, end: b.depth });
        left = Math.min(left, x, u);
        right = Math.max(right, x, u);
        top = Math.min(top, z, v);
        bottom = Math.max(bottom, z, v);
        // The drainage graph needs every bed cell but no bank widths.
        const lo = Math.max(0, Math.ceil((Math.max(x - WINDOW, Math.min(x, u) - 3) - x0) / step));
        const hi = Math.min(w - 1, Math.floor((Math.min(x + WINDOW, Math.max(x, u) + 3) - x0) / step));
        const from = Math.max(0, Math.ceil((Math.max(z - WINDOW, Math.min(z, v) - 3) - z0) / step));
        const to = Math.min(w - 1, Math.floor((Math.min(z + WINDOW, Math.max(z, v) + 3) - z0) / step));
        for (let j = from; j <= to; j++) for (let col = lo; col <= hi; col++) {
          const ax = x0 + col * step - x, az = z0 + j * step - z;
          const t = unit((ax * dx + az * dz) / divisor);
          const r = Math.hypot(ax - t * dx, az - t * dz);
          const k = j * w + col;
          if (r < distance[k]!) distance[k] = r;
        }
      }
      const run = { left, top, right, bottom, legs };
      for (let j = tile(top - z0 - WINDOW); j <= tile(bottom - z0 + WINDOW); j++)
        for (let i = tile(left - x0 - WINDOW); i <= tile(right - x0 + WINDOW); i++) tiles[j * cols + i]!.push(run);
    }
  }
  return (k: number, reach: number, bank: boolean) => {
    const col = k % w, row = Math.floor(k / w);
    const nearby = tiles[Math.floor(row * step / TILE) * cols + Math.floor(col * step / TILE)]!;
    if (!nearby.length) return;
    const x = x0 + col * step, z = z0 + row * step;
    let nearest = distance[k]!, widest = 0, weather = 0, noise = 0, sampled = false;
    for (let i = 0; i < nearby.length; i++) {
      const run = nearby[i]!;
      const ex = Math.max(0, run.left - x, x - run.right), ez = Math.max(0, run.top - z, z - run.bottom);
      const limit = bank ? reach : Math.min(nearest, reach);
      if (ex * ex + ez * ez > limit * limit + 1e-8) continue;
      for (let j = 0; j < run.legs.length; j++) {
        const line = run.legs[j]!, { dx, dz } = line;
        const a = x - line.x, b = z - line.z;
        if (Math.abs(a) > WINDOW || Math.abs(b) > WINDOW) continue;
        const t = unit((a * dx + b * dz) / line.divisor);
        const du = a - t * dx, dv = b - t * dz;
        const d2 = du * du + dv * dv;
        if (d2 > limit * limit + 1e-8) continue;
        const r = Math.hypot(du, dv);
        nearest = Math.min(nearest, r);
        if (!bank || r > 32) continue;
        if (!sampled) {
          weather = gradientNoise(x / 35, z / 35, seed + 48);
          noise = gradientNoise(x / 14, z / 14, seed + 5);
          sampled = true;
        }
        const weathering = weather * Math.sign(b * dx - a * dz);
        const width = 17 + 13 * weathering + 5 * noise;
        const depth = line.start * (1 - t) + line.end * t;
        widest = Math.max(widest, depth * (.39 + .33 * weathering) * Math.max(0, 1 - (r / width) ** 2) ** 2);
      }
    }
    distance[k] = nearest;
    if (bank) banks[k] = widest;
  };
}
