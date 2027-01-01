import { expect, test } from "vitest";
import { paintGroundAreas } from "../worldbuilder/build/groundPaint.ts";
import { editedRoadGround } from "./editedGround.ts";
import { captureRoadGround, createRoadGroundCapture, type RoadBridgeDeck } from "./roadGround.ts";
import { roadCorridor, roadRegions } from "./roadRegions.ts";
import { createSurfaceQuery } from "./surfaceRegions.ts";
import { applyTerrainUndoPatches, createTerrainEditWorld } from "./terrainEdit.ts";
import { terrainHeightAt, terrainLayerWeightsAt } from "./terrainHeightQuery.ts";
import { createTerrainSplinePatches } from "./terrainSplines.ts";
import { createFlatTerrainTile, type WorldTerrainSpline } from "./terrainTypes.ts";
import { createFlatWorldTerrain } from "./worldTerrainCreate.ts";

function road(id = "path", xs = [-18, 18]): WorldTerrainSpline {
  const points = xs.map((x, i) => ({ id: String(i), position: [x, 5, 0] as [number, number, number], width: 2, falloff: 1 }));
  return { id, points, coordinateSpace: "world", segments: points.slice(1).map((end, i) => ({
    id: "s" + i, startPointId: String(i), endPointId: end.id,
    deform: { enabled: true, flatten: true, raiseTerrain: true, lowerTerrain: true },
    paint: { enabled: true, layerId: "road", strength: 1 },
  })) };
}

function baked(roads: WorldTerrainSpline[], bridgeDecks?: readonly RoadBridgeDeck[]) {
  const { def, tiles } = createFlatWorldTerrain({ name: "Roads", tileQuads: 64, tilesX: 2, tilesZ: 1, spacing: 2, baseHeight: 0 });
  def.splines = roads;
  def.layers = ["grass", "soil", "rock", "field", "road"].map(id => ({ id, name: id, color: "#777777" }));
  const world = createTerrainEditWorld(def, [...tiles.values()].map(({ x, z }) => {
    const tile = createFlatTerrainTile(def, x, z, 2);
    for (let i = 0; i < tile.size ** 2; i++) tile.weights.set([170, 85], i * 4);
    return tile;
  }));
  const passes = roads.map(r => {
    const patches = createTerrainSplinePatches(world, r);
    applyTerrainUndoPatches(world, patches);
    return { id: r.id, patches };
  });
  const ground = captureRoadGround(def, passes);
  if (bridgeDecks) ground.bridgeDecks = bridgeDecks;
  const regions = roadRegions(def, ground);
  const query = createSurfaceQuery(regions);
  const at = (x: number, z: number) => query(x, z, { height: terrainHeightAt(def, world, x, z)!,
    weights: terrainLayerWeightsAt(def, world, x, z)!, geometrySpacing: 2, paintSpacing: 2 });
  return { def, ground, at, regions, saved: (x: number, z: number) => terrainHeightAt(def, world, x, z) };
}

test("a hard corridor includes its exact edge and preserves the first segment on equal projections", () => {
  const path = road("tie", [-10, 0, 10]);
  const corridor = roadCorridor(path);
  expect(corridor.sample(0, 2)?.segment.id).toBe("s0");
  expect(corridor.sample(0, 2 + 1e-13)).toBeNull();
  expect(corridor.sample(1e-6, 1)?.segment.id).toBe("s1");
});

test("a path has a shallow bowl and two lips, with no repeated bake at a tile seam", () => {
  const { at, def, ground } = baked([road()]);
  expect(at(0, 0).height).toBeCloseTo(4.948);
  expect(at(0, 1.12).height).toBeGreaterThan(5);
  expect(at(0, -1.12).height).toBeGreaterThan(5);
  expect(at(0, 0).weights[4]).toBe(1);
  expect(at(0, 3).height).toBe(2);
  expect(at(0, 3).weights[1]).toBeCloseTo(1 / 3);
  expect(roadRegions(def)).toEqual([]);
  expect(roadRegions({ ...def, splines: [] }, ground)).toEqual([]);
  def.splines![0]!.points[0]!.width += 1;
  expect(roadRegions(def, ground)).toEqual([]);
});

test("the opening restores the buried layer mix and bed under both overlapping approach caps", () => {
  const r = road("bridge", [-18, -0.6, 0.6, 18]);
  r.segments[1] = { id: "span", startPointId: "1", endPointId: "2" };
  const { at } = baked([r]);
  for (const x of [-0.5, 0, 0.5]) {
    const p = at(x, 0);
    expect(p.height).toBeCloseTo(2);
    expect(p.weights[0]).toBeCloseTo(2 / 3);
    expect(p.weights[1]).toBeCloseTo(1 / 3);
    expect(p.weights[4]).toBeCloseTo(0);
  }
});

test("mesh approach support fades continuously into the unpainted bridge opening", () => {
  const r = road("bridge", [-18, -3, 12, 18]);
  r.segments[0]!.mesh = { enabled: true, assetId: "paved" };
  r.segments[1] = { id: "span", startPointId: "1", endPointId: "2" };
  r.segments[2]!.mesh = { enabled: true, assetId: "paved" };
  const { at, saved } = baked([r]);
  expect(at(-3, 0).height).toBeCloseTo(saved(-3, 0)!);
  expect(Math.abs(at(-3.01, 0).height - at(-2.99, 0).height)).toBeLessThan(0.06);
  expect(at(-2.99, 0).weights[4]).toBeCloseTo(0);
  expect(at(4, 0).height).toBeCloseTo(2);
  expect(at(4, 0).weights[4]).toBeCloseTo(0);
});

test("actual deck footprint lowers only the terrain protruding through its top", () => {
  const r = road("bridge", [-18, -3, 12, 18]);
  r.segments[0]!.mesh = { enabled: true, assetId: "paved" };
  r.segments[1] = { id: "span", startPointId: "1", endPointId: "2" };
  r.segments[2]!.mesh = { enabled: true, assetId: "paved" };
  const { at, saved } = baked([r], [{ center: [4.5, 0], direction: [1, 0], halfLength: 7.5, halfWidth: 1.5, top: 4.9 }]);
  expect(at(-3, 0).height).toBeLessThanOrEqual(4.855 + 1e-6);
  expect(at(-5, 0).height).toBe(saved(-5, 0));
  expect(at(4.5, 0).height).toBeCloseTo(2);
  expect(at(-2.9, 0).weights[4]).toBeCloseTo(0);
});

test("a deck named by the road's own spline shapes the ground as its actor did, and its mesh leaves the span alone", () => {
  const r = road("bridge", [-18, -3, 12, 18]);
  r.segments[0]!.mesh = r.segments[2]!.mesh = { enabled: true, assetId: "paved" };
  r.segments[1] = { id: "span", startPointId: "1", endPointId: "2" };
  const old = baked([r], [{ center: [4.5, 0], direction: [1, 0], halfLength: 7.5, halfWidth: 1.5, top: 5 }]);
  const named = structuredClone(r);
  Object.assign(named.segments[1]!, { deck: { width: 3 }, mesh: { enabled: true, assetId: "paved" } });
  const deck = baked([named]);
  for (let x = -8; x <= 17; x += 0.5) for (let z = -4; z <= 4; z += 0.5) {
    expect(deck.saved(x, z)).toBe(old.saved(x, z));
    expect(deck.at(x, z)).toEqual(old.at(x, z));
  }
  expect(deck.at(4.5, 0).height).toBeCloseTo(2);
});

test("paint-only footpaths retain authored strength without requesting extra triangles", () => {
  const r = road();
  delete r.segments[0]!.deform;
  r.segments[0]!.paint!.strength = 0.65;
  const { at, regions } = baked([r]);
  expect(regions).toHaveLength(1);
  expect(regions[0]!.geometrySpacing).toBeUndefined();
  expect(at(0, 0).height).toBe(2);
  expect(at(0, 0).weights[4]).toBeCloseTo(0.65, 5);
});

test("the farm track keeps its grass centre and does not duplicate the road mesh ruts", () => {
  const r = road(), segment = r.segments[0]!;
  segment.mesh = { enabled: true, assetId: "farm", clear: [[-1, -0.45], [0.45, 1]] };
  const { at, saved } = baked([r]);
  expect(at(0, 0).weights[4]).toBeCloseTo(0);
  expect(at(0, 0).weights[1]).toBeCloseTo(1 / 3);
  for (const z of [-0.65, 0.65]) {
    expect(at(0, z).weights[4]).toBe(1);
    expect(at(0, z).height).toBe(saved(0, z));
  }
});

test("station, taper, paint extent, ditch side and target offset are independent", () => {
  const r = road();
  r.points[1]!.width = 6;
  const s = r.segments[0]!;
  s.paint = { ...s.paint!, width: 1.5, falloff: 0.3 };
  s.deform!.targetOffset = -0.25;
  s.deform!.ditches = [{ side: 1, width: [1, 1], depth: [0.3, 0.3] }];
  const corridor = roadCorridor(r);
  const hit = corridor.sample(0, -2.5)!;
  expect(hit).toMatchObject({ width: 4, paintWidth: 1.5, paintFalloff: 0.3, along: 18, across: 2.5, target: 4.75, ditch: true });
  expect(hit.height).toBeCloseTo(4.45);
  expect(corridor.sample(0, 2.5)!.ditch).toBe(false);
});

test("a through road keeps its grade where a lower-priority branch ends", () => {
  const main = road("main"), branch = road("branch");
  main.segments[0]!.mesh = { enabled: true, assetId: "paved" };
  branch.points[0]!.position = [0, 4, -15];
  branch.points[1]!.position = [0, 4, -0.2];
  expect(baked([branch, main]).at(0, 0).height).toBe(5);
});

test("joining two partial dirt paths keeps coverage continuous rather than stacking paint", () => {
  const main = road("main"), branch = road("branch");
  main.segments[0]!.paint!.strength = 0.5;
  branch.segments[0]!.paint!.strength = 0.5;
  branch.points[0]!.position = [0, 5, -15];
  branch.points[1]!.position = [0, 5, 0];
  expect(baked([branch, main]).at(0, 0).weights[4]).toBeCloseTo(0.5);
});

test("a later ground or paint operation keeps its own output in a generated road region", () => {
  const { def, tiles } = createFlatWorldTerrain({ name: "Pad above road", tileQuads: 64, tilesX: 1, tilesZ: 1, spacing: 2, baseHeight: 2 });
  const path = road();
  def.layers = ["grass", "road", "pad"].map(id => ({ id, name: id, color: "#777777" }));
  def.splines = [path];
  const world = createTerrainEditWorld(def, [...tiles.values()].map(t => ({ ...t, layerCount: 3 })));
  const capture = createRoadGroundCapture(def);
  const patches = createTerrainSplinePatches(world, path);
  capture.add(path.id, patches);
  applyTerrainUndoPatches(world, patches);
  const tile = world.tiles.get("0_0")!;
  const center = (tile.size ** 2 - 1) / 2;
  tile.heights[center] = 7 - def.origin[1];
  tile.weights.set([0, 0, 255, 0], center * 4);
  const query = createSurfaceQuery(roadRegions(def, capture.finish(def, world.tiles)));
  const sample = (x: number) => query(x, 0, { height: terrainHeightAt(def, world, x, 0)!,
    weights: terrainLayerWeightsAt(def, world, x, 0)!, geometrySpacing: 2, paintSpacing: 2 });
  expect(sample(0)).toMatchObject({ height: 7, weights: [0, 0, 1] });
  expect(sample(8)).toMatchObject({ weights: [0, 1, 0] });
  expect(sample(8).height).toBeLessThan(5);
});

test("fine bed detail yields to the road, fitted approaches and deck cuts without a step", () => {
  const r = road("bridge", [-18, -3, 12, 18]);
  r.segments[0]!.mesh = { enabled: true, assetId: "paved" };
  r.segments[1] = { id: "span", startPointId: "1", endPointId: "2" };
  r.segments[2]!.mesh = { enabled: true, assetId: "paved" };
  const { at, saved, regions } = baked([r], [{ center: [4.5, 0], direction: [1, 0], halfLength: 7.5, halfWidth: 1.5, top: 4.9 }]);
  const bed = {
    id: "bed", source: "bed", priority: -1, version: 1, geometrySpacing: 0.5, transition: 0, discardOnEdit: true,
    bounds: regions[0]!.bounds, sample: () => ({ id: "bed", heightDelta: 0.15, distance: 0, influence: 1 }),
  };
  const query = createSurfaceQuery([...regions, bed]);
  const height = (x: number, z: number) => query(x, z, {
    height: saved(x, z)!, weights: [1, 0, 0, 0, 0], geometrySpacing: 2, paintSpacing: 0,
  }).height;
  for (const x of [-10, -5, -3, -2.9]) expect(height(x, 0)).toBeCloseTo(at(x, 0).height, 8);
  expect(height(4.5, 0)).toBeCloseTo(2.15);
  for (const x of [-3, -1, 0, 9, 10, 12]) expect(Math.abs(height(x - 1e-5, 0) - height(x + 1e-5, 0))).toBeLessThan(1e-4);
  for (const z of [1, 2, 4]) expect(Math.abs(height(-8, z - 1e-5) - height(-8, z + 1e-5))).toBeLessThan(1e-4);

  delete r.segments[0]!.mesh;
  delete r.segments[2]!.mesh;
  const path = baked([r]);
  const opening = createSurfaceQuery([...path.regions, bed]);
  const residual = (x: number) => opening(x, 0, {
    height: path.saved(x, 0)!, weights: [], geometrySpacing: 2, paintSpacing: 0,
  }).height - path.at(x, 0).height;
  expect(residual(-3 + 1e-5)).toBeCloseTo(0, 8);
  expect(residual(4.5)).toBeCloseTo(0.15);
});

test("an area has its outline's edge, lies under the road and gives way to a hand edit", () => {
  const { def, tiles } = createFlatWorldTerrain({ name: "Yard", tileQuads: 64, tilesX: 2, tilesZ: 1, spacing: 2, baseHeight: 0 });
  def.splines = [road()];
  def.layers = ["grass", "soil", "rock", "field", "road"].map(id => ({ id, name: id, color: "#777777" }));
  const world = createTerrainEditWorld(def, [...tiles.values()].map(({ x, z }) => createFlatTerrainTile(def, x, z, 2)));
  const capture = createRoadGroundCapture(def);
  const patches = createTerrainSplinePatches(world, def.splines[0] as WorldTerrainSpline);
  applyTerrainUndoPatches(world, patches);
  capture.add("path", patches);
  const areas = [{ id: "yard", layer: "soil", fade: 0.4, polygon: [[-3.3, 0], [3.3, 0], [3.3, 9.1], [-3.3, 9.1]] as const }];
  capture.add(null, paintGroundAreas(def, world.tiles, areas, ""));
  const ground = capture.finish(def, world.tiles, areas);
  expect(ground.order).toEqual(["path"]);
  // Painting the area after the road does not count as a later change of the road.
  expect(ground.protectedVertices).toBeUndefined();
  const base = (x: number, z: number) => ({ height: 2, weights: terrainLayerWeightsAt(def, world, x, z)!, geometrySpacing: 2, paintSpacing: 2 });
  const query = createSurfaceQuery(roadRegions(def, ground));
  const soil = (x: number, z: number) => query(x, z, base(x, z)).weights[1];
  expect([2, 3.1, 3.3, 3.5, 4.5].map(x => soil(x, 6))).toEqual([1, 1, 0.5, 0, 0].map(share => expect.closeTo(share)));
  expect(base(4.5, 6).weights[1]).toBeGreaterThan(0.1);
  expect(query(0, 0.5, base(0, 0.5)).weights[4]).toBe(1);
  const away = { ...base(60, 30), weights: [0.5, 0, 0.5, 0, 0] };
  expect(query(60, 30, away).weights).toBe(away.weights);

  const mask = new Uint8Array(65 ** 2), [ox, , oz] = def.origin;
  const vertex = [(0 - ox) / 2, (6 - oz) / 2] as const;
  mask[vertex[1] * 65 + vertex[0] % 64] = 2;
  const edited = editedRoadGround(def, ground, new Map([[vertex[0] >= 64 ? "1_0" : "0_0", mask]]));
  const after = createSurfaceQuery(roadRegions(def, edited)), painted = { ...base(0, 6), weights: [0, 0, 1, 0, 0] };
  expect(after(0, 6, painted).weights).toEqual([0, 0, 1, 0, 0]);
  expect(after(2, 6, base(2, 6)).weights[1]).toBe(1);
});
