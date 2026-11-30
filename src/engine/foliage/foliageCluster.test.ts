import assert from "node:assert/strict";
import { test } from "vitest";
import { foliageClusterBoost, foliageClusterMask } from "./foliageCluster.ts";
import { normalizeFoliageTypeParams } from "./foliageTypeParams.ts";
import { generateFoliageCell, type FoliageRuleParams, type FoliageSurface } from "./proceduralFoliage.ts";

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
