/**
 * A river's habitat as a coloured grid for the editor (PRE-01 / PRE-02): the right bank ochre and the left bank
 * green (darker on steeper ground, faint past the bank band), water cyan to blue with depth, waterfalls white,
 * reaches where two levels meet orange, ground or water nobody can vouch for red. Arrows lie on the water along
 * the flow, longer where it is faster.
 */
import { finishWork } from "../../work/cooperativeWork.ts";
import { RIVER_PATCH_SIZE, RiverHabitatFlag, type RiverHabitatPatch } from "./riverHabitat.ts";
import type { RiverHabitatSet } from "./riverHabitatSet.ts";

export interface RiverHabitatGrid {
  readonly positions: Float32Array;
  readonly colors: Float32Array;
  readonly alphas: Float32Array;
  readonly indices: Uint32Array;
}

export type Rgb = readonly [number, number, number];
const RIGHT: Rgb = [0.85, 0.62, 0.18], LEFT: Rgb = [0.35, 0.75, 0.25];
const SHALLOW: Rgb = [0.25, 0.9, 0.9], DEEP: Rgb = [0.12, 0.25, 0.9];
const FALL: Rgb = [0.95, 0.95, 1], CONTESTED: Rgb = [1, 0.5, 0.05], UNKNOWN: Rgb = [0.95, 0.1, 0.1], ARROW: Rgb = [1, 1, 1];
/** Water this deep (m) is the deepest blue. */
const DEEP_WATER = 2;
/** Above the ground or the water, metres. */
const LIFT = 0.08;
/** An arrow every this many metres. */
const ARROW_STEP = 4;
const STRIDE = RIVER_PATCH_SIZE + 1, NO_CHAIN = 0xffff;
const { wet, unknown, fall, contested } = RiverHabitatFlag;

function slopeDegrees({ ground }: RiverHabitatPatch, x: number, z: number): number {
  const along = (a: number, b: number): number => {
    const rise = ground[b]! - ground[a]!;
    return Number.isFinite(rise) ? rise : 0;
  };
  const x0 = Math.max(0, x - 1), x1 = Math.min(RIVER_PATCH_SIZE, x + 1), z0 = Math.max(0, z - 1), z1 = Math.min(RIVER_PATCH_SIZE, z + 1);
  return Math.atan(Math.hypot(along(z * STRIDE + x0, z * STRIDE + x1) / (x1 - x0), along(z0 * STRIDE + x, z1 * STRIDE + x) / (z1 - z0))) * 180 / Math.PI;
}

function besideWater(patch: RiverHabitatPatch, x: number, z: number): boolean {
  for (let dz = -1; dz <= 1; dz += 1) for (let dx = -1; dx <= 1; dx += 1) {
    const nx = x + dx, nz = z + dz;
    if (nx >= 0 && nz >= 0 && nx < STRIDE && nz < STRIDE && patch.flags[nz * STRIDE + nx]! & wet) return true;
  }
  return false;
}

/** The colour and opacity of one vertex. */
export function riverHabitatColor(patch: RiverHabitatPatch, x: number, z: number, bankWidth: number): { color: Rgb; alpha: number } {
  const i = z * STRIDE + x, flags = patch.flags[i]!;
  // Ground out of the river's reach is unknown too: only what touches the river is worth a warning.
  if (flags & unknown) return { color: UNKNOWN, alpha: patch.chain[i] !== NO_CHAIN || besideWater(patch, x, z) ? 0.6 : 0 };
  if (flags & contested) return { color: CONTESTED, alpha: 0.6 };
  if (flags & fall) return { color: FALL, alpha: flags & wet ? 0.6 : 0.3 };
  if (flags & wet) {
    const t = Math.min(1, (patch.level[i]! - patch.ground[i]!) / DEEP_WATER);
    return { color: [0, 1, 2].map((k) => SHALLOW[k]! + (DEEP[k]! - SHALLOW[k]!) * t) as unknown as Rgb, alpha: 0.5 };
  }
  const shade = 1 - 0.7 * slopeDegrees(patch, x, z) / 90, side = patch.lateral[i]! >= 0 ? RIGHT : LEFT;
  return { color: [side[0] * shade, side[1] * shade, side[2] * shade], alpha: -patch.distance[i]! <= bankWidth ? 0.55 : 0.15 };
}

export function riverGridBuilder() {
  const positions: number[] = [], colors: number[] = [], alphas: number[] = [], indices: number[] = [];
  const vertex = (x: number, y: number, z: number, color: Rgb, alpha: number): number => {
    positions.push(x, y, z);
    colors.push(...color);
    return alphas.push(alpha) - 1;
  };
  return {
    vertex, indices, alphas,
    finish(): RiverHabitatGrid {
      return { positions: new Float32Array(positions), colors: new Float32Array(colors), alphas: new Float32Array(alphas), indices: new Uint32Array(indices) };
    },
  };
}

export function* riverGridSteps(set: RiverHabitatSet, bankWidth: number, shade: typeof riverHabitatColor, arrows: boolean) {
  const grid = riverGridBuilder(), { vertex, indices, alphas } = grid;
  for (const patch of set.patches.values()) {
    const base = alphas.length, drawn = new Uint8Array(STRIDE * STRIDE);
    for (let z = 0; z < STRIDE; z += 1) for (let x = 0; x < STRIDE; x += 1) {
      const i = z * STRIDE + x, ground = patch.ground[i]!, level = patch.level[i]!;
      const y = patch.flags[i]! & wet || !Number.isFinite(ground) ? level : ground;
      const known = Number.isFinite(y), { color, alpha } = shade(patch, x, z, bankWidth);
      vertex(patch.minX + x, known ? y + LIFT : 0, patch.minZ + z, color, known ? alpha : 0);
      drawn[i] = !known ? 2 : alpha > 0 ? 1 : 0;
      if (x === RIVER_PATCH_SIZE) yield;
    }
    for (let z = 0; z < RIVER_PATCH_SIZE; z += 1) for (let x = 0; x < RIVER_PATCH_SIZE; x += 1) {
      const a = z * STRIDE + x, b = a + 1, c = a + STRIDE, d = c + 1;
      const corners = [drawn[a]!, drawn[b]!, drawn[c]!, drawn[d]!];
      // A corner without a height has nowhere to lie.
      if (corners.includes(2) || !corners.includes(1)) continue;
      indices.push(base + a, base + c, base + b, base + b, base + c, base + d);
    }
    if (!arrows) continue;
    for (let z = ARROW_STEP / 2; z < RIVER_PATCH_SIZE; z += ARROW_STEP) for (let x = ARROW_STEP / 2; x < RIVER_PATCH_SIZE; x += ARROW_STEP) {
      const i = z * STRIDE + x, fx = patch.flowX[i]!, fz = patch.flowZ[i]!;
      if (!(patch.flags[i]! & wet) || patch.flags[i]! & unknown || Math.hypot(fx, fz) < 0.5) continue;
      const reach = 0.8 * Math.min(1.8, Math.max(0.5, patch.multiplier[i]!)), half = 0.28;
      const px = patch.minX + x, pz = patch.minZ + z, y = patch.level[i]! + 2 * LIFT;
      const tip = vertex(px + fx * reach, y, pz + fz * reach, ARROW, 0.9);
      const left = vertex(px - fx * reach + fz * half, y, pz - fz * reach - fx * half, ARROW, 0.9);
      const right = vertex(px - fx * reach - fz * half, y, pz - fz * reach + fx * half, ARROW, 0.9);
      indices.push(tip, left, right);
    }
  }
  return grid.finish();
}

export function riverHabitatGrid(set: RiverHabitatSet, bankWidth: number): RiverHabitatGrid {
  return finishWork(riverGridSteps(set, bankWidth, riverHabitatColor, true));
}
