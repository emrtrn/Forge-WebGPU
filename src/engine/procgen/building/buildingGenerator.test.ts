import { readdirSync, readFileSync } from "node:fs";
import { describe, expect, test } from "vitest";
import { BUILDING_PARTS } from "./buildingKit.ts";
import { buildingBudget, generateBuilding, type GeneratedBuilding } from "./buildingGenerator.ts";
import { buildingVariants, type BuildingRecipeDocument, type BuildingStyle, type BuildingVariant } from "./buildingRecipe.ts";

const PACK = "content/packs/anatolian-town";
const read = <T>(path: string): T => JSON.parse(readFileSync(`${PACK}/${path}`, "utf8")) as T;
const recipe = (name: string) => read<BuildingRecipeDocument>(`recipes/${name}.buildingrecipe.json`);
const TIMBER = read<BuildingStyle>("styles/TownTimber.buildingstyle.json"), CONCRETE = read<BuildingStyle>("styles/TownConcrete.buildingstyle.json");
const STYLE_IDS = new Map([TIMBER, CONCRETE].map((style) => [(style as unknown as { id: string }).id, style]));
const styleOf = (name: string): BuildingStyle => STYLE_IDS.get((recipe(name) as unknown as { style: string }).style)!;
const NAMES = readdirSync(`${PACK}/recipes`).filter((name) => name.endsWith(".json")).map((name) => name.replace(".buildingrecipe.json", ""));
const make = (name: string, change: Partial<BuildingVariant> = {}, doc = recipe(name)): GeneratedBuilding => generateBuilding(doc, styleOf(name), { ...doc.variants[0]!, ...change });

/** Vertices of a part, all slots. */
function points(building: GeneratedBuilding, part: keyof typeof BUILDING_PARTS): number[][] {
  return building.slots.flatMap(({ mesh, parts }) => Array.from({ length: mesh.positions.length / 3 }, (_, i) => i)
    .filter((i) => parts[i * 2] === BUILDING_PARTS[part]).map((i) => [...mesh.positions.slice(i * 3, i * 3 + 3)]));
}

describe("building generator", () => {
  test("every prototype of the pack stays in its budget and stands on its footprint", () => {
    for (const name of NAMES) for (const variant of buildingVariants(recipe(name) as never)) {
      const doc = recipe(name), building = generateBuilding(doc, styleOf(name), variant), where = `${name} ${building.key}`;
      expect(building.warnings, where).toEqual([]);
      expect(building.triangles, where).toBeLessThanOrEqual(buildingBudget(building.storeys));
      expect(building.slots.length, where).toBeLessThanOrEqual(3);
      expect(building.bounds.min[1], where).toBeCloseTo(-doc.foundation.skirt, 5);
      // World Builder places by the outline of these boxes: the plan, without eaves, jetty, balcony or steps.
      const span = (axis: 0 | 2): number => Math.max(...building.collision.map(({ center, size }) => center[axis] + size[axis] / 2)) - Math.min(...building.collision.map(({ center, size }) => center[axis] - size[axis] / 2));
      expect(span(0), where).toBeCloseTo(building.width, 5);
      expect(span(2), where).toBeCloseTo(building.depth, 5);
      for (const { mesh, uvs } of building.slots) for (const values of [mesh.positions, mesh.normals, uvs]) expect(values.every(Number.isFinite), where).toBe(true);
    }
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
      // In front of the plan, or behind it in a setback or a porch.
      if (building.collision.length === 1 && !recipe(name).porch) expect(main!.position[2]).toBeCloseTo(building.depth / 2, 3);
      else expect(main!.position[2]).toBeLessThan(building.depth / 2 + 0.001);
      places.add(Math.abs(main!.position[0]) < building.width * 0.12 ? "centre" : main!.position[0] < 0 ? "left" : "right");
    }
    expect([...places].sort()).toEqual(["centre", "left", "right"]);
  });

  test("a wall with a neighbour is blind and nothing passes it; the other side keeps its shop front and door", () => {
    const { width, bounds, entrances } = make("RowCorner"), wall = points(make("RowCorner"), "frame");
    expect(bounds.min[0]).toBeGreaterThan(-width / 2 - 0.06);
    expect(bounds.max[0]).toBeGreaterThan(width / 2 + 0.4);
    expect(wall.some(([x, , z]) => x! < -width / 2 + 0.05 && Math.abs(z!) < 4)).toBe(false);
    expect(entrances.map(({ yaw }) => yaw)).toEqual([0, 90]);
    expect(make("RowCorner", { mirror: true }).bounds.max[0]).toBeLessThan(width / 2 + 0.06);
    expect(make("RowCorner", { mirror: true }).entrances.map(({ yaw }) => yaw)).toEqual([0, -90]);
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

  describe("plans of several masses, shops and porches", () => {
    const wing = { side: "front", end: "left", width: [4.6, 4.6], depth: [3, 3], lower: 0, roof: "main" } as const, porch = { kind: "none", depth: 1.4, pitch: 14, spacing: 2.4, band: "beam", footing: "concrete" } as const;
    const shop = { bays: 2, height: 2.5, bulkhead: 0.45, frame: "green", panel: "green", closed: 0.5, shutterBand: "metal", sign: 0.5, signBand: "cream", awning: 1.2, awnings: 1, awningBands: ["green", "cream"] };
    const base = recipe("ConcreteHouse"), large = { width: 16, depth: 12, storeys: 2 };
    const planned = (change: Partial<BuildingRecipeDocument>, variant: Partial<BuildingVariant> = {}): GeneratedBuilding => make("ConcreteHouse", { ...large, ...variant }, { ...base, wing, porch, shop, ...change });
    /** Whether a point lies in one of the building's collision boxes, grown by `by`. */
    const within = (building: GeneratedBuilding, [x, y, z]: number[], by = 0): boolean => building.collision.some(({ size, center }) => [x!, y!, z!].every((v, k) => Math.abs(v - center[k]!) < size[k]! / 2 + by));

    test("L, T and U: the outline is the recipe's, a box per mass, the door on the wall it is drawn in, faces outward", () => {
      for (const shape of ["l", "t", "u"] as const) for (const side of ["front", "back", "side"] as const) for (const lower of [0, 1]) for (const roof of ["flat", "gable", "hip"] as const) for (const mirror of [false, true]) {
        const building = planned({ wing: { ...wing, side, lower } }, { shape, roof, mirror }), where = `${shape} ${side} ${lower} ${roof}`;
        expect(building.warnings, where).toEqual([]);
        expect(building.collision, where).toHaveLength(shape === "u" || (shape === "t" && side === "side") ? 3 : 2);
        for (const axis of [0, 2]) {
          const ends = building.collision.flatMap(({ size, center }) => [center[axis]! - size[axis]! / 2, center[axis]! + size[axis]! / 2]);
          expect(Math.max(...ends), where).toBeCloseTo(axis ? 6 : 8, 5);
          expect(Math.min(...ends), where).toBeCloseTo(axis ? -6 : -8, 5);
        }
        const { position: [x, , z], width } = building.entrances[0]!;
        expect([within(building, [x, 1.5, z - 0.05]), within(building, [x, 1.5, z + 0.05])], where).toEqual([true, false]);
        expect(points(building, "door").some((p) => Math.abs(p[0]! - x) < width / 2 + 0.1 && Math.abs(p[2]! - z) < 0.3), where).toBe(true);
        // Nothing of a window hangs inside a mass or in the air.
        for (const p of points(building, "glass")) expect(within(building, p, 1.3), where).toBe(true);
        for (const { mesh } of building.slots) for (let i = 0; i < mesh.indices.length; i += 3) {
          const [a, b, c] = [0, 1, 2].map((k) => mesh.positions.subarray(mesh.indices[i + k]! * 3, mesh.indices[i + k]! * 3 + 3)) as [Float32Array, Float32Array, Float32Array], n = mesh.normals.subarray(mesh.indices[i]! * 3, mesh.indices[i]! * 3 + 3);
          const [e, f] = [[b[0]! - a[0]!, b[1]! - a[1]!, b[2]! - a[2]!], [c[0]! - a[0]!, c[1]! - a[1]!, c[2]! - a[2]!]] as const;
          const cross = [e[1]! * f[2]! - e[2]! * f[1]!, e[2]! * f[0]! - e[0]! * f[2]!, e[0]! * f[1]! - e[1]! * f[0]!];
          if (Math.hypot(...cross) > 1e-6 && cross[0]! * n[0]! + cross[1]! * n[1]! + cross[2]! * n[2]! <= 0) throw new Error(`${where}: a triangle faces inward`);
        }
      }
    });

    test("a wing as high as the body shares its roof; a lower one keeps under the body's windows", () => {
      const high = planned({}, { shape: "l" }), low = planned({ wing: { ...wing, side: "side", lower: 1, roof: "gable" } }, { shape: "l" });
      expect(high.collision.map(({ size }) => size[1])).toEqual([high.collision[0]!.size[1], high.collision[0]!.size[1]]);
      expect(low.collision[1]!.size[1]).toBeLessThan(low.collision[0]!.size[1] - 2);
      // The body's wall over the wing: windows, but none that the wing's roof covers.
      const x = low.collision[0]!.center[0] - low.collision[0]!.size[0] / 2, roofTop = Math.max(...points(low, "roof").filter((p) => p[0]! < x - 0.2 && p[0]! > x - 1 && p[1]! < 5.4).map((p) => p[1]!));
      expect(roofTop).toBeGreaterThan(3.3);
      for (const p of points(low, "glass")) if (Math.abs(p[0]! - x) < 0.2 && p[1]! > 3.6 && p[2]! < 2) expect(p[1]!).toBeGreaterThan(3.9);
    });

    test("shop fronts take the front's bays, each with a door of its own after the building's", () => {
      const rules = [{ storeys: "ground", face: "front", element: "shop", every: 1, offset: 0, chance: 1, symmetric: true } as const, ...base.facade.rules];
      const building = planned({ facade: { ...base.facade, rules }, foundation: { ...base.foundation, floor: 0.17, plinth: 0.17 }, door: { ...base.door, sill: 0.17 } }, { door: "centre" });
      expect(building.warnings).toEqual([]);
      expect(building.entrances.length).toBeGreaterThan(2);
      expect(new Set(building.entrances.map(({ position }) => position[0])).size).toBe(building.entrances.length);
    });

    test("a porch at the side takes its strip of the plan and leaves it open", () => {
      const building = planned({ porch: { ...porch, kind: "side", depth: 3 } }), [body, floor] = building.collision;
      expect([body!.size[0], floor!.size[0]]).toEqual([13, 3]);
      expect(floor!.center[1] + floor!.size[1] / 2).toBeLessThan(0.1);
      expect(planned({ porch: { ...porch, kind: "front", depth: 1.45 } }).warnings).toEqual([]);
      expect(planned({ porch: { ...porch, kind: "front", depth: 2.5 } }).warnings.join()).toMatch(/porch reaches 2.5 m/);
    });
  });

  test("a surface the style does not have is named in the error", () => {
    const doc = recipe("ConcreteHouse");
    expect(() => make("ConcreteHouse", {}, { ...doc, walls: { ...doc.walls, ground: "marble" } })).toThrow(/"marble"/);
  });
});
