import { expect, test } from "vitest";
import type { BuildingModel } from "./buildingModels.ts";
import type { WorldPoint } from "./normalize.ts";
import { PASSAGE_WIDTH, planRow, rowPieces, type RowRequest } from "./shopRow.ts";

const model = (assetId: string, width: number, depth: number, open?: "right"): BuildingModel => ({ assetId, name: assetId, width, depth, offset: [0, 0], fromBounds: false, ...(open ? { open } : {}) });
const MODELS = [model("stall", 5.4, 8.6), model("shop", 7.8, 9.6), model("flats", 10.2, 10.4), model("corner", 8, 9.6, "right")];
const SPEC = { landUse: "commercial" as const, attached: true as const, footprint: { width: [44, 56] as [number, number], depth: [8, 10] as [number, number] }, storeys: [1, 3] as [number, number], storeyHeight: 3, entrance: "street" as const };

/** Three lots on the outside or the inside of a bend; the street climbs along it. */
function request(bend: number, seed = 1): RowRequest {
  const at = (s: number, d: number): WorldPoint => {
    if (bend === 0) return [s, d];
    const radius = 1 / bend, turn = s * bend;
    return [Math.sin(turn) * (radius - d), radius - Math.cos(turn) * (radius - d)];
  };
  const lot = [0, 1, 2].map((k) => {
    const stations = Array.from({ length: 11 }, (_, i) => 20 * k + 2 * i);
    return { polygon: [...stations.map((s) => at(s, 0)), ...stations.map((s) => at(s, 26)).reverse()] };
  });
  return { lot, landUse: "commercial", spec: SPEC, parcel: undefined, models: MODELS, seed, sampleHeight: (x) => 10 + x * 0.03 };
}
const gap = (a: WorldPoint, b: WorldPoint): number => Math.hypot(a[0] - b[0], a[1] - b[1]);

test("a row fills its front wall to wall, each front on the street and each pad up to the next one", () => {
  for (const bend of [0, 1 / 60, -1 / 60]) for (let seed = 1; seed <= 12; seed += 1) {
    const where = `bend ${bend}, seed ${seed}`, { buildings, passages } = planRow(request(bend, seed));
    expect(buildings.length, where).toBeGreaterThanOrEqual(5);
    expect(passages.length, where).toBe(1);
    // The street lies on -Z, so left to right as seen from it is towards -X.
    const row = [...buildings, ...passages].sort((a, b) => b.pad.polygon[0]![0] - a.pad.polygon[0]![0]);
    const length = buildings.reduce((sum, { width }) => sum + width, PASSAGE_WIDTH);
    expect(length, where).toBeGreaterThan(48);
    expect(length, where).toBeLessThanOrEqual(56);
    row.slice(1).forEach(({ pad }, i) => {
      expect(gap(row[i]!.pad.polygon[1]!, pad.polygon[0]!), where).toBeLessThan(0.002);
    });
    // Nobody shows the same building beside itself, and a corner building keeps its open side free.
    const order = row.map((piece) => ("model" in piece ? (piece as { model: BuildingModel }).model.assetId : "passage"));
    order.slice(1).forEach((name, i) => expect(name === order[i], `${where}: ${order.join(" ")}`).toBe(false));
    order.forEach((name, i) => { if (name === "corner") expect([undefined, "passage"], where).toContain(order[i + 1]); });
    for (const { yawDeg, joined } of buildings) {
      expect(Math.abs(yawDeg) > 120, where).toBe(true);
      expect(joined!.length, where).toBeGreaterThan(0);
    }
  }
});

test("a row leaves out what a street or a neighbour's pad is in the way of", () => {
  const free = planRow(request(0)), last = free.buildings.at(-1)!.pad.polygon;
  const { buildings } = planRow({ ...request(0), taken: [[[-30, -2], [last[1]![0] + 2, -2], [last[1]![0] + 2, 30], [-30, 30]]] });
  expect(buildings).toHaveLength(free.buildings.length - 1);
  expect(buildings.at(-1)!.joined).toEqual([3]);
  // The ground under a passage stays below the paving, which runs from one neighbour's level to the other's.
  for (const { pad, levels } of free.passages) expect(pad.height).toBeLessThan(Math.min(...levels));
});

test("one kind of building still makes a row, and boxes stand in where a role has no models", () => {
  expect(rowPieces([{ width: 6, depth: 9, storeys: 1 }], 25, 3)).toHaveLength(4);
  const { buildings } = planRow({ ...request(0), models: [] });
  expect(new Set(buildings.map(({ storeys }) => storeys))).toEqual(new Set([1, 2, 3]));
  expect(buildings.every((building) => building.model === undefined)).toBe(true);
});
