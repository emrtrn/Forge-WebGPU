// Natural Hills v1. All distances are in metres. The temporary grids are
// discarded after the build, never part of the brief or of the runtime terrain.
import { indexBeds } from "./naturalBanks.ts";
import { createClearance } from "./geologyLandforms.ts";
import { geologyLattice } from "./geologyLattice.ts";
import { smoothstep as ease, unit } from "./geologyLandformMath.ts";
import { geologyHash, gradientNoise } from "./noise.ts";
import { briefWorldBounds } from "./worldBrief.ts";

import type { BriefTerrain } from "./briefTerrain.ts";
import type { WorldBrief } from "./worldBrief.ts";
import type { TerrainGeology } from "../terrain/terrainGeology.ts";
import type { WorldPoint } from "./normalize.ts";

export interface HillFeatures {
  shoulders: number;
  branches: { area: number; path: WorldPoint[] }[];
  fans: WorldPoint[];
}
/** Positions at which the final interpolated surface will be read. */
export type HillSamples = (mark: (x: number, z: number) => void) => void;

export function shapeHills(brief: WorldBrief, ground: BriefTerrain, geology: TerrainGeology, log: HillFeatures, samples?: HillSamples): BriefTerrain {
  const grid = geologyLattice(brief);
  const { x0, z0 } = grid;
  // Cap only the drainage analysis. Large worlds interpolate its offsets
  // onto the same 2 m vertices, with full-resolution clearance at the end.
  const stride = Math.max(1, Math.ceil(grid.lastI / 2048));
  const step = grid.spacing * stride, lastI = grid.lastI / stride, lastJ = grid.lastJ / stride;
  if (lastI !== lastJ || !Number.isInteger(lastI) || grid.spacing !== 2 || geology.offset ||
    geology.selection.generatorVersion !== 5) throw Error("Natural terrain requires a square 2 m grid and v5 geology");
  const clearance = createClearance(brief, ground, briefWorldBounds(brief), 16);
  const w = lastI + 1, n = w * (lastJ + 1), seed = geology.seed;
  const X = (k: number) => x0 + step * (k % w), Z = (k: number) => z0 + step * Math.floor(k / w);
  const random = (k: number, channel: number) => geologyHash(seed, k % w, Math.floor(k / w), channel) / 2 ** 32;
  const field = () => new Float32Array(n);
  const height = field(), distance = field().fill(1000), delta = field(), incision = field();
  const banks = field(), branchWeight = field(), mass = field(), bed = new Map<number, number>();
  for (let k = 0; k < n; k++) height[k] = ground.height(X(k), Z(k));
  function visit(x: number, z: number, radius: number, draw: (k: number, x: number, z: number) => void) {
    const left = Math.max(0, Math.ceil((x - radius - x0) / step)), right = Math.min(lastI, Math.floor((x + radius - x0) / step));
    const top = Math.max(0, Math.ceil((z - radius - z0) / step)), bottom = Math.min(lastJ, Math.floor((z + radius - z0) / step));
    for (let j = top; j <= bottom; j++) for (let i = left; i <= right; i++)
      draw(j * w + i, x0 + i * step - x, z0 + j * step - z);
  }
  const gullies = (geology.landforms ?? []).filter(f => f.kind === "gully");
  // Only the 3 m core participates in flow routing. Query longer distances
  // later, at branch vertices, shoulder candidates and bank samples.
  const sampleBed = indexBeds(gullies, seed, x0, z0, w, step, distance, banks);

  // Drain the actual eroded grid. Use the largest incoming catchments to
  // trace side valleys backwards. Reject paths running along the main bed.
  const receiver = new Int32Array(n).fill(-1), source = new Int32Array(n).fill(-1);
  const area = field().fill(step * step);
  const incoming = new Uint8Array(n);
  // Follow actual triangle edges so a diagonal never jumps a higher crossing.
  const neighbours = [-w, -w + 1, -1, 1, w - 1, w];
  // Without a main bed no tributary can be selected.
  for (let k = w + 1; gullies.length && k < n - w - 1; k++) {
    if (k % w === 0 || k % w === lastI || distance[k]! < 3) continue;
    let best = 0;
    for (let i = 0; i < 6; i++) {
      const d = neighbours[i]!;
      const grade = (height[k]! - height[k + d]!) * (i === 1 || i === 4 ? Math.SQRT1_2 : 1);
      if (grade > best) { best = grade; receiver[k] = k + d; }
    }
    if (best > 0) incoming[receiver[k]!]!++;
  }
  // Strictly downhill edges form a DAG. Accumulate once the last upstream
  // cell has arrived. With power-of-two steps, Float32 holds every area
  // exactly (at most 2049 * 2049 cells). For other authored spacings add
  // the incoming areas in the old order to preserve rounding.
  // Preserve the old stable descending-height order on every tie.
  const exactArea = (stride & (stride - 1)) === 0;
  const upstream: number[] = [];
  const higher = (a: number, b: number) => height[b]! - height[a]! || a - b;
  const mouths: number[] = [];
  for (let start = w + 1; gullies.length && start < n - w - 1; start++) {
    if (incoming[start] || receiver[start]! < 0) continue;
    let k = start;
    while (receiver[k]! >= 0) {
      const j = receiver[k]!, other = source[j]!;
      if (exactArea) area[j]! += area[k]!;
      if (other < 0 || area[k]! > area[other]! || (area[k] === area[other] &&
        (height[k]! > height[other]! || (height[k] === height[other] && k < other)))) source[j] = k;
      if (distance[j]! < 3 && area[k]! >= 160) mouths.push(k);
      if (--incoming[j]! > 0) break;
      if (!exactArea) {
        upstream.length = 0;
        for (const d of neighbours) if (receiver[j + d] === j) upstream.push(j + d);
        for (const p of upstream.sort(higher)) area[j]! += area[p]!;
      }
      // Mark consumed nodes so a later start cannot process them again.
      incoming[j] = 1;
      k = j;
    }
  }
  log.branches = [];
  const mouthCols = Math.ceil(lastI * step / 26) + 2;
  const outlets = new Map<number, number[]>();
  function hasOutlet(cell: number, x: number, z: number): boolean {
    for (let row = cell - mouthCols; row <= cell + mouthCols; row += mouthCols) {
      for (let i = row - 1; i <= row + 1; i++) {
        if (outlets.get(i)?.some(k => (X(k) - x) ** 2 + (Z(k) - z) ** 2 < 26 ** 2)) return true;
      }
    }
    return false;
  }
  const outletCell = (x: number, z: number) => Math.floor((z - z0) / 26) * mouthCols + Math.floor((x - x0) / 26);
  for (const mouth of mouths.sort((a, b) => area[b]! - area[a]! || higher(a, b))) {
    const x = X(mouth), z = Z(mouth);
    if (hasOutlet(outletCell(x, z), x, z)) continue;
    const path = [receiver[mouth]!];
    let length = 0;
    for (let k = mouth; k >= 0 && length < 58 && clearance(X(k), Z(k)) > 12; k = source[k]!) {
      length += Math.hypot(X(k) - X(receiver[k]!), Z(k) - Z(receiver[k]!));
      path.push(k);
    }
    if (length < 26 || height[path.at(-1)!]! - height[mouth]! < 2) continue;
    const end = path.at(-1)!;
    sampleBed(end, Math.min(72, length * .44 + 1), false);
    if (distance[end]! < length * .44) continue;
    const outlet = path[0]!, key = outletCell(X(outlet), Z(outlet));
    const group = outlets.get(key) ?? [];
    group.push(outlet);
    outlets.set(key, group);
    const depth = Math.min(2.25, .95 + Math.sqrt(area[mouth]!) / 34);
    const width = 8 + 6 * random(mouth, 12);
    log.branches.push({ area: area[mouth]!, path: path.map(k => [X(k), Z(k)]) });
    let previous = height[path[0]!]!;
    for (let i = 1; i < path.length; i++) {
      const k = path[i]!, t = i / path.length;
      const radius = width * (1.3 - .63 * t);
      sampleBed(k, 13, false);
      const cut = Math.min(depth * ease((1 - t) * 2.4) * ease((distance[k]! - 3) / 8),
        Math.max(0, height[k]! - previous - .08));
      previous = height[k]! - cut;
      bed.set(k, cut);
      visit(X(k), Z(k), radius, (j, a, b) => {
        const r = (a * a + b * b) / (radius * radius);
        const weight = Math.max(0, 1 - r) ** 2;
        branchWeight[j] = Math.max(branchWeight[j]!, weight);
        mass[j]! += weight ** 3;
        incision[j]! += cut * weight ** 3;
      });
    }
  }

  // Selection and drainage use the whole map. Only rasterise the final
  // offsets needed by this consumer, including the one-ring relaxation.
  const needed = samples && new Uint8Array(n);
  if (samples && needed) {
    samples((x, z) => {
      const a = (x - x0) / step, b = (z - z0) / step, i = Math.floor(a), j = Math.floor(b);
      if (i < 0 || j < 0 || i >= lastI || j >= lastJ) return;
      const k = j * w + i;
      needed[k] = 1;
      if (a !== i) needed[k + 1] = 1;
      if (b !== j) needed[k + w] = 1;
      if (a !== i && b !== j) needed[k + w + 1] = 1;
    });
    for (let k = w + 1; k < n - w - 1; k++) {
      if (needed[k] !== 1 || !branchWeight[k] || bed.has(k)) continue;
      needed[k - 1] ||= 2;
      needed[k + 1] ||= 2;
      needed[k - w] ||= 2;
      needed[k + w] ||= 2;
    }
  }

  // Search for convex noses and divergent flows across the contour. A broad
  // slope gives a longer spur. One concave flank fades into a sheltered hollow.
  const noses = [];
  const span = Math.max(1, Math.round(10 / step));
  const radius = 16 / step;
  for (let k = 10 * w; k < n - 10 * w; k++) {
    if (k % w < 10 || k % w > lastI - 10 || random(k, 2) > .065 || distance[k]! < 13) continue;
    const x = X(k), z = Z(k);
    const dx = (height[k - span]! - height[k + span]!) / (2 * span * step), dz = (height[k - span * w]! - height[k + span * w]!) / (2 * span * step);
    const grade = Math.hypot(dx, dz);
    if (grade < .065 || grade > .48 || clearance(x, z) < 16) continue;
    const u = dx / grade, v = dz / grade, d = Math.round(u * radius) * w - Math.round(v * radius);
    const crown = height[k]! - (height[k + d]! + height[k - d]!) / 2;
    sampleBed(k, 72, false);
    if (distance[k]! < 13) continue;
    const exposure = ease((72 - distance[k]!) / 52);
    const score = (grade + .07) * (.45 + unit(crown / 1.7) + exposure) * (.6 + random(k, 3));
    if (score > .3) noses.push({ x, z, k, u, v, score, crown, exposure });
  }
  // The widest two shoulders plus their gap span 50 m. Only the same or
  // adjacent cells can overlap, even on a 16 km world.
  const cellSize = 50;
  const columns = Math.ceil(lastI * step / cellSize) + 2;
  const chosen = new Map<number, { x: number; z: number; width: number }[]>();
  const overlaps = (cell: number, x: number, z: number, width: number): boolean => {
    for (let row = cell - columns; row <= cell + columns; row += columns) {
      for (let i = row - 1; i <= row + 1; i++) {
        const nearby = chosen.get(i);
        if (nearby?.some(p => Math.hypot(p.x - x, p.z - z) < width + p.width + 6)) return true;
      }
    }
    return false;
  };
  log.shoulders = 0;
  for (const nose of noses.sort((a, b) => b.score - a.score)) {
    const { x, z, k, u, v, crown, exposure } = nose;
    const width = 12 + random(k, 4) * 10 - 3 * unit(crown / 2);
    const cell = Math.floor((z - z0) / cellSize) * columns + Math.floor((x - x0) / cellSize);
    if (overlaps(cell, x, z, width)) continue;
    const nearby = chosen.get(cell) ?? [];
    nearby.push({ x, z, width });
    chosen.set(cell, nearby);
    log.shoulders++;
    const length = 24 + random(k, 5) * 12;
    const side = random(k, 6) < .5 ? -1 : 1;
    const rise = (1.25 + 1.65 * random(k, 7)) * (.72 + .44 * exposure);
    visit(x, z, 55, (j, a, b) => {
      if (needed && !needed[j]) return;
      const t = (a * u + b * v) / length;
      if (Math.abs(t) >= 1) return;
      const bend = 6 * t * t + 5 * gradientNoise(X(j) / 22, Z(j) / 22, seed + 37);
      const q = ((b * u - a * v) * side - bend) / (width * (1 - .24 * t));
      const nose = Math.max(0, 1 - (q / (q < 0 ? 1.38 : .85)) ** 2) ** 2;
      const bowl = Math.max(0, 1 - ((q - .97) / 1.13) ** 2) ** 2;
      const rib = Math.max(0, 1 - ((q + .82 - .45 * t) / .48) ** 2) ** 2;
      if (!nose && !bowl && !rib) return;
      const split = gradientNoise(X(j) / 15, Z(j) / 15, seed + 84);
      const ledge = ease((.24 - q - .5 * t + .7 * split) / .45);
      const notch = Math.max(0, 1 - ((t + .32 * q + .35 * split) / .3) ** 2) ** 2;
      delta[j]! += rise * ((.88 + .47 * ledge + .6 * split - .38 * notch) * nose - .49 * bowl + .46 * rib) * (1 - t * t) ** 2;
    });
  }

  // Only daylight outlets deposit. Spread laterally from the last deep section
  // past the mouth, leaving a low central passage for continued drainage.
  log.fans = [];
  for (const { points } of gullies) {
    if (points.length < 5) continue;
    const { at: [x, z], depth, halfWidth } = points.at(-1)!;
    if (depth > .1) continue;
    const [a, b] = points.at(-5)!.at, len = Math.hypot(x - a, z - b);
    if (len < 5) continue;
    const u = (x - a) / len, v = (z - b) / len;
    const amount = Math.min(1.45, Math.max(...points.map(p => p.depth)) * .34);
    log.fans.push([x, z]);
    visit(x, z, 42, (k, dx, dz) => {
      if (needed && !needed[k]) return;
      const t = (dx * u + dz * v + 18) / 46;
      if (t <= 0 || t >= 1) return;
      const q = (dz * u - dx * v) / (halfWidth * .9 + 20 * t);
      const skirt = Math.max(0, 1 - q * q) ** 2 * ease((Math.abs(q) - .08) / .49);
      delta[k]! += amount * skirt * ease(t * 2.8) * ease((1 - t) * 1.9) * (1 + .42 * gradientNoise(X(k) / 20, Z(k) / 20, seed + 75));
    });
  }
  for (let k = 0; k < n; k++) {
    if (needed && !needed[k]) continue;
    sampleBed(k, 32, true);
    if (!delta[k] && !banks[k] && !mass[k]) continue;
    const bank = ease((distance[k]! - 3) / 10);
    const toe = banks[k]! * ease((distance[k]! - 3) / 5);
    const flank = 4 * Math.tanh(delta[k]! / 4) * bank - toe;
    const cut = mass[k]! ? incision[k]! / mass[k]! * ease((distance[k]! - 3) / 4) : 0;
    delta[k] = (flank * (1 - branchWeight[k]!) - cut * branchWeight[k]!) * ease(clearance(X(k), Z(k)) / 12);
  }
  // The surrounding slope interpolates between bed samples. Keep those samples
  // exact and relax the adjacent ring to avoid a sawtooth along diagonal cuts.
  for (const [k, cut] of bed) delta[k] = -cut;
  // Drainage heights are dead now. Reuse their storage for the relaxation
  // snapshot instead of allocating another full grid.
  const before = height;
  before.set(delta);
  for (let k = w + 1; k < n - w - 1; k++) {
    if ((needed && needed[k] !== 1) || !branchWeight[k]! || bed.has(k) || distance[k]! <= 3 || clearance(X(k), Z(k)) <= 0) continue;
    delta[k] = (4 * before[k]! + before[k - 1]! + before[k + 1]! + before[k - w]! + before[k + w]!) / 8;
  }
  return withHillOffsets(ground, delta, clearance, grid, stride);
}

// Only the offsets and the original terrain are needed after analysis. Keep
// the large temporary drainage fields out of the cached sampler's closure.
function withHillOffsets(
  ground: BriefTerrain, delta: Float32Array, clearance: BriefTerrain["height"],
  grid: ReturnType<typeof geologyLattice>, stride: number,
): BriefTerrain {
  const { x0, z0 } = grid;
  const step = grid.spacing * stride, lastI = grid.lastI / stride, lastJ = grid.lastJ / stride;
  const w = lastI + 1;
  return {
    ...ground, height(x, z) {
      const a = (x - x0) / step, b = (z - z0) / step, i = Math.floor(a), j = Math.floor(b);
      const h = ground.height(x, z);
      if (i < 0 || j < 0 || i >= lastI || j >= lastJ) return h;
      const k = j * w + i, f = a - i, g = b - j;
      const top = (1 - g) * ((1 - f) * delta[k]! + f * delta[k + 1]!);
      const bottom = g * ((1 - f) * delta[k + w]! + f * delta[k + w + 1]!);
      return stride === 1 ? h + top + bottom : h + (top + bottom) * ease(clearance(x, z) / 12);
    }
  };
}
