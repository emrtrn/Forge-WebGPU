import { readFileSync } from "node:fs";
import { expect, test } from "vitest";
import { generateBuilding, slotMaterials } from "./buildingGenerator.ts";
import { BUILDING_PARTS, TRIM } from "./buildingKit.ts";
import type { BuildingRecipeDocument, BuildingStyle } from "./buildingRecipe.ts";

const read = <T>(path: string): T => JSON.parse(readFileSync(`content/packs/anatolian-town/${path}`, "utf8")) as T;
const plain = read<BuildingStyle>("styles/TownConcrete.buildingstyle.json");
const trim = read<{ id: string }>("styles/M_InteriorTrim.material.json").id;
const style = { ...plain, materials: { ...plain.materials, interiorTrim: trim } };
const recipe = read<BuildingRecipeDocument>("recipes/ConcreteFlats.buildingrecipe.json");
const doc: BuildingRecipeDocument = {
  ...recipe, facade: { ...recipe.facade, rules: [{ storeys: "all", face: "all", element: "window", every: 1, offset: 0, chance: 1, symmetric: false }] },
};
const variant = recipe.variants[0]!;

test("shared rooms use one box on both panes, independent of mirror, crop and stair glass", () => {
  const old = generateBuilding(doc, plain, variant);
  expect(old.slots.every(s => !s.rooms)).toBe(true);
  for (const mirror of [false, true]) {
    const building = generateBuilding(doc, style, { ...variant, mirror });
    expect(building.triangles).toBe(old.triangles);
    expect(building.vertices).toBe(old.vertices);
    expect(building.collision).toEqual(old.collision);
    expect(slotMaterials(style, building.slots)).toEqual([plain.materials.wall, plain.materials.roof, trim]);
    const { rooms, parts, mesh } = building.slots.find(s => s.slot === TRIM)!;
    const front: number[] = [], stairs: number[] = [];
    for (let i = 0; i * 2 < parts.length; i++) {
      const window = parts[i * 2 + 1]!, marked = rooms![4 * i + 3] !== 0;
      if (parts[2 * i] !== BUILDING_PARTS.glass) {
        if (marked) throw new Error("trim outside a pane has a room");
        continue;
      }
      if (window === 103) stairs.push(i);
      if (window === 1 || window === 2) front.push(i);
    }
    expect(stairs).toHaveLength(4);
    expect(stairs.every(i => rooms![i * 4 + 3] === 0)).toBe(true);
    expect(front).toHaveLength(8);
    const origins = front.map(i => mesh.positions[3 * i]! - rooms![4 * i]!);
    for (const i of front) {
      expect(Math.floor(Math.abs(rooms![4 * i + 3]!) / 16)).toBe(1);
      expect(mesh.positions[3 * i + 1]! - rooms![4 * i + 1]!).toBeCloseTo(doc.foundation.floor, 5);
      expect(mesh.positions[3 * i]! - rooms![4 * i]!).toBeCloseTo(origins[0]!, 5);
    }
    for (const window of [1, 2]) {
      const corners = front.filter(i => parts[2 * i + 1] === window).map(i =>
        Math.sign(rooms![4 * i + 2]!) + 2 * Math.sign(rooms![4 * i + 3]!));
      expect(corners.sort((a, b) => a - b)).toEqual([-3, -1, 1, 3]);
    }
  }
});

test("closed shutters leave only the unmarked cellar and stair glass", () => {
  const closed = { ...doc, window: { ...doc.window, shutters: 1, closed: 1 }, groundWindow: { ...doc.groundWindow, enabled: false } };
  const { slots } = generateBuilding(closed, style, variant);
  expect(slots.every(s => s.rooms === undefined)).toBe(true);
  expect(slotMaterials(style, slots)).toContain(plain.materials.trim);
});

test("shop fronts use their own atlas row and a closed shutter has no room", () => {
  const shop = { bays: 2, height: 2.55, bulkhead: 0.45, frame: "iron", panel: "green", shutterBand: "metal",
    sign: 0.5, signBand: "cream", awning: 1.2, awnings: 1, awningBands: ["green", "cream"] };
  const rules = [{ ...doc.facade.rules[0]!, storeys: "ground", face: "front", element: "shop" } as const, ...doc.facade.rules];
  for (const closed of [0, 1]) {
    const input = { ...doc, facade: { ...doc.facade, rules }, shop: { ...shop, closed } };
    const { slots, triangles } = generateBuilding(input, style, variant);
    expect(triangles).toBe(generateBuilding(input, plain, variant).triangles);
    const { rooms, parts } = slots.find(s => s.slot === TRIM)!;
    const shops = new Set<number>();
    for (let i = 0; 2 * i < parts.length; i++) {
      const key = Math.abs(rooms![4 * i + 3]!);
      if (key % 2 === 0) continue;
      expect(parts[2 * i]).toBe(BUILDING_PARTS.glass);
      const id = parts[2 * i + 1]!;
      expect(Math.floor(key / 16)).toBe(id);
      expect(id).toBeLessThan(100);
      shops.add(id);
    }
    expect(shops.size > 0).toBe(!closed);
  }
});
