import assert from "node:assert/strict";
import { test } from "vitest";
import { sampleSnowSurface, snowCoverDepth, snowRutLimit, SNOW_WATER_DEPTH, terrainSnowDriftDepth } from "./snowSurface.ts";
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

test("full cover keeps the exact drift, acceptance, exposure and water product", () => {
  for (const [x, z] of [[0, 0], [4, 5], [-17, 8]] as const) {
    const sample = sampleSnowSurface(state, settings, {
      ...point, position: [x, 3, z], open: .6, waterDepth: SNOW_WATER_DEPTH / 2, hollow: .8,
    });
    const expected = terrainSnowDriftDepth(state.snowDepth, x, z) * .75 * .6 * .5;
    assert.equal(sample.depth, expected);
    assert.equal(sample.top, 3 + expected);
  }
});

test("neighbouring patches rise independently and hollows gather snow before flat ground", () => {
  const at = (x: number, hollow = 0) => sampleSnowSurface({ ...state, snowCoverage: .4 }, settings,
    { ...point, position: [x, 3, 0], hollow });
  assert.equal(at(2).top, 3);
  assert.ok(at(4).top > 3);
  assert.ok(at(2, 1).top > 3);
  for (const snowDepth of [.01, .4, 2]) {
    const pack = { ...state, snowDepth };
    const spread = { ...settings, snowSpread: .5 };
    assert.equal(snowCoverDepth(pack, .5), snowDepth);
    assert.equal(snowCoverDepth(pack, 0), 0);
    assert.equal(sampleSnowSurface(pack, spread, { ...point, position: [0, 0, 0] }).depth, 0);
    assert.ok(sampleSnowSurface(pack, spread, { ...point, position: [4, 0, 0] }).depth > 0);
  }
});
