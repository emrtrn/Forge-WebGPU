import assert from "node:assert/strict";
import { test as check } from "vitest";
import { lakeEcosystemRules, type LakeEcosystemInput, type LakeEcosystemLayerInput } from "./lakeEcosystemRules.ts";
import { defaultLakeZones } from "./lakeZones.ts";

const OFF = { enabled: false, min: 0, max: 0, falloff: 0 };
const layer = (patch: Partial<LakeEcosystemLayerInput>): LakeEcosystemLayerInput => ({
  id: "reeds", category: "reeds", zone: "shallow", foliageType: "ast_reed", density: 0.8, anchor: "ground",
  depth: OFF, distance: OFF, shelter: OFF, slope: { min: 0, max: 90, falloff: 0 },
  cluster: { enabled: true, spacing: 10, radius: 3 }, noise: { amount: 0, scale: 20 }, edgeScale: 1, ...patch,
});
const ECOSYSTEM: LakeEcosystemInput = { enabled: true, seed: 1042, shoreWidth: 8, density: { reeds: 0.5 } };

check("lake ecosystem: a layer compiles to a water rule with its zone's bands and the category density", () => {
  const { rules, skipped } = lakeEcosystemRules("act_lake", ECOSYSTEM, [layer({})]);
  assert.equal(skipped.length, 0);
  const [rule] = rules;
  assert.equal(rule!.id, "lake:act_lake/reeds");
  assert.equal(rule!.rule.layerId, "");
  assert.equal(rule!.rule.density, 0.4);
  assert.deepEqual(rule!.rule.water?.depth, defaultLakeZones(8).shallow.depth);
  assert.equal(rule!.rule.water?.body, "act_lake");
  assert.equal(rule!.rule.water?.anchor, undefined);
  assert.deepEqual(rule!.rule.cluster, { spacing: 10, radius: 3 });
});

check("lake ecosystem: an enabled layer band replaces the zone's, a surface layer floats", () => {
  const { rules } = lakeEcosystemRules("act_lake", ECOSYSTEM, [layer({
    id: "lilies", category: "waterLilies", zone: "surface", anchor: "surface", depth: { enabled: true, min: 2, max: 0.6, falloff: 0.2 },
  })]);
  assert.deepEqual(rules[0]!.rule.water?.depth, { min: 0.6, max: 2, falloff: 0.2 });
  assert.deepEqual(rules[0]!.rule.water?.distance, defaultLakeZones(8).surface.distance);
  assert.equal(rules[0]!.rule.water?.anchor, "surface");
});

check("lake ecosystem: layers that place nothing are reported, a disabled ecosystem has no rules", () => {
  const { rules, skipped } = lakeEcosystemRules("act_lake", ECOSYSTEM, [
    layer({ foliageType: null }), layer({ id: "rocks", category: "rocks", density: 0 }), layer({ id: "b" }), layer({ id: "b" }),
  ]);
  assert.deepEqual(rules.map((rule) => rule.layer), ["b"]);
  assert.deepEqual(skipped.map((entry) => entry.reason), ["no foliage type", "zero density", "duplicate layer id"]);
  assert.equal(lakeEcosystemRules("act_lake", { ...ECOSYSTEM, enabled: false }, [layer({})]).rules.length, 0);
});

check("lake ecosystem: a layer's seed depends on the lake, the layer and the seed only", () => {
  const seedOf = (lake: string, seed: number, layers: LakeEcosystemLayerInput[]) =>
    lakeEcosystemRules(lake, { ...ECOSYSTEM, seed }, layers).rules.find((rule) => rule.layer === "reeds")!.rule.seed;
  const base = seedOf("act_lake", 1042, [layer({})]);
  assert.equal(seedOf("act_lake", 1042, [layer({ id: "sedge" }), layer({ density: 2 })]), base);
  assert.notEqual(seedOf("act_lake", 1043, [layer({})]), base);
  assert.notEqual(seedOf("act_other", 1042, [layer({})]), base);
});

check("lake ecosystem: layers of one stand share a grid and one-species clusters, by density shares", () => {
  const { rules } = lakeEcosystemRules("act_lake", ECOSYSTEM, [
    layer({ id: "phragmites", stand: "reedbed", density: 1.2, cluster: { enabled: true, spacing: 20, radius: 6 } }),
    layer({ id: "sedge", category: "shorePlants", zone: "shore" }),
    layer({ id: "typha", stand: "reedbed", density: 0.4, cluster: { enabled: false, spacing: 5, radius: 1 } }),
  ]);
  const [phragmites, sedge, typha] = rules.map((entry) => entry.rule);
  // reeds × 0.5: 0.6 + 0.2.
  assert.ok(Math.abs(phragmites!.density - 0.8) < 1e-9);
  assert.equal(typha!.density, phragmites!.density);
  assert.equal(phragmites!.seed, typha!.seed);
  assert.equal(phragmites!.stand?.from, 0);
  assert.ok(Math.abs(phragmites!.stand!.to - 0.75) < 1e-9);
  assert.equal(typha!.stand?.from, phragmites!.stand!.to);
  assert.equal(typha!.stand?.to, 1);
  assert.deepEqual(phragmites!.cluster, { spacing: 20, radius: 6, oneSpecies: true });
  assert.deepEqual(typha!.cluster, phragmites!.cluster);
  assert.equal(sedge!.stand, undefined);
  assert.equal(sedge!.density, 0.8);
  assert.notEqual(sedge!.seed, phragmites!.seed);
});
