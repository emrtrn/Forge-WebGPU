import assert from "node:assert";
import { test } from "vitest";
import { convexHullCollider } from "./convexCollider.ts";
import { makeFoliageRng } from "../foliage/foliageRoll.ts";

test("a long log's body ends with the log: no wall past its ends", () => {
  const next = makeFoliageRng(3);
  const positions: number[] = [];
  // A bent, rough cylinder 5 m long and 0.4 m thick, far more points than the body may have.
  for (let ring = 0; ring <= 24; ring += 1) for (let side = 0; side < 12; side += 1) {
    const x = (ring / 24 - 0.5) * 5, turn = side / 12 * Math.PI * 2, radius = 0.2 + next() * 0.02;
    positions.push(x, 0.2 + Math.cos(turn) * radius, Math.sin(turn) * radius + 0.1 * (x / 2.5) ** 2);
  }
  const collider = convexHullCollider(Float32Array.from(positions))!;
  assert.ok(collider.points.length <= 32 * 3);
  const along = Array.from({ length: collider.points.length / 3 }, (_, i) => collider.points[i * 3]!);
  assert.ok(Math.min(...along) <= -2.5 && Math.max(...along) >= 2.5, "encloses the log");
  assert.ok(Math.min(...along) > -2.8 && Math.max(...along) < 2.8, `ends at ${Math.min(...along)} / ${Math.max(...along)}`);
});
