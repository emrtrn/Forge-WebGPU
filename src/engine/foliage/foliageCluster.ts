// Clusters (PG8): a Landscape foliage rule that grows in groups — a handful of
// flowers here, a patch of clover there — instead of evenly over its paint.
//
// - Cluster centres sit on a jittered grid `spacing` apart; most cells hold one.
//   Each is an ellipse of its own size, stretch and turn round `radius`.
// - The mask is 1 at a centre and falls to 0 at the rim: plants thin and (with
//   the rule's `edgeScale`) shrink toward a cluster's edge.
// - The rule's density stays the average over its paint: the candidates are
//   denser by the inverse of the clusters' expected cover, so the World Builder
//   densities and multipliers keep their meaning.
// - Everything hashes from the world position and the rule's seed: cells and
//   blocks meet without a seam, and the stand's rules share their clusters.

import { foliageCellSeed } from "./foliageHash.ts";

export interface FoliageClusterParams {
  /** Distance between cluster centres, metres. */
  spacing: number;
  /** Mean cluster radius, metres; at most half the spacing. */
  radius: number;
  /** Thin plants inside these clusters. Keep the usual density outside. */
  invert?: boolean;
  /** Reuse another rule's cluster grid without also reusing its scatter seed. */
  maskSeed?: number;
  /** A stand's rules: each cluster grows one species of the stand (PG8.5f), instead of the stand's patches. */
  oneSpecies?: boolean;
  /**
   * One instance per cluster, at its centre (PLE-03: a large shore rock), instead of plants over the cluster.
   * The rule's density is not used; a larger cluster gets a larger instance. Other rules grow round these
   * centres with `FoliageRuleParams.around`.
   */
  centre?: boolean;
  /**
   * With `centre`: a rock group instead of one instance (PLE-03 revision). Slots on a jittered sub-grid this many
   * metres apart, each inside a cluster, hold one instance: the largest near the cluster's middle, smaller and
   * sparser toward its rim, with a random share on top. 0 or absent: one instance per cluster.
   */
  packing?: number;
}

/** A cluster's centre (`centre` rules): where its one instance stands, or one slot of a packed group. */
export interface FoliageClusterCentre {
  readonly x: number;
  readonly z: number;
  /** 0..1 across the clusters' size range: a larger cluster has a larger instance (packed: larger near the middle). */
  readonly size: number;
  /** 0..1, fixed per cluster: the instance's turn. */
  readonly turn: number;
  /** 0..1, fixed per cluster: the instance's height offset. */
  readonly lift: number;
  /** 0..1, fixed per cluster: the stand member it grows (the grid's `oneSpecies` pick; packed: per slot). */
  readonly pick: number;
  /** 0..1, fixed per instance: how far it sinks into the ground (the type's `sink`). */
  readonly sink: number;
}

const CLUSTER_SALT = 0x2c1b3c6d;
/** Share of grid cells that hold a cluster. */
const PRESENT = 0.85;
const SIZE_MIN = 0.55, SIZE_MAX = 1.3;
const STRETCH_MAX = 1.8;
/** ∫ (1 − smoothstep(t)) 2t dt over 0..1: the mean mask over a cluster's disc. */
const FALLOFF_MEAN = 0.3;
/** E[size²] for a uniform size in [SIZE_MIN, SIZE_MAX]. */
const SIZE_SQUARED_MEAN = (SIZE_MAX ** 3 - SIZE_MIN ** 3) / (3 * (SIZE_MAX - SIZE_MIN));
/** Candidates never grow past this many times the rule's density. */
const MAX_BOOST = 16;
const SPECIES_SALT = 0x6a09e667;
const MAX_CACHED_CELLS = 262144;

/** The radius a cluster may have: under half its spacing, so a point only meets the clusters of its own and the eight neighbouring cells. */
export function foliageClusterRadius(cluster: FoliageClusterParams): number {
  return Math.min(Math.max(0, cluster.radius), Math.max(0, cluster.spacing) / 2);
}

/** How much denser the candidates are than the rule's average density (≥ 1). */
export function foliageClusterBoost(cluster: FoliageClusterParams): number {
  if (cluster.invert) return 1;
  const radius = foliageClusterRadius(cluster);
  if (!(radius > 0) || !(cluster.spacing > 0)) return 1;
  const cover = PRESENT * FALLOFF_MEAN * SIZE_SQUARED_MEAN * Math.PI * radius * radius / (cluster.spacing * cluster.spacing);
  return Math.min(MAX_BOOST, Math.max(1, 1 / cover));
}

export function foliageClusterWeight(cluster: FoliageClusterParams, ruleSeed: number, x: number, z: number): number {
  const mask = foliageClusterMask(cluster, cluster.maskSeed ?? ruleSeed, x, z);
  return cluster.invert ? 1 - mask : mask;
}

/** 0..1: how far inside a cluster the point is (the strongest of the clusters it falls in). */
export function foliageClusterMask(cluster: FoliageClusterParams, seed: number, x: number, z: number): number {
  return uncached.strongest(cluster.spacing, foliageClusterRadius(cluster), seed, x, z);
}

/**
 * 0..1, fixed per cluster: the pick of the strongest cluster the point falls in, or -1 outside every cluster
 * (and for a cluster without a size). A stand's slots inside one cluster share it, so the cluster grows one
 * species (`oneSpecies`).
 */
export function foliageClusterPick(cluster: FoliageClusterParams, seed: number, x: number, z: number): number {
  foliageClusterMask(cluster, seed, x, z);
  return uncached.winningPick;
}

const CENTRE_SALT = 0x3c6ef372;
const PACK_SALT = 0x510e527f;
/** A packed slot's jitter: its share of the sub-grid step, so neighbours stay at least the rest apart. */
const PACK_JITTER = 0.6;
/** A packed slot is always taken where the cluster's mask is at least 1 / PACK_FILL; sparser toward the rim. */
const PACK_FILL = 2.5;

/**
 * Visits the present clusters whose centres fall in [minX, maxX) × [minZ, maxZ), in grid order. The centre,
 * presence and size are the grid's own (the same rolls as `fill`), so a rule's centres sit in the clusters its
 * neighbours read; the turn and lift come from a stream of their own. With `packing`, the slots of the clusters'
 * rock groups that fall in the rectangle instead ({@link forEachPackedSlot}).
 */
export function forEachFoliageClusterCentre(
  cluster: FoliageClusterParams, seed: number, minX: number, minZ: number, maxX: number, maxZ: number,
  visit: (centre: FoliageClusterCentre) => void,
): void {
  const spacing = cluster.spacing, radius = foliageClusterRadius(cluster);
  if (!(radius > 0) || !(spacing > 0) || !(maxX > minX) || !(maxZ > minZ)) return;
  if ((cluster.packing ?? 0) > 0) { forEachPackedSlot(cluster, seed, minX, minZ, maxX, maxZ, visit); return; }
  const fromX = Math.floor(minX / spacing), toX = Math.floor(maxX / spacing);
  const fromZ = Math.floor(minZ / spacing), toZ = Math.floor(maxZ / spacing);
  if ((toX - fromX + 1) * (toZ - fromZ + 1) > MAX_CACHED_CELLS) return;
  for (let gz = fromZ; gz <= toZ; gz += 1) {
    for (let gx = fromX; gx <= toX; gx += 1) {
      const cellSeed = foliageCellSeed((seed ^ CLUSTER_SALT) >>> 0, gx, gz);
      if (!(clusterRoll(cellSeed, 3) < PRESENT)) continue;
      const x = (gx + 0.15 + 0.7 * clusterRoll(cellSeed, 1)) * spacing;
      const z = (gz + 0.15 + 0.7 * clusterRoll(cellSeed, 2)) * spacing;
      if (x < minX || x >= maxX || z < minZ || z >= maxZ) continue;
      const centreSeed = foliageCellSeed((seed ^ CENTRE_SALT) >>> 0, gx, gz);
      visit({
        x, z, size: clusterRoll(cellSeed, 4), turn: clusterRoll(centreSeed, 1), lift: clusterRoll(centreSeed, 2),
        pick: clusterRoll(foliageCellSeed((seed ^ SPECIES_SALT) >>> 0, gx, gz), 1), sink: clusterRoll(centreSeed, 3),
      });
    }
  }
}

/**
 * A packed cluster's slots (PLE-03 revision: many large rocks together, not one rock in a ring of pebbles).
 * The slots sit on a world-aligned sub-grid `packing` apart, jittered by {@link PACK_JITTER} of a step, and
 * hash from their own grid position: a slot is the same whichever rectangle asks for it, so cells and the rules
 * growing round the group agree. A slot inside a cluster is taken while its roll is under `PACK_FILL × mask`
 * (full in the middle, sparse at the rim); its size is the mask times a random 0.5..1.2 (clamped to 1).
 */
function forEachPackedSlot(
  cluster: FoliageClusterParams, seed: number, minX: number, minZ: number, maxX: number, maxZ: number,
  visit: (centre: FoliageClusterCentre) => void,
): void {
  const step = Math.max(0.25, cluster.packing!);
  const fromX = Math.floor(minX / step), toX = Math.floor(maxX / step);
  const fromZ = Math.floor(minZ / step), toZ = Math.floor(maxZ / step);
  if ((toX - fromX + 1) * (toZ - fromZ + 1) > MAX_CACHED_CELLS) return;
  // Only the grid seed: a `maskSeed` reuses another rule's weights, not its centres.
  const field = createFoliageClusterField({ spacing: cluster.spacing, radius: cluster.radius }, seed, minX, minZ, maxX, maxZ);
  const salt = (seed ^ PACK_SALT) >>> 0;
  const margin = (1 - PACK_JITTER) / 2;
  for (let sz = fromZ; sz <= toZ; sz += 1) {
    for (let sx = fromX; sx <= toX; sx += 1) {
      const slot = foliageCellSeed(salt, sx, sz);
      const x = (sx + margin + PACK_JITTER * clusterRoll(slot, 1)) * step;
      const z = (sz + margin + PACK_JITTER * clusterRoll(slot, 2)) * step;
      if (x < minX || x >= maxX || z < minZ || z >= maxZ) continue;
      const mask = field.strongest(x, z);
      if (!(mask > 0) || !(clusterRoll(slot, 3) < PACK_FILL * mask)) continue;
      visit({
        x, z, size: Math.min(1, mask * (0.5 + 0.7 * clusterRoll(slot, 4))),
        turn: clusterRoll(slot, 5), lift: clusterRoll(slot, 6), pick: clusterRoll(slot, 7), sink: clusterRoll(slot, 8),
      });
    }
  }
}

type ClusterVisitor = (gx: number, gz: number, cx: number, cz: number, extentX: number, extentZ: number, pick: number) => void;

// Indexed mulberry32 draws, matching makeFoliageRng without allocating a closure.
function clusterRoll(seed: number, draw: number): number {
  let t = (seed + draw * 0x6d2b79f5) >>> 0;
  t = Math.imul(t ^ (t >>> 15), t | 1);
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
}

function createClusterGrid(minGX = 0, minGZ = 0, width = 0, height = 0) {
  // The last entry is scratch space for queries outside the grid.
  const scratch = width * height;
  const present = new Uint8Array(scratch + 1);
  const cx = new Float64Array(scratch + 1), cz = new Float64Array(scratch + 1);
  const size = new Float64Array(scratch + 1), stretch = new Float64Array(scratch + 1);
  const cos = new Float64Array(scratch + 1), sin = new Float64Array(scratch + 1);
  const picks = new Float64Array(scratch + 1);
  let winningX = 0, winningZ = 0, winningPick = -1;

  function fill(at: number, spacing: number, radius: number, seed: number, gx: number, gz: number): void {
    const cellSeed = foliageCellSeed((seed ^ CLUSTER_SALT) >>> 0, gx, gz);
    cx[at] = (gx + 0.15 + 0.7 * clusterRoll(cellSeed, 1)) * spacing;
    cz[at] = (gz + 0.15 + 0.7 * clusterRoll(cellSeed, 2)) * spacing;
    present[at] = Number(clusterRoll(cellSeed, 3) < PRESENT);
    size[at] = radius * (SIZE_MIN + (SIZE_MAX - SIZE_MIN) * clusterRoll(cellSeed, 4));
    stretch[at] = Math.sqrt(1 + (STRETCH_MAX - 1) * clusterRoll(cellSeed, 5));
    const turn = clusterRoll(cellSeed, 6) * Math.PI;
    cos[at] = Math.cos(turn);
    sin[at] = Math.sin(turn);
    picks[at] = clusterRoll(foliageCellSeed((seed ^ SPECIES_SALT) >>> 0, gx, gz), 1);
  }

  function strongest(spacing: number, radius: number, seed: number, x: number, z: number): number {
    winningPick = -1;
    if (!(radius > 0) || !(spacing > 0)) return 1;
    const gx = Math.floor(x / spacing), gz = Math.floor(z / spacing);
    let best = 0;
    for (let dz = -1; dz <= 1; dz += 1) {
      const cellZ = gz + dz, row = cellZ - minGZ;
      for (let dx = -1; dx <= 1; dx += 1) {
        const cellX = gx + dx, col = cellX - minGX;
        let at = scratch;
        if (row >= 0 && row < height && col >= 0 && col < width) at = row * width + col;
        else fill(at, spacing, radius, seed, cellX, cellZ);
        if (!present[at]) continue;
        const ox = x - cx[at]!, oz = z - cz[at]!;
        const u = (ox * cos[at]! + oz * sin[at]!) / stretch[at]!, v = (oz * cos[at]! - ox * sin[at]!) * stretch[at]!;
        const t = Math.sqrt(u * u + v * v) / size[at]!;
        if (t >= 1) continue;
        const mask = 1 - t * t * (3 - 2 * t);
        if (mask > best) {
          best = mask;
          winningX = cellX;
          winningZ = cellZ;
          winningPick = picks[at]!;
        }
      }
    }
    return best;
  }

  return {
    fill,
    strongest,
    get winningPick() { return winningPick; },
    isStrongestCell: (gx: number, gz: number) => winningPick >= 0 && gx === winningX && gz === winningZ,
    forEachCluster(visit: ClusterVisitor): void {
      for (let row = 0; row < height; row += 1) {
        for (let col = 0; col < width; col += 1) {
          const at = row * width + col;
          if (!present[at]) continue;
          // Project the ellipse onto each axis and leave room for rounding.
          const a = size[at]! * stretch[at]!, b = size[at]! / stretch[at]!;
          const c = cos[at]!, s = sin[at]!, x = cx[at]!, z = cz[at]!;
          const projectedX = Math.hypot(a * c, b * s), projectedZ = Math.hypot(a * s, b * c);
          const extentX = projectedX + 8 * Number.EPSILON * (Math.abs(x) + projectedX);
          const extentZ = projectedZ + 8 * Number.EPSILON * (Math.abs(z) + projectedZ);
          visit(minGX + col, minGZ + row, x, z, extentX, extentZ, picks[at]!);
        }
      }
    },
  };
}

const uncached = createClusterGrid();

export interface FoliageClusterField {
  strongest(x: number, z: number): number;
  pick(x: number, z: number): number;
  weight(x: number, z: number): number;
  /** Whether the last strongest query found this grid cell. */
  isStrongestCell(gx: number, gz: number): boolean;
  /** False when the region is too large to cache. */
  canEnumerate: boolean;
  forEachCluster(visit: ClusterVisitor): void;
}

/** Cache a region and its one-cell margin. Points outside it still use the same grid. */
export function createFoliageClusterField(
  cluster: FoliageClusterParams, seed: number, minX: number, minZ: number, maxX: number, maxZ: number,
): FoliageClusterField {
  const spacing = cluster.spacing, radius = foliageClusterRadius(cluster);
  const active = radius > 0 && spacing > 0;
  const minGX = Math.floor(minX / spacing) - 1, minGZ = Math.floor(minZ / spacing) - 1;
  const endGX = Math.floor(maxX / spacing) + 2, endGZ = Math.floor(maxZ / spacing) + 2;
  const width = endGX - minGX, height = endGZ - minGZ;
  const canCache = width > 0 && height > 0 && width * height <= MAX_CACHED_CELLS
    && Number.isSafeInteger(minGX) && Number.isSafeInteger(endGX)
    && Number.isSafeInteger(minGZ) && Number.isSafeInteger(endGZ);
  const build = (gridSeed: number) => {
    if (!active || !canCache) return createClusterGrid();
    const grid = createClusterGrid(minGX, minGZ, width, height);
    for (let row = 0; row < height; row += 1) {
      for (let col = 0; col < width; col += 1) {
        grid.fill(row * width + col, spacing, radius, gridSeed, minGX + col, minGZ + row);
      }
    }
    return grid;
  };
  const grid = build(seed);
  const weightSeed = cluster.maskSeed ?? seed;
  const weightGrid = weightSeed === seed ? grid : build(weightSeed);
  const strongest = (x: number, z: number) => grid.strongest(spacing, radius, seed, x, z);
  return {
    strongest,
    pick(x, z) {
      strongest(x, z);
      return grid.winningPick;
    },
    weight(x, z) {
      const mask = weightGrid.strongest(spacing, radius, weightSeed, x, z);
      return cluster.invert ? 1 - mask : mask;
    },
    isStrongestCell: grid.isStrongestCell,
    canEnumerate: !active || canCache,
    forEachCluster: grid.forEachCluster,
  };
}
