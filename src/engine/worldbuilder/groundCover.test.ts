/**
 * Ground covers (RANDOM_WORLD_PLAN step 4, `engine/worldbuilder/groundCover.ts`):
 * the shipped covers are valid, the `forest` cover builds exactly what the
 * pilot's paint built, and each cover paints and plants what it says.
 */
// Ported from Forge WebGL tests/engine/groundCover.test.ts @ forge-webgl-final (04b5fb23): checks unchanged, run by
// Vitest; 3 check(s) of the old world:brief level output left out. docs/PORT_LOG.md Â§2.
// Boundary (plan 2b): the shipped covers are data documents of the `worldbuilder`
// content pack; `packJson` reads one by its label and gives its content, where
// Forge read `public/<path>`.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { COVERS, randomWorldBrief, type RandomWorldOptions } from "./randomWorld.ts";
import { COVER_MAX_LAYERS, DEFAULT_COVER_DENSITIES, coverPaint, coverPlantRules, groundCoverForTerrain, normalizeGroundCover, type GroundCover } from "./groundCover.ts";
import { convertLandscapeFoliageRule } from "../forgeImport/foliage.ts";
import { createBriefTerrain } from "./briefTerrain.ts";
import { normalizeWorldBrief } from "./worldBrief.ts";
import { test } from "vitest";

type Check = (label: string, run: () => void) => void;

const OPTIONS: RandomWorldOptions = {
  id: "cover_test",
  name: "Cover Test",
  seed: 21,
  size: "1km",
  landform: "hills",
  mountainHeight: "medium",
  settlements: [{ type: "village" }, { type: "hamlet" }],
  rivers: 1,
};

/** The content of a pack's data document, by its asset index label. */
function packJson(label: string): any {
  return JSON.parse(readFileSync(label.replace(/^engine:/, ""), "utf8")).data;
}

function loadCover(file: string): GroundCover {
  const { cover, issues } = normalizeGroundCover(packJson(file));
  assert.deepEqual(issues, [], file);
  return cover!;
}

export function registerGroundCoverTests(check: Check): void {
  check("ground cover: every shipped cover is valid; unknown fields and bad layer names are reported", () => {
    for (const file of Object.values(COVERS)) {
      const cover = loadCover(file);
      assert.ok(cover.layers.length <= COVER_MAX_LAYERS);
      assert.ok(cover.layers.some((layer) => layer.id === cover.roles.road), `${file}: the road layer`);
      const coastal = groundCoverForTerrain(cover, true);
      assert.ok(coastal.layers.length <= COVER_MAX_LAYERS);
      assert.notEqual(coastal.roles.seabed, cover.roles.bed, "lakes and rivers keep their own bed paint on an ocean world");
      assert.ok(cover.beach?.material);
      assert.equal(coastal.layers.find(layer => layer.id === coastal.roles.seabed)?.material, cover.beach.material);
      assert.equal(groundCoverForTerrain(cover, false), cover);
    }
    const forest = packJson(COVERS.forest);
    const wetInto = (weather: unknown) => ({ layers: forest.layers.map((layer: object, i: number) => i ? layer : { ...layer, weather }) });
    const issues = (patch: Record<string, unknown>): string => normalizeGroundCover({ ...structuredClone(forest), ...patch }).issues.join();
    assert.match(issues({ colour: "red" }), /colour: is not a ground cover field/);
    assert.match(issues(wetInto({ wetPhysicalMaterial: "swamp" })), /layers\[?\.?0\]?\.weather: invalid/);
    assert.match(issues(wetInto({ wet: 1 })), /weather\.wet: is not a ground cover field/);
    assert.match(issues({ roles: { ...forest.roles, open: "lawn" } }), /roles\.open: must name one of the cover's layers/);
    assert.match(issues({ snow: { quantile: 0.7, minAbove: 10, fade: 5, treeGap: 5 } }), /roles\.snow: is needed with snow/);
    assert.match(issues({ layers: Array.from({ length: 9 }, (_, i) => ({ id: `l${i}`, name: "L", color: "#000000" })) }), /must list 1\.\.8 layers/);
  });

  check("ground cover: a brief names its cover file and densities; the brief rejects anything else", () => {
    const raw = randomWorldBrief({ ...OPTIONS, cover: "farmland", densities: { forest: "low", rocks: "medium", fields: "high" } }).brief;
    const { brief } = normalizeWorldBrief(structuredClone(raw));
    assert.deepEqual(brief!.cover, { file: COVERS.farmland, forest: "low", fields: "high" }, "medium is the default and not written");
    assert.equal(randomWorldBrief(OPTIONS).brief.cover, undefined, "no cover asked: none named");
    const issues = normalizeWorldBrief({ ...structuredClone(raw), cover: { file: "x.json", trees: "high", rocks: "lots" } }).issues.join();
    assert.match(issues, /cover\.file: must be a public-root-relative \*\.cover\.json/);
    assert.match(issues, /cover\.trees: is not a cover field/);
    assert.match(issues, /cover\.rocks: must be one of low, medium, high/);
  });
}

test("a cover's stands: unknown stands, young plants without a recipe and unknown fields are refused", () => {
  const raw = structuredClone(JSON.parse(readFileSync("content/packs/worldbuilder/covers/forest.cover.json", "utf8")) as { data: Record<string, unknown> }).data;
  const { cover, issues } = normalizeGroundCover(raw);
  assert.deepEqual(issues, []);
  const youngTrees = cover!.plants.filter((plant) => plant.age === "young" && plant.stand === "wood");
  assert.ok(youngTrees.length >= 4 && youngTrees.every((plant) => plant.far === 0 && plant.seed === cover!.stands[0]!.seed));
  const trees = cover!.plants.filter((plant) => plant.stand === "wood" && plant.age !== "young");
  assert.ok(trees.length >= 6 && trees.reduce((sum, plant) => sum + plant.density, 0) > 0.01, "a mixed closed forest");
  const plant = { id: "x", layer: "forest", foliageType: null, density: 1, minWeight: 0.5, seed: 1 };
  const refused = normalizeGroundCover({ ...raw, stands: [{ id: "wood", seed: 1 }, { id: "wood", seed: 2, colour: 1 }], plants: [{ ...plant, stand: "grove", age: "young" }] }).issues.join();
  assert.match(refused, /stands: repeats a stand id/);
  assert.match(refused, /colour: is not a ground cover field/);
  assert.match(refused, /plants\[0\]\.stand: must name one of the cover's stands/);
  assert.match(refused, /young plants need a recipe/);
});

test("forest and meadow put both ages of a shrub recipe in the same species range", () => {
  const foliageType = "ast_11111111111111111111111111111111" as const;
  for (const file of [COVERS.forest, COVERS.meadow]) {
    const cover = loadCover(file);
    const { rules } = coverPlantRules(cover, DEFAULT_COVER_DENSITIES, (recipe) => ({
      recipe, name: "Shrub", state: "built", approval: null, placements: [],
      foliageTypes: [foliageType], youngFoliageTypes: [foliageType],
    }));
    for (const standId of ["understory", "thicket"]) {
      const stand = cover.stands.find(({ id }) => id === standId)!;
      assert.ok(stand.cluster?.oneSpecies && stand.cluster.radius / stand.cluster.spacing >= 0.3);
      const pairs = cover.plants.filter((plant) => plant.stand === standId && plant.age === "young");
      assert.ok(pairs.length >= 3);
      for (const plant of pairs) {
        const mature = cover.plants.find((peer) => peer.stand === standId && peer.age !== "young" && peer.recipe === plant.recipe);
        assert.ok(mature);
        const adultSlots = rules.find(({ id }) => id === mature.id)!.stand!;
        const youngSlots = rules.find(({ id }) => id === plant.id)!.stand!;
        assert.equal(adultSlots.speciesFrom, adultSlots.from);
        assert.equal(adultSlots.to, youngSlots.from);
        assert.equal(youngSlots.to, youngSlots.speciesTo);
        assert.equal(adultSlots.speciesFrom, youngSlots.speciesFrom);
        assert.equal(adultSlots.speciesTo, youngSlots.speciesTo);
      }
    }
  }
});

test("every cover keeps its trees, shrubs and fallen wood off the road paint", () => {
  const foliageType = "ast_11111111111111111111111111111111" as const;
  for (const file of Object.values(COVERS)) {
    const cover = loadCover(file);
    const { rules } = coverPlantRules(cover, DEFAULT_COVER_DENSITIES, (recipe) => ({
      recipe, name: "Plant", state: "built", approval: null, placements: [],
      foliageTypes: [foliageType], youngFoliageTypes: [foliageType],
    }));
    const woody = rules.filter(({ id }) => cover.plants.some((plant) => plant.id === id && (plant.stand === "wood" || plant.age === "young" || /-bush-|deadwood|log|stump|branch/.test(`${id} ${plant.stand}`))));
    assert.ok(woody.length >= 4, cover.id);
    for (const rule of woody) assert.deepEqual(rule.avoidPaint, [cover.roles.road], `${cover.id}/${rule.id}`);
  }
});

registerGroundCoverTests(test as unknown as Parameters<typeof registerGroundCoverTests>[0]);

test("a stand's clusters reach every rule of the stand; its plants cannot name their own", () => {
  const raw = structuredClone(JSON.parse(readFileSync("content/packs/worldbuilder/covers/forest.cover.json", "utf8")) as { data: Record<string, unknown> }).data;
  const cover = normalizeGroundCover(raw).cover!;
  cover.plants = cover.plants.map(({ recipe: _recipe, ...plant }) => ({ ...plant, foliageType: "ast_11111111111111111111111111111111" }));
  const herbs = coverPlantRules(cover, DEFAULT_COVER_DENSITIES).rules.filter(({ id }) => cover.plants.find((plant) => plant.id === id)?.stand === "clearing-herbs");
  assert.ok(herbs.length >= 3 && herbs.every(({ cluster }) => cluster?.spacing === 7 && cluster.radius === 2.6));
  const plant = { id: "x", layer: "meadow", foliageType: null, density: 1, minWeight: 0.5, seed: 1 };
  const issues = normalizeGroundCover({ ...raw, plants: [{ ...plant, stand: "clearing-herbs", cluster: { spacing: 6, radius: 2 } }, { ...plant, id: "y", cluster: { spacing: 4, radius: 3 } }] }).issues.join();
  assert.match(issues, /plants\[0\]\.cluster: a stand's plants share the stand's clusters/);
  assert.match(issues, /plants\[1\]\.cluster\.radius: must be at most half the spacing/);
});

test("ground density scales the tagged plants independently of the forest and keeps the seeded rule masks", () => {
  const cover = loadCover(COVERS.meadow);
  cover.plants = cover.plants.map(({ recipe: _recipe, ...plant }) => ({ ...plant, foliageType: "ast_11111111111111111111111111111111" }));
  const build = (forest: "low" | "high", groundVegetation?: number) =>
    coverPlantRules(cover, { ...DEFAULT_COVER_DENSITIES, forest, groundVegetation }).rules;
  const ground = (rules: ReturnType<typeof build>) => rules.filter((rule) => cover.plants.find(({ id }) => id === rule.id)?.groundVegetation);
  const low = build("high", 0.6), high = build("high", 1.6);
  assert.equal(ground(high).length, 17);
  assert.deepEqual(ground(high), ground(build("low", 1.6)));
  assert.deepEqual(low.filter((rule) => !ground(low).includes(rule)), high.filter((rule) => !ground(high).includes(rule)));
  assert.deepEqual(ground(low).map(({ density: _density, ...rule }) => rule), ground(high).map(({ density: _density, ...rule }) => rule));
  assert.ok(ground(low).every((rule, index) => rule.density < ground(high)[index]!.density));
  assert.ok(ground(build("high", 0)).every((rule) => rule.density === 0));
  assert.ok(build("high").find(({ id }) => id === "grove-grass")!.density > 0.5);
  const withBaseOff = coverPlantRules(cover, { ...DEFAULT_COVER_DENSITIES, forest: "high", groundVegetation: 1.6, meadowBase: 0 }).rules;
  const base = new Set(cover.plants.filter((plant) => plant.groundVegetation === "base").map(({ id }) => id));
  assert.deepEqual([...base].sort(), ["meadow-base-grass", "meadow-sward"]);
  assert.deepEqual(withBaseOff.filter(({ id }) => !base.has(id)), high.filter(({ id }) => !base.has(id)));
  assert.equal(withBaseOff.find(({ id }) => id === "meadow-base-grass")!.density, 0);
  assert.equal(withBaseOff.find(({ id }) => id === "meadow-sward"), undefined, "a stand's plant at no density grows no rule");
});

test("meadow's flower drift: one clustered stand, one species per cluster, grass thinned inside it", () => {
  const cover = loadCover(COVERS.meadow);
  const members = cover.plants.filter(({ stand }) => stand === "flower-drift");
  assert.ok(members.length >= 3);
  assert.equal(new Set(members.map(({ recipe }) => recipe)).size, members.length);
  const foliageTypeId = "ast_11111111111111111111111111111111" as const;
  const clump = cover.plants.find(({ id }) => id === "meadow-clump")!;
  cover.plants = [...members.map((plant) => ({ ...plant, foliageType: foliageTypeId })), { ...clump, foliageType: foliageTypeId }];
  const rules = coverPlantRules(cover, DEFAULT_COVER_DENSITIES).rules;
  const drift = rules.slice(0, members.length), grass = rules[members.length]!;
  for (const rule of drift) {
    assert.ok(rule.cluster && rule.cluster.oneSpecies && rule.cluster.radius / rule.cluster.spacing >= 0.3);
    assert.ok(rule.stand && rule.stand.far > rule.stand.reach);
  }
  assert.deepEqual(convertLandscapeFoliageRule({ ...drift[0]! }, foliageTypeId).noise, members[0]!.noise);
  const { spacing, radius } = drift[0]!.cluster!;
  assert.deepEqual(grass.cluster, { spacing, radius, invert: true, maskSeed: drift[0]!.seed });
});

test("meadow seed changes connected plant paint without adding cover on rock or in the riverbed", () => {
  const cover = loadCover(COVERS.meadow);
  const { island } = cover.meadowPatches!;
  assert.equal(cover.layers.length, 7, "one paint channel stays free for the ocean's beach sand");
  const at = (layer: string) => cover.layers.findIndex(({ id }) => id === layer);
  const build = (seed: number) => {
    const { brief } = normalizeWorldBrief(randomWorldBrief({ ...OPTIONS, seed, cover: "meadow" }).brief);
    assert.ok(brief);
    const terrain = createBriefTerrain(brief);
    const paint = coverPaint(cover, brief, terrain, DEFAULT_COVER_DENSITIES, { clearings: [], snowLine: null });
    const samples = Array.from({ length: 81 }, (_, i) => paint((i % 9) * 3, Math.floor(i / 9) * 3, 4, 10));
    return { samples, paint, terrain };
  };
  const first = build(21);
  assert.deepEqual(first.samples, build(21).samples);
  assert.notDeepEqual(first.samples, build(42).samples);
  assert.ok(first.samples.some((weights) => weights[at(island)]! > 0.39));
  assert.ok(first.samples.every((weights) => Math.abs(weights.reduce((sum, value) => sum + value, 0) - 1) < 1e-12));
  const rock = first.paint(0, 0, 90, 10);
  assert.equal(rock[at(island)], 0);
  const riverPoint = first.terrain.courses[0]!.points[0]!;
  const bed = first.paint(riverPoint[0], riverPoint[1], 0, 0);
  assert.equal(bed[at(island)], 0);
  const raw = packJson(COVERS.meadow);
  assert.match(normalizeGroundCover({ ...raw, meadowPatches: { island, dry: raw.roles.road } }).issues.join(), /distinct layers outside roles/);
});

test("natural meadow soil changes the surface without moving islands or dry plant pockets", () => {
  const cover = loadCover(COVERS.meadow);
  const { island } = cover.meadowPatches!;
  assert.equal(cover.soilPattern, "natural");
  const at = (id: string) => cover.layers.findIndex((layer) => layer.id === id);
  const [open, soil] = [at(cover.roles.open), at(cover.roles.pad)];
  for (const id of [island]) assert.equal(cover.layers[at(id)]!.material, cover.layers[open]!.material);
  const { brief } = normalizeWorldBrief(randomWorldBrief({ ...OPTIONS, cover: "meadow" }).brief);
  assert.ok(brief);
  const terrain = createBriefTerrain(brief);
  const context = { clearings: [], snowLine: null };
  const before = coverPaint(cover, brief, terrain, DEFAULT_COVER_DENSITIES, { ...context, deferNaturalSoil: true });
  const after = coverPaint(cover, brief, terrain, DEFAULT_COVER_DENSITIES, context);
  const weights = Array.from({ length: 24 * 24 }, (_, i) => {
    const point = [91 + 3 * (i % 24), 45 + 4 * Math.floor(i / 24), 12, 10] as const;
    const original = before(...point), natural = after(...point);
    for (const [layer, value] of natural.entries()) {
      if (layer !== open && layer !== soil) assert.equal(value, original[layer]);
      assert.ok(value >= 0 && value <= 1);
    }
    assert.ok(Math.abs(natural.reduce((sum, value) => sum + value, 0) - 1) < 1e-12);
    return natural[soil]!;
  });
  assert.ok(weights.some((weight) => weight > 0.2));
  assert.ok(weights.some((weight) => weight < 0.02));
  assert.equal(after(104, 80, 50, 10)[soil], 0);
  const river = terrain.courses[0]!.points[0]!;
  assert.equal(after(river[0], river[1], 0, 0)[soil], 0);
});

test("natural soil and diverse ground plants extend to the temperate and alpine covers", () => {
  for (const [name, file] of Object.entries(COVERS)) {
    const cover = loadCover(file);
    const natural = name !== "desert" && name !== "steppe";
    assert.equal(cover.soilPattern === "natural", natural, name);
    if (!natural) continue;
    const recipes = new Set(cover.plants.filter(({ groundVegetation, layer }) =>
      groundVegetation && (layer === cover.roles.open || layer === cover.meadowPatches?.island || layer === cover.meadowPatches?.dry))
      .map(({ recipe }) => recipe).filter(Boolean));
    assert.ok(recipes.size >= 4, name);
  }
  const cover = loadCover(COVERS.farmland);
  const { brief } = normalizeWorldBrief(randomWorldBrief({ ...OPTIONS, cover: "farmland" }).brief);
  assert.ok(brief);
  const context = { clearings: [], snowLine: null };
  const terrain = createBriefTerrain(brief);
  const before = coverPaint(cover, brief, terrain, DEFAULT_COVER_DENSITIES, { ...context, deferNaturalSoil: true });
  const after = coverPaint(cover, brief, terrain, DEFAULT_COVER_DENSITIES, context);
  const open = cover.layers.findIndex(({ id }) => id === cover.roles.open);
  const soil = cover.layers.findIndex(({ id }) => id === cover.roles.pad);
  let mixed = 0, fallow = 0;
  for (let z = -480; z <= 480; z += 8) {
    for (let x = -480; x <= 480; x += 8) {
      const plain = before(x, z, 4, 10), natural = after(x, z, 4, 10);
      assert.ok(natural[soil]! >= plain[soil]!);
      if (plain[soil] === 1) {
        fallow++;
        assert.deepEqual(plain, natural);
      }
      if (natural[soil]! > plain[soil]! && natural[open]! > 0) mixed++;
      for (const layer of plain.keys()) {
        if (layer !== open && layer !== soil) assert.equal(plain[layer], natural[layer]);
      }
    }
  }
  assert.ok(fallow > 0 && mixed > 0);
});

test("Farmland grows the two crop stages only inside their field paint and keeps fallow cover sparse", () => {
  const cover = loadCover(COVERS.farmland);
  for (const [id, layer] of [["field-wheat", "field-gold"], ["field-green-crop", "field-gold"]]) {
    const crop = cover.plants.find((plant) => plant.id === id);
    assert.ok(crop?.recipe && crop.layer === layer && crop.groundVegetation);
    assert.ok(crop.minWeight > 0.5 && crop.fadeIn && crop.density > 1);
  }
  const margins = cover.plants.filter(({ id }) => id.startsWith("field-margin-"));
  assert.ok(margins.length > 0 && margins.every(({ layer }) => layer === "meadow"));
  const fallow = cover.plants.filter(({ id }) => id.startsWith("field-fallow-"));
  assert.equal(fallow.length, 2);
  assert.ok(fallow.every(({ layer, density }) => layer === "dirt" && density < 0.05));
});
