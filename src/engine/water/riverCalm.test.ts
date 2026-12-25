import { expect, test } from "vitest";
import { riverCalm } from "./riverCalm.ts";
import { riverFoamState } from "./riverFoam.ts";
import { buildRiverWaterRibbon, type BuildRiverWaterRibbonOptions } from "./riverRibbon.ts";

const headland = (x: number, z: number) => x >= 8 && x < 20 && z >= 4 ? 1 : -1;
function reach(options: Partial<BuildRiverWaterRibbonOptions> = {}, points = [[0, 0], [48, 0]]) {
  return buildRiverWaterRibbon({
    id: "reach", smooth: false,
    points: points.map(([x, y], i) => ({ id: String(i), position: [x!, y!, 0], width: 10, falloff: 0 })),
    segments: points.slice(1).map((_, i) => ({ id: String(i), startPointId: String(i), endPointId: String(i + 1) })),
  }, { surfaceLevel: 0, widthScale: 1, sampleSpacing: 1, heightAt: headland, ...options });
}

test("a straight channel, the ocean inlet and whitewater have no pockets", () => {
  for (const ribbon of [reach({ heightAt: () => -1 }), reach({ inlet: true }),
    reach({ segmentProfiles: [{ splineSegmentRef: "0", rapidness: 0.8 }] }),
    reach({ falls: { width: 1 }, heightAt: (x, z) => x > 20 ? -7 : headland(x, z) }, [[0, 0], [20, 0], [22, -5], [48, -5]])]) {
    expect(riverCalm(ribbon).some(Boolean)).toBe(false);
  }
});

test("only the lee is sheltered, in metres, without changing the ribbon", () => {
  const ribbon = reach(), before = structuredClone(ribbon), fine = reach({ sampleSpacing: 0.5 });
  const calm = riverCalm(ribbon), finer = riverCalm(fine);
  expect(ribbon).toEqual(before);
  expect(calm.some(v => v > 0.9)).toBe(true);
  let difference = 0;
  for (const [i, value] of calm.entries()) {
    const x = ribbon.positions[3 * i]!, z = ribbon.positions[3 * i + 2]!;
    if (x < 20 || z <= 10 / 3) expect(value).toBe(0);
    const j = Math.round(2 * x) * 41 + Math.round(2 * (z + 10));
    difference = Math.max(difference, Math.abs(value - finer[j]!));
  }
  expect(difference).toBeLessThan(0.07);
});

test("the original foam bytes survive with calm off, including the carried impact", () => {
  const ribbon = reach({ heightAt: (x, z) => x === 1 && z === 0 ? -0.3 : -1,
    segmentProfiles: [{ splineSegmentRef: "0", flowSpeedMultiplier: 1.25, rapidness: 0.25 }] }, [[0, 0], [2, 0]]);
  const state = riverFoamState(ribbon);
  const lane = (data: Float32Array) => data.filter((_, i) => ribbon.lateralOffsets[Math.floor(i / 4)] === 0);
  expect(lane(state)).toEqual(new Float32Array([0.25, 1.25, 0, 0, 0.25, 1.25, 0.837, 0.837, 0.25, 1.25, 0, 0.7325201]));
  const calm = new Float32Array(ribbon.travel.length);
  expect(riverFoamState(ribbon, calm)).toEqual(state);
  expect(lane(riverFoamState(ribbon, calm.fill(1))).slice(4, 8)).toEqual(new Float32Array([0, 0.25, 0, 0]));
});
