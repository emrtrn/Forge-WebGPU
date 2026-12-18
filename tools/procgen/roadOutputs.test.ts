import { readFileSync } from "node:fs";
import { expect, test } from "vitest";
import { normalizeJsonAsset } from "../../src/core/index.ts";
import { roadModuleId, roadRecipeSummary, type RoadRecipeDocument } from "../../src/engine/procgen/road/roadRecipe.ts";
import { ROAD_CONDITIONS as ENGINE_CONDITIONS, ROAD_STRIP_KINDS as ENGINE_KINDS } from "../../src/engine/procgen/road/roadSection.ts";
import { RoadRecipeAssetType, ROAD_CONDITIONS as SCHEMA_CONDITIONS, ROAD_STRIP_KINDS as SCHEMA_KINDS } from "../../src/features/procgen/schema.ts";
import { roadOutputs } from "./roadOutputs.ts";

const localBase = "content/packs/worldbuilder/roads/LocalBase";
const recipeId = "ast_bedebc40c980ded67d241cf207c5c0ed";
const recipe: RoadRecipeDocument = {
  carriageway: { lanes: 1, laneWidth: 4, crown: 0.02, material: "base", physicalMaterial: "default" },
  left: [{ kind: "shoulder", width: 0.5, material: "shoulder" }], right: [{ kind: "shoulder", width: 0.5 }], mirror: false,
  edge: { width: 0.25, embed: 0.05, lift: 0.02 }, module: { length: 8, ringSpacing: 1 }, paintMargin: 0.5,
};

// The engine cannot import the schema (layers), so it repeats these; the lists must not drift.
test("the road recipe schema and the section generator know the same strip kinds and conditions", () => {
  expect([...ENGINE_KINDS]).toEqual([...SCHEMA_KINDS]);
  expect([...ENGINE_CONDITIONS]).toEqual([...SCHEMA_CONDITIONS]);
});

test("LocalBase regenerates its committed module bytes", () => {
  const raw = JSON.parse(readFileSync(`${localBase}.roadrecipe.json`, "utf8"));
  const checked = normalizeJsonAsset(RoadRecipeAssetType, raw, { strict: true });
  expect(checked.issues).toEqual([]);
  expect(checked.value!.carriageway).toMatchObject({ centre: 0, weathered: null, neglected: null });
  expect(checked.value!.paintStrength).toBe(1);
  const [model] = roadOutputs(checked.value!.id, checked.value!, localBase, "LocalBase", []);
  expect(Buffer.from(model!.bytes!).equals(readFileSync(`${localBase}/LocalBase_module.glb`))).toBe(true);
});

test("road output selects the condition material and lets unassigned strips inherit it", () => {
  const carriageway = { ...recipe.carriageway, centre: 1.5, weathered: "worn", neglected: "rough" };
  const cases: [RoadRecipeDocument, string | null][] = [
    [{ ...recipe, carriageway }, "base"],
    [{ ...recipe, carriageway, condition: "new" }, "base"],
    [{ ...recipe, carriageway, condition: "weathered" }, "worn"],
    [{ ...recipe, carriageway: { ...carriageway, weathered: null }, condition: "weathered" }, "base"],
    [{ ...recipe, carriageway, condition: "neglected" }, "rough"],
    [{ ...recipe, carriageway: { ...carriageway, neglected: null }, condition: "neglected" }, "worn"],
    [{ ...recipe, condition: "neglected" }, "base"],
    [{ ...recipe, carriageway: { ...recipe.carriageway, material: null }, condition: "neglected" }, null],
  ];
  for (const [data, surface] of cases) {
    const [, meta] = roadOutputs(recipeId, data, "TestRoad", "TestRoad", []);
    const { materials } = JSON.parse(meta!.text!).import;
    expect(materials.slice(0, 2)).toEqual(["shoulder", surface]);
    // The surfaces of the other conditions follow, so the module names every material it may need.
    const { material, weathered, neglected } = data.carriageway;
    if (weathered || neglected) expect(materials).toEqual(expect.arrayContaining([material, weathered, neglected].filter(Boolean)));
  }
});

test("the summary only includes reduced paint strength and split track clearance when present", () => {
  const base = { corridorWidth: 5.5, groundWidth: 6.5, meshAsset: roadModuleId(recipeId) };
  const split = { ...recipe, carriageway: { ...recipe.carriageway, centre: 1.5 } };
  const clear = [[-2.125, -0.625], [0.625, 2.125]];
  expect(roadRecipeSummary(recipeId, recipe)).toEqual(base);
  expect(roadRecipeSummary(recipeId, { ...recipe, groundMargin: 1.5 })).toEqual({ ...base, groundWidth: 8.5, paint: { width: 6.5, falloff: 3 } });
  expect(roadRecipeSummary(recipeId, { ...recipe, paintFalloff: 1.5 })).toEqual({ ...base, paint: { width: 6.5, falloff: 1.5 } });
  expect(roadRecipeSummary(recipeId, { ...recipe, paintStrength: 0 })).toEqual({ ...base, paintStrength: 0 });
  expect(roadRecipeSummary(recipeId, { ...split, paintStrength: 1 })).toEqual({ ...base, clear });
  expect(roadRecipeSummary(recipeId, { ...split, paintStrength: 0.3 })).toEqual({ ...base, clear, paintStrength: 0.3 });
});
