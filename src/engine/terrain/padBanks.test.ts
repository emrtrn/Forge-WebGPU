import { expect, test } from "vitest";
import { bankLevels, bankRise } from "./padBanks.ts";
import { padLevels, type TerrainPad } from "./terrainPads.ts";

/** 10 x 10 m, its front edge on z = `z`, facing -z. */
const pad = (x: number, height: number, z = 0): TerrainPad & { bank: { front?: number } } => ({
  polygon: [[x - 5, z], [x + 5, z], [x + 5, z + 10], [x - 5, z + 10]], height, falloff: 4, bank: {},
});

test("a bank runs on until it meets the ground, leaves ground that already fits alone, and has no step in it", () => {
  const level = bankLevels([pad(0, 0)]);
  // The larger the difference, the farther it reaches; a little one is back in a few metres.
  const reach = (ground: number): number => { let d = 0; while (level(0, 10 + d, ground) !== ground) d += 0.25; return d; };
  expect(reach(0.2)).toBeLessThan(8);
  expect(reach(2)).toBeLessThan(reach(4));
  expect(reach(4)).toBeLessThan(20);
  expect(level(0, 20, -4)).toBeCloseTo(-level(0, 20, 4), 9);
  // A hillside steeper than the first part of the bank still meets it, without a step on the way; so does a mountainside.
  for (let d = 0.25; d <= 36; d += 0.25) expect(level(0, 10 + d, 4 + 0.8 * d) - level(0, 9.75 + d, 3.8 + 0.8 * d)).toBeLessThan(1);
  const hillside = (d: number): number => 1 + 0.45 * d;
  let last = level(0, 10, hillside(0));
  expect(last).toBeCloseTo(0, 9);
  for (let d = 0.25; d <= 36; d += 0.25) {
    const next = level(0, 10 + d, hillside(d));
    expect(next - last).toBeGreaterThanOrEqual(-1e-9);
    // Mown and walked near the house; only far out, against a hillside this steep, does it steepen.
    expect(next - last).toBeLessThan(0.25 * (d <= 14 ? 0.55 : 0.9));
    last = next;
  }
  expect(last).toBe(hillside(36));
  expect(bankRise(1)).toBe(0);
});

test("two pads too close for their banks meet in one ramp, and a pad's bank ends at its road", () => {
  const level = bankLevels([pad(0, 0), pad(14, 2)]);
  let last = 0;
  for (let x = 5; x <= 9; x += 0.25) {
    const next = level(x, 5, 9);
    expect(next).toBeGreaterThanOrEqual(last - 1e-9);
    last = next;
  }
  expect(level(5, 5, 9)).toBeCloseTo(0, 6);
  expect(last).toBeCloseTo(2, 6);
  const free = pad(0, 0), roadside = { ...pad(0, 0), bank: { front: 4 } };
  expect(bankLevels([free])(0, -12, 8)).toBeLessThan(8);
  expect(bankLevels([roadside])(0, -12, 8)).toBe(8);
  expect(bankLevels([roadside])(0, 22, 8)).toBe(bankLevels([free])(0, 22, 8));
});

test("a road holds its ground against a bank, and a pad that blends still meets a banked one at its edge", () => {
  const road = padLevels([pad(0, 3)], 1, (_x, z) => (z < -3 ? 1 : 0));
  expect(road(0, -4, 0)).toBeNull();
  expect(road(0, 5, 0)).toBe(3);
  expect(road(200, 0, 0)).toBeNull();
  const square: TerrainPad = { polygon: [[6, 0], [16, 0], [16, 10], [6, 10]], height: 1, falloff: 2 };
  const both = padLevels([pad(0, 3), square], 1);
  expect(both(5.001, 5, 0)).toBeCloseTo(3, 1);
  expect(both(5.999, 5, 0)).toBeCloseTo(1, 1);
});
