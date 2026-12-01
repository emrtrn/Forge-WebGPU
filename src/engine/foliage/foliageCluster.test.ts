import assert from "node:assert/strict";
import { test } from "vitest";
import type { Vec3 } from "../../core/schema/fields.ts";
import { terrainMaskAt } from "../terrain/terrainMask.ts";
import {
  createFoliageClusterField, foliageClusterBoost, foliageClusterMask, foliageClusterPick, foliageClusterWeight,
  type FoliageClusterParams,
} from "./foliageCluster.ts";
import { foliageCellSeed } from "./foliageHash.ts";
import { makeFoliageRng, passesFoliageFilters, surfaceSlopeDegrees } from "./foliageRoll.ts";
import { forEachStandSlot, type FoliageStandParams, type StandSlot } from "./foliageStand.ts";
import { normalizeFoliageTypeParams, type FoliageTypeParams } from "./foliageTypeParams.ts";
import {
  foliageRuleDensity, foliageRuleWeightMask, generateFoliageBlock, generateFoliageCell, LANDSCAPE_FOLIAGE_RULE_BAND_DEFAULTS,
  landscapeFoliageRuleBands, landscapeFoliageRuleIsUnbanded, MAX_FOLIAGE_CELL_INSTANCES,
  type FoliageBlockRequest, type FoliageCellRequest, type FoliageRuleParams, type FoliageSurface, type GeneratedFoliageCell,
} from "./proceduralFoliage.ts";

const SIZE = 256;
const TYPE = normalizeFoliageTypeParams({ scaleMin: [1, 1, 1], scaleMax: [1, 1, 1], alignToNormal: false });
const FLAT: FoliageSurface = {
  heightAt: () => 0, normalAt: () => [0, 1, 0], layerWeightAt: () => 1,
  bounds: { minX: 0, maxX: SIZE, minZ: 0, maxZ: SIZE },
};

function grow(rule: FoliageRuleParams, cellSize: number) {
  const plants: { x: number; z: number; scale: number }[] = [];
  for (let cellZ = 0; cellZ * cellSize < SIZE; cellZ += 1) for (let cellX = 0; cellX * cellSize < SIZE; cellX += 1) {
    const { count, matrices } = generateFoliageCell(rule, TYPE, FLAT, { cellX, cellZ, cellSize, keepFraction: 1 });
    for (let i = 0; i < count; i += 1) plants.push({ x: matrices[i * 16 + 12]!, z: matrices[i * 16 + 14]!, scale: matrices[i * 16 + 5]! });
  }
  return plants;
}

test("clusters gather a rule's plants into groups and keep its average density", () => {
  for (const stand of [undefined, { from: 0, to: 1, patch: 0 }]) {
    const base: FoliageRuleParams = { layerId: "meadow", density: 0.6, minWeight: 0.1, seed: 41, edgeScale: 0.5, ...(stand ? { stand } : {}) };
    const clustered = { ...base, cluster: { spacing: 7, radius: 2.6 } };
    const even = grow(base, 32).length, plants = grow(clustered, 32);
    assert.ok(Math.abs(plants.length / even - 1) < 0.15, `${plants.length} clustered vs ${even} even`);
    // A stand's slots do not depend on the cell size: neither do its clusters.
    if (stand) assert.deepEqual(grow(clustered, 16).map(({ x, z }) => `${x} ${z}`).sort(), plants.map(({ x, z }) => `${x} ${z}`).sort());
    // Grouped: most of the ground holds none, and a cluster's rim plants are smaller than its core's.
    const occupied = (list: { x: number; z: number }[]) => new Set(list.map(({ x, z }) => `${Math.floor(x / 2)} ${Math.floor(z / 2)}`)).size / (SIZE / 2) ** 2;
    assert.ok(occupied(plants) < 0.45 && occupied(grow(base, 32)) > 0.85, `${occupied(plants)} of the 2 m squares occupied`);
    assert.ok(plants.some(({ scale }) => scale < 0.7) && plants.some(({ scale }) => scale > 0.95));
  }
});

test("the cluster mask is 0..1, stays in its neighbourhood and boosts at most sixteen-fold", () => {
  const cluster = { spacing: 6, radius: 2.4 };
  let zero = 0, full = 0;
  for (let i = 0; i < 4000; i += 1) {
    const x = (i * 7.31) % 300, z = (i * 3.17) % 300, mask = foliageClusterMask(cluster, 9, x, z);
    assert.ok(mask >= 0 && mask <= 1);
    assert.equal(mask, foliageClusterMask(cluster, 9, x, z));
    if (mask === 0) zero += 1;
    if (mask > 0.8) full += 1;
  }
  assert.ok(zero > 1000 && full > 50);
  assert.equal(foliageClusterMask({ spacing: 6, radius: 0 }, 9, 1, 1), 1);
  assert.equal(foliageClusterBoost({ spacing: 100, radius: 0.5 }), 16);
  assert.ok(foliageClusterBoost({ spacing: 6, radius: 2.4 }) > 1);
});

test("an inverted cluster does not move the remaining plants or thin them outside the shared mask", () => {
  const base = { layerId: "meadow", density: 0.6, minWeight: 0.1, seed: 47 };
  const cluster = { spacing: 63, radius: 21, maskSeed: 1217, invert: true };
  const outside = ({ x, z }: { x: number; z: number }) => foliageClusterMask(cluster, cluster.maskSeed, x, z) === 0;
  const core = ({ x, z }: { x: number; z: number }) => foliageClusterMask(cluster, cluster.maskSeed, x, z) > 0.5;
  const even = grow(base, 16), thinned = grow({ ...base, cluster }, 16);
  assert.deepEqual(even.filter(outside), thinned.filter(outside));
  assert.ok(thinned.filter(core).length < even.filter(core).length / 2);
});

// The original cluster search, slot walk and generators serve as the reference.
const naive = (() => {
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
  function foliageClusterRadius(cluster: FoliageClusterParams): number {
    return Math.min(Math.max(0, cluster.radius), Math.max(0, cluster.spacing) / 2);
  }

  /** How much denser the candidates are than the rule's average density (≥ 1). */
  function foliageClusterBoost(cluster: FoliageClusterParams): number {
    if (cluster.invert) return 1;
    const radius = foliageClusterRadius(cluster);
    if (!(radius > 0) || !(cluster.spacing > 0)) return 1;
    const cover = PRESENT * FALLOFF_MEAN * SIZE_SQUARED_MEAN * Math.PI * radius * radius / (cluster.spacing * cluster.spacing);
    return Math.min(MAX_BOOST, Math.max(1, 1 / cover));
  }

  function foliageClusterWeight(cluster: FoliageClusterParams, ruleSeed: number, x: number, z: number): number {
    const mask = foliageClusterMask(cluster, cluster.maskSeed ?? ruleSeed, x, z);
    return cluster.invert ? 1 - mask : mask;
  }

  /** 0..1: how far inside a cluster the point is (the strongest of the clusters it falls in). */
  function foliageClusterMask(cluster: FoliageClusterParams, seed: number, x: number, z: number): number {
    return strongestCluster(cluster, seed, x, z);
  }

  const SPECIES_SALT = 0x6a09e667;

  /**
   * 0..1, fixed per cluster: the pick of the strongest cluster the point falls in, or -1 outside every cluster
   * (and for a cluster without a size). A stand's slots inside one cluster share it, so the cluster grows one
   * species (`oneSpecies`).
   */
  function foliageClusterPick(cluster: FoliageClusterParams, seed: number, x: number, z: number): number {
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

  /** How far a slot moves off its grid point, in steps: stems under 2.5 m apart stay rare at forest densities. */
  const JITTER = 0.8;
  /** How much of the list of shares one patch mixes. */
  const PATCH_SPREAD = 0.5;
  /** How far a patch's edge is torn, in patches. */
  const PATCH_TEAR = 0.6;
  const PATCH_SALT = 0x5bd1e995;
  /** How much of the list of shares one cluster mixes: mostly its own species' prototypes. */
  const CLUSTER_SPREAD = 0.05;

  /**
   * The rule's slots that end inside [minX, maxX) × [minZ, maxZ), in row order; `visit` gets one reused object and
   * stops the walk with false. With `species`, a slot's pick is its cluster's (slots outside every cluster are skipped).
   */
  function forEachStandSlot(
    seed: number, density: number, stand: FoliageStandParams,
    minX: number, minZ: number, maxX: number, maxZ: number,
    visit: (slot: StandSlot) => boolean,
    species?: { cluster: FoliageClusterParams; seed: number },
  ): void {
    const step = Math.sqrt(2 / (Math.sqrt(3) * density)), rowStep = step * Math.sqrt(3) / 2;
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
        if (species) {
          const clusterPick = foliageClusterPick(species.cluster, species.seed, slot.x, slot.z);
          if (clusterPick < 0) continue;
          pick = clusterPick + (pick - 0.5) * CLUSTER_SPREAD;
          pick -= Math.floor(pick);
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

  function foliageRuleHasWeightRamps(rule: FoliageRuleParams): boolean {
    return (rule.fadeIn ?? 0) > 0 || (rule.maxWeight ?? 1) < 1;
  }

  function writeMatrix(matrices: Float32Array, at: number, x: number, y: number, z: number,
    normal: Vec3, align: boolean, yaw: number, scale: number, offset: number): void {
    let [ux, uy, uz]: Vec3 = align ? normal : [0, 1, 0];
    const length = Math.hypot(ux, uy, uz);
    if (length * length < 1e-8) { ux = 0; uy = 1; uz = 0; }
    else { ux = ux / length; uy = uy / length; uz = uz / length; }
    // setFromUnitVectors((0,1,0), up), including three.js's antiparallel branch.
    let ax = uz;
    let ay = 0;
    let az = -ux;
    let aw = uy + 1;
    if (aw < Number.EPSILON) { ax = 0; ay = -uz; az = uy; aw = 0; }
    const inverse = 1 / Math.hypot(ax, ay, az, aw);
    ax *= inverse; ay *= inverse; az *= inverse; aw *= inverse;
    const sy = Math.sin(yaw / 2);
    const cy = Math.cos(yaw / 2);
    const qx = ax * cy - az * sy;
    const qy = ay * cy + aw * sy;
    const qz = az * cy + ax * sy;
    const qw = aw * cy - ay * sy;
    const x2 = qx + qx, y2 = qy + qy, z2 = qz + qz;
    const xx = qx * x2, xy = qx * y2, xz = qx * z2;
    const yy = qy * y2, yz = qy * z2, zz = qz * z2;
    const wx = qw * x2, wy = qw * y2, wz = qw * z2;
    matrices[at] = (1 - (yy + zz)) * scale;
    matrices[at + 1] = (xy + wz) * scale;
    matrices[at + 2] = (xz - wy) * scale;
    matrices[at + 3] = 0;
    matrices[at + 4] = (xy - wz) * scale;
    matrices[at + 5] = (1 - (xx + zz)) * scale;
    matrices[at + 6] = (yz + wx) * scale;
    matrices[at + 7] = 0;
    matrices[at + 8] = (xz + wy) * scale;
    matrices[at + 9] = (yz - wx) * scale;
    matrices[at + 10] = (1 - (xx + yy)) * scale;
    matrices[at + 11] = 0;
    matrices[at + 12] = x + ux * offset;
    matrices[at + 13] = y + uy * offset;
    matrices[at + 14] = z + uz * offset;
    matrices[at + 15] = 1;
  }

  /**
   * Generates stable jittered candidates, consuming six random draws before any rejection
   * (a `stand` rule: the stand's slots, foliageStand.ts). The rule's height/slope/noise bands
   * and the ramps of its paint weight give each candidate a 0..1 mask; it stays only while its
   * fixed `r < keepFraction × mask`, so a narrower band or a lower mask only removes plants and
   * never moves the others. `edgeScale` shrinks a plant toward the band edge
   * (`scale × lerp(edgeScale, 1, mask)`).
   */
  function generateFoliageCell(
    rule: FoliageRuleParams,
    type: FoliageTypeParams,
    surface: FoliageSurface,
    request: FoliageCellRequest,
  ): GeneratedFoliageCell {
    const { cellX, cellZ, cellSize, keepFraction } = request;
    if (rule.density <= 0 || keepFraction <= 0 || cellSize <= 0) return { count: 0, matrices: new Float32Array(0) };
    const maxInstances = Math.max(0, Math.floor(request.maxInstances ?? MAX_FOLIAGE_CELL_INSTANCES));
    const bands = landscapeFoliageRuleIsUnbanded(rule) ? null : landscapeFoliageRuleBands(rule);
    const ramped = foliageRuleHasWeightRamps(rule);
    const edgeScale = rule.edgeScale ?? LANDSCAPE_FOLIAGE_RULE_BAND_DEFAULTS.edgeScale;
    const groundRadius = type.alignToNormal ? 0 : rule.groundRadius ?? 0;
    const noiseSeed = rule.seed | 0;
    const minX = cellX * cellSize, minZ = cellZ * cellSize;
    // Clusters keep the rule's average: their candidates are denser by the inverse of their cover (foliageCluster.ts).
    const boost = rule.cluster ? foliageClusterBoost(rule.cluster) : 1;
    const perSide = Math.max(1, Math.round(cellSize * Math.sqrt(rule.density * boost)));
    // A stand's slots vary a little from cell to cell round the share's count.
    const candidates = rule.stand ? Math.ceil(foliageRuleDensity(rule) * boost * cellSize * cellSize * 2) + 64 : perSide * perSide;
    const limit = Math.min(candidates, maxInstances);
    const matrices = new Float32Array(limit * 16);
    let count = 0;
    const place = (x: number, z: number, r: number, scaleT: number, yawT: number, offsetT: number): void => {
      if (r >= keepFraction) return;
      const weight = surface.layerWeightAt(rule.layerId, x, z);
      if (weight === null || weight + 1e-6 < rule.minWeight) return;
      let mask = ramped ? foliageRuleWeightMask(rule, weight) : 1;
      if (rule.cluster && r < keepFraction * mask) mask *= foliageClusterWeight(rule.cluster, noiseSeed, x, z);
      if (r >= keepFraction * mask) return;
      const y = surface.heightAt(x, z);
      const n = surface.normalAt(x, z);
      if (y === null || n === null || !passesFoliageFilters(type, { position: [x, y, z], normal: n })) return;
      if (bands) {
        mask *= terrainMaskAt(bands, y, surfaceSlopeDegrees(n), x, z, noiseSeed);
        if (r >= keepFraction * mask) return;
      }
      const edge = bands || ramped || rule.cluster ? edgeScale + (1 - edgeScale) * mask : 1;
      const scale = (type.scaleMin[0] + (type.scaleMax[0] - type.scaleMin[0]) * scaleT) * edge;
      const yaw = type.randomYaw ? yawT * 2 * Math.PI : 0;
      const offset = type.zOffsetMin + (type.zOffsetMax - type.zOffsetMin) * offsetT;
      // Seat the open trunk base at the downhill rim of its footprint. The
      // normal estimates the local slope without a second, possibly unloaded tile.
      const groundDrop = groundRadius > 0
        ? scale * groundRadius * Math.hypot(n[0], n[2]) / Math.max(n[1], 0.5)
        : 0;
      writeMatrix(matrices, count * 16, x, y - groundDrop, z, n, type.alignToNormal, yaw, scale, offset);
      count += 1;
    };
    if (rule.stand) {
      forEachStandSlot(rule.seed, rule.density * boost, rule.stand, minX, minZ, minX + cellSize, minZ + cellSize, (slot) => {
        place(slot.x, slot.z, slot.r, slot.scaleT, slot.yawT, slot.offsetT);
        return count < limit;
      }, rule.cluster?.oneSpecies && !rule.cluster.invert ? { cluster: rule.cluster, seed: rule.cluster.maskSeed ?? noiseSeed } : undefined);
      return { count, matrices: matrices.slice(0, count * 16) };
    }
    const rng = makeFoliageRng(foliageCellSeed(rule.seed, cellX, cellZ));
    const step = cellSize / perSide;
    for (let row = 0; row < perSide && count < limit; row += 1) {
      for (let col = 0; col < perSide && count < limit; col += 1) {
        const jx = rng(), jz = rng(), r = rng(), scaleT = rng(), yawT = rng(), offsetT = rng();
        place(minX + (col + jx) * step, minZ + (row + jz) * step, r, scaleT, yawT, offsetT);
      }
    }
    return { count, matrices: matrices.slice(0, count * 16) };
  }

  /**
   * The ring cells of one block generated and packed together (far billboards draw
   * a block as one batch). Same seeds and cells as the ring, so at the hand-off a
   * billboard stands exactly where its model stood.
   */
  function generateFoliageBlock(
    rule: FoliageRuleParams,
    type: FoliageTypeParams,
    surface: FoliageSurface,
    request: FoliageBlockRequest,
  ): GeneratedFoliageCell {
    const { blockX, blockZ, cellSize, cellsPerSide, keepFraction } = request;
    const parts: GeneratedFoliageCell[] = [];
    let count = 0;
    for (let z = 0; z < cellsPerSide; z += 1) {
      for (let x = 0; x < cellsPerSide; x += 1) {
        const cell = generateFoliageCell(rule, type, surface, {
          cellX: blockX * cellsPerSide + x, cellZ: blockZ * cellsPerSide + z, cellSize, keepFraction,
        });
        if (cell.count === 0) continue;
        parts.push(cell);
        count += cell.count;
      }
    }
    const matrices = new Float32Array(count * 16);
    let at = 0;
    for (const part of parts) { matrices.set(part.matrices, at); at += part.matrices.length; }
    return { count, matrices };
  }

  return {
    foliageClusterMask, foliageClusterPick, foliageClusterWeight, forEachStandSlot, generateFoliageCell, generateFoliageBlock,
    get strongestCell() { return strongestCell; },
  };
})();

const clusterCases: readonly [FoliageClusterParams, FoliageClusterParams, FoliageClusterParams] = [
  { spacing: 28, radius: 8.5, oneSpecies: true },
  { spacing: 7, radius: 2.6, oneSpecies: true },
  { spacing: 28, radius: 8.5, oneSpecies: true, maskSeed: 1217 },
];

test("cluster fields and scalar queries match the original masks, picks and weights", () => {
  const seed = 1101, rng = makeFoliageRng(3907);
  for (const cluster of [
    ...clusterCases,
    { spacing: 28, radius: 8.5, invert: true, maskSeed: 1217 },
    { spacing: 7, radius: 20 },
    { spacing: 7, radius: 0 },
    { spacing: 0, radius: 2 },
    { spacing: 0.001, radius: 0.0005 },
  ]) {
    const field = createFoliageClusterField(cluster, seed, -64, -32, 64, 32);
    for (let p = 0; p < 2500; p += 1) {
      const x = p % 2 ? (rng() - 0.5) * 210 : Math.floor((rng() - 0.5) * 24) * cluster.spacing;
      const z = p % 3 ? (rng() - 0.5) * 140 : Math.floor((rng() - 0.5) * 24) * cluster.spacing;
      const mask = naive.foliageClusterMask(cluster, seed, x, z);
      const cell = naive.strongestCell;
      assert.equal(field.strongest(x, z), mask);
      if (cell) assert.ok(field.isStrongestCell(...cell));
      const pick = naive.foliageClusterPick(cluster, seed, x, z);
      const weight = naive.foliageClusterWeight(cluster, seed, x, z);
      assert.equal(field.pick(x, z), pick);
      assert.equal(field.weight(x, z), weight);
      assert.equal(foliageClusterMask(cluster, seed, x, z), mask);
      assert.equal(foliageClusterPick(cluster, seed, x, z), pick);
      assert.equal(foliageClusterWeight(cluster, seed, x, z), weight);
    }
  }
});

for (const cluster of clusterCases) {
  test(`six species match the original slot walk for ${cluster.spacing} m spacing (seed ${cluster.maskSeed ?? 1101})`, () => {
    const seed = 1101, density = 0.09 * foliageClusterBoost(cluster);
    const species = { cluster, seed: cluster.maskSeed ?? seed };
    for (const size of [64, 512]) {
      const minX = -size / 2 - 3.25, minZ = -size / 4 - 7.75;
      for (let share = 0; share < 6; share += 1) {
        const stand = { from: share / 6, to: (share + 1) / 6, patch: 19 };
        const collect = (walk: typeof naive.forEachStandSlot): StandSlot[] => {
          const result: StandSlot[] = [];
          walk(seed, density, stand, minX, minZ, minX + size, minZ + size, (slot) => {
            result.push({ ...slot });
            return true;
          }, species);
          return result;
        };
        assert.deepEqual(collect(forEachStandSlot), collect(naive.forEachStandSlot), `${size} m, share ${share}`);
      }
    }
  });
}

test("oneSpecies can stop at the same slot as the original walk", () => {
  const seed = 1101, cluster = clusterCases[0], density = 0.09 * foliageClusterBoost(cluster);
  const stand = { from: 5 / 6, to: 1, patch: 0 };
  const collect = (walk: typeof naive.forEachStandSlot): StandSlot[] => {
    const result: StandSlot[] = [];
    let reused: StandSlot | undefined;
    walk(seed, density, stand, -64, -64, 0, 0, (slot) => {
      reused ??= slot;
      assert.strictEqual(slot, reused);
      result.push({ ...slot });
      return result.length < 17;
    }, { cluster, seed });
    return result;
  };
  const expected = collect(naive.forEachStandSlot);
  assert.equal(expected.length, 17);
  assert.deepEqual(collect(forEachStandSlot), expected);
});

const matrixType = normalizeFoliageTypeParams({
  alignToNormal: false, scaleMin: [0.85, 1, 1], scaleMax: [1.15, 1, 1], zOffsetMin: -0.2, zOffsetMax: 0.15,
});
const driftRule: FoliageRuleParams = {
  layerId: "meadow", density: 0.09, minWeight: 0, seed: 1101,
  stand: { from: 0, to: 1 / 6, patch: 0 }, cluster: clusterCases[0],
};

test("clustered cells match the original matrices with and without a stand", () => {
  const request = { cellX: -3, cellZ: -3, cellSize: 64, keepFraction: 0.74, maxInstances: 17 };
  const surface: FoliageSurface = { ...FLAT, bounds: { minX: -192, maxX: -128, minZ: -192, maxZ: -128 } };
  const base = { layerId: "meadow", density: 0.09, minWeight: 0, seed: 1101, edgeScale: 0.3 };
  for (const rule of [
    { ...base, cluster: { spacing: 7, radius: 2.6 } },
    { ...base, cluster: { spacing: 28, radius: 8.5, invert: true, maskSeed: 1217 } },
    { ...base, stand: { from: 2 / 6, to: 3 / 6, patch: 19 }, cluster: clusterCases[2] },
    { ...base, stand: { from: 0, to: 1 / 6, patch: 0 }, cluster: clusterCases[0] },
  ] satisfies FoliageRuleParams[]) {
    const expected = naive.generateFoliageCell(rule, matrixType, surface, request);
    assert.equal(expected.count, request.maxInstances);
    assert.deepEqual(generateFoliageCell(rule, matrixType, surface, request), expected);
  }
});

test("a 512 m drift block has the original matrix bytes and order", () => {
  const request = { blockX: 0, blockZ: 0, cellSize: 64, cellsPerSide: 8, keepFraction: 1 };
  const surface: FoliageSurface = { ...FLAT, bounds: { minX: 0, maxX: 512, minZ: 0, maxZ: 512 } };
  const expected = naive.generateFoliageBlock(driftRule, matrixType, surface, request);
  const actual = generateFoliageBlock(driftRule, matrixType, surface, request);
  assert.ok(expected.count > 0);
  assert.deepEqual(actual, expected);
  assert.deepEqual(new Uint8Array(actual.matrices.buffer), new Uint8Array(expected.matrices.buffer));
});
