import assert from "node:assert/strict";
import { test } from "vitest";
import type { ForgeLandscapeSpline } from "../terrain/landscape.ts";
import { buildRiverWaterRibbon, RIVER_BANK_REACH } from "./riverRibbon.ts";
import { RiverSurfaceQuery } from "./riverSurface.ts";

const spline: ForgeLandscapeSpline = {
  id: "river",
  points: [0, 20, 40].map((x, i) => ({ id: `p${i}`, position: [x, 2, 0], width: 4, falloff: 0 })),
  segments: [0, 1].map(i => ({ id: `s${i}`, startPointId: `p${i}`, endPointId: `p${i + 1}` })),
};
const options = { surfaceLevel: 2, widthScale: 1, sampleSpacing: 1 };
const water = (heightAt: (x: number, z: number) => number | null, inlet = false) =>
  new RiverSurfaceQuery(buildRiverWaterRibbon(spline, { ...options, heightAt, inlet }).surface);

test("water that is still deep at its authored width runs on to each bank on its own", () => {
  // Ground meets the water at z = -5.5 and z = 7.
  const river = water((_, z) => z < 0 ? -z - 3.5 : z - 5);
  for (const x of [1, 19, 39]) {
    for (const z of [-5.4, -4.5, 4.5, 6.9]) assert.ok(river.depthAt(x, z)! > 0, `dry at ${x},${z}`);
    for (const z of [-5.6, 7.1]) assert.equal(river.depthAt(x, z), null);
  }
});

test("without a bank in reach, or beside missing terrain, the authored width stays", () => {
  const far = 4 + RIVER_BANK_REACH + 1;
  const flat = water((_, z) => Math.abs(z) < far ? 0 : 3);
  const hole = water((_, z) => Math.abs(z) > 4.2 ? null : 0);
  for (const river of [flat, hole]) {
    assert.equal(river.depthAt(10, 3.9), 2);
    assert.equal(river.depthAt(10, 4.1), null);
  }
});

test("the last reach of an ocean inlet keeps the width the ocean is cut to", () => {
  const river = water((_, z) => Math.abs(z) < 6 ? 0 : 3, true);
  assert.ok(river.depthAt(10, 5));
  assert.equal(river.depthAt(30, 5), null);
  assert.equal(river.depthAt(30, 3.9), 2);
});
