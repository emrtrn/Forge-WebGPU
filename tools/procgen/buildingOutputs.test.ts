import { createHash } from "node:crypto";
import { readdirSync, readFileSync } from "node:fs";
import { expect, test } from "vitest";
import { normalizeJsonAsset } from "../../src/core/index.ts";
import { generateBuilding } from "../../src/engine/procgen/building/buildingGenerator.ts";
import { buildingVariants, type BuildingRecipeDocument, type BuildingStyle } from "../../src/engine/procgen/building/buildingRecipe.ts";
import { BuildingRecipeAssetType, BuildingStyleAssetType } from "../../src/features/building/schema.ts";
import { buildingOutputs } from "./buildingOutputs.ts";

const PACK = "content/packs/anatolian-town";
const json = (path: string): unknown => JSON.parse(readFileSync(path, "utf8"));
const recipes = readdirSync(`${PACK}/recipes`).filter((name) => name.endsWith(".buildingrecipe.json"));

function packStyles(withWear = true): Map<string, BuildingStyle> {
  return new Map(readdirSync(`${PACK}/styles`).filter((name) => name.endsWith(".buildingstyle.json")).map((name) => {
    const raw = json(`${PACK}/styles/${name}`);
    const input: unknown = withWear ? raw : JSON.parse(JSON.stringify(raw, (key, value) => key === "wear" ? undefined : value));
    const { value, issues } = normalizeJsonAsset(BuildingStyleAssetType, input, { strict: true });
    expect(issues, name).toEqual([]);
    return [value!.id as string, value as unknown as BuildingStyle];
  }));
}

function packRecipe(file: string) {
  const { value, issues } = normalizeJsonAsset(BuildingRecipeAssetType, json(`${PACK}/recipes/${file}`), { strict: true });
  expect(issues, file).toEqual([]);
  return value!;
}

test("the pack's recipes regenerate their committed models, with collision and entrances in the meta", () => {
  const styles = packStyles();
  expect(recipes.length).toBeGreaterThan(0);
  for (const file of recipes) {
    const value = packRecipe(file);
    const stem = file.replace(".buildingrecipe.json", ""), folder = `${PACK}/recipes/${stem}`, warnings: string[] = [];
    const outputs = buildingOutputs(value.id, value as unknown as BuildingRecipeDocument, styles.get(value.style as string)!, folder, stem, [], warnings);
    expect(warnings, file).toEqual([]);
    expect(outputs.map(({ path }) => path.split("/").pop()).sort(), file).toEqual(readdirSync(folder).sort());
    for (const output of outputs) {
      if (output.bytes) expect(Buffer.from(output.bytes).equals(readFileSync(output.path)), output.path).toBe(true);
      else expect((JSON.parse(output.text!) as { import: unknown }).import).toMatchObject({ collision: { primitives: [{ shape: "box" }] }, entrances: expect.arrayContaining([expect.objectContaining({ yaw: 0 })]) });
    }
  }
});

test("styles without wear kinds keep the original generator output byte for byte", () => {
  const styles = packStyles(false), actual: Record<string, string> = {};
  for (const file of recipes) {
    const value = packRecipe(file), stem = file.replace(".buildingrecipe.json", "");
    for (const variant of buildingVariants(value)) {
      const building = generateBuilding(value as unknown as BuildingRecipeDocument, styles.get(value.style as string)!, variant);
      const bytes = JSON.stringify(building, (_, data) => ArrayBuffer.isView(data)
        ? Buffer.from(data.buffer, data.byteOffset, data.byteLength).toString("hex") : data);
      actual[`${stem}_${building.key}`] = createHash("sha256").update(bytes).digest("hex");
    }
  }
  expect(actual).toEqual({
    ConcreteFlats_31: "c46cdad653ce50b071ac78efd7ef4d6583d048dcf6583c657c77c6c9428b3ec9",
    ConcreteFlats_32: "58fc77fb61548ef6d7ff8cb3fd6b8e44b31c794efa24f02215a9ca912356dd17",
    ConcreteFlats_33: "bb0fa65a52dbafe82065edb81ba7616bdd12c8217efd6d8b8c2bc6974b00bf35",
    ConcreteFlats_34: "06e575d42c56c496f6fe4c445885e1b88f7f43ce76f7d1f308f023d9a28788ac",
    ConcreteHouse_21: "dedf5c49206d17a424f82ab3dadd68fae7b5ba62b9d65b8c8012bdc1dc2ed8b5",
    ConcreteHouse_22: "8d960059785a1773641390e6e228762cdf4dd768d1a152b7d652f368e85665e1",
    ConcreteHouse_23: "50c7e644cb6236c3d1c039d4b27327a892daa860662446454e2edb7e73496180",
    ConcreteHouse_24: "92c30db8dd7bcbbd0702c412e1a27758834348975bef10ffb356bb2efe67f918",
    TimberHouse_11: "53f13eae7173ccc2fb4c379cb1daff63a7f75bfdd300dae45f6e04efa8acd393",
    TimberHouse_12: "5e54da21f7920dc6e126a480cd8d95831b51c37bffde56e54a96b4e7520cc900",
    TimberHouse_13: "1ee7b958dbc7a633eddfb52a3b4b5fb779697e97d72ea5174ca514db26102673",
    TimberHouse_14: "d851d0dd70050d0d2d4dc70594a163fc666770f7d1e012f6c4984dce5407d833",
    TimberHouse_15: "0b0a269fa444bc4f09e44efff5051c9ccea743397d9319bf4051d75203ae4795",
    TownHall_51: "d320ef93712bc0ee2ed93df5a1a5615a86755e11d66f46576b3f78f4a313a795",
    TownSchool_61: "5bfef1c9748c3263c8d59be79730a45991a0163123c065ee19e8580f0fe098f5",
    TownShop_41: "8d55988cc5c5988d891664adfce7d7d582ad36a794aa2ac39e794a4267192759",
    TownShop_42: "bf3fc45724d8b83e33d6542fd1714cc94ef2ab0fe7ae17e43b778c4f4d055cae",
    TownWorkshop_71: "f0aad56f9a97e961aefeed9ec7fd2081c167b438414774d85037b6205b870d6d",
    TownWorkshop_72: "24c28086f21a6faafe3c07b6898f1d89116f8fc77d039374fab2323aa75627d4",
  });
});

test("the pack GLB carries finite edge and wear data on all three material slots", () => {
  const glb = readFileSync(`${PACK}/recipes/TimberHouse/TimberHouse_15.glb`);
  const jsonEnd = 20 + glb.readUInt32LE(12), binStart = jsonEnd + 8;
  const { meshes, accessors, bufferViews }: {
    meshes: { primitives: { attributes: Record<string, number> }[] }[];
    accessors: { bufferView: number; componentType: number; count: number; type: string }[];
    bufferViews: { byteOffset: number; byteLength: number }[];
  } = JSON.parse(glb.toString("utf8", 20, jsonEnd));
  const primitives = meshes.flatMap(({ primitives }) => primitives);
  expect(primitives).toHaveLength(3);
  for (const { attributes } of primitives) for (const name of ["_EDGE", "_WEAR"]) {
    const count = accessors[attributes.POSITION!]!.count, accessor = accessors[attributes[name]!];
    expect(accessor, name).toMatchObject({ type: "VEC4", componentType: 5126, count });
    const { byteOffset, byteLength } = bufferViews[accessor!.bufferView]!;
    expect(byteLength, name).toBe(count * 16);
    const values = Array.from({ length: count * 4 }, (_, i) => glb.readFloatLE(binStart + byteOffset + i * 4));
    expect(values.every(Number.isFinite), name).toBe(true);
  }
});
