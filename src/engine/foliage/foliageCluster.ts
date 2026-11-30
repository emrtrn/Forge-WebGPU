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
import { makeFoliageRng } from "./foliageRoll.ts";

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
  return strongestCluster(cluster, seed, x, z);
}

const SPECIES_SALT = 0x6a09e667;

/**
 * 0..1, fixed per cluster: the pick of the strongest cluster the point falls in, or -1 outside every cluster
 * (and for a cluster without a size). A stand's slots inside one cluster share it, so the cluster grows one
 * species (`oneSpecies`).
 */
export function foliageClusterPick(cluster: FoliageClusterParams, seed: number, x: number, z: number): number {
  if (!(strongestCluster(cluster, seed, x, z) > 0) || strongestCell === null) return -1;
  return makeFoliageRng(foliageCellSeed((seed ^ SPECIES_SALT) >>> 0, strongestCell[0], strongestCell[1]))();
}

/** The grid cell of the last `strongestCluster` call's cluster; null when it found none. Reused, not allocated. */
let strongestCell: [number, number] | null = null;
const cellScratch: [number, number] = [0, 0];

function strongestCluster(cluster: FoliageClusterParams, seed: number, x: number, z: number): number {
  strongestCell = null;
  const spacing = cluster.spacing, radius = foliageClusterRadius(cluster);
  if (!(radius > 0) || !(spacing > 0)) return 1;
  const gx = Math.floor(x / spacing), gz = Math.floor(z / spacing);
  let best = 0;
  for (let dz = -1; dz <= 1; dz += 1) {
    for (let dx = -1; dx <= 1; dx += 1) {
      const rng = makeFoliageRng(foliageCellSeed((seed ^ CLUSTER_SALT) >>> 0, gx + dx, gz + dz));
      const cx = (gx + dx + 0.15 + 0.7 * rng()) * spacing, cz = (gz + dz + 0.15 + 0.7 * rng()) * spacing;
      const present = rng() < PRESENT;
      const size = radius * (SIZE_MIN + (SIZE_MAX - SIZE_MIN) * rng());
      const stretch = Math.sqrt(1 + (STRETCH_MAX - 1) * rng()), turn = rng() * Math.PI;
      if (!present) continue;
      const ox = x - cx, oz = z - cz, cos = Math.cos(turn), sin = Math.sin(turn);
      const u = (ox * cos + oz * sin) / stretch, v = (oz * cos - ox * sin) * stretch;
      const t = Math.sqrt(u * u + v * v) / size;
      if (t >= 1) continue;
      const mask = 1 - t * t * (3 - 2 * t);
      if (mask > best) {
        best = mask;
        cellScratch[0] = gx + dx;
        cellScratch[1] = gz + dz;
        strongestCell = cellScratch;
      }
    }
  }
  return best;
}
