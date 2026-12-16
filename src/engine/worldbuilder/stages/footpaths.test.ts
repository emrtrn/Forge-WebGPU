import { expect, test } from "vitest";
import { createWorldRecipe } from "../recipe.ts";
import type { StageTerrain } from "../stage.ts";
import { footpathsStage } from "./footpaths.ts";

const road = (id: string, points: Array<[number, number]>) => ({
  id, name: id, coordinateSpace: "world" as const, smooth: false,
  points: points.map(([x, z], i) => ({ id: `p${i}`, position: [x, z * 0.2, z] as [number, number, number], width: 5, falloff: 3 })),
  segments: points.slice(1).map((_, i) => ({ id: `s${i}`, startPointId: `p${i}`, endPointId: `p${i + 1}` })),
});

function run(protectedSettlement = false) {
  const recipe = createWorldRecipe("paths", 1);
  recipe.plan.settlements.push({ id: "v1", source: "manual", center: [0, 20], type: "village", ...(protectedSettlement ? { protected: true } : {}) });
  recipe.generated.sites.push({ settlement: "v1", center: [0, 20], coreRadius: 90, dwellings: 1, program: [] });
  recipe.generated.pads.push({ id: "pad", settlement: "v1", polygon: [[-80, 12], [40, 12], [40, 28], [-80, 28]], height: 4 });
  const terrain: StageTerrain = { id: "t", min: [-200, -200], max: [200, 200], layers: [{ id: "road", name: "Road" }], roadLayer: "road", locked: false,
    splines: [road("upper", [[-150, 40], [150, 40]]), road("lower", [[-150, 0], [150, 0]])] };
  return footpathsStage.run({ recipe, profile: null, layout: { instances: [] }, terrains: [terrain], sampleHeight: (_x, z) => z * 0.2 });
}

test("a footpath passes beside the pad as paint only, with steps up to the higher street", () => {
  const { splines, placements, warnings } = run();
  expect(splines!.length).toBeGreaterThan(0);
  for (const { spline } of splines!) {
    expect(spline.points.every(({ position: [x, , z] }) => x > 40 || z < 12 || z > 28)).toBe(true);
    expect(spline.segments.every(({ deform, paint, mesh }) => deform?.enabled === false && paint?.layerId === "road" && !mesh)).toBe(true);
  }
  expect(placements.length).toBeGreaterThan(0);
  expect(placements.every(({ placement }) => placement.role === "structure.stairs")).toBe(true);
  expect(warnings.join()).toMatch(/footpaths \(/);
  expect(run(true).splines).toEqual([]);
});
