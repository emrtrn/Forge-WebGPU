import { readFileSync } from "node:fs";
import { expect, test } from "vitest";
import { generateBuilding, slotMaterials } from "./buildingGenerator.ts";
import { BUILDING_PARTS, TRIM } from "./buildingKit.ts";
import type { BuildingRecipeDocument, BuildingStyle, BuildingVariant } from "./buildingRecipe.ts";
import { decodeRoom, planRooms, roomAt, type InteriorRoom } from "./buildingRooms.ts";

const read = <T>(path: string): T => JSON.parse(readFileSync(`content/packs/anatolian-town/${path}`, "utf8")) as T;
const trim = read<{ id: string }>("styles/M_InteriorTrim.material.json").id;
const kind = (name: string, row: number, extra: Partial<InteriorRoom> = {}): InteriorRoom => ({ name, row, rows: 1, use: "home", wide: false, ...extra });
const interiors = [kind("living", 0, { rows: 2 }), kind("kitchen", 2), kind("bedroom", 3), kind("shop", 8, { rows: 4, use: "shop" }), kind("classroom", 12, { use: "work", wide: true }), kind("stairs", 17, { use: "stair" })];
const concrete = read<BuildingStyle>("styles/TownConcrete.buildingstyle.json");
const plain = { ...concrete, materials: { ...concrete.materials, interiorTrim: null } };
const furnished = (from: BuildingStyle): BuildingStyle => ({ ...from, materials: { ...from.materials, interiorTrim: trim }, interiors });
const style = furnished(concrete), timber = furnished(read<BuildingStyle>("styles/TownTimber.buildingstyle.json"));
const recipe = (name: string): BuildingRecipeDocument => read(`recipes/${name}.buildingrecipe.json`);
const rooms = { front: ["living", "bedroom"], other: ["kitchen", "bedroom"], shop: ["shop"], stair: "stairs", bays: 2 };

/** Every pane's room, by the face and storey its corners stand on. */
function panesOf(doc: BuildingRecipeDocument, variant: BuildingVariant, surface = style) {
  const { slots } = generateBuilding(doc, surface, variant), { rooms: data, mesh: { positions, normals }, parts } = slots.find((s) => s.slot === TRIM)!;
  const panes = new Map<number, { face: string; plane: number; u: number; y: number; corners: string[]; room: NonNullable<ReturnType<typeof decodeRoom>> }>();
  for (let i = 0; 2 * i < parts.length; i += 1) {
    const room = data ? decodeRoom(data, i) : null;
    if (!room) continue;
    if (parts[2 * i] !== BUILDING_PARTS.glass) throw new Error("trim outside a pane has a room");
    const [nx, nz] = [normals[3 * i]!, normals[3 * i + 2]!], id = parts[2 * i + 1]!;
    const pane = panes.get(id) ?? { face: `${Math.round(nx)}/${Math.round(nz)}`, plane: 0, u: 0, y: 0, corners: [], room };
    pane.u += (positions[3 * i]! * nz - positions[3 * i + 2]! * nx) / 4;
    pane.plane += (positions[3 * i]! * nx + positions[3 * i + 2]! * nz) / 4;
    pane.y += positions[3 * i + 1]! / 4;
    pane.corners.push(room.corner.join(""));
    panes.set(id, pane);
  }
  return [...panes.values()];
}

test("a plan has the same kinds on both sides of the stairs, and none is wider than allowed", () => {
  const bays = Array.from({ length: 7 }, (_, i) => ({ u: (i - 3) * 2 })), [living, kitchen, bedroom] = interiors as [InteriorRoom, InteriorRoom, InteriorRoom];
  const plan = planRooms(bays, 2, 7.5, 3, [living, kitchen, bedroom], interiors.at(-1)!, 2);
  expect(plan.map((room) => room.kind.name)).toEqual(["kitchen", "living", "stairs", "living", "kitchen"]);
  expect([plan[0]!.u0, plan.at(-1)!.u1]).toEqual([-7.5, 7.5]);
  for (const [i, room] of plan.slice(1).entries()) expect(room.u0).toBeCloseTo(plan[i]!.u1);
  expect(planRooms(bays, 2, 7.5, -1, [living], null, 3).map(({ u0, u1 }) => u1 - u0)).toEqual([4.5, 6, 4.5]);
  expect(roomAt(plan, 0)!.kind.name).toBe("stairs");
  expect(planRooms(bays, 2, 7.5, 3, [], null, 2)).toEqual([]);
});

test("windows above each other show the same kind of room on every storey", () => {
  for (const [name, stair] of [["ConcreteFlats", true], ["TownSchool", true], ["TimberHouse", false], ["ConcreteHouse", false]] as const) {
    for (const variant of recipe(name).variants) for (const mirror of [false, true]) {
      const panes = panesOf({ ...recipe(name), rooms }, { ...variant, mirror }, name.startsWith("Timber") ? timber : style);
      expect(panes.length).toBeGreaterThan(0);
      if (stair) expect(panes.some(({ room }) => room.use === "stair")).toBe(true);
      for (const a of panes) for (const b of panes) {
        // A jetty stands up to 0.6 m out; a wing's wall is another wall.
        if (a.face !== b.face || Math.abs(a.u - b.u) > 0.05 || Math.abs(a.plane - b.plane) > 0.7) continue;
        expect([b.room.row, b.room.rows], `${name} ${variant.seed}`).toEqual([a.room.row, a.room.rows]);
        if (a.y !== b.y) expect(b.room.room).not.toBe(a.room.room);
      }
    }
  }
});

test("neighbouring panes look into one box, whatever the mirror", () => {
  const doc = { ...recipe("ConcreteFlats"), rooms }, variant = doc.variants[0]!, old = generateBuilding(doc, plain, variant);
  expect(old.slots.every((s) => !s.rooms)).toBe(true);
  for (const mirror of [false, true]) {
    const building = generateBuilding(doc, style, { ...variant, mirror });
    expect([building.triangles, building.vertices, building.collision.length]).toEqual([old.triangles, old.vertices, old.collision.length]);
    expect(slotMaterials(style, building.slots)).toEqual([plain.materials.wall, plain.materials.roof, trim]);
    const { rooms: data, mesh } = building.slots.find((s) => s.slot === TRIM)!, origins = new Map<number, number[]>();
    for (let i = 0; 4 * i < data!.length; i += 1) {
      const room = decodeRoom(data!, i);
      if (!room) continue;
      expect(room.x).toBeGreaterThan(0);
      expect(room.x).toBeLessThan(room.width);
      if (room.use !== "stair") expect(room.y).toBeLessThan(room.height);
      const along = mesh.positions[3 * i]! * mesh.normals[3 * i + 2]! - mesh.positions[3 * i + 2]! * mesh.normals[3 * i]!;
      origins.set(room.room, [...origins.get(room.room) ?? [], along - room.x]);
    }
    for (const values of origins.values()) expect(Math.max(...values) - Math.min(...values)).toBeLessThan(1e-3);
    expect(Math.max(...[...origins.values()].map((values) => values.length))).toBeGreaterThan(4);
    for (const { corners } of panesOf(doc, { ...variant, mirror })) expect(corners.sort()).toEqual(["00", "01", "10", "11"]);
  }
});

test("shop fronts take the recipe's shop kinds; a closed shutter has no room", () => {
  for (const closed of [0, 1]) {
    const doc = recipe("ShopFlats"), panes = panesOf({ ...doc, rooms, shop: { ...doc.shop, closed } }, doc.variants[0]!);
    expect(panes.some(({ room }) => room.use === "shop" && room.row === 8 && room.rows === 4)).toBe(!closed);
    expect(panes.some(({ room }) => room.use === "home")).toBe(true);
  }
});

test("closed shutters, and a recipe without rooms, keep the plain trim", () => {
  const doc = recipe("ConcreteFlats"), variant = doc.variants[0]!;
  const shut: BuildingRecipeDocument = {
    ...doc, rooms, facade: { ...doc.facade, stair: "none", rules: doc.facade.rules.filter(({ element }) => element === "window") }, window: { ...doc.window, shutters: 1, closed: 1 },
  };
  for (const one of [shut, { ...doc, rooms: undefined }]) {
    const { slots } = generateBuilding(one, style, variant);
    expect(slots.every((s) => s.rooms === undefined)).toBe(true);
    expect(slotMaterials(style, slots)).toContain(plain.materials.trim);
  }
  expect(generateBuilding({ ...doc, rooms: { ...rooms, stair: "cellar" } }, style, variant).warnings).toContain('the style has no interior "cellar"');
});
