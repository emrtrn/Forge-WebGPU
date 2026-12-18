import assert from "node:assert/strict";
import { test } from "vitest";
import type { WorldTerrainSpline } from "../terrain/terrainTypes.ts";
import type { WorldPlan, WorldRecipe } from "./recipe.ts";
import type { RegionProfile } from "./regionProfile.ts";
import { withAccessRoads, withRoadConditions } from "./roadCare.ts";

const spec = (meshAsset: string, groundWidth: number, wears = false) => ({
  width: groundWidth - 1, shoulder: 0, groundWidth, meshAsset, maxSlopeDeg: 14, minTurnRadius: 12, ...(wears ? { wears: true as const } : {}),
});
const profile = {
  roads: { local: spec("narrow", 5, true), track: spec("farm", 4) },
  accessRoads: { village: { local: spec("concrete", 7, true) } },
  settlementRoads: { town: { roads: { collector: spec("street", 9, true) } } },
} as unknown as RegionProfile;
const plan = {
  settlements: [{ id: "v", type: "village", center: [0, 0] }, { id: "t", type: "town", center: [1200, 0] }],
  roadGraph: {
    nodes: [{ id: "v", position: [0, 0] }, { id: "n", position: [300, 0] }, { id: "t", position: [1200, 0] }, { id: "end", position: [1200, 200] }, { id: "side", position: [300, 200] }, { id: "farm", position: [0, 200] }],
    edges: [
      { id: "ring1", roadClass: "collector", from: "v", to: "n" }, { id: "ring2", roadClass: "collector", from: "n", to: "t" },
      { id: "lane", roadClass: "local", from: "n", to: "side" }, { id: "stub", roadClass: "local", from: "t", to: "end" },
      { id: "track", roadClass: "track", from: "v", to: "farm" },
    ],
  },
} as unknown as WorldPlan;

/** One spline per edge, two meshed segments and a bridge without a mesh. */
function road(edge: string, meshes: (string | null)[]): WorldTerrainSpline {
  return {
    coordinateSpace: "world", id: `wb-${edge}`, name: edge,
    points: Array.from({ length: meshes.length + 1 }, (_, i) => ({ id: `p${i}`, position: [i * 10, 0, 0] as [number, number, number], width: 5, falloff: 3 })),
    segments: meshes.map((assetId, i) => ({ id: `s${i}`, startPointId: `p${i}`, endPointId: `p${i + 1}`, ...(assetId ? { mesh: { enabled: true, assetId } } : {}) })),
  } as WorldTerrainSpline;
}
const splines = [road("lane", ["narrow", null, "narrow"]), road("stub", ["narrow"]), road("track", ["farm"]), road("street", ["street"])];
const input = {
  profile, recipe: { seed: 5, plan: { ...plan, roadGraph: { ...plan.roadGraph, edges: [...plan.roadGraph.edges, { id: "street", roadClass: "collector", from: "t", to: "end" }] } },
    generatedBy: { splines: Object.fromEntries(splines.map(({ id, name }) => [id, { stage: "roads", edge: name }])), placements: {} } } as unknown as WorldRecipe,
};
const meshes = (result: readonly { segments: readonly { mesh?: { assetId: string } | undefined }[] }[]) => result.map(({ segments }) => segments.map(({ mesh }) => mesh?.assetId ?? null));

test("a road off the one that passes a village takes the profile's section, wide enough for it; its bridge and other roads stay", () => {
  const changed = withAccessRoads(input, splines);
  assert.deepEqual(meshes(changed), [["concrete", null, "concrete"], ["narrow"], ["farm"], ["street"]]);
  assert.deepEqual(changed[0]!.points.map(({ width }) => width), [7, 7, 7, 7]);
  assert.deepEqual(changed[1]!.points.map(({ width }) => width), [5, 5]);
  assert.deepEqual(withAccessRoads({ ...input, profile: { ...profile, accessRoads: undefined } as unknown as RegionProfile }, splines), splines);
});

test("only surfaces that wear get a condition, one per road, and a town's own street is new", () => {
  const conditions = withRoadConditions(input, withAccessRoads(input, splines)).map(({ segments }) => segments.map(({ mesh }) => mesh?.condition ?? null));
  const [lane, stub, track, street] = conditions;
  assert.ok(lane![0] && lane![0] === lane![2]);
  assert.equal(lane![1], null);
  assert.ok(stub![0]);
  assert.deepEqual(track, [null]);
  assert.deepEqual(street, ["new"]);
});
