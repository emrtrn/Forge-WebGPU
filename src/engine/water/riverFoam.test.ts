import { expect, test } from "vitest";
import type { ForgeLandscapeSpline } from "../terrain/landscape.ts";
import { buildRiverWaterRibbon } from "./riverRibbon.ts";
import { riverFoamState } from "./riverFoam.ts";

function reach(heightAt: (x: number, z: number) => number) {
  const spline: ForgeLandscapeSpline = {
    id: "reach",
    points: [0, 24].map((x, i) => ({ id: String(i), position: [x, 0, 0], width: 4, falloff: 0 })),
    segments: [{ id: "s", startPointId: "0", endPointId: "1" }],
  };
  return buildRiverWaterRibbon(spline, { surfaceLevel: 0, widthScale: 1, sampleSpacing: 1, heightAt });
}

test("a shoal sheds foam only into its own wet lane, stopped by a dry bar", () => {
  const ribbon = reach((x, z) => Math.abs(z) > 1 ? -2 : x === 5 ? -0.23 : x === 13 ? 0.1 : -1);
  const state = riverFoamState(ribbon);
  const trail = (x: number, z = 0) => state[ribbon.travel.findIndex((d, i) => d === x && ribbon.lateralOffsets[i] === z) * 4 + 3];
  expect(trail(5)).toBeGreaterThan(0.5);
  expect(trail(7)).toBeGreaterThan(trail(11)!);
  expect(trail(11)).toBeGreaterThan(0);
  expect(trail(7, 2)).toBe(0);
  expect(trail(14)).toBe(0);
});
