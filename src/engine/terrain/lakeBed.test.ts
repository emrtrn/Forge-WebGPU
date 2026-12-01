import assert from "node:assert/strict";
import { test as check } from "vitest";
import { lakeBedTarget } from "./lakeBed.ts";

check("lake bed: a shelf falls gently to its depth, then the bed falls at its own slope", () => {
  const shelf = { width: 12, depth: 1 }, slope = Math.tan(14 * Math.PI / 180);
  const at = (d: number) => 10 - lakeBedTarget(10, 4, 14, 16, d, shelf);
  assert.equal(at(0), 0);
  assert.ok(Math.abs(at(6) - 0.5) < 1e-9);
  assert.ok(Math.abs(at(12) - 1) < 1e-9);
  assert.ok(Math.abs(at(14) - (1 + 2 * slope)) < 1e-9);
  assert.equal(at(200), 4, "capped at the lake's depth");
  // Without a shelf (or a zero-width one) the bed is the old profile.
  for (const d of [-8, -1, 0, 3, 12, 40]) {
    assert.equal(lakeBedTarget(10, 4, 14, 16, d, { width: 0, depth: 1 }), lakeBedTarget(10, 4, 14, 16, d));
  }
  // The bank rises at the shelf's slope: lower than the old bank, still nothing past the ring.
  assert.ok(lakeBedTarget(10, 4, 14, 16, -4, shelf) < lakeBedTarget(10, 4, 14, 16, -4));
  assert.equal(lakeBedTarget(10, 4, 14, 16, -16, shelf), Infinity);
  // A shelf deeper than the lake stops at the lake's depth.
  assert.equal(10 - lakeBedTarget(10, 0.5, 14, 16, 12, shelf), 0.5);
});
