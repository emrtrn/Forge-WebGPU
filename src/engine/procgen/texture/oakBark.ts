import { createStream, streamSeed } from "../random.ts";
import { periodicFbm2 } from "./tileNoise.ts";

export interface OakBarkParams {
  grooveWidth: number;
  grooveDepth: number;
  fiberDensity: number;
  wear: number;
  scarFrequency: number;
  lichenCoverage: number;
}

const sat = (value: number): number => Math.max(0, Math.min(1, value));
const smooth = (low: number, high: number, value: number): number => {
  const t = sat((value - low) / (high - low));
  return t * t * (3 - 2 * t);
};
const wrap = (index: number, count: number): number => ((index % count) + count) % count;
const wrapDelta = (delta: number): number => delta - Math.round(delta);

/** A staggered cell lattice in bark space. The two closest sites define the local crack. */
function plateCracks(seed: number) {
  // The oak material's UV tiling scales both the plates and their detail together.
  const columns = 13, rows = 9;
  const random = createStream(seed, "surface/oak/plates");
  const sites = Array.from({ length: columns * rows }, () => [random.range(0.19, 0.81), random.range(0.19, 0.81)] as const);
  return (u: number, v: number): number => {
    const x = u * columns, y = v * rows;
    const column = Math.floor(x), row = Math.floor(y);
    let first = Infinity, second = Infinity;
    for (let j = row - 1; j <= row + 1; j++) {
      const offset = wrap(j, rows) * columns;
      for (let i = column - 1; i <= column + 1; i++) {
        const [sx, sy] = sites[offset + wrap(i, columns)]!;
        const dx = x - (i + sx), dy = y - (j + sy);
        const squared = dx * dx + dy * dy;
        if (squared < first) {
          second = first;
          first = squared;
        } else if (squared < second) {
          second = squared;
        }
      }
    }
    return Math.sqrt(second) - Math.sqrt(first);
  };
}

/** A continuous periodic field. Both candidate sizes sample it in UV space. */
export function oakBarkSampler(seed: number, params: OakBarkParams) {
  const cracks = plateCracks(seed);
  const warpSeed = streamSeed(seed, "surface/oak/warp");
  const grainSeed = streamSeed(seed, "surface/oak/grain");
  const fiberSeed = streamSeed(seed, "surface/oak/fibers");
  const flakeSeed = streamSeed(seed, "surface/oak/flakes");
  const lichenSeed = streamSeed(seed, "surface/oak/lichen");
  const random = createStream(seed, "surface/oak/scars");
  const scars = Array.from({ length: params.scarFrequency }, (_, index) => ({
    u: random.next(), v: (index + random.range(0.2, 0.8)) / params.scarFrequency,
    radiusU: random.range(0.018, 0.032), radiusV: random.range(0.018, 0.035),
  }));
  const noise = (u: number, v: number, columns: number, rows: number, salt: number, octaves = 2) =>
    periodicFbm2(u * columns, v * rows, columns, octaves, 2, 0.46, salt, rows);

  return (u: number, v: number) => {
    const grain = noise(u, v, 9, 5, grainSeed, 3);
    const flakes = noise(u, v, 34, 39, flakeSeed);
    let bend = 0, lip = 0, scar = 0;
    for (const mark of scars) {
      const du = wrapDelta(u - mark.u) / mark.radiusU;
      const dv = wrapDelta(v - mark.v) / mark.radiusV;
      if (Math.abs(du) > 2.3 || Math.abs(dv) > 2.3) continue;
      const distance = Math.hypot(du, dv);
      bend += mark.radiusU * du * (1 - smooth(0.55, 2.3, distance)) * 0.85;
      const irregular = distance + 0.38 * flakes;
      lip = Math.max(lip, smooth(0.46, 0.75, irregular) * (1 - smooth(0.88, 1.2, irregular)));
      scar = Math.max(scar, 1 - smooth(0.21, 0.75, irregular));
    }
    const x = u + 0.065 * noise(u, v, 4, 5, warpSeed) + bend;
    const y = v + 0.09 * noise(u, v, 8, 5, warpSeed + 1);
    const distance = cracks(x, y);
    const width = params.grooveWidth * (1 + 0.65 * grain + 0.35 * flakes);
    const groove = 1 - smooth(width * 0.19, width, distance);
    const shoulder = smooth(width * 0.5, width * 1.3, distance) * (1 - smooth(width * 1.3, width * 3, distance));
    const fiber = noise(x + 0.009 * flakes, y, params.fiberDensity, 20, fiberSeed, 1);
    const split = (1 - smooth(0.02, 0.14, Math.abs(fiber + 0.33 * flakes))) * smooth(0.05, 0.33, flakes) * (1 - groove);
    const wear = params.wear * shoulder * smooth(-0.35, 0.25, flakes + grain);
    const lichenField = noise(u, v, 8, 10, lichenSeed, 3) + 0.32 * flakes + 0.13 * fiber;
    const threshold = 0.46 - 0.57 * params.lichenCoverage;
    const lichen = smooth(threshold, threshold + 0.12, lichenField) * sat(params.lichenCoverage * 4) * (1 - 0.87 * groove);
    const cavity = sat(groove * params.grooveDepth + 0.45 * scar);
    const height = sat(0.63 - 0.57 * cavity + 0.20 * grain + 0.15 * flakes
      + (0.15 - 0.07 * wear) * fiber - 0.052 * split + 0.09 * lip + 0.032 * lichen);
    const tone = sat(0.55 + 0.32 * grain + 0.23 * flakes + 0.15 * fiber - 0.33 * cavity - 0.075 * split + 0.10 * lip);
    return { height, cavity, wear, lichen, tone };
  };
}
