import assert from "node:assert/strict";
import { test } from "vitest";
import type { WorldTerrainSpline } from "../terrain/terrainTypes.ts";
import { groundRoads, type GroundRoadsInput, type GroundWater } from "./groundRoads.ts";
import type { RegionProfile } from "./regionProfile.ts";

const spec = (meshAsset: string, groundWidth: number) => ({ width: groundWidth - 1, shoulder: 0, groundWidth, meshAsset, maxSlopeDeg: 20, minTurnRadius: 8 });
const profile = {
  roads: { track: spec("farm", 4), local: spec("farm", 4) },
  groundRoads: { track: { hillside: spec("mountain", 7), soft: spec("mud", 6), rocky: spec("rocky", 6.5) } },
} as unknown as RegionProfile;

/** A 1 km track along x on `slope` (rise per metre along z), a point each 10 m; the bridge is a segment without a mesh. */
function sections(slope: number, water: GroundWater[] = [], roadClass = "track", bridge = -1) {
  const points = Array.from({ length: 101 }, (_, i) => ({ id: `p${i}`, position: [i * 10, 0, 0] as [number, number, number], width: 4, falloff: 3 }));
  const spline: WorldTerrainSpline = {
    coordinateSpace: "world", id: "wb-road-e1", name: "road", points,
    segments: points.slice(1).map((_, i) => ({ id: `s${i}`, startPointId: `p${i}`, endPointId: `p${i + 1}`, ...(i === bridge ? {} : { mesh: { enabled: true, assetId: "farm" } }) })),
  };
  const [changed] = groundRoads({
    profile, sampleHeight: (_x: number, z: number) => z * slope, water,
    recipe: { plan: { roadGraph: { nodes: [], edges: [{ id: "e1", roadClass }] } }, generatedBy: { splines: { [spline.id]: { stage: "roads", edge: "e1" } }, placements: {} } },
    terrain: { id: "t", min: [-500, -500], max: [1500, 500], layers: [], splines: [spline], locked: false },
  } as unknown as GroundRoadsInput);
  return changed && { widths: changed.points.map(({ width }) => width), kinds: changed.segments.map(({ mesh }) => (mesh?.enabled ? mesh.assetId : null)) };
}
const river: GroundWater = { points: Array.from({ length: 200 }, (_, i) => [i * 5, 40]), surface: () => -1.5 };
const runs = (kinds: (string | null)[], kind: string): [number, number][] => kinds.flatMap((value, i) => {
  if (value !== kind || kinds[i - 1] === kind) return [];
  let end = i;
  while (kinds[end + 1] === kind) end += 1;
  return [[i, end + 1] as [number, number]];
});

test("a track turns to mud in stretches on the flat by the water, wide enough for its section, and keeps its ends and bridges", () => {
  assert.equal(sections(0), undefined);
  assert.equal(sections(0, [river], "local"), undefined);
  const { kinds, widths } = sections(0, [river], "track", 50)!;
  const muddy = runs(kinds, "mud");
  assert.ok(muddy.length >= 2);
  for (const [from, to] of muddy) {
    assert.ok(to - from >= 3 && from >= 3 && to <= 97 && (to <= 49 || from >= 52), `${from}-${to}`);
    assert.deepEqual(widths.slice(from, to + 1), Array(to - from + 1).fill(6));
  }
  assert.equal(kinds[50], null);
  assert.ok(runs(kinds, "farm").every(([from, to]) => to - from >= 3 || from === 51 || to === 50));
  // Water far below the road leaves it dry.
  assert.equal(sections(0, [{ ...river, surface: () => -12 }]), undefined);
});

test("a track over steep land is a mountain road from end to end, and rocky in stretches where it is steepest", () => {
  assert.equal(sections(Math.tan(8 * Math.PI / 180)), undefined);
  assert.deepEqual(new Set(sections(Math.tan(15 * Math.PI / 180))!.kinds), new Set(["mountain"]));
  const { kinds } = sections(Math.tan(26 * Math.PI / 180))!;
  assert.deepEqual(new Set(kinds), new Set(["mountain", "rocky"]));
  assert.equal(kinds[0], "mountain");
  assert.equal(kinds.at(-1), "mountain");
});
