import { describe, expect, test } from "vitest";
import { sourceDistance } from "./field.ts";
import type { WorldPoint } from "./normalize.ts";
import { ARBOUR_SIZE, planYards, steepSpans, type YardLot } from "./yards.ts";

/** A row of 16 × 24 m lots along a street at z = 0, each with an 8 × 7 m house near the street. */
const row = (count: number, over: Partial<YardLot> = {}): YardLot[] => Array.from({ length: count }, (_, i) => {
  const x = i * 16;
  return {
    id: `p${i}`, quarter: false, face: [0, -1], gate: [x + 8, 0], door: [x + 8, 6],
    outline: [[x, 0], [x + 16, 0], [x + 16, 24], [x, 24]],
    soil: [[x + 3, 5], [x + 13, 5], [x + 13, 14], [x + 3, 14]], obstacles: [], ...over,
  };
});
const level = () => 0;
const inside = (p: WorldPoint, polygon: readonly WorldPoint[]) => sourceDistance(p, { kind: "polygon", polygon }) === 0;

describe("garden plans", () => {
  test("lots get their parts of every set, and neighbours differ", () => {
    const yards = planYards(row(60), 7, level);
    const sets = yards.map(({ items }) => items.map(({ kind }) => kind).join("+"));
    expect(sets.slice(1).filter((set, i) => set === sets[i])).toEqual([]);
    const share = (kind: string) => yards.filter(({ items }) => items.some(item => item.kind === kind)).length / 60;
    expect(share("tree")).toBeGreaterThan(0.6);
    expect(share("tree")).toBeLessThan(0.8);
    expect(share("bed")).toBeCloseTo(0.3, 1);
    expect(share("arbour")).toBeCloseTo(0.18, 1);
    expect(planYards(row(60), 7, level)).toEqual(yards);
    expect(planYards(row(60), 8, level)).not.toEqual(yards);
  });

  test("things keep off the fence, the house, the path and each other", () => {
    const lots = row(40);
    planYards(lots, 3, level).forEach(({ path, items }, i) => {
      const { outline, soil } = lots[i]!, fence = { kind: "polyline" as const, points: [...outline, outline[0]!] };
      for (const { kind, at, polygon } of items) for (const p of [at, ...polygon]) {
        expect(inside(p, outline)).toBe(true);
        expect(inside(p, soil) || inside(p, path!.outline)).toBe(false);
        expect(sourceDistance(p, fence)).toBeGreaterThanOrEqual(kind === "tree" ? 1.5 : 0.4);
      }
      const trees = items.filter(({ kind }) => kind === "tree");
      if (trees.length === 2) expect(Math.hypot(trees[0]!.at[0] - trees[1]!.at[0], trees[0]!.at[1] - trees[1]!.at[1])).toBeGreaterThanOrEqual(3.5);
    });
  });

  test("a lot in an old quarter holds one thing at most, and a full or steep one stays grass", () => {
    expect(planYards(row(30, { quarter: true }), 5, level).every(({ items }) => items.length <= 1)).toBe(true);
    const blocked = { kind: "polygon" as const, polygon: [[-10, 14], [900, 14], [900, 30], [-10, 30]] as WorldPoint[] };
    const packed = planYards(row(12, { obstacles: [blocked] }), 5, level);
    expect(packed.flatMap(({ items }) => items).every(({ at }) => at[1] < 14)).toBe(true);
    expect(planYards(row(12), 5, x => x * 0.5).flatMap(({ items }) => items)).toEqual([]);
    expect(ARBOUR_SIZE[1]).toBeGreaterThan(ARBOUR_SIZE[0]);
    // Ground that is level along its middle lines but has a hollow in every corner.
    const dips = (x: number, z: number) => -0.5 * Math.abs(Math.sin(x * 1.3) * Math.sin(z * 1.3));
    expect(planYards(row(30), 5, dips).flatMap(({ items }) => items).every(({ kind }) => kind === "tree")).toBe(true);
  });

  test("a path runs from outside the gate to the door, with steps only where it is steep", () => {
    const [flat] = planYards(row(1), 2, level), { outline } = flat!.path!;
    expect(inside([8, 0], outline) && inside([8, 5.9], outline) && inside([8, -0.9], outline)).toBe(true);
    expect(flat!.path!.flights).toEqual([]);
    expect(planYards(row(1, { gate: null }), 2, level)[0]!.path).toBeNull();

    const bank = (_: number, z: number) => Math.min(0.6, Math.max(0, (z - 2) * 0.4));
    const { flights, stretches } = planYards(row(1), 2, bank)[0]!.path!;
    expect(flights).toHaveLength(1);
    expect(flights[0]!.high - flights[0]!.low).toBeCloseTo(0.6, 1);
    expect(flights[0]!.foot[1]).toBeLessThan(flights[0]!.head[1]);
    expect(stretches).toHaveLength(2);
    expect(planYards(row(1, { stairs: true }), 2, bank)[0]!.path).toMatchObject({ flights: [], surface: "soil" });
    expect(steepSpans(along => (along < 3 ? 0 : along < 4 ? (along - 3) * 0.5 : 0.5), 0, 8)).toHaveLength(1);
  });
});
