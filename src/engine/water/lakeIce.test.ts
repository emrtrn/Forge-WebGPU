import assert from "node:assert/strict";
import { test } from "vitest";
import { lakeFreezeOrder, lakeIceAmount, lakeIceCalm, lakeIceFront } from "./lakeIce.ts";

test("snow-driven ice follows lying snow depth and the two overrides ignore it", () => {
  assert.equal(lakeIceAmount("never", 2, 0.15), 0);
  assert.equal(lakeIceAmount("always", 0, 0.15), 1);
  for (const [depth, expected] of [[-1, 0], [0, 0], [0.075, 0.5], [0.15, 1], [2, 1]] as const) {
    assert.equal(lakeIceAmount("withSnow", depth, 0.15), expected);
  }
});

test("the advancing front freezes and ages every point monotonically, including the last open water", () => {
  for (const order of [0, 0.01, 0.25, 0.5, 0.98, 1]) {
    let previous = lakeIceFront(0, order);
    assert.deepEqual(previous, { frozen: 0, age: 0 });
    for (let i = 1; i <= 100; i++) {
      const next = lakeIceFront(i / 100, order);
      assert.ok(next.frozen >= previous.frozen && next.frozen <= 1);
      assert.ok(next.age >= previous.age && next.age <= 1);
      previous = next;
    }
    assert.deepEqual(previous, { frozen: 1, age: 1 });
  }
  const shore = lakeIceFront(0.55, 0.02), middle = lakeIceFront(0.55, 0.55), open = lakeIceFront(0.55, 0.7);
  assert.deepEqual(shore, { frozen: 1, age: 1 });
  assert.ok(middle.frozen > 0 && middle.frozen < 1 && middle.age < shore.age);
  assert.deepEqual(open, { frozen: 0, age: 0 });
});

test("shore distance dominates depth and the lake is still from half freeze", () => {
  assert.equal(lakeFreezeOrder(2, 1, 2, 1), 1);
  assert.equal(lakeFreezeOrder(1, 0, 2, 1), 0.375);
  assert.equal(lakeFreezeOrder(0, 2, 2, 2), 0.25);
  assert.equal(lakeFreezeOrder(0, 0, 0, 0), 0);
  assert.equal(lakeIceCalm(0), 1);
  assert.ok(lakeIceCalm(0.1) > lakeIceCalm(0.4) && lakeIceCalm(0.4) > 0);
  assert.equal(lakeIceCalm(0.5), 0);
  assert.equal(lakeIceCalm(1), 0);
});
