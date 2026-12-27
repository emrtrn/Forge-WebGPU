import { readFileSync, readdirSync } from "node:fs";
import { basename, join } from "node:path";
import { test, expect } from "vitest";
import { normalizeJsonAsset, stringifyDocument } from "../../src/core/index.ts";
import { QUALITY_PROFILES } from "../../src/engine/perf/qualityProfiles.ts";
import { generateGrass } from "../../src/engine/procgen/grass.ts";
import { meshBounds } from "../../src/engine/procgen/mesh.ts";
import { lodStartsOfScreenSizes } from "../../src/engine/world/instanceCulling.ts";
import { FoliageTypeAssetType } from "../../src/features/foliage/schema.ts";
import { FrondRecipeAssetType, GrassRecipeAssetType, PlantFamilyAssetType } from "../../src/features/plant/schema.ts";
import { frondOutputs } from "./frondOutputs.ts";
import { grassOutputs } from "./grassOutputs.ts";

const starter = "content/packs/starter/procgen/grass";
const strict = { strict: true } as const;

function recipe(stem: string) {
  const raw = JSON.parse(readFileSync(`${starter}/${stem}.grassrecipe.json`, "utf8"));
  const input = normalizeJsonAsset(GrassRecipeAssetType, raw, strict);
  expect(input.issues).toEqual([]);
  return input.value!;
}

test("starter grass regenerates its tinted foliage types and the same model bytes", () => {
  const stem = "MeadowBaseGrass", data = recipe(stem);
  const outputs = grassOutputs(data.id, data, `${starter}/${stem}`, stem, []);
  for (const output of outputs) {
    if (output.bytes) {
      expect(Buffer.from(output.bytes).equals(readFileSync(output.path)), output.path).toBe(true);
    } else if (output.path.endsWith(".foliagetype.json")) {
      const type = normalizeJsonAsset(FoliageTypeAssetType, JSON.parse(output.text!), strict).value!;
      expect(type.groundTint).toBe(0.65);
      expect(type.groundTintHeight).toBeCloseTo(type.sway.height * 0.6, 5);
      expect(stringifyDocument(type)).toBe(readFileSync(output.path, "utf8").replaceAll("\r\n", "\n"));
    }
  }
});

test("the grass generator leaves aquatic forms untinted", () => {
  for (const stem of ["LakeReed", "LakeWaterLily", "LakeHornwort"]) {
    const data = recipe(stem);
    const outputs = grassOutputs(data.id, { ...data, groundTint: 0.65 }, stem, stem, []);
    const types = outputs.filter(({ path }) => path.endsWith(".foliagetype.json"));
    expect(types.length).toBeGreaterThan(0);
    for (const type of types) expect(JSON.parse(type.text!)).not.toHaveProperty("groundTint");
  }
});

test("frond families inherit opted-in herb responses without changing their meshes", () => {
  const publish = (enabled: boolean) => {
    const input = normalizeJsonAsset(FrondRecipeAssetType, {
      schema: "forge.frondRecipe/1", id: "ast_00000000000000000000000000000abc", variants: [7],
      response: { winter: { foliage: 0.15 }, herb: { enabled, dryColor: "#bd8030" } },
    }, strict);
    expect(input.issues).toEqual([]);
    const data = input.value!;
    const outputs = frondOutputs(data.id, data, "Fern", "Fern", []);
    const family = JSON.parse(outputs.find(({ path }) => path.endsWith(".plantfamily.json"))!.text!);
    expect(family.response).toEqual(enabled ? data.response : { habit: "evergreen" });
    expect(family.response.herb?.enabled ?? false).toBe(enabled);
    return outputs.filter(({ bytes }) => bytes);
  };
  expect(publish(true)).toEqual(publish(false));
});

test("grass generation carries only an opted-in recipe response to the family", () => {
  const data = recipe("LakeReed");
  const publish = (response: typeof data.response) =>
    JSON.parse(grassOutputs(data.id, { ...data, response }, "Reed", "Reed", []).find(({ path }) => path.endsWith(".plantfamily.json"))!.text!);
  const enabled = publish(data.response);
  expect(enabled.response).toEqual(data.response);
  const disabled = publish({ ...data.response, herb: { ...data.response.herb, enabled: false } });
  expect(disabled).toEqual({ ...enabled, response: { habit: "evergreen" } });
  expect(publish(recipe("FieldWheat").response)).toEqual(disabled);
});

test("seasonal starter grass families match the lake, river and meadow recipes and keep summer flowers", () => {
  const names = [
    "AlpineTussock", "DryNeedlegrass", "LakeCattail", "LakeDuckweed", "LakeHornwort", "LakeIris", "LakeMarshMarigold",
    "LakeMilfoil", "LakeReed", "LakeRush", "LakeSedge", "LakeWaterLily", "LakeWetGrass", "MeadowBaseGrass",
    "MeadowBellflower", "MeadowBellflowerClump", "MeadowBellflowerPatch", "MeadowClover", "MeadowCloverClump",
    "MeadowCloverPatch", "MeadowClump", "MeadowCreamUmbel", "MeadowCreamUmbelClump", "MeadowCreamUmbelPatch",
    "MeadowFineTuft", "MeadowGrass", "MeadowRosette", "MeadowRosetteClump", "MeadowRosettePatch",
    "MeadowSeedHeadClump", "MeadowSeedHeadPatch", "MeadowSeedHeads", "MeadowShortGrass", "MeadowSward",
    "MeadowWildflower", "MeadowWildflowerClump", "MeadowWildflowerPatch", "RiverButterbur", "RiverCrowfoot",
    "RiverEelgrass", "RiverHorsetail", "RiverPondweed", "RiverStarwort", "RiverWaterMint", "RiverWaterMoss",
    "RiverWatercress",
  ];
  const found = [];
  for (const path of readdirSync(starter, { recursive: true, encoding: "utf8" }).filter((p) => p.endsWith(".plantfamily.json"))) {
    const raw = JSON.parse(readFileSync(join(starter, path), "utf8"));
    const checked = normalizeJsonAsset(PlantFamilyAssetType, raw, strict);
    expect(checked.issues, path).toEqual([]);
    const response = checked.value!.response;
    if (!response.herb.enabled) continue;
    const stem = basename(path, ".plantfamily.json");
    found.push(stem);
    expect(raw.response, stem).toEqual(recipe(stem).response);
    if (["LakeIris", "LakeMarshMarigold", "LakeWaterLily", "RiverCrowfoot", "RiverWaterMint"].includes(stem)) {
      expect(response.blossom.summer, stem).toBe(1);
      expect(response.blossom.winter, stem).toBe(0);
    }
    if (["LakeWaterLily", "LakeDuckweed", "LakeIris", "LakeMarshMarigold"].includes(stem)) expect(response.winter.foliage, stem).toBe(0);
    if (["LakeReed", "LakeCattail"].includes(stem)) expect(response.winter.foliage, stem).toBeGreaterThan(0.5);
  }
  expect(found.sort()).toEqual(names);
});

test("the starter lake patches use their third mesh before High quality culls them", () => {
  const referenceFov = 44;
  for (const stem of ["LakeReed", "LakeCattail", "LakeWaterLily"]) {
    const data = recipe(stem), folder = `${starter}/${stem}`;
    const outputs = grassOutputs(data.id, data, folder, stem, []);
    const family = normalizeJsonAsset(PlantFamilyAssetType, JSON.parse(readFileSync(`${folder}/${stem}.plantfamily.json`, "utf8")), strict).value!;
    for (const { seed, lods } of family.prototypes) {
      const name = `${folder}/${stem}_${seed}`;
      const type = normalizeJsonAsset(FoliageTypeAssetType, JSON.parse(readFileSync(`${name}.foliagetype.json`, "utf8")), strict).value!;
      expect(lods).toHaveLength(3);
      expect(type.lods).toEqual(lods.slice(1));
      const far = outputs.find(({ path }) => path === `${name}_lod2.glb`)!;
      expect(lods[2]!.mesh).toBe(far.id);
      expect(Buffer.from(far.bytes!).equals(readFileSync(far.path))).toBe(true);
      const { min, max } = meshBounds(generateGrass(data, seed)[0].mesh);
      const radius = Math.hypot(...max.map((axis, i) => axis - min[i]!)) / 2;
      const [middle, distant] = lodStartsOfScreenSizes(radius, type.lods.map(({ screenSize }) => screenSize), referenceFov);
      expect(distant).toBeGreaterThan(middle!);
      expect(distant).toBeLessThan(0.9 * type.cullEnd * QUALITY_PROFILES.high.foliageCullDistanceScale);
    }
  }
});
