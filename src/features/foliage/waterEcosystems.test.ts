import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "vitest";
import { createServices, normalizeComponent, normalizeJsonAsset } from "../../core/index.ts";
import { normalizeFoliageTypeParams } from "../../engine/foliage/foliageTypeParams.ts";
import { buildRiverWaterRibbon } from "../../engine/water/riverRibbon.ts";
import { riverHabitatSetSteps } from "../../engine/water/ecosystem/riverHabitatSet.ts";
import { finishWork } from "../../engine/work/cooperativeWork.ts";
import { RiverEcosystem, RiverEcosystemProfileAssetType } from "../water/schema.ts";
import { compileWaterRules, loadWaterProfile, profilesChanged, waterEcosystemKinds } from "./waterEcosystems.ts";

const starter = (name: string) => JSON.parse(readFileSync(`content/packs/starter/ecosystems/${name}.riverecosystem.json`, "utf8"));

test("murky river water trims submerged stands but keeps flowers, floating leaves and bank plants", () => {
  const kind = waterEcosystemKinds(createServices()).find(k => k.label === "river ecosystem")!;
  for (const name of ["WetlandRiver", "VegetatedStream"]) {
    const raw = starter(name);
    const asset = normalizeJsonAsset(RiverEcosystemProfileAssetType, raw, { strict: true });
    assert.deepEqual(asset.issues, []);
    const profile = kind.profile(raw)!;
    const data = normalizeComponent(RiverEcosystem, { type: "forge.riverEcosystem@1", profile: raw.id }, { strict: true }).value!;
    const submerged = profile.riverLayers!.filter(l => /^(calm-milfoil|pondweed|eelgrass)/.test(l.id));
    assert.equal(submerged.length, 2);
    const type = normalizeFoliageTypeParams({});
    const typeOf = (id: string) => ({ ...type, underwaterHeight: submerged.some(l => l.foliageType === id) ? 0.3 : 0 });
    const compile = (absorptionDistance: number) => compileWaterRules("act_brook", data, profile, undefined, typeOf,
      { absorptionDistance, bedVisibility: 0.9 });
    const clear = compile(2), dark = compile(0.01), partial = compile(0.06);
    assert.deepEqual(clear.skipped, []);
    assert.equal(clear.rules.length, profile.riverLayers!.length);
    assert.deepEqual(dark.skipped.map(s => s.layer), submerged.map(l => l.id));
    assert.deepEqual(dark.rules, clear.rules.filter(r => !submerged.some(l => l.id === r.layer)));
    assert.ok(partial.rules.some(r => {
      const depth = r.rule.water?.depth;
      return submerged.some(l => l.id === r.layer) && depth && depth.max + depth.falloff < 0.48;
    }));
    const floating = clear.rules.filter(r => r.rule.water?.anchor === "surface");
    assert.ok(floating.length > 0 && floating.every(r => r.rule.water!.calm!.min >= 0.5));
    assert.equal(clear.rules.filter(r => r.rule.water?.streamHeight === 0.32).length, name === "VegetatedStream" ? 3 : 0);
  }
});

test("reach profiles load once, resolve against current water and fail independently of the river", async () => {
  const kind = waterEcosystemKinds(createServices()).find(kind => kind.label === "river ecosystem")!;
  const main = starter("RiverSedge"), other = starter("MountainRiver");
  const missing = "ast_00000000000000000000000000000001";
  const reach = { from: { x: 4, z: 0 }, to: { x: 16, z: 0 } };
  const component = normalizeComponent(RiverEcosystem, { type: "forge.riverEcosystem@1", profile: main.id, reaches: [
    { ...reach, id: "local", profile: other.id }, { ...reach, id: "a", profile: missing }, { ...reach, id: "b", profile: missing },
    { ...reach, id: "off", enabled: false, profile: "ast_00000000000000000000000000000002" },
  ] }, { strict: true });
  assert.deepEqual(component.issues, []);
  const data = component.value!;
  assert.equal(data.reachBlend, 12);
  assert.equal(data.density.floating, 1);
  assert.equal(data.reaches[0]!.density.floating, 1);
  assert.equal(data.reaches[0]!.variation, 0);
  const reads: string[] = [], warnings: string[] = [];
  const profile = await loadWaterProfile(kind, data, async id => {
    reads.push(id);
    if (id === missing) throw new Error("not found");
    return id === main.id ? main : other;
  }, message => warnings.push(message));
  assert.deepEqual(reads.sort(), [main.id, other.id, missing].sort());
  assert.equal(warnings.length, 1);
  assert.ok(warnings[0]!.includes(missing));
  const base = profile!.rules("act_brook", data);
  assert.deepEqual(base, kind.profile(main)!.rules("act_brook", data));
  const groundAt = () => -1;
  const ribbon = buildRiverWaterRibbon({
    id: "brook", smooth: false,
    points: [0, 24].map(x => ({ id: String(x), position: [x, 0, 0], width: 4, falloff: 0 })),
    segments: [{ id: "s0", startPointId: "0", endPointId: "24" }],
  }, { heightAt: groundAt, surfaceLevel: 0, widthScale: 1, sampleSpacing: 1 });
  const water = finishWork(riverHabitatSetSteps({ ribbon, origin: [0, 0, 0], groundAt, body: "act_brook", terrain: "land", version: 1 }));
  const local = profile!.rules("act_brook", data, water);
  assert.deepEqual(local.problems?.map(p => p.id), ["a", "b"]);
  assert.deepEqual(local.rules[0]!.rule.water!.reach!.spans.map(s => s.id), ["local"]);
  assert.ok(local.rules.some(r => r.id.includes("local") && r.foliageType === other.layers[0].foliageType));
  const lost = profile!.rules("act_brook", data, { ...water, version: 2, patches: new Map() });
  assert.deepEqual(lost.rules, base.rules);
  assert.ok(lost.problems?.some(p => p.id === "local"));
  const changed = structuredClone(data);
  changed.reaches[0]!.to.x = 10;
  assert.ok(!profilesChanged(data, changed));
  assert.equal(profile!.rules("act_brook", changed, water).rules[0]!.rule.water!.reach!.spans[0]!.to, 10);
  changed.reaches[0]!.enabled = false;
  assert.ok(profilesChanged(data, changed));
});
