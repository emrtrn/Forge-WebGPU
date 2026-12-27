import { readFileSync } from "node:fs";
import { describe, expect, test } from "vitest";
import { BUILDING_PARTS } from "./buildingKit.ts";
import { buildingBudget, generateBuilding, type GeneratedBuilding } from "./buildingGenerator.ts";
import { buildingVariants, type BuildingRecipeDocument, type BuildingStyle, type BuildingVariant } from "./buildingRecipe.ts";

const PACK = "content/packs/anatolian-town";
const read = <T>(path: string): T => JSON.parse(readFileSync(`${PACK}/${path}`, "utf8")) as T;
const recipe = (name: string) => read<BuildingRecipeDocument>(`recipes/${name}.buildingrecipe.json`);
const TIMBER = read<BuildingStyle>("styles/TownTimber.buildingstyle.json"), CONCRETE = read<BuildingStyle>("styles/TownConcrete.buildingstyle.json");
const styleOf = (name: string): BuildingStyle => (name === "TimberHouse" ? TIMBER : CONCRETE);
const NAMES = ["TimberHouse", "ConcreteHouse", "ConcreteFlats", "TownShop", "TownHall", "TownSchool", "TownWorkshop"];
const make = (name: string, change: Partial<BuildingVariant> = {}, doc = recipe(name)): GeneratedBuilding => generateBuilding(doc, styleOf(name), { ...doc.variants[0]!, ...change });

/** Vertices of a part, all slots. */
function points(building: GeneratedBuilding, part: keyof typeof BUILDING_PARTS): number[][] {
  return building.slots.flatMap(({ mesh, parts }) => Array.from({ length: mesh.positions.length / 3 }, (_, i) => i)
    .filter((i) => parts[i * 2] === BUILDING_PARTS[part]).map((i) => [...mesh.positions.slice(i * 3, i * 3 + 3)]));
}

describe("building generator", () => {
  test("every prototype of the pack stays in its budget and stands on its footprint", () => {
    let count = 0;
    for (const name of NAMES) for (const variant of buildingVariants(recipe(name) as never)) {
      const doc = recipe(name), building = generateBuilding(doc, styleOf(name), variant), where = `${name} ${building.key}`;
      count += 1;
      expect(building.warnings, where).toEqual([]);
      expect(building.triangles, where).toBeLessThanOrEqual(buildingBudget(building.storeys));
      expect(building.slots.length, where).toBeLessThanOrEqual(3);
      expect(building.bounds.min[1], where).toBeCloseTo(-doc.foundation.skirt, 5);
      // World Builder places by this box: the plan, without eaves, jetty, balcony or steps.
      expect(building.collision, where).toHaveLength(1);
      expect([building.collision[0]!.size[0], building.collision[0]!.size[2]], where).toEqual([building.width, building.depth]);
      for (const { mesh, uvs } of building.slots) for (const values of [mesh.positions, mesh.normals, uvs]) expect(values.every(Number.isFinite), where).toBe(true);
    }
    // A settlement draws a batch per prototype and slot (plan §8).
    expect(count).toBeLessThanOrEqual(20);
  });

  test("the same recipe gives the same building, another seed another one", () => {
    const flat = (building: GeneratedBuilding): string => JSON.stringify(building.slots.map(({ mesh, uvs, parts }) => [[...mesh.positions], [...mesh.indices], [...uvs], [...parts]]));
    const one = flat(make("ConcreteHouse"));
    expect(flat(make("ConcreteHouse"))).toBe(one);
    expect(flat(make("ConcreteHouse", { seed: 999 }))).not.toBe(one);
  });

  test("the entrance is where the door is, and the doors do not all stand in the middle", () => {
    const places = new Set<string>();
    for (const name of NAMES) for (const variant of buildingVariants(recipe(name) as never)) {
      const building = generateBuilding(recipe(name), styleOf(name), variant), [main] = building.entrances;
      const door = points(building, "door").filter(([x]) => Math.abs(x! - main!.position[0]) < main!.width / 2 + 0.2).map(([x]) => x!);
      expect((Math.min(...door) + Math.max(...door)) / 2, `${name} ${building.key}`).toBeCloseTo(main!.position[0], 1);
      expect(main!.position[2]).toBeCloseTo(building.depth / 2, 3);
      places.add(Math.abs(main!.position[0]) < building.width * 0.12 ? "centre" : main!.position[0] < 0 ? "left" : "right");
    }
    expect([...places].sort()).toEqual(["centre", "left", "right"]);
  });

  test("a mirrored prototype turns the entrance over and keeps its faces outward", () => {
    const plain = make("TimberHouse", { door: "left" }), turned = make("TimberHouse", { door: "left", mirror: true });
    expect(turned.key).toBe(`${plain.key}_mirror`);
    expect(turned.entrances[0]!.position[0]).toBeCloseTo(-plain.entrances[0]!.position[0], 5);
    for (const building of [plain, turned]) for (const { mesh } of building.slots) {
      const at = (i: number): number[] => [...mesh.positions.slice(mesh.indices[i]! * 3, mesh.indices[i]! * 3 + 3)];
      for (let i = 0; i < mesh.indices.length; i += 3) {
        const [a, b, c] = [at(i), at(i + 1), at(i + 2)] as [number[], number[], number[]], e = b.map((v, k) => v - a[k]!), f = c.map((v, k) => v - a[k]!);
        const n = [e[1]! * f[2]! - e[2]! * f[1]!, e[2]! * f[0]! - e[0]! * f[2]!, e[0]! * f[1]! - e[1]! * f[0]!], vertex = mesh.indices[i]! * 3;
        const along = n.reduce((sum, v, k) => sum + v * mesh.normals[vertex + k]!, 0);
        if (Math.hypot(...n) > 1e-6 && along <= 0) throw new Error(`triangle ${i / 3} of ${building.key} faces inward`);
      }
    }
  });

  test("each roof closes over the walls", () => {
    for (const roof of ["flat", "shed", "gable", "hip"] as const) {
      const building = make("ConcreteHouse", { roof }), covers = points(building, "roof");
      expect(building.roof).toBe(roof);
      expect(Math.max(...covers.map(([x]) => x!)), roof).toBeGreaterThanOrEqual(building.width / 2 - 0.3);
      expect(Math.max(...covers.map(([, , z]) => z!)), roof).toBeGreaterThanOrEqual(building.depth / 2 - 0.3);
      expect(building.height, roof).toBeGreaterThan(building.storeys * 2.8);
    }
  });

  test("a surface the style does not have is named in the error", () => {
    const doc = recipe("ConcreteHouse");
    expect(() => make("ConcreteHouse", {}, { ...doc, walls: { ...doc.walls, ground: "marble" } })).toThrow(/"marble"/);
  });
});
