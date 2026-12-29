import assert from "node:assert/strict";
import { test } from "vitest";
import { courseAcross, type CrossingGrid } from "./riverCrossing.ts";

const side = 41, cell = 10;
const at = (i: number, j: number): number => j * side + i;
const grid = (ground: (i: number, j: number) => number): CrossingGrid => ({
  side, cell, height: Float64Array.from({ length: side * side }, (_, index) => ground(index % side, Math.floor(index / side))),
  open: new Uint8Array(side * side).fill(1),
});
const ends = ({ height }: CrossingGrid, i: number) => Array.from({ length: 21 }, (_, k) => at(i, 10 + k))
  .map((index) => ({ cell: index, ground: height[index]!, cost: 0, dig: 20 }));

test("water crosses a ridge at its lowest saddle and only downhill", () => {
  // Falls 0.1 m a cell from west to east, a 20 m ridge across it with a 6 m saddle.
  const land = grid((i, j) => 10 - .1 * i + (i === 20 ? (j === 25 ? 6 : 20) : 0));
  const inlets = ends(land, 0), outlets = ends(land, side - 1), cut = 6.2;
  assert.equal(courseAcross(land, inlets, outlets, 5.8, 1), null);
  assert.equal(courseAcross(land, outlets, inlets, 5.8, 1), null);
  const course = courseAcross(land, inlets, outlets, cut, 1)!;
  assert.ok(course.cells.includes(at(20, 25)));
  let level = Infinity, deepest = 0;
  for (const index of course.cells) {
    level = Math.min(level, land.height[index]!);
    deepest = Math.max(deepest, land.height[index]! - level);
  }
  assert.ok(deepest <= cut);
  assert.equal(course.from.cell, course.cells[0]);
  assert.equal(course.to.cell, course.cells.at(-1));
  assert.deepEqual(courseAcross(land, inlets, outlets, cut, 1), course);
});

test("a closed hollow in the way is no outlet: the ground beyond it counts", () => {
  const land = grid((i) => (i < 10 ? 10 : i < 20 ? 0 : i < 30 ? 9 : 5));
  const inlets = ends(land, 0), outlets = ends(land, side - 1);
  assert.equal(courseAcross(land, inlets, outlets, 8.9, 1), null);
  assert.ok(courseAcross(land, inlets, outlets, 9.1, 1));
});

test("a river digs through a spur rather than run along a hillside round it", () => {
  // A valley floor with a 6 m spur across it; the south slope passes the spur without a cut.
  const land = grid((i, j) => 40 - .05 * i + (j < 20 ? 3 * (20 - j) : 0) + (i > 17 && i < 23 && j >= 20 ? 6 : 0));
  const hill = { cell: at(0, 16), ground: land.height[at(0, 16)]!, cost: 0, dig: 20 };
  const outlets = ends(land, side - 1).filter(({ cell: index }) => index > at(0, 20));
  const { cells } = courseAcross(land, [hill], outlets, 14, 1)!;
  const hanging = cells.filter((index) => Math.floor(index / side) < 19);
  assert.ok(hanging.length <= 6, `${hanging.length} cells on the slope`);
});
