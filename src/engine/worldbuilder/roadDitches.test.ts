import assert from "node:assert/strict";
import { test } from "vitest";
import type { WorldTerrainSpline } from "../terrain/terrainTypes.ts";
import type { RegionProfile } from "./regionProfile.ts";
import { withRoadDitches, type DitchRequest } from "./roadDitches.ts";

const profile = { roads: { collector: { width: 9, shoulder: 0, groundWidth: 9, meshAsset: "asphalt", ditch: { width: 4, depth: 0.4 }, maxSlopeDeg: 10, minTurnRadius: 30 } } } as unknown as RegionProfile;
const road = (id: string, points: [number, number][], mesh = "asphalt"): WorldTerrainSpline => ({
  coordinateSpace: "world", id, points: points.map(([x, z], i) => ({ id: `p${i}`, position: [x, 0, z], width: 9, falloff: 3 })),
  segments: points.slice(1).map((_, i) => ({ id: `s${i}`, startPointId: `p${i}`, endPointId: `p${i + 1}`, deform: { enabled: true, flatten: true, raiseTerrain: true, lowerTerrain: true }, mesh: { enabled: true, assetId: mesh } })),
});
const along = Array.from({ length: 21 }, (_, i): [number, number] => [i * 10, 0]);
/** Segments with a ditch per side, as [side, first, last]. */
function dug(splines: WorldTerrainSpline[], natural: DitchRequest["natural"], parcels: { polygon: [number, number][] }[] = []): number[][] {
  const recipe = { plan: { roadGraph: { nodes: [], edges: [] }, settlements: [], water: [] }, protectedRegions: [], generated: { parcels, pads: [] },
    generatedBy: { splines: Object.fromEntries(splines.map(({ id }) => [id, { stage: "roads" }])), placements: {} } };
  const input = { recipe, profile, roadSections: true, natural, terrains: [{ id: "t", min: [-500, -500], max: [500, 500], layers: [], splines, locked: false }] } as unknown as DitchRequest;
  const [first] = withRoadDitches(input, splines);
  return ([1, -1] as const).flatMap((side) => {
    const at = first!.segments.flatMap(({ deform }, i) => (deform?.ditches?.some((ditch) => ditch.side === side) ? [i] : []));
    return at.length ? [[side, at[0]!, at.at(-1)!]] : [];
  });
}

test("a road has a ditch only where the land rises from it", () => {
  // The land rises towards -z, the mesh's +X side of a road along +x.
  assert.deepEqual(dug([road("a", along)], (_x, z) => -z * 0.2), [[1, 0, 19]]);
  assert.deepEqual(dug([road("a", along)], () => 0), []);
  // A cutting has both, and a short stretch of slope none.
  assert.deepEqual(dug([road("a", along)], () => 2), [[1, 0, 19], [-1, 0, 19]]);
  assert.deepEqual(dug([road("a", along)], (x) => (x > 95 && x < 125 ? 2 : 0)), []);
  assert.deepEqual(dug([road("a", along, "street")], () => 2), []);
});

test("ditches keep clear of other roads and lots", () => {
  const side = road("b", [[100, 0], [100, -60]], "street");
  assert.deepEqual(dug([road("a", along.slice(0, 11)), side], (_x, z) => -z * 0.2), [[1, 0, 8]]);
  assert.deepEqual(dug([road("a", along)], (_x, z) => -z * 0.2, [{ polygon: [[-5, -9], [98, -9], [98, -40], [-5, -40]] }]), [[1, 11, 19]]);
});
