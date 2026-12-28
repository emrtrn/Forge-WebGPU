import { readFileSync } from "node:fs";
import { describe, expect, test } from "vitest";
import { createStream } from "../random.ts";
import { cross, dot, pointAt, sub } from "../vector.ts";
import { generateBuilding } from "./buildingGenerator.ts";
import { AXES, BuildingKit, Side, type BuildingSlotMesh, type Rect } from "./buildingKit.ts";
import type { BuildingRecipeDocument, BuildingStyle } from "./buildingRecipe.ts";

const PACK = "content/packs/anatolian-town";
const style: BuildingStyle = JSON.parse(readFileSync(`${PACK}/styles/TownTimber.buildingstyle.json`, "utf8"));
const kit = () => new BuildingKit({ ...style, wear: { plaster: "plaster", beam: "wood", iron: "metal" } }, createStream(1, "test"));
const front = new Side("front", [0, 0, 0]);
const four = (values: Float32Array, i: number) => [...values.subarray(i * 4, i * 4 + 4)];

/** Triangle corners including the original slot attributes, independent of welds. */
function triangles(slots: BuildingSlotMesh[]): string[] {
  return slots.flatMap(({ slot, mesh, uvs, parts, tint }) => {
    const corner = (i: number) => [slot, ...pointAt(mesh.positions, i), ...pointAt(mesh.normals, i),
      uvs[2 * i], uvs[2 * i + 1], parts[2 * i], parts[2 * i + 1], tint?.[i]];
    return Array.from({ length: mesh.indices.length / 3 }, (_, i) =>
      JSON.stringify([...mesh.indices.subarray(3 * i, 3 * i + 3)].map(corner)));
  }).sort();
}

describe("building edge distances and wear", () => {
  test("a mirrored box carries four affine distances in world axis order", () => {
    const pieces = kit();
    pieces.box("stone", [1, 2, 3], AXES, [2, 4, 6]);
    const { mesh, edges, wear } = pieces.build(true, true)[0]!;
    expect(edges).toHaveLength(24 * 4);
    expect(wear).toEqual(new Float32Array(24 * 4));
    for (let i = 0; i < 24; i++) {
      const [x, y, z] = pointAt(mesh.positions, i), [nx, ny] = pointAt(mesh.normals, i);
      const horizontal = nx ? [6 - z, z] : [-x || 0, x + 2];
      expect(four(edges!, i)).toEqual([...horizontal, ...(ny ? [6 - z, z] : [4 - y, y])]);
    }
    const diagonal = [...mesh.indices].filter(i => mesh.normals[3 * i + 2] === 1);
    const a = four(edges!, diagonal[0]!), b = four(edges!, diagonal[2]!);
    expect(a.map((v, k) => (v + b[k]!) / 2)).toEqual([1, 1, 2, 2]);
  });

  test("a vertical bar touches the wall across slots and has a convex front", () => {
    const pieces = kit();
    pieces.quad(front, "plaster", [0, 4, 0, 4]);
    pieces.bar("beam", front, [1, 1.5, 0.5, 3.5], 0, 0.25);
    const { mesh, edges, wear } = pieces.build(false, true)[1]!;
    let sides = 0;
    for (let i = 0; i < mesh.positions.length / 3; i++) {
      expect(four(wear!, i)).toEqual([4, 0, 0, 1]);
      if (!mesh.normals[3 * i]) continue;
      const z = mesh.positions[3 * i + 2]!;
      expect(four(edges!, i).slice(0, 2)).toEqual([0.25 - z, -z || 0]);
      sides++;
    }
    expect(sides).toBe(8);
  });

  test("the rim of a hole is convex across short cells, with no edges on the grid", () => {
    const pieces = kit(), hole: Rect = [1, 3, 1, 3];
    // Each jamb meets four cells, none as long as half the jamb.
    const rows = [0, 1.5, 2, 2.5].map((y0, i) => ({ name: "plaster", y0, y1: [1.5, 2, 2.5, 4][i]! }));
    pieces.wall(front, 0, 4, rows, [hole]);
    pieces.reveal(front, "plaster", hole, 0.25);
    const { mesh, edges, wear } = pieces.build(false, true)[0]!;
    let jambs = 0, under = 0;
    for (let start = 0; start < mesh.indices.length; start += 6) {
      const ids = [...new Set(mesh.indices.subarray(start, start + 6))];
      const points = ids.map(i => pointAt(mesh.positions, i));
      const cx = points.reduce((s, p) => s + p[0], 0) / 4, cy = points.reduce((s, p) => s + p[1], 0) / 4;
      const [nx, , nz] = pointAt(mesh.normals, ids[0]!);
      if (nx) jambs++;
      const below = nz && cx === 2 && cy < 1;
      if (below) under++;
      for (const i of ids) {
        const [x, y, z] = pointAt(mesh.positions, i), lines = four(edges!, i);
        expect(four(wear!, i)).toEqual([1, below ? 1 - y : 0, nz ? 4 - y : 0, below ? x - 2 : 0]);
        if (nz) {
          const beside = cy > 1 && cy < 3;
          expect(lines).toEqual([beside && cx < 1 ? 1 - x : 0, beside && cx > 3 ? x - 3 : 0,
            below ? 1 - y : 0, cx === 2 && cy > 3 ? y - 3 : 0]);
        } else {
          expect(lines[nx ? 0 : 2]).toBe(-z || 0);
          expect(lines[nx ? 1 : 3]).toBe(0);
          expect(lines.some(value => value < 0)).toBe(true);
        }
      }
    }
    expect([jambs, under]).toEqual([2, 1]);
  });

  test("the six facets of a downpipe leave no lengthwise wear lines", () => {
    const pieces = kit();
    pieces.pipe("iron", [0, 0, 0], [0, 3, 0], 0.05, 6, AXES[0]);
    const { edges, wear } = pieces.build(false, true)[0]!;
    expect(edges).toEqual(new Float32Array(6 * 4 * 4));
    expect(four(wear!, 0)).toEqual([5, 0, 0, 0]);
  });

  test("wear may split welded wall vertices without changing the triangles", () => {
    const pieces = kit();
    pieces.wall(front, 0, 4, [{ name: "plaster", y0: 0, y1: 2.5 }], [[1, 3, 1, 2]]);
    const plain = pieces.build(), detailed = pieces.build(false, true);
    expect(plain[0]!.edges).toBeNull();
    expect(plain[0]!.wear).toBeNull();
    expect(detailed[0]!.mesh.positions.length).toBeGreaterThan(plain[0]!.mesh.positions.length);
    expect(triangles(detailed)).toEqual(triangles(plain));
  });
});

describe("building kit geometry", () => {
  test("the bevel closes all twelve edges and eight corners, facing outward", () => {
    const pieces = kit();
    pieces.box("beam", [0, 0, 0], AXES, [2, 4, 6], "", 0.125);
    const { mesh } = pieces.build()[0]!, uses = new Map<string, number>();
    expect(mesh.indices.length / 3).toBe(44);
    for (let i = 0; i < mesh.indices.length; i += 3) {
      const points = [0, 1, 2].map(k => pointAt(mesh.positions, mesh.indices[i + k]!));
      const a = points[0]!, b = points[1]!, c = points[2]!;
      expect(dot(cross(sub(b, a), sub(c, a)), a)).toBeGreaterThan(0);
      points.forEach((p, k) => {
        const key = [p.join(), points[(k + 1) % 3]!.join()].sort().join("/");
        uses.set(key, (uses.get(key) ?? 0) + 1);
      });
    }
    expect([...uses.values()].every(n => n === 2)).toBe(true);
  });

  test("the default timber house generator matches the committed GLB per slot", () => {
    const doc: BuildingRecipeDocument = JSON.parse(readFileSync(`${PACK}/recipes/TimberHouse.buildingrecipe.json`, "utf8"));
    const house = generateBuilding(doc, style, doc.variants.find(v => v.seed === 15)!);
    const glb = readFileSync(`${PACK}/recipes/TimberHouse/TimberHouse_15.glb`);
    const { meshes, accessors }: {
      meshes: { primitives: { attributes: { POSITION: number }; indices: number }[] }[];
      accessors: { count: number }[];
    } = JSON.parse(glb.toString("utf8", 20, 20 + glb.readUInt32LE(12)));
    const counts = meshes.flatMap(m => m.primitives.map(p => [accessors[p.attributes.POSITION]!.count, accessors[p.indices]!.count / 3]));
    expect(house.slots.map(({ mesh }) => [mesh.positions.length / 3, mesh.indices.length / 3])).toEqual(counts);
  });
});
