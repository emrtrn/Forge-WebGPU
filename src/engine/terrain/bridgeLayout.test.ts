import { describe, expect, test } from "vitest";
import { transformPoint } from "../math/affine.ts";
import { bridgeColliders } from "./bridgeCollision.ts";
import { bridgeFrame, bridgeLayout, bridgePartMatrix, type BridgePartPlacement, type BridgeRun } from "./bridgeLayout.ts";

const count = (parts: readonly BridgePartPlacement[]) => {
  const out: Record<string, number> = {};
  for (const { part } of parts) out[part] = (out[part] ?? 0) + 1;
  return ["BayMid", "BayEdge", "PierMid", "PierEdge", "EndMid", "EndEdgeL", "EndEdgeR", "Rail", "RailEnd"].map((part) => out[part] ?? 0);
};

// Values printed by `tools/structures/bridgeKit.py`'s `layout`. The last one is a checksum over every part in order.
describe("a bridge's parts are the kit's own layout", () => {
  test.each([
    ["concrete", 11.8, 59, [25, 10, 20, 8, 10, 2, 2, 58, 4], 1.08, 1.06, 535730],
    ["concrete", 8.8, 30.6, [8, 4, 4, 2, 8, 2, 2, 30, 4], 0.975, 1.23, 94362],
    ["stone", 7.3, 33, [9, 6, 6, 4, 6, 2, 2, 32, 4], 1.05, 1.125, 113737],
    ["stone", 3.7, 38, [4, 8, 3, 6, 2, 2, 2, 38, 4], 1.35, 1, 108934],
    ["timber", 3, 30.6, [6, 12, 5, 10, 2, 2, 2, 30, 4], 1, 1.025, 113442],
    ["timber", 4.2, 90, [42, 42, 40, 40, 4, 2, 2, 90, 4], 0.8, 1, 2632666],
  ] as const)("%s, %d m wide, %d m long", (style, width, length, counts, across, along, checksum) => {
    const parts = bridgeLayout(style, width, length);
    expect(count(parts)).toEqual(counts);
    expect([parts[0]!.scaleX, parts[0]!.scaleZ]).toEqual([expect.closeTo(across, 4), expect.closeTo(along, 4)]);
    expect(Math.round(parts.reduce((sum, { x, z, scaleX, scaleZ, back }, i) =>
      sum + (i + 1) * (x * 3 + z * 7 + scaleX * 11 + scaleZ * 13 + (back ? 17 : 0)), 0))).toBe(checksum);
    // The strips leave no gap across, the bays none along.
    const strips = parts.filter(({ part, z }) => part === "BayMid" && z === parts[0]!.z);
    strips.forEach(({ x, scaleX }, i) => expect(x - scaleX).toBeCloseTo(i ? strips[i - 1]!.x + strips[i - 1]!.scaleX : 0.5 - width / 2, 6));
  });
});

test("a bridge follows its road: the parts run along it, lean with it, and the railing is one wall", () => {
  const run: BridgeRun = { style: "timber", width: 4, from: [10, 5, 10], to: [40, 8, 50] };
  const frame = bridgeFrame(run), parts = bridgeLayout("timber", 4, frame.length);
  const ends = parts.filter(({ part }) => part === "EndEdgeL" || part === "EndEdgeR").map((part) => transformPoint(bridgePartMatrix(frame, part), [0, 0, 0]));
  // 2 m either side of the road's two ends, at its height.
  for (const [x, y, z] of ends) {
    const near = z < 30 ? run.from : run.to;
    expect(Math.hypot(x - near[0], z - near[2])).toBeCloseTo(2, 6);
    expect(y).toBeCloseTo(near[1], 6);
  }
  const rail = { primitives: [{ shape: "box", size: [0.2, 1, 2], center: [0.3, 0.6, 0] }] };
  const level: BridgeRun = { ...run, to: [40, 5, 50] };
  const walls = bridgeColliders(level, parts, (part) => (part === "Rail" ? rail : null));
  expect(walls).toHaveLength(2);
  expect(walls.map(({ primitive }) => primitive.size)).toEqual([0, 1].map(() => [expect.closeTo(0.2, 6), 1, expect.closeTo(50 - 0.64, 6)]));
  expect(walls[0]!.primitive.rotation![1]).toBeCloseTo(Math.atan2(30, 40) * 180 / Math.PI, 6);
  expect(bridgeColliders(run, parts, (part) => (part === "Rail" ? rail : null)).map(({ primitive }) => primitive.shape)).toEqual(["convex", "convex"]);
});
