import { expect, test } from "vitest";
import { roadDecorationPlacements } from "./gameplaySpline.ts";

test("route decorations are evenly spaced, offset to the right, and omit the duplicate loop endpoint", () => {
  const scale: [number, number, number] = [1, 2, 1];
  const open = roadDecorationPlacements([[0, 0, 0], [0, 0, 10]], false, 5, 2, scale);
  expect(open.map(({ p }) => p)).toEqual([[2, 0, 0], [2, 0, 5], [2, 0, 10]]);
  expect(open[0]!.s).toEqual(scale);
  const closed = roadDecorationPlacements([[0, 0, 0], [0, 0, 5], [5, 0, 5], [5, 0, 0]], true, 5, 0, scale);
  expect(closed.map(({ p }) => p)).toEqual([[0, 0, 0], [0, 0, 5], [5, 0, 5], [5, 0, 0]]);
});
