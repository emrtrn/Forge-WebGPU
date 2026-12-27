import { readdirSync, readFileSync } from "node:fs";
import { expect, test } from "vitest";
import { normalizeJsonAsset } from "../../src/core/index.ts";
import type { BuildingRecipeDocument, BuildingStyle } from "../../src/engine/procgen/building/buildingRecipe.ts";
import { BuildingRecipeAssetType, BuildingStyleAssetType } from "../../src/features/building/schema.ts";
import { buildingOutputs } from "./buildingOutputs.ts";

const PACK = "content/packs/anatolian-town";
const json = (path: string): unknown => JSON.parse(readFileSync(path, "utf8"));

test("the pack's recipes regenerate their committed models, with collision and entrances in the meta", () => {
  const styles = new Map(readdirSync(`${PACK}/styles`).filter((name) => name.endsWith(".buildingstyle.json")).map((name) => {
    const { value, issues } = normalizeJsonAsset(BuildingStyleAssetType, json(`${PACK}/styles/${name}`), { strict: true });
    expect(issues, name).toEqual([]);
    return [value!.id as string, value as unknown as BuildingStyle];
  }));
  const recipes = readdirSync(`${PACK}/recipes`).filter((name) => name.endsWith(".buildingrecipe.json"));
  expect(recipes.length).toBeGreaterThan(0);
  for (const file of recipes) {
    const { value, issues } = normalizeJsonAsset(BuildingRecipeAssetType, json(`${PACK}/recipes/${file}`), { strict: true });
    expect(issues, file).toEqual([]);
    const stem = file.replace(".buildingrecipe.json", ""), folder = `${PACK}/recipes/${stem}`, warnings: string[] = [];
    const outputs = buildingOutputs(value!.id, value as unknown as BuildingRecipeDocument, styles.get(value!.style as string)!, folder, stem, [], warnings);
    expect(warnings, file).toEqual([]);
    expect(outputs.map(({ path }) => path.split("/").pop()).sort(), file).toEqual(readdirSync(folder).sort());
    for (const output of outputs) {
      if (output.bytes) expect(Buffer.from(output.bytes).equals(readFileSync(output.path)), output.path).toBe(true);
      else expect((JSON.parse(output.text!) as { import: unknown }).import).toMatchObject({ collision: { primitives: [{ shape: "box" }] }, entrances: expect.arrayContaining([expect.objectContaining({ yaw: 0 })]) });
    }
  }
});
