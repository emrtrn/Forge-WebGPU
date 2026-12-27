import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "vitest";
import { createServices, normalizeComponent, normalizeJsonAsset } from "../../core/index.ts";
import { generateFoliageCell } from "../../engine/foliage/proceduralFoliage.ts";
import { riverEcosystemRules } from "../../engine/water/ecosystem/riverEcosystemRules.ts";
import type { RiverLock } from "../../engine/water/ecosystem/riverLocks.ts";
import { riverPlacementSample, riverWetAt } from "../../engine/water/ecosystem/riverHabitatSet.ts";
import { ecosystem, grass, habitat, landOf, type } from "../../engine/water/ecosystem/riverTestFixture.ts";
import { RiverEcosystem, RiverEcosystemProfileAssetType } from "../water/schema.ts";
import { compileWaterRules, loadWaterProfile, waterEcosystemKinds } from "./waterEcosystems.ts";

const bed = (_x: number, z: number) => (Math.abs(z - 16) - 4.5) / 3;
const bar = (x: number, z: number) => Math.max(bed(x, z), Math.min(6 - Math.abs(x - 32), 1.65 - Math.abs(z - 16)) / 4);
const river = (heightAt: typeof bed) => habitat([0, 16, 32, 48, 64], () => 16, heightAt);
const split = structuredClone(river(bar)), plain = river(bed);

test("only a closed dry contour between two wet arms qualifies, including across a patch seam", () => {
  assert.equal(split.islands?.length, 1);
  const island = split.islands![0]!;
  assert.ok(island.sections.length > 2 && island.sections.every(s => s.rise > 0 && s.leftDepth > 0 && s.rightDepth > 0));
  for (const x of [30, 34]) {
    for (const z of [13, 19]) {
      assert.ok(riverWetAt(split, x, z));
      assert.equal(riverPlacementSample(split, x, z)?.island, false);
    }
    assert.equal(riverPlacementSample(split, x, 16)?.island, true);
    assert.equal(riverPlacementSample(split, x, 22)?.island, false);
  }
  assert.ok(!plain.islands);
  // Two channels without a rejoin, and a peninsula connected to the outer bank.
  assert.ok(!river((_, z) => bar(32, z)).islands);
  assert.ok(!river((x, z) => Math.max(bar(x, z), Math.min(1.6 - Math.abs(x - 32), z - 15) / 3)).islands);
});

test("a dry location belongs to just one landform, independent of cell order", () => {
  const land = landOf(split);
  land.heightAt = bar;
  const grow = (landform: "island" | "mainland" | "any", cells: number[]) => {
    const rule = riverEcosystemRules("brook", ecosystem, [{ ...grass, landform }]).rules[0]!.rule;
    return cells.flatMap(cellX => {
      const { count, matrices } = generateFoliageCell(rule, { ...type, footprint: [] }, land,
        { cellX, cellZ: 0, cellSize: 32, keepFraction: 1 });
      return Array.from({ length: count }, (_, i) => {
        const x = matrices[i * 16 + 12]!, z = matrices[i * 16 + 14]!;
        if (landform !== "any") {
          assert.ok(bar(x, z) > 0);
          assert.equal(riverPlacementSample(split, x, z)?.island, landform === "island");
        }
        return x + "/" + z;
      });
    }).sort();
  };
  const left = grow("island", [0]), right = grow("island", [1]), mainland = grow("mainland", [0, 1]);
  assert.ok(left.length && right.length && mainland.length);
  const both = [...left, ...right].sort();
  assert.deepEqual(grow("island", [1, 0]), both);
  const all = [...both, ...mainland];
  assert.equal(new Set(all).size, all.length);
  // The unfiltered bank band can extend into shallow water at its feathered edge.
  const dry = grow("any", [0, 1]).filter(key => {
    const [x, z] = key.split("/").map(Number) as [number, number];
    return bar(x, z) > 0 && riverPlacementSample(split, x, z)!.distance < 0;
  });
  assert.deepEqual(all.sort(), dry);
});

const starter = (name: string) => JSON.parse(readFileSync(`content/packs/starter/ecosystems/${name}.riverecosystem.json`, "utf8"));
const kind = waterEcosystemKinds(createServices()).find(k => k.label === "river ecosystem")!;
const braided = starter("BraidedRiver");
const component = (profile: string, reaches: object[] = []) => normalizeComponent(RiverEcosystem,
  { type: "forge.riverEcosystem@1", profile, reaches }, { strict: true }).value!;

test("Braided River switches off with a reason and rechecks a rebuilt habitat without reloading the profile", async () => {
  assert.deepEqual(normalizeJsonAsset(RiverEcosystemProfileAssetType, braided, { strict: true }).issues, []);
  const data = component(braided.id);
  const profile = await loadWaterProfile(kind, data, async () => braided, assert.fail);
  const compile = (water: typeof plain) => compileWaterRules("act_brook", data, profile, water, () => type);
  assert.deepEqual(compile(plain).rules, []);
  assert.deepEqual(compile(plain).skipped, [{ layer: "profile", reason: "no river island" }]);
  const active = compile(split);
  assert.equal(active.rules.length, braided.layers.length);
  assert.ok(active.rules.some(r => r.rule.water?.landform === "island"));
  assert.ok(active.rules.some(r => r.rule.water?.landform === "mainland"));
  assert.deepEqual(compile(plain).rules, []);
});

test("a local Braided profile needs an island in its own reach and leaves the base intact elsewhere", async () => {
  const main = starter("MountainRiver");
  const reach = (id: string, from: number, to: number) => ({ id, profile: braided.id, from: { x: from, z: 16 }, to: { x: to, z: 16 } });
  const data = component(main.id, [reach("plain", 2, 12), reach("split", 22, 44)]);
  const profile = await loadWaterProfile(kind, data, async id => id === main.id ? main : braided, assert.fail);
  const result = profile!.rules("act_brook", data, split);
  assert.deepEqual(result.problems, [{ id: "plain", reason: "no river island" }]);
  assert.deepEqual(result.rules[0]!.rule.water!.reach!.spans.map(s => s.id), ["split"]);
  assert.ok(result.rules.some(r => r.rule.water?.landform === "island"));
});

test("a locked island plant is withheld if the dry island vanishes or it moves to the bank", () => {
  const locked = (water: typeof split, z: number) => {
    const locks: RiverLock[] = [{ id: "fixed", layer: "grass", foliageType: "grass", position: [32, 0, z],
      scale: [1, 1, 1], rotation: [0, 0, 0, 1], ground: 0 }];
    const result = riverEcosystemRules("brook", { ...ecosystem, locks }, [{ ...grass, landform: "island" }], [],
      undefined, { water, typeOf: () => type, inactive: !water.islands?.length });
    return "lockProblems" in result ? result.lockProblems : [];
  };
  assert.deepEqual(locked(split, 16), []);
  for (const issues of [locked(plain, 16), locked(split, 22)]) {
    assert.deepEqual(issues, [{ id: "fixed", reason: "outside habitat" }]);
  }
});
