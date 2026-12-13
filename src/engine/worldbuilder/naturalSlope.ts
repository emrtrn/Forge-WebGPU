// Natural Hills v1. All distances are in metres. The temporary grids are
// discarded after the build, never part of the brief or of the runtime terrain.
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
export function shapeHills(brief: WorldBrief, ground: BriefTerrain, geology: TerrainGeology, log: HillFeatures): BriefTerrain {
  const grid = geologyLattice(brief);
  const { x0, z0 } = grid;
  // Cap only the drainage analysis. Large worlds interpolate its offsets
  // onto the same 2 m vertices, with full-resolution clearance at the end.
  const stride = Math.max(1, Math.ceil(grid.lastI / 2048));
  const step = grid.spacing * stride, lastI = grid.lastI / stride, lastJ = grid.lastJ / stride;
  if (lastI !== lastJ || !Number.isInteger(lastI) || grid.spacing !== 2 || geology.offset ||
    geology.selection.generatorVersion !== 5) throw Error("Natural terrain requires a square 2 m grid and v5 geology");
  const clearance = createClearance(brief, ground, briefWorldBounds(brief));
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
  // Distance to the original continuous bed. Preserve the samples supporting
  // its triangles even where a tributary or a fan crosses another stem.
  for (const { points } of gullies) for (let i = 1; i < points.length; i++) {
    const [x, z] = points[i - 1]!.at, [u, v] = points[i]!.at, dx = u - x, dz = v - z;
    visit(x, z, 75, (k, a, b) => {
      const t = unit((a * dx + b * dz) / (dx * dx + dz * dz || 1));
      const r = Math.hypot(a - t * dx, b - t * dz);
      distance[k] = Math.min(distance[k]!, r);
      if (r > 32) return;
      const depth = points[i - 1]!.depth * (1 - t) + points[i]!.depth * t;
      const side = Math.sign(b * dx - a * dz);
      const weathering = gradientNoise(X(k) / 35, Z(k) / 35, seed + 48) * side;
      const width = 17 + 13 * weathering + 5 * gradientNoise(X(k) / 14, Z(k) / 14, seed + 5);
      // Broaden alternate banks rather than increasing the depth of the bed.
      banks[k] = Math.max(banks[k]!, depth * (.39 + .33 * weathering) * Math.max(0, 1 - (r / width) ** 2) ** 2);
    });
  }

  // Drain the actual eroded grid. Use the largest incoming catchments to
  // trace side valleys backwards. Reject paths running along the main bed.
  const receiver = new Int32Array(n).fill(-1), source = new Int32Array(n).fill(-1);
  const area = field().fill(step * step), order = [];
  // Follow actual triangle edges so a diagonal never jumps a higher crossing.
  const neighbours = [-w, -w + 1, -1, 1, w - 1, w];
  for (let k = w + 1; k < n - w - 1; k++) {
    if (k % w === 0 || k % w === lastI || distance[k]! < 3) continue;
    let best = 0;
    for (const d of neighbours) {
      const grade = (height[k]! - height[k + d]!) * (Math.abs(d) === 1 || Math.abs(d) === w ? 1 : Math.SQRT1_2);
      if (grade > best) { best = grade; receiver[k] = k + d; }
    }
    if (best > 0) order.push(k);
  }
  order.sort((a, b) => height[b]! - height[a]!);
  const mouths = [];
  for (const k of order) {
    const j = receiver[k]!;
    area[j]! += area[k]!;
    if (source[j]! < 0 || area[k]! > area[source[j]!]!) source[j] = k;
    if (distance[j]! < 3 && area[k]! >= 160) mouths.push(k);
  }
  log.branches = [];
  for (const mouth of mouths.sort((a, b) => area[b]! - area[a]!)) {
    const x = X(mouth), z = Z(mouth);
    if (log.branches.some(({ path }) => Math.hypot(path[0]![0] - x, path[0]![1] - z) < 26)) continue;
    const path = [receiver[mouth]!];
    let length = 0;
    for (let k = mouth; k >= 0 && length < 58 && clearance(X(k), Z(k)) > 12; k = source[k]!) {
      length += Math.hypot(X(k) - X(receiver[k]!), Z(k) - Z(receiver[k]!));
      path.push(k);
    }
    if (length < 26 || distance[path.at(-1)!]! < length * .44 || height[path.at(-1)!]! - height[mouth]! < 2) continue;
    const depth = Math.min(2.25, .95 + Math.sqrt(area[mouth]!) / 34);
    const width = 8 + 6 * random(mouth, 12);
    log.branches.push({ area: area[mouth]!, path: path.map(k => [X(k), Z(k)]) });
    let previous = height[path[0]!]!;
    for (let i = 1; i < path.length; i++) {
      const k = path[i]!, t = i / path.length;
      const radius = width * (1.3 - .63 * t);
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

  // Search for convex noses and divergent flows across the contour. A broad
  // slope gives a longer spur. One concave flank fades into a sheltered hollow.
  const noses = [];
  const span = Math.max(1, Math.round(10 / step));
  const radius = 16 / step;
  for (let k = 10 * w; k < n - 10 * w; k++) {
    if (k % w < 10 || k % w > lastI - 10 || random(k, 2) > .065 || distance[k]! < 13) continue;
    const x = X(k), z = Z(k);
    if (clearance(x, z) < 16) continue;
    const dx = (height[k - span]! - height[k + span]!) / (2 * span * step), dz = (height[k - span * w]! - height[k + span * w]!) / (2 * span * step);
    const grade = Math.hypot(dx, dz);
    if (grade < .065 || grade > .48) continue;
    const u = dx / grade, v = dz / grade, d = Math.round(u * radius) * w - Math.round(v * radius);
    const crown = height[k]! - (height[k + d]! + height[k - d]!) / 2;
    const exposure = ease((72 - distance[k]!) / 52);
    const score = (grade + .07) * (.45 + unit(crown / 1.7) + exposure) * (.6 + random(k, 3));
    if (score > .3) noses.push({ x, z, k, u, v, score, crown, exposure });
  }
  const chosen: { x: number; z: number; width: number }[] = [];
  for (const nose of noses.sort((a, b) => b.score - a.score)) {
    const { x, z, k, u, v, crown, exposure } = nose;
    const width = 12 + random(k, 4) * 10 - 3 * unit(crown / 2);
    if (chosen.some(p => Math.hypot(p.x - x, p.z - z) < width + p.width + 6)) continue;
    chosen.push({ x, z, width });
    const length = 24 + random(k, 5) * 12;
    const side = random(k, 6) < .5 ? -1 : 1;
    const rise = (1.25 + 1.65 * random(k, 7)) * (.72 + .44 * exposure);
    visit(x, z, 55, (j, a, b) => {
      const t = (a * u + b * v) / length;
      if (Math.abs(t) >= 1) return;
      const bend = 6 * t * t + 5 * gradientNoise(X(j) / 22, Z(j) / 22, seed + 37);
      const q = ((b * u - a * v) * side - bend) / (width * (1 - .24 * t));
      const nose = Math.max(0, 1 - (q / (q < 0 ? 1.38 : .85)) ** 2) ** 2;
      const bowl = Math.max(0, 1 - ((q - .97) / 1.13) ** 2) ** 2;
      const rib = Math.max(0, 1 - ((q + .82 - .45 * t) / .48) ** 2) ** 2;
      const split = gradientNoise(X(j) / 15, Z(j) / 15, seed + 84);
      const ledge = ease((.24 - q - .5 * t + .7 * split) / .45);
      const notch = Math.max(0, 1 - ((t + .32 * q + .35 * split) / .3) ** 2) ** 2;
      delta[j]! += rise * ((.88 + .47 * ledge + .6 * split - .38 * notch) * nose - .49 * bowl + .46 * rib) * (1 - t * t) ** 2;
    });
  }
  log.shoulders = chosen.length;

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
      const t = (dx * u + dz * v + 18) / 46;
      if (t <= 0 || t >= 1) return;
      const q = (dz * u - dx * v) / (halfWidth * .9 + 20 * t);
      const skirt = Math.max(0, 1 - q * q) ** 2 * ease((Math.abs(q) - .08) / .49);
      delta[k]! += amount * skirt * ease(t * 2.8) * ease((1 - t) * 1.9) * (1 + .42 * gradientNoise(X(k) / 20, Z(k) / 20, seed + 75));
    });
  }
  for (let k = 0; k < n; k++) {
    const bank = ease((distance[k]! - 3) / 10);
    const toe = banks[k]! * ease((distance[k]! - 3) / 5);
    const flank = 4 * Math.tanh(delta[k]! / 4) * bank - toe;
    const cut = mass[k]! ? incision[k]! / mass[k]! * ease((distance[k]! - 3) / 4) : 0;
    delta[k] = (flank * (1 - branchWeight[k]!) - cut * branchWeight[k]!) * ease(clearance(X(k), Z(k)) / 12);
  }
  // The surrounding slope interpolates between bed samples. Keep those samples
  // exact and relax the adjacent ring to avoid a sawtooth along diagonal cuts.
  for (const [k, cut] of bed) delta[k] = -cut;
  const before = delta.slice();
  for (let k = w + 1; k < n - w - 1; k++) {
    if (!branchWeight[k]! || bed.has(k) || distance[k]! <= 3 || clearance(X(k), Z(k)) <= 0) continue;
    delta[k] = (4 * before[k]! + before[k - 1]! + before[k + 1]! + before[k - w]! + before[k + w]!) / 8;
  }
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
