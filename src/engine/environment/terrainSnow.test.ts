import assert from "node:assert/strict";
import { test } from "vitest";
import { WORLD_ENVIRONMENT_DEFAULTS } from "./worldEnvironment.ts";
import { terrainSnowDriftDepth, terrainSnowShare } from "./terrainSnow.ts";

const settings = WORLD_ENVIRONMENT_DEFAULTS.surface;
const ground = { position: [4, 0, 5] as const, normalY: 1, snowAccept: 1 };

test("terrain snow: displacement waits for full cover and the share respects terrain acceptance", () => {
  assert.equal(terrainSnowShare(0, settings, ground), 0);
  assert.equal(terrainSnowShare(.99, settings, ground), 0);
  assert.equal(terrainSnowShare(1, { ...settings, snowSpread: .99 }, ground), 0);
  assert.equal(terrainSnowShare(1, { ...settings, snowSpread: 0 }, ground), 0);
  assert.equal(terrainSnowShare(1, settings, ground), 1);
  assert.equal(terrainSnowShare(1, settings, { ...ground, snowAccept: 0.25 }), 0.25);
  assert.equal(terrainSnowShare(1, settings, { ...ground, normalY: 0.1 }), 0);
  assert.equal(terrainSnowShare(1, { ...settings, snowMinAltitude: 2 }, ground), 0);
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
