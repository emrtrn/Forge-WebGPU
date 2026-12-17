import assert from "node:assert/strict";
import { test } from "vitest";
import type { WorldTerrainSpline } from "../terrain/terrainTypes.ts";
import type { RegionProfile } from "./regionProfile.ts";
import { settlementRoads } from "./settlementRoads.ts";
import type { StageInput } from "./stage.ts";

const country = { width: 6, shoulder: 0, groundWidth: 9, meshAsset: "country", maxSlopeDeg: 10, minTurnRadius: 30 };
const profile = { roads: { collector: country }, settlementRoads: { town: { roads: { collector: { ...country, width: 11, groundWidth: 13.4, meshAsset: "town" } } } } } as unknown as RegionProfile;

/** A road along x from 0 to `length`, a point each 10 m; `bridge` is a segment without a mesh. */
function world(length: number, bridge = -1): Pick<StageInput, "recipe" | "profile" | "terrains"> {
  const points = Array.from({ length: length / 10 + 1 }, (_, i) => ({ id: `p${i}`, position: [i * 10, 0, 0] as [number, number, number], width: 9, falloff: 3 }));
  const spline: WorldTerrainSpline = {
    coordinateSpace: "world", id: "wb-road-e1", name: "road", points,
    segments: points.slice(1).map((_, i) => ({ id: `s${i}`, startPointId: `p${i}`, endPointId: `p${i + 1}`, ...(i === bridge ? {} : { mesh: { enabled: true, assetId: "country" } }) })),
  };
  return {
    profile,
    recipe: { plan: { roadGraph: { nodes: [], edges: [{ id: "e1", roadClass: "collector" }] } }, generatedBy: { splines: { [spline.id]: { stage: "roads", edge: "e1" } }, placements: {} } },
    terrains: [{ id: "t", min: [-500, -500], max: [500, 500], layers: [], splines: [spline], locked: false }],
  } as unknown as Pick<StageInput, "recipe" | "profile" | "terrains">;
}
/** The stretch of town road, metres, and the widths at its two ends. */
function town(input: ReturnType<typeof world>, centre: number, radius: number, type = "town"): number[] | null {
  const spline = settlementRoads(input, type, { center: [centre, 0], radius })?.splines[0]?.spline;
  if (!spline) return null;
  const at = spline.segments.flatMap(({ mesh }, i) => (mesh?.assetId === "town" ? [i] : []));
  assert.deepEqual(at, Array.from({ length: at.length }, (_, i) => at[0]! + i));
  const [from, to] = [at[0]!, at.at(-1)! + 1];
  assert.deepEqual(spline.points.map(({ width }) => width), spline.points.map((_, i) => (i >= from && i <= to ? 13.4 : 9)));
  return [from * 10, to * 10];
}

test("the town's main road changes its section around the core and nowhere else", () => {
  assert.deepEqual(town(world(400), 200, 60), [130, 270]);
  assert.equal(town(world(400), 200, 60, "village"), null);
  assert.equal(town(world(400), 600, 60), null);
});

test("no short piece of either section is left over, and bridges keep the country road", () => {
  // 20 m of country road would be left at the start: the town's runs on to the road's end.
  assert.deepEqual(town(world(400), 80, 60), [0, 150]);
  // Too short a stretch of town road for two changes.
  assert.equal(town(world(400), -50, 60), null);
  assert.deepEqual(town(world(400, 16), 200, 60), [190, 270]);
});
