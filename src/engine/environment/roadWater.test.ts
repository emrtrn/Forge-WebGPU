import { expect, test } from "vitest";
import { meltLineWet, pavedLook, ROAD_MELT_WATER, ROAD_WATER, ROAD_WET, roadMeltWater, roadSheen, roadWater } from "./roadWater.ts";
import { surfaceWeatherAt, weatheredLook } from "./surfaceResponse.ts";
import { WORLD_ENVIRONMENT_DEFAULTS } from "./worldEnvironment.ts";

const side = { inner: 3.25, low: 3.55, kerb: 3.7, walk: 5.5, foot: 1 };
const street = [side, side] as const;
const rain = { wetness: 1, puddleFill: 1, snowCoverage: 0 };
const pattern = { patchSize: 1.5, puddleCore: .5 };

test("bare paving darkens and takes a sheen even between wet patches", () => {
  for (const wet of [0, .2, ROAD_WET.glossFrom]) expect(roadSheen(wet, 0)).toBe(0);
  for (const snow of [ROAD_WATER.evenSnow, 1]) expect(roadSheen(1, snow)).toBe(0);
  let last = 0;
  for (const wet of [.5, .65, .8, 1]) {
    const sheen = roadSheen(wet, 0);
    expect(sheen).toBeGreaterThan(last);
    last = sheen;
  }
  expect(last).toBe(ROAD_WET.gloss);

  const look = { color: [.3, .25, .2], roughness: .8, metalness: 0 } as const;
  const white = [1, 1, 1] as const;
  const dry = { wet: 0, snow: 0 }, wet = { wet: 1, snow: 0 };
  const snowy = { wet: 1, snow: .3, patch: .6, pool: .2 };
  expect(pavedLook(look, dry, .5, white, 0)).toEqual(weatheredLook(look, dry, .5, white));
  expect(pavedLook(look, snowy, .5, white, ROAD_WATER.evenSnow)).toEqual(weatheredLook(look, snowy, .5, white));
  const paved = pavedLook(look, wet, .5, white, 0), base = weatheredLook(look, wet, .5, white);
  expect(paved.color[0]).toBeLessThan(base.color[0]);
  expect(paved.roughness).toBeLessThan(base.roughness);
});

test("wheel lines shine through thaw, stay damp and then dry", () => {
  const melt = roadMeltWater({ puddleFill: .1, meltWater: 1 }, 0, 1);
  expect(melt.fill).toBe(ROAD_MELT_WATER.pool);
  const shine = roadSheen(meltLineWet(1, 1), 1, { ...melt, line: 1 });
  expect(shine).toBe(roadSheen(1, 0, { ...melt, line: 1 }));
  expect(shine).toBeGreaterThan(10 * roadSheen(1, 1, { ...melt, line: 0 }));
  const damp = meltLineWet(1, .5);
  expect(damp).toBe(ROAD_MELT_WATER.damp);
  expect(roadSheen(damp, 0)).toBeLessThan(shine * .3);
  expect(meltLineWet(1, .1)).toBeLessThan(damp);
  expect(meltLineWet(1, 0)).toBe(0);
  expect(roadMeltWater({ ...rain, meltWater: 1 }, 1, 1).lines).toBe(0);
  expect(roadMeltWater({ ...rain, meltWater: 1 }, 0, 0).lines).toBe(0);
});

test("zero melt leaves rain, drying, first snow and deep snow unchanged", () => {
  const look = { color: [.3, .25, .2], roughness: .8, metalness: 0 } as const;
  const white = [1, 1, 1] as const;
  for (const [wet, snow] of [[1, 0], [.6, 0], [.8, .05], [1, 1]] as const) {
    const melt = roadMeltWater({ puddleFill: .4, meltWater: 0 }, wet === 1 && !snow ? 1 : 0, 1);
    expect(melt).toEqual({ water: 0, lines: 0, fill: .4 });
    for (const line of [0, 1]) {
      expect(roadSheen(wet, snow, { ...melt, line })).toBe(roadSheen(wet, snow));
      expect(pavedLook(look, { wet, snow }, .5, white, snow, undefined, { ...melt, line }))
        .toEqual(pavedLook(look, { wet, snow }, .5, white, snow));
    }
  }
});

test.each([.2, 1])("over 2 km the gutter holds more water than the crown, kerb or walk at spread %s", wetSpread => {
  const mean = (across: number) => {
    let sum = 0;
    for (let along = 0; along < 2000; along += .5) {
      sum += roadWater(street, { across, along }, rain, { ...pattern, wetSpread }).puddle;
    }
    return sum / 4000;
  };
  const crown = mean(0), gutter = mean(3.4), kerb = mean(3.6), walk = mean(4.5);
  expect(gutter).toBeGreaterThan(Math.max(crown, kerb, walk));
  expect(crown).toBeLessThan(.01);
  expect(kerb).toBe(0);
  if (wetSpread === 1) expect(walk).toBeGreaterThan(0);
});

test("filling only adds water and a puddle stays within its patch", () => {
  for (const across of [0, -3, -3.4, 3.6, 4.5]) {
    const point = { across, along: 43, cavity: .6, ny: .997 };
    let patch = 0, puddle = 0;
    for (let i = 0; i <= 20; i++) {
      const next = roadWater(street, point, { ...rain, puddleFill: i / 20 }, pattern);
      expect(next.patch).toBeGreaterThanOrEqual(patch);
      expect(next.puddle).toBeGreaterThanOrEqual(puddle);
      expect(next.puddle).toBeLessThanOrEqual(next.patch);
      ({ patch, puddle } = next);
    }
    expect(roadWater(street, point, rain, { ...pattern, puddleCore: 0 }).puddle).toBe(0);
  }
});

test("the crown dries first between shared endpoints and snow keeps the film even", () => {
  const film = (across: number, wetness: number, snowCoverage = 0) => {
    const water = roadWater(street, { across, along: 20 }, { wetness, snowCoverage, puddleFill: 0 }, pattern);
    return surfaceWeatherAt({ wetness: water.film, patches: water.patch, puddles: water.puddle, snowCoverage },
      { position: [across, 0, 20], normal: [0, 1, 0], covered: 0 }, null, WORLD_ENVIRONMENT_DEFAULTS.surface).wet;
  };
  for (const x of [0, 3.4, 3.6, 4.5]) {
    expect(film(x, 0)).toBe(0);
    expect(film(x, 1)).toBe(1);
    expect(film(x, .5, .12)).toBe(.5);
  }
  expect(film(0, .5)).toBeLessThan(film(3.4, .5));
});
