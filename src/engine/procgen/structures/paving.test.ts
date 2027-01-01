import { describe, expect, test } from "vitest";
import { findGroundAt } from "../../movement/characterCollision.ts";
import { PhysicsSubsystem } from "../../physics/physicsSubsystem.ts";
import { cross, dot, pointAt, sub, type Vec3 } from "../vector.ts";
import { PAVING_SIZE } from "./paving.ts";
import { buildPlacedStructure, placedStructureBounds, placedStructureColliders, placedStructureKey, placedStructureMovementMesh, placedStructureOf, type PlacedStructure } from "./placedStructure.ts";
import type { StructurePart } from "./structureMesh.ts";

const paving = (corners: readonly Vec3[], spans: readonly ("panel" | "open" | "gate")[] = []): PlacedStructure =>
  placedStructureOf({ kind: "paving", size: PAVING_SIZE, points: corners.map((at, i) => ({ at, next: spans[i] ?? "panel" })) }, [1, 1, 1]);
const square: Vec3[] = [[0, 0, 0], [4, 0, 0], [4, 0, 4], [0, 0, 4]];

function* triangles(part: StructurePart): Generator<[Vec3, Vec3, Vec3]> {
  const { indices, positions } = part;
  for (let i = 0; i < indices.length; i += 3) {
    yield [pointAt(positions, indices[i]!), pointAt(positions, indices[i + 1]!), pointAt(positions, indices[i + 2]!)];
  }
}

const normal = ([a, b, c]: readonly [Vec3, Vec3, Vec3]): Vec3 => cross(sub(b, a), sub(c, a));
const upArea = (part: StructurePart): number => [...triangles(part)].reduce((area, tri) => area + Math.max(0, normal(tri)[1]) / 2, 0);

function sampleHeight(a: Readonly<Vec3>, b: Readonly<Vec3>, c: Readonly<Vec3>, x: number, z: number): number {
  const bx = b[0] - a[0], bz = b[2] - a[2], cx = c[0] - a[0], cz = c[2] - a[2], px = x - a[0], pz = z - a[2];
  const det = bx * cz - bz * cx;
  if (Math.abs(det) < 1e-10) return -Infinity;
  const s = (px * cz - pz * cx) / det, t = (bx * pz - bz * px) / det;
  return s >= -1e-7 && t >= -1e-7 && s + t <= 1 + 1e-7 ? a[1] + s * (b[1] - a[1]) + t * (c[1] - a[1]) : -Infinity;
}

describe("paving", () => {
  test("a bowed path follows the ground between its near corners", () => {
    const stops = Array.from({ length: 9 }, (_, i) => i), height = (i: number) => Math.sin(i * 1.3) * 0.2;
    const side = (x: number) => stops.map((i): Vec3 => [x + Math.sin(i / 8 * Math.PI) * 0.2, height(i), i]);
    const path = paving([...side(1.3), ...side(0).reverse()], new Array(18).fill("open"));
    const faces = buildPlacedStructure(path).parts.flatMap(part => [...triangles(part)]);
    for (const i of stops.slice(1, -1)) {
      const x = 0.65 + Math.sin(i / 8 * Math.PI) * 0.2;
      expect(Math.max(...faces.map(([p, q, r]) => sampleHeight(p, q, r, x, i)))).toBeCloseTo(height(i), 5);
    }
  });

  test("covers a flat square with metre UVs and inward mitred kerbs", () => {
    const patch = paving(square), [stone, masonry] = buildPlacedStructure(patch).parts;
    expect(upArea(stone!)).toBeCloseTo(16);
    expect(upArea(masonry!)).toBeCloseTo(16 - 3.7 ** 2);
    const { positions, uvs } = stone!;
    for (let i = 0; i < positions.length / 3; i++) {
      const [x, , z] = pointAt(positions, i);
      expect([uvs[2 * i], uvs[2 * i + 1]]).toEqual([x, z]);
    }
    const skirt = [...triangles(masonry!)].find((tri) => tri.every((p) => p[2] === 0) && tri.some((p) => p[1] < 0))!;
    expect(normal(skirt)[2]).toBeLessThan(0);
    expect(placedStructureBounds(patch)).toEqual({ min: [0, -0.6, 0], max: [4, 0.02, 4] });
    expect(placedStructureColliders(patch)).toHaveLength(5);
    expect(buildPlacedStructure(patch, "far").parts.map((part) => [part.material, part.indices.length])).toEqual([["stone", 6]]);
  });

  test("projects local metres across a sloping seam in either winding", () => {
    const points: Vec3[] = [[-3, 1, 2], [-3, 1, -2], [1, 1.2, -2], [1, 1.2, 2]];
    for (const ring of [points, [...points].reverse()]) {
      const part = buildPlacedStructure(paving(ring)).parts[0]!;
      for (let i = 0; i < part.uvs.length / 2; i++) {
        const [x, , z] = pointAt(part.positions, i);
        expect([part.uvs[2 * i], part.uvs[2 * i + 1]]).toEqual([x, z]);
      }
    }
  });

  test("walking triangles and Rapier ray hits match a twisted quad, with a flush opening", async () => {
    const patch = paving([[0, 0, 0], [6, 0.4, 0], [6, 1.3, 4], [0, 0.2, 4]], ["panel", "panel", "gate", "open"]);
    const [stone, masonry] = buildPlacedStructure(patch).parts;
    const ground = [...triangles(stone!)], kerbs = [...triangles(masonry!)].filter((tri) => normal(tri)[1] > 0);
    expect(ground.length).toBeGreaterThan(2);
    const center = ground.map((tri) => sampleHeight(...tri, 3, 2));
    expect(Math.max(...center)).toBeCloseTo((0 + 0.4 + 1.3 + 0.2) / 4, 1);
    for (const [i, n] of stone!.normals.entries()) if (i % 3 === 1) expect(n).toBeGreaterThan(0.95);
    const physics = new PhysicsSubsystem({ backend: "rapier" });
    const { min, max } = placedStructureBounds(patch);
    physics.replaceBodies([{
      id: "paving", transform: { position: [0, 0, 0], rotation: [0, 0, 0], scale: [1, 1, 1] },
      collider: {
        shape: "box", size: sub(max, min), isStatic: true, isSensor: false,
        primitives: placedStructureColliders(patch), movementMesh: placedStructureMovementMesh(patch)!,
      },
    }]);
    try {
      await physics.init();
      physics.step(1 / 60);
      for (const [x, z] of [[0.05, 2], [1.7, 0.05], [1.8, 1.4], [3, 2], [5, 3.95], [5.95, 2]] as const) {
        const base = Math.max(...ground.map((tri) => sampleHeight(...tri, x, z)));
        const drawn = Math.max(base, ...kerbs.map((tri) => sampleHeight(...tri, x, z)));
        expect(drawn - base).toBeCloseTo(z < 0.1 || x > 5.9 ? 0.02 : 0, 4);
        const walking = findGroundAt([x, drawn, z], physics.staticBlockerAabbsNear(x, z, 0.32), {
          footprintHalf: [0.32, 0.32], maxStepUp: 0.45, maxStepDown: 0.5,
          surfaces: physics.staticSurfaceTrianglesNear(x, z),
        });
        expect(walking?.floorY).toBeCloseTo(drawn, 4);
        const hit = physics.traceCamera([x, 2, z], [x, -1, z]);
        expect(hit).not.toBeNull();
        expect(Math.abs(2 - 3 * hit! - drawn)).toBeLessThan(0.01);
      }
    } finally {
      physics.dispose();
    }
  });

  test("an L-shaped square keeps its notch, in either winding", () => {
    const corners: Vec3[] = [[0, 0, 0], [4, 0, 0], [4, 0, 2], [2, 0, 2], [2, 0, 4], [0, 0, 4]];
    for (const outline of [corners, [...corners].reverse()]) {
      const [stone, masonry] = buildPlacedStructure(paving(outline)).parts;
      expect(upArea(stone!)).toBeCloseTo(12);
      expect(upArea(masonry!)).toBeCloseTo(12 - (3.7 * 1.7 + 1.7 * 2));
      for (const tri of triangles(stone!)) {
        expect(normal(tri)[1]).toBeGreaterThan(0);
        expect(sampleHeight(...tri, 3, 3)).toBe(-Infinity);
      }
    }
  });

  test("keeps the authored width where it fits and prevents opposing kerbs from crossing", () => {
    const kerbArea = (depth: number) => upArea(buildPlacedStructure(paving([[0, 0, 0], [4, 0, 0], [4, 0, depth], [0, 0, depth]])).parts[1]!);
    expect(kerbArea(0.8)).toBeCloseTo(4 * 0.8 - 3.7 * 0.5);
    expect(kerbArea(0.2)).toBeGreaterThan(0);
    expect(kerbArea(0.2)).toBeLessThan(4 * 0.2);
  });

  test("duplicate and collinear corners leave finite, nonzero faces or an empty patch", () => {
    const [a, b, c, d] = square;
    const patch = paving([a!, a!, [2, 0.1, 0], b!, c!, d!, a!]);
    const parts = buildPlacedStructure(patch).parts;
    expect(upArea(parts[0]!)).toBeCloseTo(16);
    for (const part of parts) {
      expect(part.positions.every(Number.isFinite)).toBe(true);
      expect(part.uvs.every(Number.isFinite)).toBe(true);
      expect(part.normals.every(Number.isFinite)).toBe(true);
      for (const [i, tri] of [...triangles(part)].entries()) {
        const n = normal(tri);
        expect(Math.hypot(...n)).toBeGreaterThan(0);
        expect(dot(n, pointAt(part.normals, part.indices[3 * i]!))).toBeGreaterThan(0);
      }
    }
    for (const bad of [[a!, a!, b!], [a!, [2, 0, 0] as Vec3, b!]]) {
      expect(buildPlacedStructure(paving(bad)).parts).toEqual([]);
      expect(placedStructureColliders(paving(bad))).toEqual([]);
    }
  });

  test("actor scale bakes into corners and measures, and the key tracks visible edits", () => {
    const patch = paving(square);
    const scaled = placedStructureOf(patch as unknown as Record<string, unknown>, [2, 3, 4]);
    expect(scaled.points?.[2]?.at).toEqual([8, 0, 16]);
    expect(scaled.size[1]).toBeCloseTo(1.8);
    expect(scaled.size[2]).toBeCloseTo(0.6);
    expect(placedStructureKey(scaled)).not.toBe(placedStructureKey(patch));
    expect(placedStructureKey(paving(square, ["open"]))).not.toBe(placedStructureKey(patch));
    expect(placedStructureKey(paving(square, ["gate"]))).toBe(placedStructureKey(paving(square, ["open"])));
  });
});
