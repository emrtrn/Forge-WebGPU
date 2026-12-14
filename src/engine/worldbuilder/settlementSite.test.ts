import { expect, test } from "vitest";
import { gridSpecForBounds } from "./field.ts";
import { createWorldRecipe } from "./recipe.ts";
import { connectedParcelArea, groundExclusion, roadApproachShare, settlementGround } from "./settlementTopography.ts";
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


test("parcel suitability and longitudinal road access stay independent", () => {
  const recipe = createWorldRecipe("slope", 1);
  const spec = gridSpecForBounds({ min: [-10, -10], max: [10, 10] }, 4);
  const ground = settlementGround({ recipe, profile: null, terrains: [], sampleHeight: (_x, z) => z * 0.4 }, spec);
  const center = 12;
  expect(groundExclusion(ground.blocked[center]!)).toBe("steep");
  expect(connectedParcelArea(spec, ground.blocked)[center]).toBe(0);
  expect(roadApproachShare(ground, 14).values[center]).toBe(0.5);
});

test("a blocked strip separates two buildable pockets", () => {
  const recipe = createWorldRecipe("pockets", 1);
  recipe.protectedRegions.push({ id: "strip", kind: "manual", min: [-2, -10], max: [2, 10] });
  const spec = gridSpecForBounds({ min: [-10, -10], max: [10, 10] }, 4);
  const ground = settlementGround({ recipe, profile: null, terrains: [], sampleHeight: () => 0 }, spec);
  const areas = connectedParcelArea(spec, ground.blocked);
  expect(areas[12]).toBe(0);
  expect(areas[11]).toBe(160);
  expect(areas[13]).toBe(160);
});
