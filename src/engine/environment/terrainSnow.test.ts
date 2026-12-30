import assert from "node:assert/strict";
import { test } from "vitest";
import { WORLD_ENVIRONMENT_DEFAULTS } from "./worldEnvironment.ts";
import { terrainSnowDriftDepth, terrainSnowShare, terrainSnowSlope } from "./terrainSnow.ts";

const settings = WORLD_ENVIRONMENT_DEFAULTS.surface;
const ground = { position: [4, 0, 5] as const, normalY: 1, snowAccept: 1 };

test("terrain snow: patches respect terrain acceptance, slope and altitude", () => {
  assert.equal(terrainSnowShare(0, settings, ground), 0);
  assert.ok(terrainSnowShare(.5, settings, ground) > 0);
  assert.equal(terrainSnowShare(1, { ...settings, snowSpread: .5 }, ground), terrainSnowShare(.5, settings, ground));
  assert.equal(terrainSnowShare(1, { ...settings, snowSpread: 0 }, ground), 0);
  assert.equal(terrainSnowShare(1, settings, ground), 1);
  assert.equal(terrainSnowShare(1, settings, { ...ground, snowAccept: 0.25 }), 0.25);
  assert.equal(terrainSnowShare(1, settings, { ...ground, normalY: 0.1 }), 0);
  assert.equal(terrainSnowShare(1, { ...settings, snowMinAltitude: 2 }, ground), 0);
});

test("the slope taps measure divergence per metre and fade to zero at the seam", () => {
  let taps = 0;
  const sample = (edge: number) => terrainSnowSlope(0, 0, edge, 2, (x, z) => {
    taps++;
    return [-.04 * x, -.02 * z];
  });
  assert.equal(sample(0).hollow, 0);
  assert.equal(taps, 1);
  assert.ok(Math.abs(sample(2).hollow - .3) < 1e-12);
  assert.equal(taps, 6);
  assert.ok(Math.abs(sample(.75).hollow - .15) < 1e-12);
});

test("terrain snow: drifts grow in proportion to depth and flatten as snow melts", () => {
  const sample = (depth: number) => Array.from({ length: 64 }, (_, x) => terrainSnowDriftDepth(depth, x, 7));
  const drift = sample(.4);
  assert.ok(Math.min(...drift) > .33 && Math.min(...drift) < .37);
  assert.ok(Math.max(...drift) < .47 && Math.max(...drift) > .43);
  assert.ok(drift.slice(1).every((rise, i) => Math.abs(rise - drift[i]!) < .048));
  assert.ok(sample(1.6).every((rise, i) => Math.abs(rise - 4 * drift[i]!) < 1e-9));
  assert.ok(sample(.01).every((rise) => rise >= .008 && rise <= .012));
  assert.ok(sample(0).every((rise) => rise === 0));
});
