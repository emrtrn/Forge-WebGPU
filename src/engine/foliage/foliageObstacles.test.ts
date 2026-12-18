import assert from "node:assert/strict";
import { test } from "vitest";
import { diffFoliageObstacles, foliageObstacleQuery, writeFoliageObstacle } from "./foliageObstacles.ts";
import { makeFoliageRng } from "./foliageRoll.ts";

test("a scaled, pitched box projects its full height and offset onto the turned footprint", () => {
  const out: number[] = [];
  const matrix = [0, 0, -2, 0, 3, 4, 0, 0, 8, -6, 0, 0, 10, 20, 30, 1];
  writeFoliageObstacle(out, [1, 0, -1], [3, 4, 1], matrix, true);
  assert.deepEqual(out, [16, 26, 0, -1, 2, 14, 1]);
  writeFoliageObstacle(out, [0, 0, 0], [0, 1, 1], matrix, false);
  const c = Math.cos(0.7), s = Math.sin(0.7);
  writeFoliageObstacle(out, [1, 0, -1], [1, 1, 1], [c, 0, s, 0, 0, 1, 0, 0, -s, 0, c, 0, 0, 0, 0, 1], false);
  writeFoliageObstacle(out, [0, 0, 0], [1, Infinity, 1], matrix, false);
  assert.equal(out.length, 7);
  const verticalX = [0, 1, 0, 0, 0, 0, 2, 0, 3, 0, 0, 0, 0, 0, 0, 1];
  writeFoliageObstacle(out, [-1, -1, -1], [1, 1, 1], verticalX, false);
  assert.deepEqual(out.slice(7), [0, 0, 0, -1, 2, 3, 0]);
});

test("turned boxes have round corner clearance and ellipses leave the corners free", () => {
  const query = (round: number) => foliageObstacleQuery(new Float32Array([-16, -8, Math.SQRT1_2, Math.SQRT1_2, 4, 1, round]));
  const box = query(0), ellipse = query(1);
  const at = (u: number, v: number): [number, number] => [-16 + (u - v) * Math.SQRT1_2, -8 + (u + v) * Math.SQRT1_2];
  assert.ok(box(...at(3.9, 0.9), 0));
  assert.ok(!ellipse(...at(3.9, 0.9), 0));
  assert.ok(ellipse(...at(3.9, 0.9), 0.8));
  assert.ok(box(...at(4.6, 1.6), 0.9));
  assert.ok(!box(...at(4.6, 1.6), 0.8));
  assert.ok(!ellipse(...at(0, 1.1), 0));
});

test("large obstacles and searches cross any number of buckets", () => {
  const hit = foliageObstacleQuery(new Float32Array([-80, -20, 0, 1, 1e6, 2, 0]));
  assert.ok(hit(-78, 999980, 0));
  assert.ok(!hit(-78, 999981, 0));
  assert.ok(hit(-1, 100, 77));
  assert.ok(!hit(-1, 100, 76));
  assert.ok(hit(1e6, 0, 1e6 + 78));
});

test("bucket queries match a full scan across both axes and bucket edges", () => {
  const rng = makeFoliageRng(615);
  const coord = () => 256 * rng() - 128;
  const shapes = Array.from({ length: 200 }, (_, i) => {
    const angle = rng() * 2 * Math.PI;
    return { x: coord(), z: coord(), angle, a: 0.1 + 8 * rng(), b: 0.1 + 4 * rng(), round: i % 2 };
  });
  const hit = foliageObstacleQuery(new Float32Array(shapes.flatMap(p =>
    [p.x, p.z, Math.cos(p.angle), Math.sin(p.angle), p.a, p.b, p.round])));
  for (let i = 0; i < 2000; i++) {
    const x = coord(), z = coord(), r = i % 3 ? rng() * 3 : rng() * 15;
    const expected = shapes.some(p => {
      const angle = Math.atan2(z - p.z, x - p.x) - p.angle, d = Math.hypot(x - p.x, z - p.z);
      const u = Math.abs(d * Math.cos(angle)), v = Math.abs(d * Math.sin(angle));
      return p.round ? Math.hypot(u / (p.a + r), v / (p.b + r)) <= 1
        : Math.hypot(u - Math.min(u, p.a), v - Math.min(v, p.b)) <= r;
    });
    assert.equal(hit(x, z, r), expected, `circle ${i}`);
  }
});

test("only old and new turned bounds invalidate cells, including the two metre margin", () => {
  const rock = [0, 0, 1, 0, 1, 1, 1], wall = [-40, 0, 0, 1, 8, 1, 0];
  const before = new Float32Array([...rock, ...wall]);
  assert.equal(diffFoliageObstacles(before, new Float32Array([...wall, ...rock])), null);
  assert.equal(diffFoliageObstacles(null, new Float32Array()), null);
  const touches = diffFoliageObstacles(before, new Float32Array([...rock, 40, 0, 1, 0, 8, 1, 0]))!;
  assert.ok(touches(-40, 10, -39, 12));
  assert.ok(touches(50, 0, 51, 1));
  assert.ok(!touches(-28, 0, -27, 1));
  assert.ok(!touches(40, 9.01, 41, 11));
  assert.ok(!touches(-2, -2, 2, 2));
});
