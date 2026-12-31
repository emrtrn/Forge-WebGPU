import assert from "node:assert/strict";
import { test } from "vitest";
import type { WorldTerrainSpline } from "../terrain/terrainTypes.ts";
import { streetLines, type MaskInput } from "./masks.ts";
import type { WorldRecipe } from "./recipe.ts";
import { corridorPieces, deckWarnings, groundMargins, roadHold, withCrossings, withEntrances } from "./roadSections.ts";
import type { RegionProfile } from "./regionProfile.ts";

const spec = { width: 6, shoulder: 0, groundWidth: 9, meshAsset: "street", maxSlopeDeg: 14, minTurnRadius: 12 };
const profile = { roads: { track: { ...spec, width: 3, shoulder: 0.5, groundWidth: undefined, meshAsset: "plain" } }, streets: spec } as unknown as RegionProfile;
const spline = (mesh: string | null): WorldTerrainSpline => ({
  coordinateSpace: "world", id: "wb-street-a-1", name: "street",
  points: [0, 40].map((x, i) => ({ id: `p${i}`, position: [x, 0, 0], width: 9, falloff: 3 })),
  segments: [{ id: "s0", startPointId: "p0", endPointId: "p1", deform: { enabled: true, flatten: true, raiseTerrain: true, lowerTerrain: true },
    ...(mesh ? { mesh: { enabled: true, assetId: mesh } } : {}) }],
});

test("a road's edge is its recipe's corridor, not the ground it levels", () => {
  const margins = groundMargins(profile);
  assert.deepEqual([...margins], [["street", 3]]);
  assert.equal(corridorPieces(spline("street"), margins)[0]!.start.width, 6);
  // A hand-made road, and one without a recipe, keep the width they are drawn at.
  assert.equal(corridorPieces(spline(null), margins)[0]!.start.width, 9);
  assert.equal(corridorPieces(spline("plain"), margins)[0]!.start.width, 9);

  const recipe = { plan: { roadGraph: { nodes: [], edges: [] }, settlements: [], water: [] }, generatedBy: { splines: {}, placements: {} }, protectedRegions: [] } as unknown as WorldRecipe;
  const input = { recipe, profile, terrains: [{ id: "t", min: [0, 0], max: [40, 40], layers: [], splines: [spline("street")], locked: false }] } as MaskInput;
  assert.deepEqual(streetLines({ ...input, roadSections: true }).lines[0]!.halfWidths, [3, 3]);
  assert.deepEqual(streetLines(input).lines[0]!.halfWidths, [4.5, 4.5]);
});

test("a lot's entrance goes to the nearest road's edge, at its level", () => {
  const far = { ...spline("street"), id: "far", points: spline("street").points.map((point) => ({ ...point, position: [point.position[0], 5, 30] as [number, number, number] })) };
  const terrains = [{ id: "t", min: [0, 0] as const, max: [40, 40] as const, layers: [], splines: [spline("street"), far], locked: false }] as unknown as MaskInput["terrains"];
  const lines = terrains[0]!.splines.map(({ id, points }) => ({ id, points: points.map(({ position }) => [position[0], position[2]] as [number, number]), halfWidths: [3, 3], heights: points.map(({ position }) => position[1]) }));
  const changed = withEntrances(terrains, lines, [{ at: [12, 26], width: 6 }]);
  assert.deepEqual(changed.map(({ landscapeId, spline: road }) => [landscapeId, road.id, road.entrances]), [["t", "far", [{ position: [12, 5, 27], width: 6 }]]]);
});

test("a road holds its own corridor and the next grid cell, and lets go over a pad's blend", () => {
  const hold = roadHold([spline("street")], groundMargins(profile), 2);
  assert.equal(hold(20, 0), 1);
  assert.equal(hold(20, 5), 1);
  assert.equal(hold(20, 7), 0.5);
  assert.equal(hold(20, 9.1), 0);
});

test("a road or a lot that reaches a bridge is reported; the road that goes on from its end is not", () => {
  const line = (id: string, points: [number, number][], deck = -1): WorldTerrainSpline => ({
    coordinateSpace: "world", id, name: id, points: points.map(([x, z], i) => ({ id: `p${i}`, position: [x, 0, z], width: 9, falloff: 3 })),
    segments: points.slice(1).map((_, i) => ({ id: `s${i}`, startPointId: `p${i}`, endPointId: `p${i + 1}`, mesh: { enabled: true, assetId: "street" }, ...(i === deck ? { deck: { width: 6 } } : {}) })),
  });
  const bridge = line("over", [[0, 0], [20, 0], [60, 0], [62, 0]], 1);
  const margins = groundMargins(profile);
  assert.deepEqual(deckWarnings([bridge, line("on", [[62, 0], [100, 5]]), line("clear", [[10, 4], [10, 40]])], margins), []);
  assert.deepEqual(deckWarnings([{ ...bridge, entrances: [{ position: [40, 0, 3], width: 4 }] }, line("side", [[58, 4], [58, 40]])], margins), [
    "road over: at its bridge near 40, 0 road side has no room to join or cross it",
    "road over: at its bridge near 40, 0 1 lot entrance(s) have no kerb to open",
  ]);
});

test("crossings project to the nearest road at grade, keeping this pass's entrances and replacing old crossings", () => {
  const street = spline("street");
  street.points[1]!.position[1] = 10;
  street.crossings = [{ position: [20, 5, 0], width: 2 }];
  const far = { ...spline("street"), id: "far" };
  for (const point of far.points) point.position[2] = 20;
  const terrains = [{ id: "t", splines: [far, street], locked: false }] as unknown as MaskInput["terrains"];
  const entrances = withEntrances(terrains, [{ id: street.id, points: [[0, 0], [40, 0]], halfWidths: [3, 3], heights: [0, 10] }],
    [{ at: [8, 4], width: 4 }]);
  const requests: Parameters<typeof withCrossings>[1] = [{ at: [12, 2], width: 3 }, { at: [15, 19], width: 4 }];
  const changed = withCrossings(terrains, requests, entrances);
  assert.deepEqual(changed.map(({ spline }) => spline.crossings), [
    [{ position: [12, 3, 0], width: 3 }], [{ position: [15, 0, 20], width: 4 }],
  ]);
  assert.deepEqual(changed[0]!.spline.entrances, entrances[0]!.spline.entrances);
  assert.deepEqual(withCrossings(terrains, requests, changed), changed);
  assert.ok(!("crossings" in withCrossings(terrains, [])[0]!.spline));
  assert.equal(street.crossings[0]!.width, 2);
});
