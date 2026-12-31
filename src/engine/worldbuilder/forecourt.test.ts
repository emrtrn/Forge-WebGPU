import { expect, test } from "vitest";
import type { PlannedBuilding } from "./buildings.ts";
import { forecourt } from "./forecourt.ts";
import type { StreetLine } from "./masks.ts";
import type { WorldPoint } from "./normalize.ts";

/** A 10 m wide shop front at z = 9 with its door 2 m off the middle, on a street that climbs 1 m in 20 along X. */
const front = 9, level = (x: number): number => 10 + x / 20;
const shop = {
  pad: { polygon: [[-5, front], [5, front], [5, 20], [-5, 20]] as WorldPoint[], height: level(2) },
  entrance: [2, front], frame: { inward: [0, 1] },
} as unknown as PlannedBuilding;
const street = (walk: { from: number; to: number; height: number } | undefined): StreetLine =>
  ({ id: "s", points: [[-40, 0], [40, 0]], halfWidths: [6, 6], heights: [level(-40), level(40)], ...(walk ? { walks: [walk] } : {}) });

test("two patches reach from the sidewalk's edge under the shopfront and meet at the door", () => {
  const patches = forecourt("b", "shop", shop, [street({ from: 3, to: 5.5, height: 0.01 })], { surface: "stone", kerb: "edge" });
  expect(patches.map(({ assetId, placement }) => [assetId, placement.id])).toEqual([
    ["structure:paving#stone,edge", "b-forecourt-0"], ["structure:paving#stone,edge", "b-forecourt-1"],
  ]);
  const world = patches.map(({ placement: { position, points } }) => points!.map(({ at }) => at.map((v, axis) => v + position[axis]!)));
  for (const [i, x] of [-5, 5].entries()) {
    const [door, corner, inner, doorInner] = world[i]!;
    expect(door![0]).toBeCloseTo(2);
    expect(corner![0]).toBeCloseTo(x);
    for (const [px, y, z] of [door!, corner!]) {
      expect(Math.abs(z! - 5.5)).toBeLessThan(0.08);
      expect(y! - level(px!)).toBeCloseTo(0.04, 2);
    }
    // Flush with the pad at the door; uphill it follows the street, downhill it rises to the bank the pad leaves.
    expect(doorInner![1]! - shop.pad.height).toBeCloseTo(0.04, 2);
    expect(inner![1]! - level(x)).toBeCloseTo(0.04 + Math.max(0, shop.pad.height - level(x)) * 0.6, 1);
    expect(inner![2]).toBeCloseTo(front + 0.3);
  }
  // Only the two outer ends have a kerb: neither the sidewalk, the shopfront nor the seam at the door.
  expect(patches.map(({ placement }) => placement.points!.map(({ next }) => next))).toEqual(Array(2).fill(["open", "panel", "open", "open"]));
});

test("a north-south frontage keeps both bays in one street-aligned frame", () => {
  const rotated = { ...shop, entrance: [front, 2], pad: { polygon: [[front, -5], [front, 5]], height: level(2) },
    frame: { inward: [1, 0] } } as unknown as PlannedBuilding;
  const road = street({ from: 3, to: 5.5, height: 0.01 });
  road.points = [[0, -40], [0, 40]];
  const [left, right] = forecourt("b", "shop", rotated, [road], undefined).map(p => p.placement);
  expect(left!.position).toEqual(right!.position);
  expect(left!.rotation).toEqual([0, -90, 0]);
  expect(right!.rotation).toEqual(left!.rotation);
  expect(left!.points![1]!.at[0]).toBeCloseTo(-7);
  expect(right!.points![1]!.at[0]).toBeCloseTo(3);
});

test("a street without a sidewalk, or out of reach, gives no forecourt", () => {
  expect(forecourt("b", "shop", shop, [street(undefined)], undefined)).toEqual([]);
  expect(forecourt("b", "shop", shop, [{ ...street({ from: 3, to: 5.5, height: 0 }), points: [[-40, -9], [40, -9]] }], undefined)).toEqual([]);
});
