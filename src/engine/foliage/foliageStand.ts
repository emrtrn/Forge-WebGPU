// A stand (vegetation plan PG5b step 6): several Landscape foliage rules that
// share one grid, so a mixed forest's trees keep their distance from each other
// whatever their species. Rules with the same seed and density walk the same
// hexagonal slots; each rule takes the slots whose pick falls in its share.
//
// - A slot's place and rolls hash from its grid index: a ring cell only asks
//   which slots end inside it, so the layout does not depend on the cell size
//   or the cull distance, and cells meet without a seam.
// - The step follows from the density: counts and shares are exact.
// - `patch` groups species: a slot's pick leans on its patch's (a torn square
//   of that size), so neighbours in the list of shares grow together. Over the
//   world the shares stay.
// - A clustered stand with `oneSpecies` (PG8.5f) picks by cluster instead.
//   With species ranges, the cluster chooses the species and each slot chooses
//   within that species. Without ranges, slots lean on the cluster's pick.

import { foliageCellSeed } from "./foliageHash.ts";
import { makeFoliageRng } from "./foliageRoll.ts";
import { createFoliageClusterField, type FoliageClusterField, type FoliageClusterParams } from "./foliageCluster.ts";

export interface FoliageStandParams {
  /** The rule's slots: those whose pick is in [from, to), 0..1. */
  from: number;
  to: number;
  /** Size of a species patch, metres (0: no patches). */
  patch: number;
  /** If set, the cluster chooses this species range and slots mix within it. */
  speciesFrom?: number;
  speciesTo?: number;
}

/** How far a slot moves off its grid point, in steps: stems under 2.5 m apart stay rare at forest densities. */
const JITTER = 0.8;
/** How much of the list of shares one patch mixes. */
const PATCH_SPREAD = 0.5;
/** How far a patch's edge is torn, in patches. */
const PATCH_TEAR = 0.6;
const PATCH_SALT = 0x5bd1e995;
/** How much of the list of shares one cluster mixes: mostly its own species' prototypes. */
const CLUSTER_SPREAD = 0.05;

export interface StandSlot {
  x: number;
  z: number;
  /** The fixed value a keep fraction is compared with. */
  r: number;
  scaleT: number;
  yawT: number;
  offsetT: number;
}

function clusterSharesPick(pick: number, from: number, to: number): boolean {
  const low = pick - CLUSTER_SPREAD / 2, high = pick + CLUSTER_SPREAD / 2;
  const lowTurn = Math.floor(low), highTurn = Math.floor(high);
  const start = low - lowTurn, end = high - highTurn;
  if (lowTurn === highTurn) return !(end < from || start >= to);
  return !(start >= to || from >= 1) || !(end < from || to <= 0);
}

function clusterSelectsRule(pick: number, stand: FoliageStandParams): boolean {
  return stand.speciesFrom !== undefined && stand.speciesTo !== undefined
    ? pick >= stand.speciesFrom && pick < stand.speciesTo
    : clusterSharesPick(pick, stand.from, stand.to);
}

function clusteredSlotPick(pick: number, roll: number, stand: FoliageStandParams): number {
  if (stand.speciesFrom !== undefined && stand.speciesTo !== undefined) {
    return stand.speciesFrom + roll * (stand.speciesTo - stand.speciesFrom);
  }
  const mixed = pick + (roll - 0.5) * CLUSTER_SPREAD;
  return mixed - Math.floor(mixed);
}

function forEachClusterStandSlot(
  field: FoliageClusterField, seed: number, stand: FoliageStandParams, step: number, rowStep: number,
  minX: number, minZ: number, maxX: number, maxZ: number, visit: (slot: StandSlot) => boolean,
): void {
  const reach = JITTER / 2;
  const accepted: (StandSlot & { i: number; j: number })[] = [];
  field.forEachCluster((gx, gz, cx, cz, extentX, extentZ, clusterPick) => {
    if (!clusterSelectsRule(clusterPick, stand)) return;
    const left = Math.max(minX, cx - extentX), right = Math.min(maxX, cx + extentX);
    const bottom = Math.max(minZ, cz - extentZ), top = Math.min(maxZ, cz + extentZ);
    if (left > right || bottom > top) return;
    const firstRow = Math.floor(bottom / rowStep - 0.5 - reach);
    const lastRow = Math.ceil(top / rowStep - 0.5 + reach);
    for (let j = firstRow; j <= lastRow; j += 1) {
      const shift = (j & 1) * 0.5;
      const firstCol = Math.floor(left / step - shift - 0.5 - reach);
      const lastCol = Math.ceil(right / step - shift - 0.5 + reach);
      for (let i = firstCol; i <= lastCol; i += 1) {
        const rng = makeFoliageRng(foliageCellSeed(seed, i, j));
        const x = (i + shift + 0.5 + (rng() - 0.5) * JITTER) * step;
        const z = (j + 0.5 + (rng() - 0.5) * JITTER) * rowStep;
        if (x < left || x > right || z < bottom || z > top || x >= maxX || z >= maxZ) continue;
        const pick = clusteredSlotPick(clusterPick, rng(), stand);
        if (pick < stand.from || pick >= stand.to) continue;
        if (!(field.strongest(x, z) > 0) || !field.isStrongestCell(gx, gz)) continue;
        accepted.push({ i, j, x, z, r: rng(), scaleT: rng(), yawT: rng(), offsetT: rng() });
      }
    }
  });

  accepted.sort((a, b) => a.j - b.j || a.i - b.i);
  const slot: StandSlot = { x: 0, z: 0, r: 0, scaleT: 0, yawT: 0, offsetT: 0 };
  for (const { x, z, r, scaleT, yawT, offsetT } of accepted) {
    slot.x = x; slot.z = z; slot.r = r; slot.scaleT = scaleT; slot.yawT = yawT; slot.offsetT = offsetT;
    if (!visit(slot)) return;
  }
}

/**
 * The rule's slots that end inside [minX, maxX) × [minZ, maxZ), in row order; `visit` gets one reused object and
 * stops the walk with false. With `species`, a slot's pick is its cluster's (slots outside every cluster are skipped).
 */
export function forEachStandSlot(
  seed: number, density: number, stand: FoliageStandParams,
  minX: number, minZ: number, maxX: number, maxZ: number,
  visit: (slot: StandSlot) => boolean,
  species?: { cluster: FoliageClusterParams; seed: number; field?: FoliageClusterField },
): void {
  const step = Math.sqrt(2 / (Math.sqrt(3) * density)), rowStep = step * Math.sqrt(3) / 2;
  const field = species && (species.field ?? createFoliageClusterField(species.cluster, species.seed, minX, minZ, maxX, maxZ));
  if (field?.canEnumerate) {
    forEachClusterStandSlot(field, seed, stand, step, rowStep, minX, minZ, maxX, maxZ, visit);
    return;
  }
  const reach = JITTER / 2;
  const slot: StandSlot = { x: 0, z: 0, r: 0, scaleT: 0, yawT: 0, offsetT: 0 };
  for (let j = Math.floor(minZ / rowStep - reach - 1); j <= Math.ceil(maxZ / rowStep + reach); j += 1) {
    const shift = (j & 1) * 0.5;
    for (let i = Math.floor(minX / step - reach - 1.5); i <= Math.ceil(maxX / step + reach); i += 1) {
      const rng = makeFoliageRng(foliageCellSeed(seed, i, j));
      slot.x = (i + shift + 0.5 + (rng() - 0.5) * JITTER) * step;
      slot.z = (j + 0.5 + (rng() - 0.5) * JITTER) * rowStep;
      if (slot.x < minX || slot.x >= maxX || slot.z < minZ || slot.z >= maxZ) continue;
      let pick = rng();
      if (field) {
        const clusterPick = field.pick(slot.x, slot.z);
        if (clusterPick < 0 || !clusterSelectsRule(clusterPick, stand)) continue;
        pick = clusteredSlotPick(clusterPick, pick, stand);
      } else if (stand.patch > 0) {
        const px = Math.floor(slot.x / stand.patch + (rng() - 0.5) * PATCH_TEAR), pz = Math.floor(slot.z / stand.patch + (rng() - 0.5) * PATCH_TEAR);
        pick = makeFoliageRng(foliageCellSeed(seed ^ PATCH_SALT, px, pz))() + (pick - 0.5) * PATCH_SPREAD;
        pick -= Math.floor(pick);
      }
      if (pick < stand.from || pick >= stand.to) continue;
      slot.r = rng();
      slot.scaleT = rng();
      slot.yawT = rng();
      slot.offsetT = rng();
      if (!visit(slot)) return;
    }
  }
}
