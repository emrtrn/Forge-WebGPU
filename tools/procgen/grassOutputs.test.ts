import { readFileSync } from "node:fs";
import { test, expect } from "vitest";
import { normalizeJsonAsset, stringifyDocument } from "../../src/core/index.ts";
import { FoliageTypeAssetType } from "../../src/features/foliage/schema.ts";
import { GrassRecipeAssetType } from "../../src/features/plant/schema.ts";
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
