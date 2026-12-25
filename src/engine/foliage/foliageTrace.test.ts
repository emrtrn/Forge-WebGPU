import assert from "node:assert/strict";
import { test } from "vitest";
import { resolveLakeEcosystemAround } from "../water/ecosystem/lakeEcosystemRules.ts";
import { riverEcosystemRules } from "../water/ecosystem/riverEcosystemRules.ts";
import { resolveRiverReaches } from "../water/ecosystem/riverReaches.ts";
import { ecosystem, grass, layers, reach, set, surface, type } from "../water/ecosystem/riverTestFixture.ts";
import type { FoliageReject } from "./foliageTrace.ts";
import { generateFoliageCell, type FoliageRuleParams } from "./proceduralFoliage.ts";

const request = { cellX: 1, cellZ: 0, cellSize: 32, keepFraction: 1 };
const stand = { ...grass, id: "clumps", stand: "flowers", cluster: { enabled: true, radius: 2, spacing: 4 } };

function check(rule: FoliageRuleParams, maxInstances: number) {
  const options = { ...request, maxInstances };
  const plain = generateFoliageCell(rule, type, surface, options);
  const drops: FoliageReject[] = [];
  const traced = generateFoliageCell(rule, type, surface, options, (reason, x, z) => {
    assert.ok(x >= 32 && x < 64 && z >= 0 && z < 32, "no neighbour anchor queries");
    drops.push(reason);
  });
  assert.equal(traced.count, plain.count);
  assert.deepEqual(new Uint8Array(traced.matrices.buffer), new Uint8Array(plain.matrices.buffer));
  return { count: traced.count, drops };
}

test("tracing walks past the cap without changing the planted bytes or counting anchor work", () => {
  const profile = [...layers, stand, { ...stand, id: "other" }];
  const compiled = riverEcosystemRules("brook", ecosystem, profile);
  const { rules } = resolveLakeEcosystemAround(compiled.rules, () => type);
  assert.equal(rules.length, profile.length);
  let trees = 0;
  for (const { layer, rule } of rules) {
    const full = check(rule, 4096), small = check(rule, 2);
    assert.ok(full.count > 2, layer);
    assert.equal(small.count, 2);
    assert.equal(small.count + small.drops.filter(d => d === "budget").length, full.count, layer);
    assert.deepEqual(small.drops.filter(d => d !== "budget"), full.drops);
    const candidates = full.count + full.drops.length;
    if (layer === "tree" || layer === "willow") trees += full.count;
    if (rule.attached) assert.equal(candidates, trees);
    if (layer === "grass") assert.equal(candidates, 32 ** 2);
    if (layer === "moss") assert.ok(full.drops.includes("around"));
    if (layer === "clumps") assert.ok(full.drops.includes("cluster"));
  }
});

test("deferred ownership consumes the same slots of a capped cell on both sides", () => {
  const { spans } = resolveRiverReaches(set, [reach]);
  const compiled = riverEcosystemRules("brook", { ...ecosystem, reaches: [reach] }, layers, spans);
  const { rules } = resolveLakeEcosystemAround(compiled.rules, () => type);
  for (const { id } of layers) {
    const split = rules.filter(r => r.layer === id).map(({ rule }) => check(rule, 2));
    assert.equal(split[0]!.count + split[1]!.count, 2, id);
    assert.ok(split.some(row => row.drops.includes("reach")), id);
  }
});

test("a centre reports the first failing mask factor, or bands for the product alone", () => {
  const rule = {
    seed: 1, density: 1, layerId: "soil", minWeight: 0, fadeIn: 1,
    cluster: { centre: true, spacing: 4, radius: 2 },
    water: { body: "brook", distance: { min: 0, max: 1, falloff: 1 } },
  };
  for (const [paint, distance, expected] of [[0.4, -0.6, "paint"], [0.6, -0.6, "habitat"], [0.6, -0.4, "bands"]] as const) {
    const drops = new Set<FoliageReject>();
    const cell = generateFoliageCell(rule, type, {
      ...surface, layerWeightAt: () => paint, water: () => ({ level: 0, shelter: 0, distance }),
    }, request, reason => drops.add(reason));
    assert.equal(cell.count, 0);
    assert.deepEqual([...drops], [expected]);
  }
});

test("the brush answers only for plants the habitat would have let grow", () => {
  const exclude = Object.fromEntries(Array.from({ length: 256 }, (_, i) => [`${16 + i % 16},${Math.floor(i / 16)}`, true as const]));
  for (const cluster of [undefined, { centre: true, spacing: 4, radius: 2 }]) {
    const rule = { seed: 1, density: 1, layerId: "", minWeight: 0, ...(cluster ? { cluster } : {}),
      water: { body: "brook", distance: { min: 0, max: 1, falloff: 1 } } };
    const run = (lakeMask?: FoliageRuleParams["lakeMask"]) => {
      const drops: FoliageReject[] = [];
      const cell = generateFoliageCell({ ...rule, ...(lakeMask ? { lakeMask } : {}) }, type,
        { ...surface, water: (_, x) => ({ level: 0, shelter: 0, distance: x < 48 ? 0.5 : -0.7 }) }, request, reason => drops.push(reason));
      return { count: cell.count, brush: drops.filter(d => d === "brush").length, habitat: drops.filter(d => d === "habitat").length };
    };
    const open = run(), erased = run({ exclude });
    assert.ok(open.count && open.habitat);
    assert.deepEqual(erased, { count: 0, brush: open.count, habitat: open.habitat });
  }
});
