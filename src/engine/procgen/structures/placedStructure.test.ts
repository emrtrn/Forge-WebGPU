import { describe, expect, test } from "vitest";
import type { Vec3 } from "../../../core/index.ts";
import { cross, dot, pointAt, sub } from "../vector.ts";
import { buildPlacedStructure, placedStructureBounds, placedStructureColliders, placedStructureOf, type PlacedStructure } from "./placedStructure.ts";

const wall = (size: Vec3, more: Partial<PlacedStructure> = {}): PlacedStructure => ({ kind: "wall", size, fillTop: 0.4, fillDrop: 0, seed: 5, ...more });
const steps = (size: Vec3): PlacedStructure => ({ kind: "steps", size, fillTop: 0, fillDrop: 0, seed: 5 });

/** Texture metres per metre of surface, of every triangle of a part. */
function textureScales(structure: PlacedStructure, material: string): number[] {
  const { positions, uvs, indices } = buildPlacedStructure(structure).parts.find((part) => part.material === material)!;
  const scales: number[] = [];
  for (let i = 0; i < indices.length; i += 3) {
    const [a, b, c] = [...indices.subarray(i, i + 3)] as Vec3;
    const n = cross(sub(pointAt(positions, b), pointAt(positions, a)), sub(pointAt(positions, c), pointAt(positions, a)));
    const [u1, v1, u2, v2] = [uvs[b * 2]! - uvs[a * 2]!, uvs[b * 2 + 1]! - uvs[a * 2 + 1]!, uvs[c * 2]! - uvs[a * 2]!, uvs[c * 2 + 1]! - uvs[a * 2 + 1]!];
    scales.push(Math.sqrt(Math.abs(u1 * v2 - u2 * v1) / Math.hypot(...n)));
  }
  return scales;
}

describe("placed structures", () => {
  test("every face is wound outwards and lies inside the bounds, near and far", () => {
    for (const structure of [wall([6, 2, 2]), wall([6, 2, 2], { fillTop: 0.05, fillDrop: 0.5 }), wall([4, 1.2, 0.5]), wall([0.3, 0.1, 2]), steps([2.5, 1.5, 2.3])]) {
      const { min, max } = placedStructureBounds(structure);
      for (const detail of ["near", "far"] as const) for (const { material, positions, normals, uvs, indices } of buildPlacedStructure(structure, detail).parts) {
        expect(uvs.every(Number.isFinite)).toBe(true);
        for (let i = 0; i < positions.length; i += 1) {
          expect(positions[i]!).toBeGreaterThanOrEqual(min[i % 3]! - 0.03);
          expect(positions[i]!).toBeLessThanOrEqual(max[i % 3]! + 0.03);
        }
        for (let i = 0; i < indices.length; i += 3) {
          const [a, b, c] = [...indices.subarray(i, i + 3)] as Vec3;
          const n = cross(sub(pointAt(positions, b), pointAt(positions, a)), sub(pointAt(positions, c), pointAt(positions, a)));
          expect(Math.hypot(...n)).toBeGreaterThan(1e-9);
          expect(dot(n, pointAt(normals, a)), material).toBeGreaterThan(0);
          if (material === "fill" && Math.abs(n[1]) > Math.abs(n[2])) expect(n[1]).toBeGreaterThan(0);
        }
      }
    }
  });

  test("a texture has one size on walls of any length, and an actor's scale does not stretch it (BK10)", () => {
    const scaled = placedStructureOf({ kind: "wall", size: [4, 1, 1], fillTop: 0.4, fillDrop: 0, seed: 5 }, [5, 3, -2]);
    expect(scaled.size).toEqual([20, 3, 2]);
    for (const structure of [wall([2, 1, 2]), wall([20, 3, 2]), scaled]) {
      for (const material of ["stone", "masonry"]) for (const scale of textureScales(structure, material)) expect(scale).toBeCloseTo(1, 1);
    }
  });

  test("a deep wall holds earth below its top, a thin one has two faces", () => {
    const earth = buildPlacedStructure(wall([6, 2, 2])).parts.find(({ material }) => material === "fill")!;
    expect(Math.max(...earth.positions.filter((_, i) => i % 3 === 1))).toBeCloseTo(1.6);
    const thin = buildPlacedStructure(wall([4, 1.2, 0.5])).parts;
    expect(thin.map(({ material }) => material)).toEqual(["stone", "masonry"]);
    const faces = new Set<number>();
    for (let i = 2; i < thin[0]!.normals.length; i += 3) faces.add(Math.round(thin[0]!.normals[i]!));
    expect(faces).toContain(1);
    expect(faces).toContain(-1);
  });

  test("a flight rises along +Z in steps a character climbs, and its solids are its treads", () => {
    const blocks = placedStructureColliders(steps([2.5, 1.5, 2.3]));
    const tops = blocks.map(({ size, center }) => center![1] + size[1] / 2);
    expect(tops[0]!).toBeGreaterThan(0.1);
    expect(tops[0]!).toBeLessThanOrEqual(0.22);
    // The earth under a flight is a ramp from its foot to its head.
    blocks.forEach(({ size, center }, i) => expect(tops[i]!).toBeGreaterThan(1.5 * (center![2] + size[2] / 2) / 2.3));
    expect(tops.at(-1)).toBeCloseTo(1.52);
    tops.slice(1).forEach((top, i) => {
      expect(top - tops[i]!).toBeGreaterThan(0.1);
      expect(top - tops[i]!).toBeLessThanOrEqual(0.2);
      expect(blocks[i + 1]!.center![2]).toBeGreaterThan(blocks[i]!.center![2]);
    });
    // No gap to fall through.
    const ends = blocks.map(({ size, center }) => [center![2] - size[2] / 2, center![2] + size[2] / 2]);
    ends.slice(1).forEach(([start], i) => expect(start).toBeCloseTo(ends[i]![1]!));
  });

  test("a wall's solids are its stone and the earth it holds", () => {
    expect(placedStructureColliders(wall([4, 1.2, 0.5]))).toEqual([{ shape: "box", size: [4, 1.2, 0.5], center: [0, 0.6, 0] }]);
    const [body, earth] = placedStructureColliders(wall([6, 2, 2]));
    expect(body).toMatchObject({ size: [6, 2, 0.5], center: [0, 1, 0.75] });
    expect(earth).toMatchObject({ shape: "convex", size: [6, 1.6, 1.5] });
  });
});
