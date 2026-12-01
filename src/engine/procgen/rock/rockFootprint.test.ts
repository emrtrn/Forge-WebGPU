import assert from "node:assert/strict";
import { test } from "vitest";
import { rockFootprint } from "./rockFootprint.ts";

test("the footprint is the top-down hull's edge distance at even azimuths from +X", () => {
  // A 2 × 2 m square base and a point inside it at height: edges at 1 m on the axes, √2 on the diagonals.
  const square = [1, 0, 1, -1, 0, 1, -1, 0, -1, 1, 0, -1, 0.2, 3, 0.1];
  const outline = rockFootprint(square, 8);
  assert.equal(outline.length, 8);
  for (let k = 0; k < 8; k += 2) assert.ok(Math.abs(outline[k]! - 1) < 1e-3);
  for (let k = 1; k < 8; k += 2) assert.ok(Math.abs(outline[k]! - Math.SQRT2) < 1e-3);
  // +Z is azimuth 90°: a base stretched along Z is longer there.
  const long = rockFootprint([1, 0, 3, -1, 0, 3, -1, 0, -3, 1, 0, -3], 4);
  assert.ok(Math.abs(long[1]! - 3) < 1e-3 && Math.abs(long[0]! - 1) < 1e-3);
});
