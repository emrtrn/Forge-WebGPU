import { RIVER_PATCH_SIZE as SIZE, RiverHabitatFlag, type RiverHabitatPatch } from "./riverHabitat.ts";
import { riverBend, type RiverHabitatSet } from "./riverHabitatSet.ts";

const { unknown, fall, contested } = RiverHabitatFlag;
const excluded = unknown | fall | contested;
const stride = SIZE + 1;

function ramp(lo: number, hi: number, value: number) {
  const t = Math.max(0, Math.min(1, (value - lo) / (hi - lo)));
  return t * t * (3 - 2 * t);
}

/** Signed coverage at the habitat vertices. A point bar tapers into the shallows;
 * the cut extends up the opposite bank, behind the exposed roots. Metres relative
 * to the local waterline, including on the dry side of a sloping reach. */
export function riverBankWeight(p: RiverHabitatPatch, i: number, bankWidth: number): number {
  const d = p.distance[i]!, height = p.ground[i]! - p.level[i]!;
  if (p.flags[i]! & excluded || !(bankWidth > 0 && d > -bankWidth && d < 3 && height > -0.5 && height < 2.2)) return 0;
  const width = p.width[i]!, bend = riverBend(width, p.curvature[i]!, p.lateral[i]!);
  const strength = ramp(0.08, 0.46, Math.abs(bend));
  if (!strength) return 0;
  if (bend > 0) {
    const reach = Math.min(bankWidth, 3.5, width * 0.38) * (0.45 + 0.55 * strength);
    return strength * (1 - ramp(reach * 0.55, reach, -d)) * (1 - ramp(0.7, Math.min(3, width * 0.24 + 0.7), d))
      * ramp(-0.5, -0.12, height) * (1 - ramp(0.32, 0.8, height));
  }
  const reach = Math.min(bankWidth, 4.5);
  return -strength * (1 - ramp(reach * 0.45, reach, -d)) * ramp(-0.12, 0.12, height)
    * (1 - ramp(1.25, 2.2, height)) * (1 - ramp(0, 0.45, d));
}

/** One texel per metre cell, its four corners in RGBA. A patch address of zero
 * means absent. No interpolation across holes, waterfalls or unrelated reaches. */
export function* riverBankSteps(set: RiverHabitatSet, bankWidth: number) {
  const active: { x: number; z: number; cells: Float32Array }[] = [];
  let x0 = Infinity, z0 = Infinity, x1 = -Infinity, z1 = -Infinity;
  const w = new Float32Array(stride ** 2);
  for (const p of set.patches.values()) {
    yield;
    for (let i = 0; i < w.length; i++) w[i] = riverBankWeight(p, i, bankWidth);
    let cells: Float32Array | undefined;
    for (let z = 0; z < SIZE; z++) for (let x = 0; x < SIZE; x++) {
      const a = z * stride + x, b = a + 1, c = a + stride, d = c + 1;
      if (!(w[a] || w[b] || w[c] || w[d])) continue;
      if ((p.flags[a]! | p.flags[b]! | p.flags[c]! | p.flags[d]!) & excluded
        || p.chain[a] !== p.chain[b] || p.chain[a] !== p.chain[c] || p.chain[a] !== p.chain[d]) continue;
      cells ??= new Float32Array(SIZE * SIZE * 4);
      const base = (z * SIZE + x) * 4;
      cells[base] = w[a]!; cells[base + 1] = w[b]!;
      cells[base + 2] = w[c]!; cells[base + 3] = w[d]!;
    }
    if (!cells) continue;
    const x = p.minX / SIZE, z = p.minZ / SIZE;
    active.push({ x, z, cells });
    x0 = Math.min(x0, x); z0 = Math.min(z0, z);
    x1 = Math.max(x1, x); z1 = Math.max(z1, z);
  }
  if (!active.length) return null;
  const nx = x1 - x0 + 1, nz = z1 - z0 + 1;
  // Only the coarse directory spans the bounds. Keep even a disconnected spline bounded.
  if (nx * nz > 1024 * 1024) throw new Error("River bank patch directory too large");
  const directory = new Float32Array(Math.ceil(nx * nz / 4) * 4);
  active.forEach(({ x, z }, i) => { directory[(z - z0) * nx + x - x0] = i + 1; });
  return { minX: x0 * SIZE, minZ: z0 * SIZE, nx, nz, directory, patches: active.map(p => p.cells) };
}
