import assert from "node:assert/strict";
import { test } from "vitest";
import { sampleSnowSurface, snowCoverDepth, snowRutLimit, SNOW_PATCH_FOOT, SNOW_PATCH_RIM, SNOW_WATER_DEPTH, terrainSnowDriftDepth } from "./snowSurface.ts";
import { SNOW_PATCH_BAND } from "./surfaceResponse.ts";
import { WORLD_ENVIRONMENT_DEFAULTS } from "./worldEnvironment.ts";

const settings = WORLD_ENVIRONMENT_DEFAULTS.surface;
const state = { snowCoverage: 1, snowDepth: 0.2 };
const point = { position: [4, 0, 5] as const, normalY: 1, snowAccept: 0.75 };

test("partial cover meets bare ground tangentially and rejoins the bank at its original slope", () => {
  // A full hollow starts gathering snow at zero coverage. Invert smoothstep
  // to probe either side of the rim without depending on the noise field.
  const depth = (rise: number) => {
    const patch = SNOW_PATCH_RIM + rise * (1 - SNOW_PATCH_RIM);
    const snowCoverage = SNOW_PATCH_BAND * (.5 - Math.sin(Math.asin(1 - 2 * patch) / 3));
    return sampleSnowSurface({ snowCoverage, snowDepth: 1 }, { ...settings, snowSpread: 1 },
      { position: [0, 0, 0], normalY: 1, snowAccept: 1, hollow: 1 }).depth;
  };
  const h = 1e-5;
  assert.equal(depth(-h), 0);
  assert.ok(depth(h) > 0 && depth(h) / h < .001);
  const join = SNOW_PATCH_FOOT;
  assert.ok(Math.abs(depth(join) - join) < 1e-10);
  for (const step of [-h, h]) assert.ok(Math.abs((depth(join + step) - depth(join)) / step - 1) < .001);
  assert.ok(Math.abs(depth(.8) - .8) < 1e-10);
});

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

test("road snow builds an even film before reaching the ground's full depth", () => {
  const grid = Array.from({ length: 40 * 40 }, (_, i) => ({
    ...point, position: [i % 40, 0, Math.floor(i / 40)] as const,
  }));
  let previous = grid.map(() => 0);
  const spread = (depths: readonly number[]) => Math.max(...depths) - Math.min(...depths);

  for (let step = 0; step <= 10; step++) {
    const snowCoverage = step / 10;
    const depthAt = (point: typeof grid[number], road?: number) => sampleSnowSurface({ ...state, snowCoverage }, settings,
      road === undefined ? point : { ...point, road }).depth;
    const ground = grid.map((point) => {
      const depth = depthAt(point, 0);
      assert.equal(depth, depthAt(point));
      return depth;
    });
    const road = grid.map((point, i) => {
      const depth = depthAt(point, 1);
      assert.ok(depth >= previous[i]!);
      if (snowCoverage === 1) assert.equal(depth, ground[i]);
      return depth;
    });

    if (snowCoverage >= 0.4 && snowCoverage <= 0.7) {
      assert.ok(spread(road) < (2 / 3) * spread(ground), `depth spread at coverage ${snowCoverage}`);
    }
    if (snowCoverage === 0.6) assert.ok(Math.min(...road) > 0);
    previous = road;
  }
});
