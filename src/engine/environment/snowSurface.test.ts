import assert from "node:assert/strict";
import { test } from "vitest";
import { sampleSnowSurface, snowRutLimit, SNOW_WATER_DEPTH } from "./snowSurface.ts";
import { WORLD_ENVIRONMENT_DEFAULTS } from "./worldEnvironment.ts";

const settings = WORLD_ENVIRONMENT_DEFAULTS.surface;
const state = { snowCoverage: 1, snowDepth: 0.2 };
const point = { position: [4, 0, 5] as const, normalY: 1, snowAccept: 0.75 };

test("equal snow preserves the height of each surface relative to the ground", () => {
  const ground = sampleSnowSurface(state, settings, point);
  assert.ok(ground.depth > 0);
  assert.equal(ground.share, point.snowAccept);
  assert.ok(snowRutLimit(ground.depth) < ground.depth);
  for (const y of [0, 0.15, 0.30, 0.60]) {
    const sample = sampleSnowSurface(state, settings, { ...point, position: [4, y, 5] });
    assert.equal(sample.depth, ground.depth);
    assert.equal(sample.top, ground.top + y);
  }
});

test("shelter blocks snow and water fades it to zero", () => {
  const dry = sampleSnowSurface(state, settings, point);
  assert.equal(sampleSnowSurface(state, settings, { ...point, open: 0 }).depth, 0);
  assert.equal(sampleSnowSurface(state, settings, { ...point, waterDepth: 1 }).depth, 0);
  assert.equal(sampleSnowSurface(state, settings, { ...point, waterDepth: SNOW_WATER_DEPTH / 2 }).depth, dry.depth / 2);
});

test("partial cover leaves the top at the base height", () => {
  const sample = sampleSnowSurface({ ...state, snowCoverage: 0.99 }, settings, { ...point, position: [4, 3, 5] });
  assert.equal(sample.depth, 0);
  assert.equal(sample.top, 3);
});
