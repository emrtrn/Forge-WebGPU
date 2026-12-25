import assert from "node:assert/strict";
import { test } from "vitest";
import { terrainMaskBand } from "../../terrain/terrainMask.ts";
import type { LakeEcosystemRule } from "./lakeEcosystemRules.ts";
import { defaultLakeZones, lakeZoneWeight } from "./lakeZones.ts";
import {
  capDepthBand, capSubmergedRules, encodeSubmergedSeed, lakeVisibleDepth, riverSubmergedSeeds, submergedPress, submergedSeedDepth, submergedSeeds,
  SUBMERGED_PRESS_MIN, SUBMERGED_TOP_MARGIN,
} from "./lakeSubmerged.ts";

test("visible depth: where the lake material shows the bed at the cutoff from straight above", () => {
  const clarity = { absorptionDistance: 2, bedVisibility: 0.9 };
  const depth = lakeVisibleDepth(clarity, 0.05);
  // lakeMaterial.ts `lakeWaterColumn`: transmitted = bedVisibility Ã— exp(âˆ’path / absorption) in the clearest channel.
  assert.ok(Math.abs(0.9 * Math.exp(-depth / 2) - 0.05) < 1e-9);
  assert.ok(Math.abs(depth - 5.78) < 0.01);
  assert.ok(lakeVisibleDepth({ ...clarity, absorptionDistance: 1 }, 0.05) < depth, "murkier water, shallower");
  assert.ok(lakeVisibleDepth(clarity, 0.1) < depth, "a higher cutoff, shallower");
  assert.equal(lakeVisibleDepth({ ...clarity, bedVisibility: 0.04 }, 0.05), 0, "a bed never that visible shows nowhere");
});

test("the submerged zone keeps water over its roots and leaves the open water free", () => {
  const zones = defaultLakeZones(8);
  const at = (zone: "submerged" | "open", depth: number) => lakeZoneWeight(zones[zone], { depth, distance: 10, slope: 0, shelter: 0.5 });
  assert.equal(at("submerged", 0.19), 0, "not in the shallows");
  assert.equal(at("submerged", 1.5), 1);
  for (const depth of [3.5, 4, 6]) assert.equal(at("submerged", depth), 0, `none in the open water at ${depth} m`);
  assert.ok(at("open", 3.6) > 0);
});

test("a depth band capped at the visible depth weighs nothing there and deeper", () => {
  const zone = { min: 0.4, max: 4, falloff: 1 };
  assert.equal(capDepthBand(zone, 6), zone, "a band that ends above the limit is kept");
  for (const limit of [4.5, 2.9, 1, 0.6]) {
    const band = capDepthBand(zone, limit)!;
    assert.equal(band.min, 0.4);
    assert.equal(terrainMaskBand(limit, band.min, band.max, band.falloff), 0, `zero at ${limit}`);
    assert.equal(terrainMaskBand(limit + 1, band.min, band.max, band.falloff), 0);
    assert.equal(terrainMaskBand(0.4, band.min, band.max, band.falloff), 1, "the shallow end still grows");
  }
  assert.equal(capDepthBand(zone, 0.4), null);
});

test("only the submerged zone's layers are capped; a layer wholly deeper is dropped", () => {
  const rule = (layer: string, zone: LakeEcosystemRule["zone"], depth: { min: number; max: number; falloff: number }): LakeEcosystemRule => ({
    id: `lake:a/${layer}`, layer, category: "submerged", zone, foliageType: layer, rule: { layerId: "", density: 1, minWeight: 0, seed: 1, water: { body: "a", depth } },
  });
  const { rules, dropped } = capSubmergedRules([
    rule("hornwort", "submerged", { min: 0.4, max: 4, falloff: 1 }),
    rule("deep", "submerged", { min: 3, max: 5, falloff: 0 }),
    rule("reeds", "shallow", { min: 0, max: 4, falloff: 1 }),
  ], 2.5);
  assert.deepEqual(rules.map((one) => one.layer), ["hornwort", "reeds"]);
  assert.deepEqual(dropped, ["deep"]);
  assert.deepEqual(rules[0]!.rule.water?.depth, { min: 0.4, max: 1.5, falloff: 1 });
  assert.deepEqual(rules[1]!.rule.water?.depth, { min: 0, max: 4, falloff: 1 }, "other zones untouched");
});

test("a submerged seed carries the water's depth; an instance without one keeps its height", () => {
  for (const depth of [0, 0.37, 2.5, 40]) assert.ok(Math.abs(submergedSeedDepth(encodeSubmergedSeed(depth))! - depth) <= 0.005);
  assert.ok(encodeSubmergedSeed(600) <= 0xffffff, "fits the instance's 24 seed bits");
  assert.equal(submergedSeedDepth(0), null);
  const input = { min: [0, 0] as const, nx: 2, nz: 2, spacing: 1, heights: new Float32Array(9).fill(-1.2), level: 0 };
  const matrices = new Float32Array(32);
  matrices[12] = 1; matrices[14] = 1; matrices[16 + 12] = 9;
  const seeds = submergedSeeds(input, matrices, 2);
  assert.ok(Math.abs(submergedSeedDepth(seeds[0]!)! - 1.2) < 0.006);
  assert.equal(seeds[1], 0, "off the lake's grid");
  assert.equal(submergedPress(null, 1), 1);
  assert.equal(submergedPress(2, 1), 1, "deep enough");
  assert.ok(Math.abs(submergedPress(0.55, 1) - (0.55 - SUBMERGED_TOP_MARGIN)) < 1e-9, "the top stays under the surface");
  assert.equal(submergedPress(0.05, 1), SUBMERGED_PRESS_MIN);
});

test("on a river a submerged seed follows the level along the way", () => {
  const matrices = new Float32Array(48);
  for (const [index, x, y] of [[0, 0, 9], [1, 10, 9], [2, 99, 9]] as const) { matrices[index * 16 + 12] = x; matrices[index * 16 + 13] = y; }
  const seeds = riverSubmergedSeeds((x) => x > 50 ? null : 10 - x * 0.05, matrices, 3);
  assert.ok(Math.abs(submergedSeedDepth(seeds[0]!)! - 1) < 0.006);
  assert.ok(Math.abs(submergedSeedDepth(seeds[1]!)! - 0.5) < 0.006, "half a metre lower downstream");
  assert.equal(seeds[2], 0, "off the river");
});
