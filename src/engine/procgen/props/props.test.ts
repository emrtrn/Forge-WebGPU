import { readFileSync } from "node:fs";
import { expect, test } from "vitest";
import { BUILDING_PARTS, BuildingKit, TRIM, type BuildingSlotMesh } from "../building/buildingKit.ts";
import type { BuildingStyle } from "../building/buildingRecipe.ts";
import { createStream } from "../random.ts";
import { cross, dot, pointAt, sub, type Vec3 } from "../vector.ts";
import { drawBench } from "./bench.ts";
import { drawLampPost } from "./lampPost.ts";
import { drawStreetProp, STREET_PROP_KINDS, streetPropCollision, type StreetPropRecipe } from "./streetProp.ts";

const PACK = "content/packs/anatolian-town";
const read = <T>(path: string): T => JSON.parse(readFileSync(`${PACK}/${path}`, "utf8")) as T;
const CONCRETE = read<BuildingStyle>("styles/TownConcrete.buildingstyle.json");
const kit = () => new BuildingKit(CONCRETE, createStream(1, "props"));
const lamp = (height = 4) => { const pieces = kit(); drawLampPost(pieces, { height, metal: "dark", glass: "glass" }); return pieces; };
const bench = (length = 1.8) => { const pieces = kit(); drawBench(pieces, { length, metal: "iron", wood: "wood" }); return pieces; };

function vertices({ mesh }: BuildingSlotMesh): Vec3[] {
  return Array.from({ length: mesh.positions.length / 3 }, (_, i) => pointAt(mesh.positions, i));
}

function extent(points: Vec3[], axis: 0 | 1 | 2, lo: number, hi: number, precision = 5): void {
  const values = points.map(p => p[axis]);
  expect(Math.min(...values)).toBeCloseTo(lo, precision);
  expect(Math.max(...values)).toBeCloseTo(hi, precision);
}

test("each prop fits one trim slot and 800 triangles, with valid geometry on either side of a mirror", () => {
  for (const mirror of [false, true]) {
    for (const pieces of [lamp(), bench()]) {
      const slots = pieces.build(mirror, true);
      expect(slots.map(({ slot }) => slot)).toEqual([TRIM]);
      const { mesh, uvs, parts, edges, wear } = slots[0]!;
      for (const values of [mesh.positions, mesh.normals, uvs, parts, edges!, wear!]) expect(values.every(Number.isFinite)).toBe(true);
      expect(mesh.indices.length / 3).toBeLessThanOrEqual(800);
      for (let i = 0; i < mesh.indices.length; i += 3) {
        const ids = mesh.indices.subarray(i, i + 3);
        const [a, b, c] = Array.from(ids, id => pointAt(mesh.positions, id)) as [Vec3, Vec3, Vec3];
        const winding = cross(sub(b, a), sub(c, a));
        expect(Math.hypot(...winding)).toBeGreaterThan(1e-8);
        for (const id of ids) {
          const normal = pointAt(mesh.normals, id);
          expect(Math.hypot(...normal)).toBeCloseTo(1, 6);
          expect(dot(normal, winding)).toBeGreaterThan(0);
        }
      }
    }
  }
});

test("the lamp has the requested roof height and one closed, tapered glass shell", () => {
  const height = 4, [slot] = lamp(height).build(), all = vertices(slot!);
  extent(all, 1, -0.05, height + 0.105);
  const plate = all.filter(([, y]) => y < 0);
  extent(plate, 0, -0.21, 0.21);
  extent(plate, 2, -0.21, 0.21);
  extent(all.filter(([, y]) => y > height - 0.14 && y <= height), 0, -0.223, 0.223);
  expect(all.some(([x, y]) => Math.abs(x - 0.043) < 1e-6 && Math.abs(y - height) < 1e-6)).toBe(true);

  const isGlass = (i: number): boolean => slot!.parts[i * 2] === BUILDING_PARTS.glass;
  const glass = all.filter((_, i) => isGlass(i));
  extent(glass, 1, height - 0.56, height - 0.14);
  extent(glass.filter(([, y]) => y < height - 0.3), 0, -0.117, 0.117);
  extent(glass.filter(([, y]) => y > height - 0.3), 0, -0.187, 0.187);

  // Use positions so the flat pane normals do not look like an open edge.
  const { indices } = slot!.mesh, edges = new Map<string, number>();
  for (let i = 0; i < indices.length; i += 3) {
    const ids = indices.subarray(i, i + 3);
    if (!ids.every(isGlass)) continue;
    for (let j = 0; j < 3; j += 1) {
      const key = [all[ids[j]!]!.join(), all[ids[(j + 1) % 3]!]!.join()].sort().join("/");
      edges.set(key, (edges.get(key) ?? 0) + 1);
    }
  }
  expect(edges.size).toBeGreaterThan(0);
  expect([...edges.values()].every(count => count === 2)).toBe(true);
  extent(vertices(lamp(4.4).build()[0]!), 1, -0.05, 4.505);
});

test("a longer bench extends the slats while keeping the castings and seat height", () => {
  const [short] = bench().build(), [long] = bench(2.4).build();
  const frame = (slot: BuildingSlotMesh) => vertices(slot).filter((_, i) => slot.parts[2 * i] === BUILDING_PARTS.frame);
  const points = vertices(short!);
  extent(points, 0, -0.9, 0.9);
  extent(points, 1, 0, 0.85, 2);
  extent(points, 2, -0.31, 0.31, 2);
  extent(points.filter((_, i) => short!.parts[2 * i] !== BUILDING_PARTS.frame).filter(([, y]) => y < 0.5), 1, 0.402, 0.44);
  expect(frame(long!)).toEqual(frame(short!));
  extent(vertices(long!), 0, -1.2, 1.2);
});

test("the same input gives the same arrays, including atlas UVs and wear", () => {
  for (const make of [lamp, bench]) expect(make().build(false, true)).toEqual(make().build(false, true));
});

test("lathe caps a banded trim, smooths shallow turns and leaves the shoulders hard without wear seams", () => {
  const pieces = kit(), phase = Math.PI / 8;
  pieces.lathe("beam", [1, 0.2, -0.25], [[0, 0], [0.16, 0], [0.16, 0.2], [0.16, 0.2], [0.14, 0.4], [0, 0.4]], 8, { phase });
  const [slot] = pieces.build(false, true), { mesh, uvs, edges } = slot!;
  expect(mesh.indices).toHaveLength(48 * 3);
  expect(edges!.every(v => v === 0)).toBe(true);

  const points = vertices(slot!);
  const at = (y: number) => points.flatMap(([x, py, z], i) =>
    Math.hypot(x - 1 - 0.16 * Math.cos(phase), py - y, z + 0.25 - 0.16 * Math.sin(phase)) < 1e-6 ? [pointAt(mesh.normals, i)] : []);
  const shoulder = at(0.2), waist = at(0.4);
  expect(shoulder).toHaveLength(2);
  expect(shoulder.some(([, y]) => y === -1)).toBe(true);
  expect(waist).toHaveLength(1);
  expect(waist[0]![1]).toBeCloseTo(0.05, 3);

  const pipe = kit();
  pipe.pipe("beam", [0, 0, 0], [0, 1, 0], 0.16, 8, [1, 0, 0]);
  const [u, v] = pipe.build()[0]!.uvs;
  expect(uvs.every((value, i) => value === (i % 2 === 0 ? u : v))).toBe(true);
});

const STREET_PROPS = {
  lamp: { height: 4, width: 0.45, surface: "dark", accent: "glass", second: "iron" },
  bench: { height: 0.85, width: 1.8, surface: "iron", accent: "wood", second: "iron" },
  settlementSign: { height: 2.3, width: 1.55, surface: "white", accent: "blue", second: "metal" },
  streetSign: { height: 2.5, width: 1.55, surface: "blue", accent: "oxblood", second: "metal" },
  powerPole: { height: 8, width: 1.8, surface: "concrete", accent: "iron", second: "cream" },
  bollard: { height: 0.9, width: 0.2, surface: "dark", accent: "white", second: "iron" },
  litterBin: { height: 0.95, width: 0.38, surface: "green", accent: "dark", second: "iron" },
  cabinet: { height: 1.3, width: 1.2, surface: "metal", accent: "dark", second: "concrete" },
  arbour: { height: 2.35, width: 4, surface: "beam", accent: "board", second: "" },
  crates: { height: 0.6, width: 1.1, surface: "board", accent: "wood", second: "" },
} satisfies Record<StreetPropRecipe["kind"], Omit<StreetPropRecipe, "kind">>;

test.each(STREET_PROP_KINDS)("%s fits its dimensions and collision with at most 800 valid triangles", kind => {
  const recipe: StreetPropRecipe = { kind, ...STREET_PROPS[kind] };
  const build = () => {
    const pieces = new BuildingKit(CONCRETE, createStream(4, kind));
    drawStreetProp(pieces, recipe);
    return pieces.build(false, true);
  };
  const slots = build();
  expect(slots).toEqual(build());
  const triangles = slots.reduce((sum, { mesh }) => sum + mesh.indices.length / 3, 0);
  expect(triangles).toBeGreaterThan(0);
  expect(triangles).toBeLessThanOrEqual(800);

  const all = slots.flatMap(vertices);
  const bounds = ([0, 1, 2] as const).map(axis => {
    const values = all.map(point => point[axis]);
    return [Math.min(...values), Math.max(...values)] as const;
  });
  expect(bounds[1]![0]).toBeLessThanOrEqual(0);
  if (kind === "lamp") {
    expect(bounds[1]![1]).toBeGreaterThanOrEqual(recipe.height);
    expect(bounds[1]![1]).toBeLessThanOrEqual(recipe.height + 0.15);
  } else {
    expect(bounds[1]![1]).toBeCloseTo(recipe.height, 2);
  }
  expect(bounds[0]![0]).toBeGreaterThanOrEqual(-recipe.width / 2 - 0.05);
  expect(bounds[0]![1]).toBeLessThanOrEqual(recipe.width / 2 + 0.05);

  const collision = streetPropCollision(recipe);
  expect(collision.length).toBeGreaterThan(0);
  for (const { shape, size, center, rotation } of collision) {
    expect(shape).toBe("box");
    expect(rotation).toEqual([0, 0, 0]);
    bounds.forEach(([lo, hi], axis) => {
      expect(size[axis]!).toBeGreaterThan(0);
      expect(center[axis]! - size[axis]! / 2).toBeGreaterThanOrEqual(lo - 0.05);
      expect(center[axis]! + size[axis]! / 2).toBeLessThanOrEqual(hi + 0.05);
    });
  }
  for (const { mesh, uvs, parts, edges, wear } of slots) {
    const count = mesh.positions.length / 3;
    expect(edges).toHaveLength(count * 4);
    expect(wear).toHaveLength(count * 4);
    for (const values of [mesh.positions, mesh.normals, uvs, parts, edges!, wear!]) expect(values.every(Number.isFinite)).toBe(true);
    for (let i = 0; i < mesh.indices.length; i += 3) {
      const ids = mesh.indices.subarray(i, i + 3);
      const [a, b, c] = Array.from(ids, id => pointAt(mesh.positions, id)) as [Vec3, Vec3, Vec3];
      const winding = cross(sub(b, a), sub(c, a));
      expect(Math.hypot(...winding)).toBeGreaterThan(1e-8);
      for (const id of ids) expect(dot(pointAt(mesh.normals, id), winding)).toBeGreaterThan(0);
    }
  }
});
