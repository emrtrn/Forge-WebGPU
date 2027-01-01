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

function packStyles(finished = true): Map<string, BuildingStyle> {
  return new Map(readdirSync(`${PACK}/styles`).filter((name) => name.endsWith(".buildingstyle.json")).map((name) => {
    const raw = json(`${PACK}/styles/${name}`);
    const input: unknown = finished ? raw : JSON.parse(JSON.stringify(raw, (key, value) => key === "wear" || key === "interiorTrim" ? undefined : value));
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
      else expect((JSON.parse(output.text!) as { import: unknown }).import).toMatchObject({ collision: { primitives: expect.arrayContaining([expect.objectContaining({ shape: "box" })]) }, entrances: expect.arrayContaining([expect.objectContaining({ yaw: 0 })]) });
    }
  }
});

test("styles without wear kinds and rooms keep the original generator output byte for byte", () => {
  const styles = packStyles(false), actual: Record<string, string> = {};
  for (const file of recipes) {
    const value = packRecipe(file), stem = file.replace(".buildingrecipe.json", "");
    // The rows of attached shops came later (PSL.13).
    if ((value.attached ?? "none") !== "none") continue;
    for (const variant of buildingVariants(value)) {
      const building = generateBuilding(value as unknown as BuildingRecipeDocument, styles.get(value.style as string)!, variant);
      const bytes = JSON.stringify(building, (_, data) => ArrayBuffer.isView(data)
        ? Buffer.from(data.buffer, data.byteOffset, data.byteLength).toString("hex") : data);
      actual[`${stem}_${building.key}`] = createHash("sha256").update(bytes).digest("hex");
    }
  }
  expect(actual).toEqual({
    ConcreteFlats_31: "c46cdad653ce50b071ac78efd7ef4d6583d048dcf6583c657c77c6c9428b3ec9",
    ConcreteFlats_32: "74615c9f03305d9569c4d16d1a396209d2e1493c990af7621a165dee74c60c35",
    ConcreteFlats_33: "812d2d43f72828a34762d34167cf4ac3ff24c3d2fb76b88b1573a10aaea33b27",
    ConcreteFlats_34: "ed23aa91a79cf98967c0265ecec47fd3a7f12443fe3be526bee1af1fa0e7fcf9",
    ConcreteFlats_35: "74d9e9e985c9b62c4227ba5d5b00f563c742500fa4ba89ac7d39e85dc61e3315",
    ConcreteHouse_21: "69bde2fea8e3bed0f831647e503de881cc56a3efdba3448e0991471e3d4b4b4a",
    ConcreteHouse_22: "664ade4d890ad9a7bc1044ffd6ece7ab5f0feab2e0f52d3bdb7d113e839567e0",
    ConcreteHouse_23: "89bfd69906768fc5cc56fc807bbd467779d4fe3cde05a9dd1b043b0042a55bf8",
    ConcreteHouse_24: "a9744648cb7ed7a24b7c88a138e8628c5b878a59d7cae1c2d5940bc31dd00424",
    ConcreteHouse_25: "879468ec4f0c5d228bb5cd29d8ce1d184f951aa9bb41bbd105101da7bcd2d293",
    ShopFlats_43: "3362254d7967a443a6756f48febbd180c28a90bca3a6786c3f9f14eefe9c2a5c",
    TimberBarn_84: "ade5613ff6df9d5a1ee9d0178c478c690abe0d6e0cd855115416ba86e73f6699",
    TimberHouse_11: "21b1018e65680e8b2f0763c958e575de0541b0322b0505c26b4eb32b371bf115",
    TimberHouse_12: "62344c0a2f027cf9cb666d917a1e82df4c8eabb7c72d812f31ec081cf0b00be8",
    TimberHouse_13: "2e816fa314efca9c0999f2f304e1d83c282612a8e2f1a848e948c3cd9836647f",
    TimberHouse_14: "880641f1e9a9ee91f92136828b75fa066aa3eab5fa868d1c985048b7a7acc1ba",
    TimberHouse_15: "1223f1b667a7f30718e6188fd670a440493bd5b5d33ab700798c2335582b683b",
    TimberPorchHouse_82: "ee497e24e9cdcf80cea14d0a9ade4adba5511f9e78bc89f9bb7f15dd50e009a6",
    TimberShop_83: "585b5f0d8a0b3c7852ffecf22e73567d2f29d1ef60198f17cdd2b862ba709800",
    TimberWingHouse_81: "9262710fc96a53eba404ae472f9c95457ce932a15c5e7b162b3512779249efc4",
    TownHall_51: "d320ef93712bc0ee2ed93df5a1a5615a86755e11d66f46576b3f78f4a313a795",
    TownHall_52: "5b4b544f80f25bfcd2e7f5907f60162769430cb5bddbf2ba8445406254cf1d64",
    TownSchool_61: "5bfef1c9748c3263c8d59be79730a45991a0163123c065ee19e8580f0fe098f5",
    TownSchool_62: "107ee909f6dc35ed1b9a15691211b397e97da048da3f8a1fb38fb1fd0d3d6902",
    TownShop_41: "18ebb82c013b0cd2e22e5afa7ca8192f1ffea3c70828c47b1b50494431dd0269",
    TownShop_42: "9e7a5cbb8308d32f4d2e64ce7a92ac33c7ea4ddd6dc08f45796d792eba433b6f",
    TownWorkshop_71: "f0aad56f9a97e961aefeed9ec7fd2081c167b438414774d85037b6205b870d6d",
    TownWorkshop_72: "24c28086f21a6faafe3c07b6898f1d89116f8fc77d039374fab2323aa75627d4",
  });
});

function geometry(glb: Buffer) {
  const jsonEnd = 20 + glb.readUInt32LE(12), binStart = jsonEnd + 8;
  const { meshes, accessors, bufferViews }: {
    meshes: { primitives: { attributes: Record<string, number> }[] }[];
    accessors: { bufferView: number; componentType: number; count: number; type: string }[];
    bufferViews: { byteOffset: number; byteLength: number }[];
  } = JSON.parse(glb.toString("utf8", 20, jsonEnd));
  const primitives = meshes.flatMap(({ primitives }) => primitives);
  return { primitives, accessors, bufferViews, binStart };
}

test("publishing an interior style preserves the preview's room coordinates on trim alone", () => {
  const styles = packStyles();
  const trim = (json(`${PACK}/styles/M_InteriorTrim.material.json`) as { id: string }).id;
  let furnished = 0;
  for (const file of recipes) {
    const value = packRecipe(file), data = value as unknown as BuildingRecipeDocument;
    const original = styles.get(data.style!)!;
    const style = { ...original, materials: { ...original.materials, interiorTrim: trim } };
    const models = buildingOutputs(value.id, data, style, "models", "house", [], []).filter(output => output.bytes);
    for (const [index, variant] of buildingVariants(value).entries()) {
      const slots = generateBuilding(data, style, variant).slots;
      const glb = Buffer.from(models[index]!.bytes!);
      const { primitives, accessors, bufferViews, binStart } = geometry(glb);
      expect(primitives.length, file).toBe(slots.length);
      for (const [i, slot] of slots.entries()) {
        const attribute = primitives[i]!.attributes._ROOM;
        if (!slot.rooms) {
          expect(attribute, file).toBeUndefined();
          continue;
        }
        furnished++;
        const accessor = accessors[attribute!]!;
        expect(accessor, file).toMatchObject({ type: "VEC4", componentType: 5126, count: slot.mesh.positions.length / 3 });
        const { byteOffset, byteLength } = bufferViews[accessor.bufferView]!;
        const start = binStart + byteOffset;
        expect(glb.subarray(start, start + byteLength).equals(Buffer.from(slot.rooms.buffer, slot.rooms.byteOffset, slot.rooms.byteLength)), file).toBe(true);
      }
    }
  }
  expect(furnished).toBeGreaterThan(0);
});

test("the pack GLB carries finite edge and wear data on all three material slots", () => {
  const glb = readFileSync(`${PACK}/recipes/TimberHouse/TimberHouse_15.glb`);
  const { primitives, accessors, bufferViews, binStart } = geometry(glb);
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
