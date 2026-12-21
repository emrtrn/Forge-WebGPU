import assert from "node:assert/strict";
import { test } from "vitest";
import { riverFlowMultipliers, riverTravel } from "./riverFlow.ts";

function section(distance: number): number {
  if (distance >= 10 && distance <= 25) return 8;
  if (distance >= 65 && distance <= 85) return 16;
  return 10;
}

const evenlySpaced = Array.from({ length: 101 }, (_, i) => i);

test("constant sections preserve the authored speed", () => {
  assert.deepEqual(riverFlowMultipliers({ distance: [0, 1.2, 5, 7.3, 20], area: [7, 7, 7, 7, 7] }), [1, 1, 1, 1, 1]);
  assert.deepEqual(riverFlowMultipliers({ distance: [], area: [] }), []);
});

test("a constriction runs faster and a pool slower at the same discharge", () => {
  const speed = riverFlowMultipliers({ distance: evenlySpaced, area: evenlySpaced.map(section) });
  assert.ok(speed[18]! > 1);
  assert.ok(speed[75]! < 1);
  for (const at of [18, 45, 75]) assert.ok(Math.abs(section(at) * speed[at]! - 10) < 1e-9);
});

test("sampling one reach more densely preserves the distance-smoothed speeds", () => {
  const uneven = [...evenlySpaced, ...Array.from({ length: 112 }, (_, i) => 10 + (i + 1) / 8)]
    .sort((a, b) => a - b).filter((d, i, distances) => d !== distances[i - 1]);
  const evenSpeed = riverFlowMultipliers({ distance: evenlySpaced, area: evenlySpaced.map(section) });
  const unevenSpeed = riverFlowMultipliers({ distance: uneven, area: uneven.map(section) });
  for (const at of evenlySpaced) assert.ok(Math.abs(unevenSpeed[uneven.indexOf(at)]! - evenSpeed[at]!) < 1e-9, `at ${at} m`);
});

test("held rows stay neutral and adjoining speeds ease toward them", () => {
  const distance = [0, 12, 24, 24.25, 28, 32, 36, 36.25, 44, 52, 64];
  const area = [10, 10, 8, 1, 100, 0, 1, 8, 8, 10, 10];
  const held = [0, 0, 0, 1, true, 1, 1, 0, 0, 0, 0];
  const speed = riverFlowMultipliers({ distance, area, held });
  assert.deepEqual(speed.slice(3, 7), [1, 1, 1, 1]);
  for (const row of [2, 7]) assert.ok(speed[row]! > 1 && speed[row]! < 1.01);
  assert.ok(speed[8]! > 1.1);
  assert.deepEqual(riverFlowMultipliers({ distance: [0, 1], area: [1, 4], held: [true, true] }), [1, 1]);
});

test("dry gaps borrow neighbouring speeds and extreme sections stay within the caps", () => {
  const area = evenlySpaced.map<number>((at) => section(at) === 8 ? 0.1 : section(at) === 16 ? 100 : 10);
  const expected = riverFlowMultipliers({ distance: evenlySpaced, area });
  area[16] = 0;
  area[17] = NaN;
  const speed = riverFlowMultipliers({ distance: evenlySpaced, area });
  assert.deepEqual(speed, expected);
  assert.ok(speed.every((value) => value >= 0.5 && value <= 1.8));
  assert.ok(speed[18]! > 1.79);
  assert.ok(speed[75]! < 0.51);
});

test("a pattern moving along the travel at the authored speed runs at each reach's own speed", () => {
  const distance = [0, 10, 20, 24, 44], multiplier = [1, 1, 2, 2, 0.5];
  const travel = riverTravel(distance, multiplier);
  assert.equal(travel[1], 10);
  // The local speed over the authored one is metres of river per metre of travel.
  assert.equal((distance[3]! - distance[2]!) / (travel[3]! - travel[2]!), 2);
  assert.ok(travel.every((value, i) => i === 0 || value > travel[i - 1]!));
});
