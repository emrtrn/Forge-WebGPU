import assert from "node:assert/strict";
import { test } from "vitest";
import { riverWaveComponents, riverWaveTime, WAVE_CYCLE } from "./riverWaves.ts";

test("river wave weights sum to one", () => {
  assert.equal(riverWaveComponents(1.2).reduce((sum, c) => sum + c.weight, 0), 1);
});

test("each river wave makes whole turns in the common cycle", () => {
  for (const speed of [0, 1.2, 3.7]) {
    for (const { omega } of riverWaveComponents(speed)) {
      const turns = omega * WAVE_CYCLE / (2 * Math.PI);
      assert.ok(Math.abs(turns - Math.round(turns)) < 1e-10);
    }
  }
});

test("the river clock wraps after ten cycles", () => {
  const wrap = 10 * WAVE_CYCLE;
  assert.equal(riverWaveTime(wrap - 0.25), wrap - 0.25);
  assert.equal(riverWaveTime(wrap), 0);
  assert.equal(riverWaveTime(wrap + 0.25), 0.25);
});
