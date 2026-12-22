import { expect, test } from "vitest";
import type { ForgeLandscapeSpline } from "../terrain/landscape.ts";
import { buildRiverWaterRibbon } from "./riverRibbon.ts";
import { RiverSurfaceQuery } from "./riverSurface.ts";
import { riverFoamState, stampRiverWake } from "./riverFoam.ts";
import { riverObstacle } from "./riverObstacles.ts";

function reach(reverse: boolean, heightAt: (x: number, z: number) => number = () => -2) {
  const spline: ForgeLandscapeSpline = {
    id: "reach",
    points: (reverse ? [24, 0] : [0, 24]).map((x, i) => ({ id: String(i), position: [x, 0, 0], width: 4, falloff: 0 })),
    segments: [{ id: "s", startPointId: "0", endPointId: "1" }],
  };
  return buildRiverWaterRibbon(spline, { surfaceLevel: 0, widthScale: 1, sampleSpacing: 1, heightAt });
}

test("a shoal sheds foam only into its own wet lane, stopped by a dry bar", () => {
  const ribbon = reach(false, (x, z) => Math.abs(z) > 1 ? -2 : x === 5 ? -0.23 : x === 13 ? 0.1 : -1);
  const state = riverFoamState(ribbon);
  const trail = (x: number, z = 0) => state[ribbon.travel.findIndex((d, i) => d === x && ribbon.lateralOffsets[i] === z) * 4 + 3];
  expect(trail(5)).toBeGreaterThan(0.5);
  expect(trail(7)).toBeGreaterThan(trail(11)!);
  expect(trail(11)).toBeGreaterThan(0);
  expect(trail(7, 2)).toBe(0);
  expect(trail(14)).toBe(0);
});

test("a rotated pier piles water upstream and sheds a diverging V downstream in either direction", () => {
  const pier = riverObstacle([-0.5, -1, -0.3], [0.5, 1, 0.3], [0, 0, 1, 0, 0, 1, 0, 0, -1, 0, 0, 0, 10, 0, 0, 1], false)!;
  for (const sign of [1, -1]) {
    const query = new RiverSurfaceQuery(reach(sign < 0).surface);
    const data = new Uint8Array(128 * 128 * 2);
    const at = (down: number, side: number, channel: number) => data[2 * ((64 + side) * 128 + 64 + sign * down) + channel]!;
    for (const offset of [-2, 2, 0]) {
      stampRiverWake(data, 128, 0.125, 10 - 8.0625, -8.0625, query,
        { ...pier, bottom: pier.bottom + offset, top: pier.top + offset });
      if (offset) expect(data.some(Boolean)).toBe(false);
    }
    expect(at(-3, 0, 0)).toBeGreaterThan(at(3, 0, 0));
    expect(at(-16, 8, 1)).toBe(0);
    expect(at(16, 8, 1)).toBeGreaterThan(at(16, 0, 1));
    expect(at(16, -8, 1)).toBe(at(16, 8, 1));
    expect(at(40, 13, 1)).toBe(0);
  }
});
