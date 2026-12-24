import assert from "node:assert/strict";
import { test as check } from "vitest";
import { lakeEcosystemRules, resolveLakeEcosystemAround, type LakeEcosystemInput, type LakeEcosystemLayerInput } from "./lakeEcosystemRules.ts";
import { normalizeFoliageTypeParams } from "../../foliage/foliageTypeParams.ts";
import { generateFoliageCell, type FoliageSurface } from "../../foliage/proceduralFoliage.ts";
import { editLakeBrushMask, lakeBrushDab, LAKE_BRUSH_CELL } from "./lakeBrushMask.ts";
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

check("lake ecosystem: per-layer density multiplies the category without disturbing another layer", () => {
  const layers = [layer({ id: "reed-a" }), layer({ id: "reed-b" }), layer({ id: "reed-c" })];
  const baseline = lakeEcosystemRules("act_lake", ECOSYSTEM, layers).rules;
  const result = lakeEcosystemRules("act_lake", { ...ECOSYSTEM, layerDensity: [
    { layer: "unknown", multiplier: 2 }, { layer: "reed-a", multiplier: 2 }, { layer: " reed-a ", multiplier: 0.25 }, { layer: "reed-c", multiplier: 0 },
  ] }, layers);
  assert.equal(result.rules[0]?.rule.density, 0.1);
  assert.equal(result.rules[0]?.rule.seed, baseline[0]?.rule.seed);
  assert.deepEqual(result.rules[1], baseline[1]);
  assert.deepEqual(result.skipped, [{ layer: "reed-c", reason: "zero density" }]);
});

check("lake ecosystem: brush strokes preserve the seed, change the target layer and respect exclusion", () => {
  const layers = [layer({ cluster: { enabled: false, spacing: 10, radius: 3 } }), layer({ id: "other" })];
  const cells = new Set<string>();
  lakeBrushDab(cells, -4, 4, 3);
  assert.ok(cells.has("-2,2"));
  const type = normalizeFoliageTypeParams({});
  const surface: FoliageSurface = {
    heightAt: () => 0, normalAt: () => [0, 1, 0], layerWeightAt: () => 1,
    bounds: { minX: -16, minZ: 0, maxX: 0, maxZ: 16 },
    water: (_body, x) => ({ level: 1.32, distance: x < -2 ? 1 : -3, shelter: 0.5 }),
  };
  const placed = (ecosystem: LakeEcosystemInput) => {
    const [reeds, other] = lakeEcosystemRules("lake", ecosystem, layers).rules;
    return { reeds: reeds!, other: other!, generated: generateFoliageCell(reeds!.rule, type, surface, { cellX: -1, cellZ: 0, cellSize: 16, keepFraction: 1 }) };
  };
  const baseline = placed(ECOSYSTEM);
  const painted = editLakeBrushMask([], "reeds", "paint", cells);
  const withPaint = placed({ ...ECOSYSTEM, brushMask: painted });
  assert.deepEqual(withPaint.other, baseline.other);
  assert.equal(withPaint.reeds.rule.seed, baseline.reeds.rule.seed);
  assert.ok(withPaint.generated.count > baseline.generated.count);
  const erased = editLakeBrushMask(painted, "reeds", "erase", cells);
  const withErase = placed({ ...ECOSYSTEM, brushMask: erased });
  const matrices = withErase.generated.matrices;
  for (let i = 0; i < matrices.length; i += 16) {
    const x = matrices[i + 12]!, z = matrices[i + 14]!;
    assert.ok(!cells.has(`${Math.floor(x / LAKE_BRUSH_CELL)},${Math.floor(z / LAKE_BRUSH_CELL)}`));
    assert.ok(x < -2, "the profile's unsuitable terrain stays empty");
  }
  const excluded = editLakeBrushMask(painted, "", "exclude", cells);
  const withExclusion = placed({ ...ECOSYSTEM, brushMask: excluded });
  assert.deepEqual(withExclusion.generated, withErase.generated);
  assert.ok(withExclusion.other.rule.lakeMask?.exclude);
  assert.deepEqual(editLakeBrushMask(excluded, "", "clearExclusion", cells), painted);
  assert.deepEqual(editLakeBrushMask(erased, "reeds", "restore", cells), []);
});

check("lake ecosystem: an enabled layer band replaces the zone's, a surface layer floats", () => {
  const { rules } = lakeEcosystemRules("act_lake", ECOSYSTEM, [layer({
    id: "lilies", category: "waterLilies", zone: "surface", anchor: "surface", groundInset: 0.24,
    depth: { enabled: true, min: 2, max: 0.6, falloff: 0.2 },
  })]);
  assert.deepEqual(rules[0]!.rule.water?.depth, { min: 0.6, max: 2, falloff: 0.2 });
  assert.deepEqual(rules[0]!.rule.water?.distance, defaultLakeZones(8).surface.distance);
  assert.equal(rules[0]!.rule.water?.anchor, "surface");
  assert.equal(rules[0]!.rule.water?.groundInset, undefined);
});

check("lake ecosystem: layers that place nothing are reported, a disabled ecosystem has no rules", () => {
  const { rules, skipped } = lakeEcosystemRules("act_lake", ECOSYSTEM, [
    layer({ foliageType: null }), layer({ id: "rocks", category: "rocks", density: 0 }), layer({ id: "b" }), layer({ id: "b" }),
  ]);
  assert.deepEqual(rules.map((rule) => rule.layer), ["b"]);
  assert.deepEqual(skipped.map((entry) => entry.reason), ["no foliage type", "zero density", "duplicate layer id"]);
  assert.equal(lakeEcosystemRules("act_lake", { ...ECOSYSTEM, enabled: false }, [layer({})]).rules.length, 0);
});

check("lake ecosystem: only layers opting in face the water", () => {
  const { rules } = lakeEcosystemRules("act_lake", ECOSYSTEM, [
    layer({}), layer({ id: "log", category: "deadwood", orientation: "towardWater", groundInset: 0.24 }),
  ]);
  assert.equal(rules[0]!.rule.water?.orientation, undefined);
  assert.equal(rules[1]!.rule.water?.orientation, "towardWater");
  assert.equal(rules[1]!.rule.water?.groundInset, 0.24);
  const disabledWood = { ...ECOSYSTEM, density: { ...ECOSYSTEM.density, deadwood: 0 } };
  const { rules: remaining } = lakeEcosystemRules("act_lake", disabledWood, [
    layer({}), layer({ id: "log", category: "deadwood", orientation: "towardWater" }),
  ]);
  assert.deepEqual(remaining, [rules[0]]);
});

check("lake ecosystem: a root layer resolves only the selected stand's surviving ground centres", () => {
  const sites = { enabled: true, spacing: 8, radius: 4, centre: true };
  const layers = [
    layer({ id: "alder", stand: "trees", cluster: sites, category: "shoreTrees", avoidPaint: [" forest ", ""] }),
    layer({ id: "willow", stand: "trees", cluster: sites, category: "shoreTrees" }),
    layer({ id: "float", stand: "trees", cluster: sites, anchor: "surface" }),
    layer({ id: "rock", stand: "rocks", cluster: sites }),
    layer({ id: "roots", stand: "trees", cluster: sites, attachToStand: "trees" }),
  ];
  const type = normalizeFoliageTypeParams({});
  const compiled = lakeEcosystemRules("act_lake", ECOSYSTEM, layers);
  const { rules } = resolveLakeEcosystemAround(compiled.rules, () => type);
  const roots = rules.find(({ layer }) => layer === "roots")!.rule;
  assert.equal(roots.cluster, undefined);
  assert.deepEqual(roots.attached?.map((anchor) => anchor.rule), rules.slice(0, 2).map(({ rule }) => rule));
  assert.deepEqual(roots.attached?.[0]?.rule.avoidPaint, ["forest"]);
  const withoutTrees = lakeEcosystemRules("act_lake", ECOSYSTEM, layers.slice(2));
  const resolved = resolveLakeEcosystemAround(withoutTrees.rules, () => type);
  assert.ok(!resolved.rules.some(({ layer }) => layer === "roots"));
  assert.deepEqual(resolved.skipped.map(({ layer }) => layer), ["roots"]);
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

check("lake ecosystem: a multiplier thins or densifies One per Cluster layers, without moving their neighbours", () => {
  const sites = { enabled: true, spacing: 8, radius: 4, centre: true };
  const layers = [
    layer({ id: "alder", stand: "trees", cluster: sites, category: "shoreTrees" }),
    layer({ id: "willow", stand: "trees", cluster: sites, category: "shoreTrees" }),
    layer({ id: "boulder", cluster: sites, category: "rocks" }),
  ];
  const compile = (density: Record<string, number>, alder = 1) =>
    lakeEcosystemRules("act_lake", { ...ECOSYSTEM, density, layerDensity: [{ layer: "alder", multiplier: alder }] }, layers).rules.map(({ rule }) => rule);
  const [alder, willow, boulder] = compile({});
  assert.deepEqual([alder!.stand, willow!.stand, boulder!.stand], [{ from: 0, to: 0.5, patch: 0 }, { from: 0.5, to: 1, patch: 0 }, undefined]);
  const thin = compile({ rocks: 0.5 }, 0.5);
  assert.deepEqual(thin[0]!.stand, { from: 0, to: 0.25, patch: 0 });
  assert.deepEqual(thin[1], willow);
  assert.deepEqual(thin[2], { ...boulder, density: boulder!.density / 2, stand: { from: 0, to: 0.5, patch: 0 } });
  assert.deepEqual(compile({}, 0), [willow, boulder]);
  const dense = compile({ shoreTrees: 2 });
  assert.equal(dense[0]!.cluster!.spacing, 8 / Math.SQRT2);
  assert.deepEqual(dense[0]!.stand, alder!.stand);
});

check("lake ecosystem: stones round a boulder take the category's density once, through the boulders", () => {
  const stones = { category: "rocks", density: 0.8 };
  const { rules } = lakeEcosystemRules("act_lake", { ...ECOSYSTEM, density: { rocks: 0.5 }, layerDensity: [{ layer: "stones", multiplier: 0.5 }] }, [
    layer({ id: "boulder", category: "rocks", cluster: { enabled: true, spacing: 8, radius: 4, centre: true } }),
    layer({ ...stones, id: "near", around: { layer: "boulder", inner: 0.1, outer: 3 } }),
    layer({ ...stones, id: "stones", around: { layer: "boulder", inner: 0.1, outer: 3 } }),
    layer({ ...stones, id: "beach", around: { layer: "boulder", inner: 0.1, outer: 0 } }),
    layer({ ...stones, id: "moss", category: "shorePlants", around: { layer: "boulder", inner: 0.1, outer: 3 } }),
  ]);
  assert.deepEqual(rules.map(({ rule }) => rule.density), [0.4, 0.8, 0.4, 0.4, 0.8]);
  assert.equal(lakeEcosystemRules("act_lake", { ...ECOSYSTEM, density: { rocks: 0 } }, [layer({ ...stones, id: "near" })]).rules.length, 0);
});
