import { expect, test } from "vitest";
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

test("a gentle outer ring cannot conceal a steep approach to the town centre", () => {
  const request = { radius: 320, core: 235, shoreMargin: 0, neighbours: [] };
  const open = scoreSettlementSite({ height: () => 150 }, [0, 0], request)!;
  const rim = scoreSettlementSite({
    height: (x, z) => 150 + Math.max(0, 20 - Math.abs(Math.hypot(x, z) - 32)),
  }, [0, 0], request)!;
  expect(rim.suitableShare).toBe(open.suitableShare);
  expect(rim.score).toBeLessThan(open.score);
});
