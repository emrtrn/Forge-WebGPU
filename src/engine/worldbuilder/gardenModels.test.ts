import { expect, test } from "vitest";
import { eulerDegreesToQuaternion } from "../math/euler.ts";
import { bedPlane, gardenPlacements } from "./gardenModels.ts";
import type { YardItem, Yard } from "./yards.ts";

const item = (kind: YardItem["kind"], at: [number, number] = [10, 20], angle = 0): YardItem => ({ kind, at, along: [Math.cos(angle), Math.sin(angle)], polygon: [] });
const slope = (x: number, z: number) => 5 + 0.12 * x - 0.07 * z;

/** `v` turned by stored XYZ degrees. */
function turn(rotation: [number, number, number], [x, y, z]: [number, number, number]): [number, number, number] {
  const [a, b, c, w] = eulerDegreesToQuaternion(rotation);
  const [tx, ty, tz] = [2 * (b * z - c * y), 2 * (c * x - a * z), 2 * (a * y - b * x)];
  return [x + w * tx + b * tz - c * ty, y + w * ty + c * tx - a * tz, z + w * tz + a * ty - b * tx];
}

test.each([0, 0.7, 1.9, 3.1, -2.2])("a bed turned %f rad lies on the slope with its rows along it", (angle) => {
  const bed = item("bed", [10, 20], angle), { level, rotation } = bedPlane(bed, slope);
  for (const [x, z] of [[0, 0], [2, 1], [-2, 1], [2, -1]] as const) {
    const [dx, dy, dz] = turn(rotation, [x, 0, z]);
    expect(level + dy).toBeCloseTo(slope(10 + dx, 20 + dz), 6);
  }
  const [ax, , az] = turn(rotation, [1, 0, 0]);
  expect(Math.atan2(az, ax)).toBeCloseTo(Math.atan2(Math.sin(angle), Math.cos(angle)), 6);
});

test("every recipe takes its turn, an arbour carries its vine, and what has no model is left out", () => {
  const yards: Yard[] = Array.from({ length: 6 }, (_, i) => ({ lot: `p${i}`, path: null, items: [item("tree"), item(i % 2 ? "bed" : "arbour")] }));
  const models = { trees: [["apple#0", "apple#1"], ["plum#0"]], beds: [["beans"], ["leeks"], ["cabbage"]], arbours: [["arbour"]], vines: [["vine"]] };
  const placed = gardenPlacements(yards, models, 3, slope), ids = placed.map(({ placement }) => placement.id);
  expect(placed).toEqual(gardenPlacements(yards, models, 3, slope));
  expect(new Set(ids).size).toBe(ids.length);
  const of = (prefix: string) => placed.filter(({ assetId }) => assetId.startsWith(prefix));
  expect([of("apple").length, of("plum").length]).toEqual([3, 3]);
  expect(["beans", "leeks", "cabbage"].map(crop => of(crop).length)).toEqual([1, 1, 1]);
  const posts = of("arbour"), vines = of("vine");
  expect(vines.map(({ placement }) => [placement.position, placement.rotation])).toEqual(posts.map(({ placement }) => [placement.position, placement.rotation]));
  // No post hangs over the lower ground.
  for (const { placement: { position: [x, y, z] } } of posts) expect(y - 0.35).toBeLessThan(slope(x - 1.8, z + 1.3));
  expect(gardenPlacements(yards, { vines: [["vine"]] }, 3, slope)).toEqual([]);
});
