import assert from "node:assert/strict";
import { test } from "vitest";
import type { WorldPoint } from "./normalize.ts";
import { gradeChange } from "./roadProfile.ts";
import { smoothRoadProfile, type SmoothProfileInput } from "./roadProfileSmooth.ts";

const stations = (count: number, spacing = 5) => Array.from({ length: count }, (_, i) => i * spacing);
const points = (station: readonly number[]): WorldPoint[] => station.map(s => [s, 0]);
const step = (station: readonly number[], grade: number) => station.map((s, i) => i === 0 ? 0 : grade * (s - station[i - 1]!));
const envelope = (station: number[], ground: number[], smoothM: number): SmoothProfileInput => ({
  station, ground, smoothM, lower: ground.map(y => y - 100), upper: ground.map(y => y + 100), step: step(station, 0.5),
});

test("an irregular grid rejects short waves and keeps long ones", () => {
  const station = [0], smoothM = 30;
  const spacing = [4, 3, 5, 2, 4];
  while (station.at(-1)! < 2400) station.push(station.at(-1)! + spacing[station.length % spacing.length]!);
  const amplitude = (wavelength: number) => {
    const ground = station.map(s => Math.sin(2 * Math.PI * s / wavelength));
    const heights = smoothRoadProfile(envelope(station, ground, smoothM));
    const interior = heights.filter((_, i) => station[i]! > 180 && station[i]! < 2220);
    return (Math.max(...interior) - Math.min(...interior)) / 2;
  };
  assert.ok(amplitude(smoothM) < 0.1);
  assert.ok(amplitude(20 * smoothM) > 0.95);
});

test("a tight corridor and grade cap hold while the profile stays smooth", () => {
  const station = stations(81);
  const ground = station.map(x => 50 + 4 * Math.sin(x / 28) + 1.5 * Math.sin(x / 4));
  const lower = ground.map(y => y - 2), upper = ground.map(y => y + 2);
  const rise = step(station, 0.108);
  const heights = smoothRoadProfile({ station, ground, lower, upper, step: rise, smoothM: 32 });
  let tightHeight = false, tightRise = false;
  heights.forEach((height, i) => {
    assert.ok(height >= lower[i]! - 1e-9 && height <= upper[i]! + 1e-9);
    if (Math.abs(height - ground[i]!) >= 2 - 1e-9) tightHeight = true;
    if (i === 0) return;
    const change = Math.abs(height - heights[i - 1]!);
    assert.ok(change <= rise[i]! + 1e-9);
    if (change >= rise[i]! - 1e-9) tightRise = true;
  });
  assert.ok(tightHeight && tightRise);
  assert.ok(gradeChange(points(station), heights).max < 0.06);
});

test("a constant slope is preserved on irregular steps and short roads", () => {
  for (const station of [[0], [0, 8], [0, 4, 4, 8, 15, 21, 28]]) {
    const ground = station.map(s => 120 + s / 8);
    const heights = smoothRoadProfile(envelope(station, ground, 40));
    heights.forEach((height, i) => assert.ok(Math.abs(height - ground[i]!) < 1e-9));
  }
  const input = envelope([0, 8], [1, 3], 40);
  assert.deepEqual(smoothRoadProfile({ ...input, step: [0, 0] }), [2, 2]);
});

test("consecutive deck pins flatten both bridge approaches", () => {
  const station = stations(81).map((s, i) => s + (i > 40 ? 15 : 0));
  const ground = station.map(s => 3 + Math.sin(s / 55));
  const lower = ground.map(y => y - 100), upper = ground.map(y => y + 100);
  lower[40] = upper[40] = lower[41] = upper[41] = 7;
  const heights = smoothRoadProfile({ ...envelope(station, ground, 32), lower, upper });
  assert.deepEqual(heights.slice(40, 42), [7, 7]);
  const grade = (i: number) => Math.abs(heights[i + 1]! - heights[i]!) / (station[i + 1]! - station[i]!);
  assert.ok(grade(39) < 0.045 && grade(39) < grade(37));
  assert.ok(grade(41) < 0.045 && grade(41) < grade(43));
});

test("a sample before the road carries the incoming grade through a fixed end", () => {
  const station = stations(41), ground = station.map(() => 25);
  const input = envelope(station, ground, 32);
  const withBefore = smoothRoadProfile({ ...input, lower: [25, ...input.lower.slice(1)], upper: [25, ...input.upper.slice(1)],
    before: { distance: 10, height: 24 } });
  const grade = (withBefore[1]! - withBefore[0]!) / 5;
  assert.equal(withBefore[0], 25);
  assert.ok(Math.abs(grade - 0.1) < 0.03, `outgoing grade ${grade}`);
});

test("a road eases into a bridge's level deck over the side that can move", () => {
  const station = stations(41).map((s, i) => s + (i > 20 ? 35 : 0));
  const ground = station.map((s, i) => i <= 20 ? 10 : 10 + (s - station[21]!) * 0.1);
  const input = envelope(station, ground, 11), deck = (bound: readonly number[]) => bound.map((y, i) => i === 20 || i === 21 ? 10 : y);
  const heights = smoothRoadProfile({ ...input, lower: deck(input.lower), upper: deck(input.upper) });
  const grade = (i: number) => (heights[i + 1]! - heights[i]!) / 5;
  assert.ok(grade(21) < 0.06, `the first leg off the deck: ${grade(21)}`);
  for (let i = 21; i < 28; i += 1) assert.ok(grade(i + 1) - grade(i) < 0.05, `the grade grows evenly: ${grade(i)}, ${grade(i + 1)}`);
});
