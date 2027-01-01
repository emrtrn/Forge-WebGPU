import { describe, expect, test } from "vitest";
import { sourceDistance } from "./field.ts";
import type { WorldPoint } from "./normalize.ts";
import { planRearYard, type RearYardRequest, type RowPart } from "./rearYard.ts";

/** Four shops and a passage along a street at z = 0, on a lot 25 m deep, towards -Z. */
const parts: RowPart[] = [[2, 10, 9.6], [10, 18, 10.4], [18, 21, 11.1], [21, 29, 9.6], [29, 38, 8.6]].map(([a, b, depth], i) => ({
  front: [[a!, 0], [b!, 0]], depth: depth!, ...(i === 2 ? { passage: [0.3, 0.1] as const } : {}),
}));
const request = (over: Partial<RearYardRequest> = {}): RearYardRequest => ({
  id: "row", outline: [[0, 0], [20, 0], [40, 0], [40, -25], [20, -25], [0, -25]], parts, obstacles: [], seed: 4, height: () => 0, ...over,
});
const inside = (p: WorldPoint, polygon: readonly WorldPoint[]) => sourceDistance(p, { kind: "polygon", polygon }) < 1e-6;

describe("the yard behind a row of shops", () => {
  test("lies between the back walls and the lot's back edge, whichever way the lot runs", () => {
    const yard = planRearYard(request())!, mirrored = planRearYard(request({ outline: [[40, 0], [20, 0], [0, 0], [0, -25], [20, -25], [40, -25]] }))!;
    for (const { outline, soil } of [yard, mirrored]) {
      expect(outline.length % 2).toBe(0);
      expect(soil.every(p => inside(p, outline))).toBe(true);
      expect(inside([20, -24.9], outline)).toBe(true);
      expect(inside([20, -24.9], soil)).toBe(false);
      expect(inside([6, -5], outline)).toBe(false);
    }
    expect(yard.entrance).toEqual([19.5, -11.1]);
  });

  test("the stones meet the passage's level on either side and come down to the ground", () => {
    const { walk, walkHeight } = planRearYard(request())!;
    expect(walkHeight(18, -11.1)).toBeCloseTo(0.3, 6);
    expect(walkHeight(21, -11.1)).toBeCloseTo(0.1, 6);
    expect(walkHeight(17, -11.1)).toBeCloseTo(0.15, 6);
    expect(walkHeight(8, -11)).toBe(0);
    expect(new Set(walk.map(([, outer]) => outer[1].toFixed(6))).size).toBe(1);
  });

  test("things stand on level ground inside it, off the way in, and the same way every time", () => {
    const yard = planRearYard(request())!, kinds = yard.items.map(({ kind }) => kind);
    expect(kinds.slice(0, 3)).toEqual(["arbour", "shade", "bench"]);
    expect(kinds.filter(kind => kind === "crates")).toHaveLength(2);
    const way: WorldPoint[] = [[18, -11.1], [21, -11.1], [21, -16], [18, -16]];
    for (const { at, polygon } of yard.items) for (const p of [at, ...polygon]) {
      expect(inside(p, yard.outline)).toBe(true);
      expect(inside(p, way)).toBe(false);
    }
    expect(planRearYard(request())).toMatchObject({ items: yard.items });
    expect(planRearYard(request({ height: (_, z) => z * 0.5 }))!.items.every(({ kind }) => kind === "crates")).toBe(true);
  });

  test("a row without a passage or on a shallow lot has none", () => {
    expect(planRearYard(request({ parts: parts.filter(({ passage }) => !passage) }))).toBeNull();
    expect(planRearYard(request({ outline: [[0, 0], [40, 0], [40, -14], [0, -14]] }))).toBeNull();
  });
});
