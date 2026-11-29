/**
 * Ground covers (RANDOM_WORLD_PLAN step 4, `engine/worldbuilder/groundCover.ts`):
 * the shipped covers are valid, the `forest` cover builds exactly what the
 * pilot's paint built, and each cover paints and plants what it says.
 */
// Ported from Forge WebGL tests/engine/groundCover.test.ts @ forge-webgl-final (04b5fb23): checks unchanged, run by
// Vitest; 3 check(s) of the old world:brief level output left out. docs/PORT_LOG.md §2.
// Boundary (plan 2b): the shipped covers are data documents of the `worldbuilder`
// content pack; `packJson` reads one by its label and gives its content, where
// Forge read `public/<path>`.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { COVERS, randomWorldBrief, type RandomWorldOptions } from "./randomWorld.ts";
import { COVER_MAX_LAYERS, DEFAULT_COVER_DENSITIES, coverPaint, coverPlantRules, normalizeGroundCover, type GroundCover } from "./groundCover.ts";
import { createBriefTerrain } from "./briefTerrain.ts";
import { normalizeWorldBrief } from "./worldBrief.ts";
import { test } from "vitest";

type Check = (label: string, run: () => void) => void;

const OPTIONS: RandomWorldOptions = {
  id: "cover_test",
  name: "Cover Test",
  seed: 21,
  size: "small",
  landform: "hills",
  mountainHeight: "medium",
  settlements: [{ type: "village" }, { type: "hamlet" }],
  roads: "between",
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
    }
    const forest = packJson(COVERS.forest);
    const issues = (patch: Record<string, unknown>): string => normalizeGroundCover({ ...structuredClone(forest), ...patch }).issues.join();
    assert.match(issues({ colour: "red" }), /colour: is not a ground cover field/);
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
  const young = cover!.plants.filter((plant) => plant.age === "young");
  assert.ok(young.length >= 4 && young.every((plant) => plant.stand === "wood" && plant.far === 0 && plant.seed === cover!.stands[0]!.seed));
  const trees = cover!.plants.filter((plant) => plant.stand === "wood" && plant.age !== "young");
  assert.ok(trees.length >= 6 && trees.reduce((sum, plant) => sum + plant.density, 0) > 0.015, "a mixed closed forest");
  const plant = { id: "x", layer: "forest", foliageType: null, density: 1, minWeight: 0.5, seed: 1 };
  const refused = normalizeGroundCover({ ...raw, stands: [{ id: "wood", seed: 1 }, { id: "wood", seed: 2, colour: 1 }], plants: [{ ...plant, stand: "grove", age: "young" }] }).issues.join();
  assert.match(refused, /stands: repeats a stand id/);
  assert.match(refused, /colour: is not a ground cover field/);
  assert.match(refused, /plants\[0\]\.stand: must name one of the cover's stands/);
  assert.match(refused, /young plants need a recipe/);
});

registerGroundCoverTests(test as unknown as Parameters<typeof registerGroundCoverTests>[0]);

test("ground density scales the tagged plants independently of the forest and keeps the seeded rule masks", () => {
  const cover = loadCover(COVERS.meadow);
  cover.plants = cover.plants.map(({ recipe: _recipe, ...plant }) => ({ ...plant, foliageType: "ast_11111111111111111111111111111111" }));
  const build = (forest: "low" | "high", groundVegetation?: number) =>
    coverPlantRules(cover, { ...DEFAULT_COVER_DENSITIES, forest, groundVegetation }).rules;
  const ground = (rules: ReturnType<typeof build>) => rules.filter((rule) => cover.plants.find(({ id }) => id === rule.id)?.groundVegetation);
  const low = build("high", 0.6), high = build("high", 1.6);
  assert.equal(ground(high).length, 10);
  assert.deepEqual(ground(high), ground(build("low", 1.6)));
  assert.deepEqual(low.filter((rule) => !ground(low).includes(rule)), high.filter((rule) => !ground(high).includes(rule)));
  assert.deepEqual(ground(low).map(({ density: _density, ...rule }) => rule), ground(high).map(({ density: _density, ...rule }) => rule));
  assert.ok(ground(low).every((rule, index) => rule.density < ground(high)[index]!.density));
  assert.ok(ground(build("high", 0)).every((rule) => rule.density === 0));
  assert.ok(build("high").find(({ id }) => id === "grove-grass")!.density > 0.5);
  const withBaseOff = coverPlantRules(cover, { ...DEFAULT_COVER_DENSITIES, forest: "high", groundVegetation: 1.6, meadowBase: 0 }).rules;
  assert.deepEqual(withBaseOff.filter(({ id }) => id !== "meadow-base-grass"), high.filter(({ id }) => id !== "meadow-base-grass"));
  assert.equal(withBaseOff.find(({ id }) => id === "meadow-base-grass")!.density, 0);
});

test("meadow seed changes connected plant paint without adding cover on rock or in the riverbed", () => {
  const cover = loadCover(COVERS.meadow);
  const { island, dry } = cover.meadowPatches!;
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
  assert.ok(first.samples.some((weights) => weights[at(dry)]! > 0.28));
  assert.ok(first.samples.every((weights) => Math.abs(weights.reduce((sum, value) => sum + value, 0) - 1) < 1e-12));
  const rock = first.paint(0, 0, 90, 10);
  assert.equal(rock[at(island)], 0);
  assert.equal(rock[at(dry)], 0);
  const riverPoint = first.terrain.courses[0]!.points[0]!;
  const bed = first.paint(riverPoint[0], riverPoint[1], 0, 0);
  assert.equal(bed[at(island)], 0);
  assert.equal(bed[at(dry)], 0);
  const raw = packJson(COVERS.meadow);
  assert.match(normalizeGroundCover({ ...raw, meadowPatches: { island, dry: raw.roles.road } }).issues.join(), /distinct layers outside roles/);
});
