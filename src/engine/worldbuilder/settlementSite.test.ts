import { expect, test } from "vitest";
import { smoothSettlementRelief } from "./macroRelief.ts";
import { scoreSettlementSite } from "./settlementSite.ts";

test("the same candidate can be scored for a future node, respecting water, shore and spacing", () => {
  const request = { radius: 200, core: 130, shoreMargin: 150, neighbours: [] };
  const height = (x: number, z: number) => 90 + .00025 * (x * x - z * z);
  const saddle = scoreSettlementSite({ height }, [0, 0], request)!;
  expect(saddle.kind).toBe("saddle");
  expect(saddle.score).toBeGreaterThan(scoreSettlementSite({ height }, [600, 0], request)!.score);
  expect(scoreSettlementSite({ height, river: () => 200 }, [0, 0], request)?.kind).toBe("riverbank");
  expect(scoreSettlementSite({ height, lake: () => 20 }, [0, 0], request)).toBeNull();
  expect(scoreSettlementSite({ height, shore: () => 100 }, [0, 0], request)).toBeNull();
  expect(scoreSettlementSite({ height }, [0, 0], { ...request, neighbours: [{ center: [80, 0], radius: 50 }] })).toBeNull();
});

test("smoothing preserves a lifted incline, filters ridges and leaves distant terrain exact", () => {
  const terrain = (x: number, z: number) => 145 + .1 * x + 8 * Math.sin(z / 7);
  const smooth = smoothSettlementRelief(terrain, [{ center: [0, 0], radius: 130 }], 90,
    { min: [-1024, -1024], max: [1024, 1024] });
  expect(smooth(0, 0)).toBeCloseTo(145, 2);
  expect(smooth(90, 10) - smooth(-90, 10)).toBeCloseTo(18, 2);
  expect(Math.abs(smooth(0, 10) - smooth(0, -10))).toBeLessThan(.1);
  expect(smooth(220, 6)).toBe(terrain(220, 6));
});

test("a steep shoulder keeps its uphill direction and level within the core grade limit", () => {
  const smooth = smoothSettlementRelief((x, z) => 200 + .5 * x - .5 * z, [{ center: [0, 0], radius: 130 }], 120,
    { min: [-1024, -1024], max: [1024, 1024] });
  expect(smooth(0, 0)).toBeCloseTo(200, 2);
  const grade = (smooth(70, -70) - smooth(-70, 70)) / Math.hypot(140, 140);
  expect(grade).toBeGreaterThan(0);
  expect(Math.atan(grade) * 180 / Math.PI).toBeCloseTo(10, 2);
});
