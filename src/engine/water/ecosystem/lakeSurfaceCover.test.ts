import assert from "node:assert/strict";
import { test } from "vitest";
import type { FoliageRuleParams } from "../../foliage/proceduralFoliage.ts";
import type { LakeEcosystemRule } from "./lakeEcosystemRules.ts";
import { lakeFloatingCover, lakeOpenWaterScale, scaleFloatingRules } from "./lakeSurfaceCover.ts";
import type { LakeWaterField } from "./lakeWaterField.ts";

// 21 × 21 vertices, 1 m apart: the left half is dry, the right half water 1 m deep, sheltered in its top rows.
const field: LakeWaterField = {
  min: [0, 0], nx: 20, nz: 20, spacing: 1, level: 5, maxDistance: 64,
  distance: Float32Array.from({ length: 441 }, (_, v) => (v % 21) - 10),
  shelter: Float32Array.from({ length: 441 }, (_, v) => (Math.floor(v / 21) >= 15 ? 1 : 0)),
};
const heights = new Float32Array(441).fill(4);
const floating = (density: number, extra: Partial<FoliageRuleParams> = {}): FoliageRuleParams => ({
  layerId: "", minWeight: 0, density, seed: 1, water: { body: "lake", anchor: "surface" }, ...extra,
});

test("the floating cover is density × footprint area over the water, read through each rule's band", () => {
  // One instance per 4 m², a 0.5 m footprint at scale 1: π / 16 of the water.
  const cover = lakeFloatingCover(field, heights, [{ rule: floating(0.25), radius: 0.5, scaleMin: 1, scaleMax: 1 }]);
  assert.ok(Math.abs(cover - Math.PI / 16) < 1e-6, String(cover));
  // Scale 0.8..1.22: the mean of s², not of s.
  const scaled = lakeFloatingCover(field, heights, [{ rule: floating(0.25), radius: 0.5, scaleMin: 0.8, scaleMax: 1.22 }]);
  assert.ok(Math.abs(scaled / cover - (1.22 ** 3 - 0.8 ** 3) / (3 * 0.42)) < 1e-6);
  // Sheltered rows only (6 of 21 rows): the band's share.
  const sheltered = lakeFloatingCover(field, heights, [{ rule: floating(0.25, { water: { body: "lake", anchor: "surface", shelter: { min: 0.6, max: 1, falloff: 0 } } }), radius: 0.5, scaleMin: 1, scaleMax: 1 }]);
  assert.ok(Math.abs(sheltered - cover * 6 / 21) < 1e-6);
  // Out of the depth band: none.
  assert.equal(lakeFloatingCover(field, heights, [{ rule: floating(1, { water: { body: "lake", anchor: "surface", depth: { min: 2, max: 3, falloff: 0 } } }), radius: 1, scaleMin: 1, scaleMax: 1 }]), 0);
});

test("open water scales the floating rules down to its share, a stand together, never up", () => {
  assert.equal(lakeOpenWaterScale(0.1, 0.7), 1);
  assert.ok(Math.abs(lakeOpenWaterScale(0.6, 0.7) - 0.5) < 1e-9);
  assert.equal(lakeOpenWaterScale(0.6, 1), 0);
  const entry = (id: string, rule: FoliageRuleParams): LakeEcosystemRule => ({ id, layer: id, category: "x", zone: "surface", foliageType: id, rule });
  const rules = [
    entry("lily", floating(0.4, { seed: 7, stand: { from: 0, to: 0.5, patch: 0 } })),
    entry("stand-mate", { layerId: "", minWeight: 0, density: 0.4, seed: 7, stand: { from: 0.5, to: 1, patch: 0 }, water: { body: "lake" } }),
    entry("reed", { layerId: "", minWeight: 0, density: 0.3, seed: 9, water: { body: "lake" } }),
  ];
  const scaled = scaleFloatingRules(rules, 0.5);
  assert.deepEqual(scaled.map(({ rule }) => rule.density), [0.2, 0.2, 0.3]);
  assert.deepEqual(scaleFloatingRules(rules, 1).map(({ rule }) => rule.density), [0.4, 0.4, 0.3]);
});
