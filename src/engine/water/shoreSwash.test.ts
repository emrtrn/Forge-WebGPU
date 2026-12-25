import { expect, test } from "vitest";
import { lakeWaveParameters } from "./lakeWaves.ts";
import { causticSway, lakeSwayComponents, oceanSwayComponents, SHORE_LINE_SHIFT, shoreLineBand, swashAge, swashReach, swashUncoverCycle, SWASH_UPRUSH } from "./shoreSwash.ts";

test("the swash front slows to a stop at full retreat and at the run-up top", () => {
  for (const top of [0, 0.4, 1]) {
    expect(swashReach(0, top)).toBeCloseTo(-1, 9);
    expect(swashReach(1, top)).toBeCloseTo(-1, 9);
    expect(swashReach(SWASH_UPRUSH, top)).toBeCloseTo(top, 9);
    const step = 1e-4;
    for (const [cycle, extreme] of [[step, -1], [1 - step, -1], [SWASH_UPRUSH - step, top], [SWASH_UPRUSH + step, top]] as const) {
      expect(Math.abs(swashReach(cycle, top) - extreme) / step).toBeLessThan(0.005);
    }
    for (let c = 0; c < 1; c += 0.01) {
      const reach = swashReach(c, top);
      expect(reach).toBeGreaterThanOrEqual(-1 - 1e-9);
      expect(reach).toBeLessThanOrEqual(top + 1e-9);
    }
  }
});

test("the backwash uncovers each point exactly where the front passes it", () => {
  for (const top of [0.2, 1]) {
    for (let s = -1; s <= top; s += 0.05) {
      const cycle = swashUncoverCycle(s, top)!;
      expect(cycle).toBeGreaterThanOrEqual(SWASH_UPRUSH);
      expect(swashReach(cycle, top)).toBeCloseTo(s, 6);
    }
    expect(swashUncoverCycle(top + 0.01, top)).toBeNull();
  }
});

test("left foam ages from the backwash, carries over the wave boundary and resets when water covers it again", () => {
  const period = 5, s = 0.3, top = 0.8, nextTop = 0.6;
  expect(swashAge(s, SWASH_UPRUSH, top, 1, period)).toBe(0);
  const left = swashUncoverCycle(s, top)!;
  expect(swashAge(s, left + 0.1, top, 1, period)).toBeCloseTo(0.1 * period, 9);
  // The next wave starts: the same foam keeps ageing until its uprush reaches s.
  const before = swashAge(s, 1 - 1e-6, top, 1, period), after = swashAge(s, 1e-6, nextTop, top, period);
  expect(after).toBeCloseTo(before, 4);
  expect(swashAge(s, SWASH_UPRUSH * 0.9, nextTop, top, period)).toBe(0);
  // Above this wave's top the previous wave's foam still fades; above both no swash ever came.
  expect(swashAge(0.7, 0.9, nextTop, top, period)).toBeGreaterThan(0);
  expect(swashAge(0.9, 0.9, nextTop, top, period)).toBe(Infinity);
});

test("caustics swing back and forth with the surface waves instead of drifting one way", () => {
  const waves = lakeWaveParameters({ surfaceWavesEnabled: true, surfaceWaveHeight: 0.02, surfaceWaveLength: 12,
    surfaceWavePeriod: 5, surfaceWaveDirection: 30, surfaceWaveShoreDepth: 0.5 }, 3, -7);
  for (const components of [lakeSwayComponents(waves), oceanSwayComponents(9, 20, 345)]) {
    // Lake: ten periods (lakeWaveTime); ocean: swell at 0.64 of the peak, 25 wind periods = 16 swell periods.
    const common = components.length === 3 ? 50 : 2 * Math.PI / components[0]![2] * 25;
    let sumX = 0, sumZ = 0;
    const steps = 4000;
    for (let i = 0; i < steps; i++) {
      const [x, z, height] = causticSway(4, 2, i * common / steps, components, 0.2);
      expect(Math.hypot(x, z)).toBeLessThanOrEqual(0.2 + 1e-9);
      expect(Math.abs(height)).toBeLessThanOrEqual(1 + 1e-9);
      sumX += x; sumZ += z;
    }
    expect(Math.abs(sumX / steps)).toBeLessThan(0.01);
    expect(Math.abs(sumZ / steps)).toBeLessThan(0.01);
  }
  const now = causticSway(1, 1, 3, lakeSwayComponents(waves), 0.2), later = causticSway(1, 1, 53, lakeSwayComponents(waves), 0.2);
  now.forEach((value, i) => expect(later[i]).toBeCloseTo(value, 6));
});

test("a lake's bays move the film and the water's edge together", () => {
  const retreat = 0.06;
  for (const bay of [0, 0.3, 0.7, 1]) {
    // The water ends where its depth equals the backwash plus the bay (swashWater); the film's front is at s = reach.
    for (const reach of [-1, -0.6, -0.1]) {
      const depth = -reach * retreat + bay * SHORE_LINE_SHIFT;
      expect(shoreLineBand(-depth, bay, retreat)).toBeCloseTo(reach, 9);
    }
    // Once the front is past the still line, the ground the bay leaves without water is under the film.
    expect(shoreLineBand(-bay * SHORE_LINE_SHIFT - 1e-9, bay, retreat)).toBeLessThanOrEqual(0);
    let last = -Infinity;
    for (let below = -0.2; below <= 1; below += 0.001) {
      const s = shoreLineBand(below, bay, retreat);
      expect(s).toBeGreaterThan(last);
      last = s;
    }
    expect(shoreLineBand(0, bay, retreat)).toBeCloseTo(shoreLineBand(-1e-12, bay, retreat), 6);
  }
  // Half the bays climb further than before, half less: the run-up keeps its mean.
  expect(shoreLineBand(0.8, 0.5, retreat)).toBeCloseTo(0.8, 9);
});
