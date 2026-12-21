import assert from "node:assert/strict";
import { test } from "vitest";
import { BRIDGE_BANK_REACH } from "./bridges.ts";
import { riverBedAt, riverBedSections, riverDepthShare, riverDistances, WATER_BANK, WATER_BED_MARGIN } from "./riverBed.ts";
import type { WorldPoint } from "./normalize.ts";

const points = Array.from({ length: 481 }, (_, i): WorldPoint => [2 * i, 42 * Math.sin(i * Math.PI / 120)]);
const arc = riverDistances(points);
const input = {
  points, arc, surface: points.map(() => 5), level: points.map(() => 6), bed: points.map(() => 3.8), width: 8, seed: 43,
  ground: () => 7, falls: [{ top: 218, bottom: 220, height: 8 }], joints: [arc[340]!], mouth: arc[450]!,
};

/** Locate the shore on the forward bank curve, freeboard 1 m. */
function wetHalf(half: number, bank: number, edgeDepth: number): number {
  let lo = 0, hi = 1;
  for (let i = 0; i < 32; i++) {
    const t = (lo + hi) / 2;
    if ((1 + edgeDepth) * t * t * (3 - 2 * t) < edgeDepth) lo = t;
    else hi = t;
  }
  return half + bank * lo;
}

test("the deepest line swings outside both bends, with a gravel shelf inside and continuous bedforms", () => {
  const s = riverBedSections(input);
  assert.deepEqual(s, riverBedSections(input));
  assert.notDeepEqual(s.deep, riverBedSections({ ...input, seed: 44 }).deep);
  assert.equal(s.distance[0], 0);
  assert.equal(s.distance.at(-1), arc.at(-1));
  for (const i of [60, 180]) {
    const row = riverBedAt(s, arc[i]!);
    const left = i === 60;
    assert.ok(left ? row.axis > 1 : row.axis < -1);
    assert.ok(left ? row.left > row.right && row.leftBank > row.rightBank : row.right > row.left && row.rightBank > row.leftBank);
    const shelf = riverDepthShare(row, left ? -row.left : row.right);
    assert.ok(shelf * 1.2 >= .12 && shelf * 1.2 <= .2);
    assert.ok(shelf < riverDepthShare(row, left ? row.right : -row.left));
    assert.equal(riverDepthShare(row, row.axis), row.deep);
  }
  const plainWidth = 2 * wetHalf(5, WATER_BANK, 1.2);
  const widths = s.left.map((v, i) => (wetHalf(v, s.leftBank[i]!, s.leftEdge[i]! * 1.2)
    + wetHalf(s.right[i]!, s.rightBank[i]!, s.rightEdge[i]! * 1.2)) / plainWidth);
  assert.ok(Math.min(...widths) >= .8 - 1e-8 && Math.min(...widths) < .9);
  assert.ok(Math.max(...widths) > 1.3 && Math.max(...widths) <= 1.45);
  const free = widths.filter((_, i) => s.hold[i]! < .1).sort((a, b) => a - b);
  assert.ok(free[Math.floor(.9 * free.length)]! > 1.16);
  assert.ok(free[Math.floor(.1 * free.length)]! < .9);
  assert.ok(s.deep.some((v, i) => v > 1.35 && s.deep[i + 4] === v), "level floor along a pool");
  const pool = riverBedAt(s, s.distance[s.deep.indexOf(Math.max(...s.deep))]!);
  for (const edge of [-pool.left, pool.right]) {
    const side = edge - pool.axis;
    assert.equal(riverDepthShare(pool, pool.axis + .2 * side), pool.deep);
    assert.ok(riverDepthShare(pool, pool.axis + .3 * side) < pool.deep);
  }
  assert.ok(Math.min(...s.deep) >= .4 && Math.min(...s.deep) < .6);
  assert.ok(Math.max(...s.deep) >= 1.35 && Math.max(...s.deep) <= 1.6);
  const limit = input.width / 2 + BRIDGE_BANK_REACH;
  for (const [i, d] of s.distance.entries()) {
    assert.ok(s.left[i]! + s.leftBank[i]! <= limit && s.right[i]! + s.rightBank[i]! <= limit);
    assert.ok(s.axis[i]! >= -.55 * s.left[i]! && s.axis[i]! <= .55 * s.right[i]!);
    if (i > 0) {
      for (const values of [s.left, s.right, s.axis, s.leftBank, s.rightBank]) assert.ok(Math.abs(values[i]! - values[i - 1]!) < .75);
      for (const values of [s.deep, s.leftEdge, s.rightEdge, s.hold]) assert.ok(Math.abs(values[i]! - values[i - 1]!) < .2);
    }
    if (d < 16 || d >= input.mouth || Math.abs(d - arc[340]!) <= 24 || (d >= arc[218]! - 12 && d <= arc[220]! + 16)) {
      assert.equal(s.hold[i], 1);
    }
    if (s.hold[i] === 1) {
      const half = input.width / 2 + WATER_BED_MARGIN;
      assert.deepEqual(riverBedAt(s, d), {
        distance: d, left: half, right: half, leftBank: WATER_BANK, rightBank: WATER_BANK,
        deep: 1, leftEdge: 1, rightEdge: 1, axis: 0, hold: 1,
      });
    }
  }
});

test("sparse lines respect grade, low ground, steep banks and the last ocean leg", () => {
  const points: WorldPoint[] = [[0, 0], [600, 0], [950, 0]];
  const arc = riverDistances(points);
  const line = { ...input, points, arc, mouth: 600, surface: [5, 5, 5], bed: [4.4, 4.4, 4.4], falls: [], joints: [] };
  const flat = riverBedSections({ ...line, bed: [4, 4, 4] });
  const steep = riverBedSections({ ...line, surface: arc.map(d => 5 - .12 * d), level: arc.map(d => 6 - .12 * d),
    bed: arc.map(d => 4 - .12 * d) });
  assert.deepEqual(steep.hold, flat.hold);
  assert.ok(Math.min(...steep.deep) < .8 && Math.max(...steep.deep) > 1.1);
  assert.ok(steep.deep.every((v, i) => Math.abs(v - 1 - .45 * (flat.deep[i]! - 1)) < 1e-9));
  assert.ok(steep.leftEdge.some(v => v < .5));
  assert.ok(steep.left.some((v, i) => wetHalf(v, steep.leftBank[i]!, steep.leftEdge[i]!) > wetHalf(5, 7, 1) * 1.1));
  const s = riverBedSections({ ...line, ground: (_, z) => z < -12 ? 5.04 : 6 + Math.max(0, z) });
  assert.ok(s.left.length > 450);
  assert.ok(s.deep.every(v => v * .6 >= .35 - 1e-9));
  assert.ok(s.right.every(v => v <= 5) && Math.min(...s.right) < 4.7);
  assert.ok(s.left.every((v, i) => v + s.leftBank[i]! <= 12));
  assert.ok(s.distance.every((d, i) => d < 600 || s.hold[i] === 1));
});
