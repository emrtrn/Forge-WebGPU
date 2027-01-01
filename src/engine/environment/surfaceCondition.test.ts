import { describe, expect, test } from "vitest";
import {
  advanceSurfaceCondition, MELT_WATER, SURFACE_CONDITION_RATES, type Precipitation, type SurfaceCondition,
} from "./surfaceCondition.ts";

const rates = SURFACE_CONDITION_RATES;
const empty = Object.freeze({ wetness: 0, puddleFill: 0, meltWater: 0, snowCoverage: 0, snowDepth: 0, freshSnow: 0, snowThaw: 0, snowAge: 0 });
const clear = { rain: 0, snow: 0 };
const rain = { rain: 1, snow: 0 };
const snow = { rain: 0, snow: 1 };

function expectSurface(actual: SurfaceCondition, wetness: number, puddleFill: number, snowCoverage: number, snowDepth: number) {
  expect(actual.wetness).toBeCloseTo(wetness, 9);
  expect(actual.puddleFill).toBeCloseTo(puddleFill, 9);
  expect(actual.snowCoverage).toBeCloseTo(snowCoverage, 9);
  expect(actual.snowDepth).toBeCloseTo(snowDepth, 9);
}

describe("surface condition", () => {
  test("rain fills puddles only after wetness reaches one", () => {
    expectSurface(advanceSurfaceCondition(empty, rain, rates, 5), .5, 0, 0, 0);
    expect(advanceSurfaceCondition(empty, rain, rates, 10)).toEqual({ ...empty, wetness: 1 });
    expectSurface(advanceSurfaceCondition(empty, rain, rates, 30), 1, .1, 0, 0);
    expect(advanceSurfaceCondition(empty, rain, rates, 300)).toEqual({ ...empty, wetness: 1, puddleFill: 1 });
  });

  test("wetness dries in 100 seconds, then full puddles take another 400 seconds", () => {
    const soaked = { ...empty, wetness: 1, puddleFill: 1 };
    expectSurface(advanceSurfaceCondition(soaked, clear, rates, 50), .5, 1, 0, 0);
    expect(advanceSurfaceCondition(soaked, clear, rates, 100)).toEqual({ ...empty, puddleFill: 1 });
    expectSurface(advanceSurfaceCondition(soaked, clear, rates, 200), 0, .75, 0, 0);
    expectSurface(advanceSurfaceCondition(soaked, clear, rates, 499), 0, .0025, 0, 0);
    expect(advanceSurfaceCondition(soaked, clear, rates, 500)).toEqual(empty);
  });

  test("snow grows and spreads together until each reaches its own cap", () => {
    expectSurface(advanceSurfaceCondition(empty, snow, rates, 50), 0, 0, .5, .05);
    expectSurface(advanceSurfaceCondition(empty, snow, rates, 100), 0, 0, 1, .1);
    expectSurface(advanceSurfaceCondition(empty, snow, rates, 200), 0, 0, 1, .2);
    expect(advanceSurfaceCondition(empty, snow, rates, 600)).toEqual({ ...empty, snowCoverage: 1, snowDepth: .4, freshSnow: 1 });

    const shallow = { ...rates, snowMaxDepth: .0125 };
    expectSurface(advanceSurfaceCondition(empty, snow, shallow, 75), 0, 0, .75, .0125);
    expectSurface(advanceSurfaceCondition(empty, snow, shallow, 120), 0, 0, 1, .0125);
    const damp = { ...empty, wetness: .4, puddleFill: .3 };
    expectSurface(advanceSurfaceCondition(damp, snow, rates, 50), .4, .3, .5, .05);
  });

  test("a fast depth rate raises no walls: patches stay low until they close, older deep snow waits for them", () => {
    const fast = { ...rates, snowAccumulationRate: .05, snowDepthRate: .05, snowMaxDepth: .5 };
    const halfway = advanceSurfaceCondition(empty, snow, fast, 10);
    expectSurface(halfway, 0, 0, .5, .075);
    expect(halfway.freshSnow).toBeCloseTo(.5);
    expect(advanceSurfaceCondition(halfway, snow, fast, 10).freshSnow).toBeCloseTo(1);
    expectSurface(advanceSurfaceCondition(empty, snow, fast, 22), 0, 0, 1, .25);
    const thawed = { ...empty, snowCoverage: .4, snowDepth: .12 };
    expectSurface(advanceSurfaceCondition(thawed, snow, fast, 6), 0, 0, .7, .12);
    expectSurface(advanceSurfaceCondition(thawed, snow, fast, 10), 0, 0, .9, .135);
    for (const start of [empty, thawed]) {
      let framed: SurfaceCondition = start;
      for (let i = 1; i <= 60 * 22; i++) {
        framed = advanceSurfaceCondition(framed, snow, fast, 1 / 60);
        if (i % 330 === 0) {
          const single = advanceSurfaceCondition(start, snow, fast, i / 60);
          expect(Math.abs(framed.snowCoverage - single.snowCoverage) + Math.abs(framed.snowDepth - single.snowDepth)).toBeLessThan(1e-7);
        }
      }
    }
  });

  test("shallow saved patches start melting immediately and can thicken again mid-melt", () => {
    const saved = { ...empty, snowCoverage: .5, snowDepth: .03 };
    const partial = advanceSurfaceCondition(saved, clear, rates, 20);
    expectSurface(partial, 1, 0, .4, .02);
    expectSurface(advanceSurfaceCondition(partial, snow, rates, 30), 1, 0, .7, .05);
    expectSurface(advanceSurfaceCondition(partial, clear, rates, 40), 1, .1, .2, 0);
  });

  test("equal melt times end together, then the meltwater dries in order", () => {
    const snowpack = { ...empty, snowDepth: .1, snowCoverage: 1 };
    expectSurface(advanceSurfaceCondition(snowpack, clear, rates, 10), .5, 0, .95, .095);
    expectSurface(advanceSurfaceCondition(snowpack, clear, rates, 100), 1, .2, .5, .05);
    const depthGone = advanceSurfaceCondition(snowpack, clear, rates, 200);
    expect(depthGone).toMatchObject({ snowDepth: 0, snowCoverage: 0 });
    expectSurface(depthGone, 1, .45, 0, 0);
    expectSurface(advanceSurfaceCondition(snowpack, clear, rates, 250), .5, .45, 0, 0);
    expectSurface(advanceSurfaceCondition(snowpack, clear, rates, 400), 0, .2, 0, 0);
    expect(advanceSurfaceCondition(snowpack, clear, rates, 480)).toEqual(empty);
  });

  test("road water rises during thaw and dries at half speed past the last snow", () => {
    const start = { ...empty, snowCoverage: .15, snowDepth: .015, wetness: .5 };
    const after = (seconds: number) => advanceSurfaceCondition(start, clear, rates, seconds);
    expect(after(5).meltWater).toBeCloseTo(.75, 9);
    expect(after(30)).toMatchObject({ snowCoverage: 0, wetness: 1, meltWater: 1 });
    expect(after(130)).toMatchObject({ wetness: 0, meltWater: .5 });
    expect(after(230).meltWater).toBe(0);
    let framed: SurfaceCondition = start;
    for (let i = 0; i < 130 * 60; i++) framed = advanceSurfaceCondition(framed, clear, rates, 1 / 60);
    expect(framed.meltWater).toBeCloseTo(after(130).meltWater, 9);
    expect(advanceSurfaceCondition({ ...empty, meltWater: .5 }, snow, rates, 20).meltWater).toBeCloseTo(.4);
  });

  test("rain replaces road water without changing wetness or puddles", () => {
    for (const seconds of [5, 30, 100]) {
      const plain = advanceSurfaceCondition(empty, rain, rates, seconds);
      const thawed = advanceSurfaceCondition({ ...empty, meltWater: .25 }, rain, rates, seconds);
      expect(plain.meltWater).toBe(0);
      expect(thawed.meltWater).toBeCloseTo(Math.max(0, .25 - seconds * rates.puddleFillRate), 9);
      expect(thawed.wetness).toBe(plain.wetness);
      expect(thawed.puddleFill).toBe(plain.puddleFill);
    }
  });

  test("full rain triples clear-weather melt and equal rain and snow hold the snow", () => {
    const snowpack = { ...empty, snowDepth: .2, snowCoverage: 1 };
    expectSurface(advanceSurfaceCondition(snowpack, clear, rates, 100), 1, .2, 1, .15);
    expectSurface(advanceSurfaceCondition(snowpack, rain, rates, 100), 1, .45, .5, .05);
    expectSurface(advanceSurfaceCondition(snowpack, { rain: 1, snow: 1 }, rates, 5), .5, 0, 1, .2);
  });

  test("rain still wets the surface when mixed precipitation adds snow", () => {
    expectSurface(advanceSurfaceCondition(empty, { rain: .25, snow: .75 }, rates, 50), 1, .0125, .25, .025);
  });

  test("zero water rates hold their directions and prevent the following stage when applicable", () => {
    const damp = { ...empty, wetness: .5, puddleFill: .5 };
    const wet = { ...damp, wetness: 1 };
    const puddles = { ...damp, wetness: 0 };
    expect(advanceSurfaceCondition(damp, rain, { ...rates, wettingRate: 0 }, 600)).toBe(damp);
    expect(advanceSurfaceCondition(wet, rain, { ...rates, puddleFillRate: 0 }, 600)).toBe(wet);
    expect(advanceSurfaceCondition(damp, clear, { ...rates, dryingRate: 0 }, 600)).toBe(damp);
    expect(advanceSurfaceCondition(puddles, clear, { ...rates, puddleDrainRate: 0 }, 600)).toBe(puddles);
  });

  test("zero snow rates hold their directions, and frozen depth blocks coverage melt", () => {
    const snowpack = { ...empty, snowDepth: .05, snowCoverage: 1 };
    expect(advanceSurfaceCondition(empty, snow, { ...rates, snowAccumulationRate: 0 }, 600)).toBe(empty);
    expectSurface(advanceSurfaceCondition(snowpack, snow, { ...rates, snowAccumulationRate: 0 }, 100), 0, 0, 1, .15);
    expectSurface(advanceSurfaceCondition(empty, snow, { ...rates, snowDepthRate: 0 }, 600), 0, 0, 1, 0);
    expect(advanceSurfaceCondition(snowpack, clear, { ...rates, snowDepthMeltRate: 0, snowAgingRate: 0 }, 600)).toBe(snowpack);
    expectSurface(advanceSurfaceCondition(snowpack, clear, { ...rates, snowMeltRate: 0 }, 210), 0, .175, 1, 0);
  });

  test.each([30, 60, 144])("%i Hz agrees with a single step for each phase of the weather script", hz => {
    const phases: ReadonlyArray<readonly [Precipitation, number]> = [
      [clear, 80], [snow, 400], [{ rain: .6, snow: .4 }, 120], [rain, 100], [clear, 1500],
    ];
    let single: SurfaceCondition = { ...empty, wetness: .6, puddleFill: .7 };
    let framed = single;
    for (const [precipitation, seconds] of phases) {
      single = advanceSurfaceCondition(single, precipitation, rates, seconds);
      for (let frame = 0; frame < seconds * hz; frame++) {
        framed = advanceSurfaceCondition(framed, precipitation, rates, 1 / hz);
      }
      expectSurface(framed, single.wetness, single.puddleFill, single.snowCoverage, single.snowDepth);
    }
    expect(single).toEqual(empty);
    expect(framed).toEqual(empty);

    const lightSnow = { rain: 0, snow: .5 };
    single = advanceSurfaceCondition(empty, lightSnow, rates, 600);
    framed = empty;
    for (let frame = 0; frame < 600 * hz; frame++) {
      framed = advanceSurfaceCondition(framed, lightSnow, rates, 1 / hz);
    }
    expectSurface(single, 0, 0, 1, .3);
    expectSurface(framed, 0, 0, 1, .3);
    for (const seconds of [400, 75, 125]) {
      single = advanceSurfaceCondition(single, clear, rates, seconds);
      for (let frame = 0; frame < seconds * hz; frame++) framed = advanceSurfaceCondition(framed, clear, rates, 1 / hz);
      expectSurface(framed, single.wetness, single.puddleFill, single.snowCoverage, single.snowDepth);
    }
    expect(framed).toMatchObject({ snowDepth: 0, snowCoverage: 0 });
  });

  test("invalid inputs are sanitized and frozen state is reused only when unchanged", () => {
    const damp = Object.freeze({ ...empty, wetness: .25 });
    for (const seconds of [NaN, -1, 0, Infinity]) {
      expect(advanceSurfaceCondition(damp, rain, rates, seconds)).toBe(damp);
    }
    expect(advanceSurfaceCondition(empty, { rain: NaN, snow: Infinity }, rates, 60)).toBe(empty);
    expectSurface(advanceSurfaceCondition(damp, { rain: NaN, snow: -1 }, rates, 10), .15, 0, 0, 0);
    expect(advanceSurfaceCondition(damp, rain, { ...rates, wettingRate: -1 }, 60)).toBe(damp);
    expect(advanceSurfaceCondition(damp, clear, { ...rates, dryingRate: Infinity }, 60)).toBe(damp);
    const changed = advanceSurfaceCondition(damp, { rain: 2, snow: NaN }, rates, 2);
    expect(changed).not.toBe(damp);
    expectSurface(changed, .45, 0, 0, 0);
    expect(damp).toEqual({ ...empty, wetness: .25 });
  });

  test("lowering the depth cap holds excess depth until it melts", () => {
    const snowpack = { ...empty, snowDepth: .3, snowCoverage: 1 };
    const lower = { ...rates, snowMaxDepth: .1 };
    expectSurface(advanceSurfaceCondition(snowpack, snow, lower, 100), 0, 0, 1, .3);
    const partlyMelted = advanceSurfaceCondition(snowpack, clear, lower, 100);
    expectSurface(partlyMelted, 1, .2, 1, .25);
    const belowCap = advanceSurfaceCondition(partlyMelted, clear, lower, 350);
    expectSurface(belowCap, 1, 1, .75, .075);
    expect(advanceSurfaceCondition(belowCap, snow, lower, 100).snowDepth).toBe(.1);
  });

  test("HV-05: after rain, full puddles hold until the surface dries, then drain", () => {
    const rainSeconds = 1 / rates.wettingRate + 1 / rates.puddleFillRate;
    const soaked = advanceSurfaceCondition(empty, rain, rates, rainSeconds);
    expect(soaked).toEqual({ ...empty, wetness: 1, puddleFill: 1 });
    const afterRain = (seconds: number) => advanceSurfaceCondition(soaked, clear, rates, seconds);
    const dryAt = 1 / rates.dryingRate;
    const drainedAt = dryAt + 1 / rates.puddleDrainRate;

    expect(rates.puddleDrainRate).toBeLessThan(rates.dryingRate);
    expectSurface(afterRain(dryAt - 1), rates.dryingRate, 1, 0, 0);
    expect(afterRain(dryAt)).toEqual({ ...empty, puddleFill: 1 });
    expectSurface(afterRain(dryAt + 1), 0, 1 - rates.puddleDrainRate, 0, 0);
    expectSurface(afterRain(drainedAt - 1), 0, rates.puddleDrainRate, 0, 0);
    expect(afterRain(drainedAt)).toEqual(empty);
  });

  test("HV-05: deep snow holds its coverage until the final melt, then the water drains", () => {
    const snowSeconds = 1 / rates.snowAccumulationRate;
    const depth = rates.snowDepthRate * (snowSeconds + 50);
    const pack = advanceSurfaceCondition(empty, snow, rates, snowSeconds + 50);
    expectSurface(pack, 0, 0, 1, depth);
    const afterSnow = (seconds: number) => advanceSurfaceCondition(pack, clear, rates, seconds);
    const coverGoneAt = depth / rates.snowDepthMeltRate;
    const startsAt = coverGoneAt - 1 / rates.snowMeltRate;
    const soakedAt = 1 / (MELT_WATER * rates.wettingRate);
    const puddlesAtThaw = (coverGoneAt - soakedAt) * MELT_WATER * rates.puddleFillRate;
    const dryAt = coverGoneAt + 1 / rates.dryingRate;
    const drainedAt = dryAt + puddlesAtThaw / rates.puddleDrainRate;

    expectSurface(afterSnow(startsAt), 1, .2, 1, .1);
    expectSurface(afterSnow(startsAt + 1), 1, .2025, .995, .0995);
    expect(afterSnow(coverGoneAt - 1).snowDepth).toBeCloseTo(rates.snowDepthMeltRate, 9);
    expect(afterSnow(coverGoneAt - 1).snowCoverage).toBeCloseTo(rates.snowMeltRate, 9);
    expectSurface(afterSnow(coverGoneAt), 1, puddlesAtThaw, 0, 0);
    expectSurface(afterSnow(dryAt - 1), rates.dryingRate, puddlesAtThaw, 0, 0);
    expectSurface(afterSnow(dryAt), 0, puddlesAtThaw, 0, 0);
    expectSurface(afterSnow(drainedAt - 1), 0, rates.puddleDrainRate, 0, 0);
    expect(afterSnow(drainedAt)).toEqual(empty);
  });

  test("new snow buries tracks even at the depth limit, then traffic clears them and melt opens them", () => {
    const capped = { ...rates, snowMaxDepth: .04 };
    expect(advanceSurfaceCondition(empty, { ...snow, snow: .3 }, capped, 100).freshSnow).toBe(0);
    const buried = advanceSurfaceCondition(empty, snow, capped, 100);
    expect(buried.freshSnow).toBe(1);
    const old = advanceSurfaceCondition(buried, clear, capped, 70, 0);
    expect(old).toMatchObject({ freshSnow: 0, snowAge: .28, snowThaw: 0 });
    const melting = advanceSurfaceCondition(old, rain, capped, 10);
    expect(melting.snowThaw).toBeCloseTo(.125);
    expect(advanceSurfaceCondition(melting, rain, capped, 100))
      .toMatchObject({ snowCoverage: 0, freshSnow: 0, snowAge: 0, snowThaw: 0 });
  });

  test.each([1, 30, 60, 144])("%i Hz stays within 1e-9 of one step per weather phase", hz => {
    const phases: ReadonlyArray<readonly [Precipitation, number]> = [
      [rain, 225], [clear, 165], [{ rain: .25, snow: .75 }, 79], [snow, 470], [clear, 25],
      [{ rain: .75, snow: .25 }, 40], [rain, 275], [clear, 160], [clear, 180], [clear, 400],
    ];
    let single: SurfaceCondition = empty;
    let framed = single;
    for (const [weather, seconds] of phases) {
      single = advanceSurfaceCondition(single, weather, rates, seconds);
      for (let frame = 0; frame < seconds * hz; frame++) {
        framed = advanceSurfaceCondition(framed, weather, rates, 1 / hz);
      }
      for (const key of ["wetness", "puddleFill", "meltWater", "snowCoverage", "snowDepth", "freshSnow", "snowThaw", "snowAge"] as const) {
        expect(Math.abs(framed[key] - single[key]) <= 1e-9, key).toBe(true);
      }
    }
    expect(single).toEqual(empty);
  });

  test.each([
    [NaN, 0, 0], [-2, 0, 0], [Infinity, 1, 0], [2, 1, 2],
  ])("repairs saved values of %s even when all active directions are stopped", (value, fraction, depth) => {
    const saved = Object.freeze({ ...empty, wetness: value, puddleFill: value, snowCoverage: value, snowDepth: value });
    const stopped = { ...rates, dryingRate: NaN, puddleDrainRate: -1, snowMeltRate: Infinity, snowDepthMeltRate: NaN, snowAgingRate: 0 };
    for (const seconds of [NaN, -1, 0, Infinity]) {
      expect(advanceSurfaceCondition(saved, clear, stopped, seconds)).toBe(saved);
    }
    const repaired = advanceSurfaceCondition(saved, clear, stopped, 1);
    expect(repaired).not.toBe(saved);
    expect(repaired).toEqual({ ...empty, wetness: fraction, puddleFill: fraction, snowCoverage: fraction, snowDepth: depth });
    expect(advanceSurfaceCondition(repaired, clear, stopped, 1)).toBe(repaired);
  });

  test("repairs the starting state before advancing with clamped precipitation", () => {
    const saved = { ...empty, wetness: 2, puddleFill: NaN, snowCoverage: -1, snowDepth: Infinity };
    expectSurface(advanceSurfaceCondition(saved, { rain: 3, snow: NaN }, rates, 1), 1, rates.puddleFillRate, 0, 0);
    expect(advanceSurfaceCondition(empty, { rain: -1, snow: 3 }, rates, 10))
      .toEqual(advanceSurfaceCondition(empty, snow, rates, 10));
  });
});
