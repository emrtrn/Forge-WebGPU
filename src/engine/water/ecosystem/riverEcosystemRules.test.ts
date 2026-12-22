import assert from "node:assert/strict";
import { test } from "vitest";
import { foliageWaterMask } from "../../foliage/proceduralFoliage.ts";
import { lakeEcosystemLayerSeed } from "./lakeEcosystemRules.ts";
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
