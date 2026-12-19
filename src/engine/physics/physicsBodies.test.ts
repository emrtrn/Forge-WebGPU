// Ported from Forge WebGL tools/engine-tests.ts @ forge-webgl-final (04b5fb23): each check is
// copied unchanged and runs as a Vitest test; docs/PORT_LOG.md §2.
import assert from "node:assert/strict";
import type { Vec3 } from "../../core/index.ts";
import { resolvePlanarMovement } from "../movement/characterCollision.ts";
import { isOutsideDynamicActiveArea, primitiveAabb } from "./physicsBodies.ts";
import { test } from "vitest";

const check = test;

check("dynamic physics active area classifies bodies outside its finite radius", () => {
  assert.equal(isOutsideDynamicActiveArea([10, 0, 0], [0, 0, 0], 10), false);
  assert.equal(isOutsideDynamicActiveArea([10.01, 0, 0], [0, 0, 0], 10), true);
  assert.equal(isOutsideDynamicActiveArea([0, 0, 11], [0, 0, 0], 10), true);
  assert.equal(isOutsideDynamicActiveArea([0, 0, 0], [0, 0, 0], 0), false);
  assert.equal(isOutsideDynamicActiveArea([Number.NaN, 0, 0], [0, 0, 0], 10), false);
});

test("a convex hull lying diagonally blocks the character at its silhouette, not at its enclosing box", () => {
  // A 6 m log, 0.6 m thick, at 45 degrees round the origin.
  const s = Math.SQRT1_2, points: Vec3[] = [];
  for (const along of [-3, 3]) for (const across of [-0.3, 0.3]) for (const y of [0, 0.6]) points.push([(along - across) * s, y, (along + across) * s]);
  const reach = 3.3 * s;
  for (const turn of [0, 90]) {
    const blocker = primitiveAabb([10, 0, 20], [0, turn, 0], { shape: "convex", size: [2 * reach, 0.6, 2 * reach], center: [0, 0.3, 0], points }, undefined);
    const side = turn ? -1 : 1;
    const walk = (x: number, z: number, dx: number) => resolvePlanarMovement([10 + x, 0.9, 20 + z], { dx, dz: 0 }, [0.3, 0.9, 0.3], [blocker]).dx;
    // Into the box's empty corner the way is free; at the log it is not.
    assert.ok(Math.abs(walk(-2.8, 1.5 * side, 0.6) - 0.6) < 1e-9, `turn ${turn}`);
    assert.ok(walk(-1.2, 0, 1) < 0.6, `turn ${turn}`);
  }
});
