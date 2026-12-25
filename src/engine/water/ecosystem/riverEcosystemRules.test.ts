import assert from "node:assert/strict";
import { test } from "vitest";
import { normalizeFoliageTypeParams } from "../../foliage/foliageTypeParams.ts";
import { foliageWaterMask, generateFoliageCell, type FoliageRuleParams, type FoliageSurface } from "../../foliage/proceduralFoliage.ts";
import { lakeEcosystemLayerSeed, resolveLakeEcosystemAround } from "./lakeEcosystemRules.ts";
import { defaultRiverZones, riverEcosystemRules, RIVER_ZONE_IDS, type RiverEcosystemLayerInput } from "./riverEcosystemRules.ts";

const ecosystem = { enabled: true, seed: 72, bankWidth: 90 };
const off = { enabled: false, min: 0, max: 0, falloff: 0 };
const layer: RiverEcosystemLayerInput = {
  id: "rush", foliageType: "rushes", zone: "margin", density: 1, depth: off, distance: off,
  slope: { min: 0, max: 90, falloff: 0 }, cluster: { enabled: false, spacing: 0, radius: 0 },
  noise: { amount: 0, scale: 1 }, edgeScale: 1,
};

test("river zones separate bank, shallow margin and channel without floating or shelter", () => {
  const layers = RIVER_ZONE_IDS.map(zone => ({ ...layer, id: zone, zone }));
  const { rules } = riverEcosystemRules("brook", ecosystem, layers);
  assert.equal(rules.length, 3);
  for (const { rule, id, layer, category } of rules) {
    assert.equal(id, "river:brook/" + layer);
    assert.equal(category, "");
    assert.equal(rule.seed, lakeEcosystemLayerSeed(72, "brook", layer));
    assert.equal(rule.water?.anchor, undefined);
    assert.equal(rule.water?.shelter, undefined);
  }
  const weights = (distance: number, depth: number) => rules.map(({ rule }) =>
    foliageWaterMask(rule.water!, { level: 0, distance, shelter: 0 }, -depth));
  assert.deepEqual(weights(-12, -1), [1, 0, 0]);
  assert.deepEqual(weights(-14, -1), [0, 0, 0]);
  const [bank, margin, channel] = weights(0.5, 0.3);
  assert.ok(bank! > 0 && bank! < 1);
  assert.equal(margin, 1);
  assert.equal(channel, 0);
  assert.deepEqual(weights(16, 2), [0, 0, 1]);
  assert.ok(Number.isFinite(defaultRiverZones(4).channel.distance!.max));
  assert.equal(defaultRiverZones(-1).bank.distance!.falloff, 0);
});

test("surface calm is mandatory even with shelter disabled and a wide or disabled band", () => {
  const base = riverEcosystemRules("brook", ecosystem, [layer]);
  assert.deepEqual(riverEcosystemRules("brook", ecosystem, [{ ...layer, anchor: "ground", calm: off }]), base);
  for (const calm of [off, { enabled: true, min: 0, max: 1, falloff: 1 }]) {
    const lily = { ...layer, anchor: "surface" as const, calm };
    const result = riverEcosystemRules("brook", ecosystem, [lily]);
    assert.deepEqual(riverEcosystemRules("brook", { ...ecosystem, shelterInfluence: 0 }, [lily]), result);
    const mask = (value: number) => foliageWaterMask(result.rules[0]!.rule.water!, { level: 0, distance: 1, shelter: 1, calm: value }, -0.3);
    assert.equal(mask(0.349), 0);
    assert.equal(mask(0.5), 1);
  }
});

test("a layer with a paint grows only on that paint", () => {
  const { rules } = riverEcosystemRules("brook", ecosystem, [layer, { ...layer, id: "bar", onPaint: " rivergravel " }, { ...layer, id: "turf", onPaint: "rivergravel", onPaintWeight: 0 }]);
  assert.deepEqual(rules.map(({ rule }) => [rule.layerId, rule.minWeight]), [["", 0], ["rivergravel", 0.5], ["rivergravel", 0]]);
});

test("only enabled bend bands compile and a missing bend reads as straight", () => {
  const bend = { min: 0.5, max: 1, falloff: 0.2 };
  const { rules } = riverEcosystemRules("brook", ecosystem, [
    { ...layer, bend: off }, { ...layer, id: "inside", bend: { ...bend, enabled: true } },
  ]);
  assert.ok(!("bend" in rules[0]!.rule.water!));
  const band = rules[1]!.rule.water!;
  assert.deepEqual(band.bend, bend);
  const sample = { level: 0, distance: 1, shelter: 0 };
  assert.equal(foliageWaterMask(band, sample, -0.3), 0);
  assert.ok(Math.abs(foliageWaterMask(band, { ...sample, bend: 0.4 }, -0.3) - 0.5) < 1e-6);
});

test("even a reversed distance override with a long fade excludes unknown land", () => {
  const distance = { enabled: true, min: -10, max: -40, falloff: 4 };
  const { rules } = riverEcosystemRules("brook", ecosystem, [{ ...layer, zone: "bank", distance }]);
  const band = rules[0]!.rule.water!;
  const weight = (distance: number) => foliageWaterMask(band, { level: 0, distance, shelter: 0 }, 1);
  assert.equal(weight(-15.5), 1);
  assert.equal(weight(-16), 0);
});

test("influence widens reversed bands and at zero never samples shelter", () => {
  const bend = { enabled: true, min: 0.5, max: -0.25, falloff: 0.1 };
  const shelter = { enabled: true, min: 0.75, max: 0.5, falloff: 0.2 };
  const band = (k: number) => riverEcosystemRules("brook", { ...ecosystem, bendInfluence: k, shelterInfluence: k },
    [{ ...layer, bend, shelter }]).rules[0]!.rule.water!;
  assert.deepEqual(band(1).bend, { min: 0.5, max: -0.25, falloff: 0.1 });
  assert.deepEqual(band(1).shelter, { min: 0.5, max: 0.75, falloff: 0.2 });
  assert.deepEqual(band(0.5).bend, { min: -0.625, max: 0.75, falloff: 0.1 });
  assert.deepEqual(band(0.5).shelter, { min: 0.25, max: 0.875, falloff: 0.2 });
  const free = band(0);
  assert.ok(!("bend" in free || "shelter" in free));
  assert.equal(foliageWaterMask(free, { level: 0, distance: 1, get shelter(): number { throw Error("unexpected walk"); } }, -0.2), 1);
});

const flat: FoliageSurface = {
  bounds: { minX: 0, minZ: 0, maxX: 256, maxZ: 256 },
  heightAt: () => 0, normalAt: () => [0, 1, 0], layerWeightAt: () => 1,
  water: () => ({ level: 0.2, distance: 1, shelter: 0 }),
};
const type = normalizeFoliageTypeParams({ randomYaw: true });
const tree = { ...layer, id: "alder", category: "bankTrees", stand: "trees", keepClear: true,
  cluster: { enabled: true, centre: true, spacing: 4, radius: 2 } };
const willow = { ...tree, id: "willow", cluster: layer.cluster };

function instances(rule: FoliageRuleParams) {
  const { count, matrices } = generateFoliageCell(rule, type, flat, { cellX: 0, cellZ: 0, cellSize: 256, keepFraction: 1, maxInstances: 10000 });
  return new Set(Array.from({ length: count }, (_, i) => matrices.subarray(i * 16, i * 16 + 16).join(",")));
}

test("centre multipliers thin the original transforms or densify one shared grid", () => {
  const compile = (category: number, multiplier: number, layers = [tree, willow]) =>
    riverEcosystemRules("brook", { ...ecosystem, density: { bankTrees: category },
      layerDensity: [{ layer: "alder", multiplier: 0 }, { layer: " alder ", multiplier }] }, layers).rules;
  const base = compile(1, 1), half = compile(1, 0.5), twice = compile(2, 1);
  const full = instances(base[0]!.rule), thin = instances(half[0]!.rule);
  assert.ok(full.size > 1000 && Math.abs(thin.size / full.size - 0.5) < 0.05);
  for (const matrix of thin) assert.ok(full.has(matrix));
  assert.deepEqual(instances(half[1]!.rule), instances(base[1]!.rule));
  assert.deepEqual(instances(compile(1, 0)[0]!.rule), instances(base[1]!.rule));
  assert.ok(Math.abs(instances(twice[0]!.rule).size / full.size - 2) < 0.1);
  assert.deepEqual(twice[0]!.rule.cluster, twice[1]!.rule.cluster);
  assert.equal(twice[0]!.rule.cluster!.radius, twice[0]!.rule.cluster!.spacing / 2);
  assert.deepEqual(compile(0.5, 2)[0], base[0]);
  const lone = [{ ...tree, stand: "" }];
  assert.equal(compile(1, 1, lone)[0]!.rule.stand, undefined);
  assert.deepEqual(compile(0.5, 0.5, lone)[0]!.rule.stand, { from: 0, to: 0.25, patch: 0 });
});

test("removing the first tree keeps its grid and redirects dependent rules to the remaining trees", () => {
  const result = riverEcosystemRules("brook", { ...ecosystem, layerDensity: [{ layer: tree.id, multiplier: 0 }] },
    [tree, willow, { ...layer, id: "roots", attachToStand: "trees" }, { ...layer, around: { layer: tree.id, inner: 1, outer: 3 } }]);
  assert.deepEqual(result.skipped, [{ layer: "alder", reason: "zero density" }]);
  const { rules } = resolveLakeEcosystemAround(result.rules, () => type);
  const survivor = rules[0]!.rule;
  assert.deepEqual(survivor.stand, { from: 0.5, to: 1, patch: 0 });
  assert.equal(rules[1]!.rule.attached?.[0]?.rule, survivor);
  assert.equal(rules[2]!.rule.around?.anchors[0]?.rule, survivor);
  assert.equal(rules[2]!.rule.clear?.[0]?.rule, survivor);
});
