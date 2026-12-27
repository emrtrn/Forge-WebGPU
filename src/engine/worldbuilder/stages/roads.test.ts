import { expect, test } from "vitest";
import { runStage } from "../build/stageRun.ts";
import { SHAPE_PRIMITIVE_SIZE } from "../../forgeImport/primitiveIds.ts";
import type { WorldPoint } from "../normalize.ts";
import { bridgeRuns } from "../../terrain/bridgeLayout.ts";
import { splitLandscapeSplineSegment } from "../../terrain/landscapeSplineEdit.ts";
import { BRIDGE_PARTS, type BridgePart } from "../../terrain/roadStructureSet.ts";
import { normalizeTerrainSplines } from "../../terrain/terrainSplineData.ts";
import type { WorldTerrainSpline } from "../../terrain/terrainTypes.ts";
import type { RegionProfile } from "../regionProfile.ts";
import { resolveRoadClass } from "../roadClass.ts";
import { withRoadSection } from "../roadSpline.ts";
import type { RoadClass } from "../vocabulary.ts";
import { createWorldRecipe, type RoadEdge, type RoadNode } from "../recipe.ts";
import type { StageInput, StageTerrain } from "../stage.ts";
import { builtRoadNetwork, type RoadMeasurements } from "./builtRoadNetwork.ts";
import { fitDecks, roadSplineId, roadsStage } from "./roads.ts";

const terrain: StageTerrain = { id: "terrain", min: [-200, -200], max: [200, 200],
  layers: [{ id: "road", name: "Road" }], roadLayer: "road", splines: [], locked: false };
const recipe = () => createWorldRecipe("roads", 1);
const node = (id: string, position: WorldPoint, kind: RoadNode["kind"] = "end"): RoadNode =>
  ({ id, position, kind, source: "manual" });
const edge = (id: string, from: string, to: string, roadClass: RoadEdge["roadClass"] = "path"): RoadEdge =>
  ({ id, from, to, roadClass, source: "manual" });
const input = (plan: ReturnType<typeof recipe>, sampleHeight: StageInput["sampleHeight"] = () => 0): StageInput =>
  ({ recipe: plan, profile: null, layout: { instances: [] }, terrains: [terrain], sampleHeight });

test("a generated trail follows the lake shore while an authored road still needs its bank clearance", () => {
  const world = recipe();
  world.plan.roadGraph = {
    nodes: [node("a", [-85, 0]), node("landmark-1", [85, 0])],
    edges: [edge("trail-e1", "a", "landmark-1")],
  };
  world.plan.landmarks.push({ id: "landmark-1", kind: "landmark.lakeshore", position: [85, 0], source: "manual" });
  const measurements: RoadMeasurements = { profiles: new Map(), omitted: new Map() };
  const stageInput = { ...input(world), measurements, terrains: [{ ...terrain, min: [-200, -102] as [number, number] }], lakes: [
    { polygon: [[-200, 9], [200, 9], [200, 120], [-200, 120]] as [number, number][], transition: 0 },
  ] };
  const run = runStage(roadsStage, stageInput);
  expect(run.errors).toEqual([]);
  expect(run.splines).toHaveLength(1);
  const { spline } = run.splines[0]!;
  expect(spline.points.every(({ position }) => position[2] === 0)).toBe(true);
  expect(spline.smooth).toBe(false);
  expect(run.placements).toEqual([]);
  const { paths } = builtRoadNetwork(stageInput, run, measurements);
  expect(paths).toMatchObject({ reachedLandmarks: 1, plannedLandmarks: 1, omittedTrails: [] });
  expect(paths.worstDeviationM).toBeLessThan(0.001);

  world.plan.roadGraph.edges = [edge("authored", "a", "landmark-1", "local")];
  const authored = roadsStage.run(stageInput);
  expect(authored.splines).toEqual([]);
  expect(authored.warnings).toEqual(expect.arrayContaining([expect.stringContaining("cannot clear the lake")]));
});

test("a trail joins the edge of a road in a 3 m cut without changing the road", () => {
  const world = recipe();
  world.plan.roadGraph = {
    nodes: [node("a", [-80, 0]), node("head", [0, 0], "junction"), node("b", [80, 0])],
    edges: [edge("net-e1", "a", "head", "local"), edge("net-e2", "head", "b", "local")],
  };
  const bank = (_x: number, z: number) => Math.max(0, Math.min(3, z * 2));
  const stageInput = input(world, bank);
  const before = roadsStage.run(stageInput);
  world.plan.roadGraph.nodes.push(node("fork", [0, 38], "junction"), node("landmark-1", [-30, 75]), node("landmark-2", [30, 75]));
  world.plan.roadGraph.edges.push(edge("trail-e1", "head", "fork"), edge("trail-e2", "fork", "landmark-1"), edge("trail-e3", "fork", "landmark-2"));
  const { splines = [] } = roadsStage.run(stageInput);
  expect(splines.slice(0, 2)).toEqual(before.splines);
  const trail = splines[2]!.spline.points;
  const [x, y, z] = trail[0]!.position;
  expect(x).toBe(0);
  expect(z).toBe(2.5);
  expect(y).toBe(splines[0]!.spline.points.at(-1)!.position[1]);
  expect(bank(x, z) - y).toBe(3);
  for (const { position: [px, py, pz] } of trail) {
    if (pz - z >= 25) expect(Math.abs(bank(px, pz) - py)).toBeLessThanOrEqual(0.6);
  }
  expect(trail.at(-1)!.position[1]).toBe(3);
  // Wide beside the 3 m bank, narrow where the trail lies on the ground.
  expect(trail[0]!.falloff).toBe(3);
  expect(trail.at(-1)!.falloff).toBe(1.5);
  expect(splines[3]!.spline.points[0]!.position).toEqual(trail.at(-1)!.position);
  expect(splines[4]!.spline.points[0]!.position).toEqual(trail.at(-1)!.position);
});

test("a trail fits a terrain crease between route samples and reports the unavoidable grade", () => {
  const world = recipe();
  world.plan.roadGraph = { nodes: [node("a", [-60, 0]), node("b", [60, 0])], edges: [edge("trail-e1", "a", "b")] };
  const ground = (x: number) => Math.max(0, 2.1 * (1 - Math.abs(x - 0.75) / 0.75));
  const measurements: RoadMeasurements = { profiles: new Map(), omitted: new Map() };
  const stageInput = { ...input(world, ground), measurements,
    terrains: [{ ...terrain, spacing: 0.75, min: [-201, -201] as WorldPoint }] };
  const run = runStage(roadsStage, stageInput);
  expect(run.errors).toEqual([]);
  expect(run.splines[0]!.spline.points.some(({ position }) => position[0] === 0.75)).toBe(true);
  const { paths } = builtRoadNetwork(stageInput, run, measurements);
  expect(paths.maxCut).toBeLessThanOrEqual(0.6);
  expect(paths.maxFill).toBeLessThanOrEqual(0.6);
  expect(run.warnings).toEqual(expect.arrayContaining([expect.stringContaining("limit 30°")]));
});

test("a profile's bridge stands on the span instead of a cube, by the road's class, and stays through edits", () => {
  const world = recipe();
  world.plan.water = [{ id: "river", kind: "river", path: [[0, -200], [0, 200]], width: 6 } as never];
  const styleOf = (roadClass: RoadClass, structures: RegionProfile["structures"]) => {
    world.plan.roadGraph = { nodes: [node("a", [-150, 0]), node("b", [150, 0])], edges: [edge("ab", "a", "b", roadClass)] };
    const base = input(world, (x) => (Math.abs(x) < 8 ? 0 : 3)), measurements: RoadMeasurements = { profiles: new Map(), omitted: new Map() };
    const stageInput = { ...base, measurements, profile: { ...base.profile ?? { roads: {} }, structures } as RegionProfile };
    const run = runStage(roadsStage, stageInput);
    const { spline } = run.splines[0]!, segment = spline.segments.find(({ deck }) => deck)!;
    return { spline, segment, style: segment.deck!.style, cubes: run.placements.filter(({ placement }) => placement.role === "structure.bridge").length,
      counted: builtRoadNetwork(stageInput, run, measurements).bridges };
  };
  const kit = Object.fromEntries(BRIDGE_PARTS.map((part) => [part, `ast_${part}`])) as Record<BridgePart, string>;
  const all = { bridges: { concrete: kit, stone: kit, timber: kit } };
  for (const [roadClass, style] of [["arterial", "concrete"], ["collector", "concrete"], ["local", "stone"], ["track", "timber"]] as const) {
    expect(styleOf(roadClass, all)).toMatchObject({ style, cubes: 0, counted: 1 });
  }
  expect(styleOf("track", { bridges: { stone: kit } })).toMatchObject({ style: undefined, cubes: 1, counted: 1 });

  const { spline, segment } = styleOf("local", all);
  expect(withRoadSection(segment, { ...resolveRoadClass(null, "local"), meshWidth: 9 }).deck).toEqual({ width: 9, style: "stone" });
  const world2 = { ...spline, coordinateSpace: "world" as const };
  const split = splitLandscapeSplineSegment([world2], { splineId: spline.id, pointId: null, segmentId: segment.id }, segment.id);
  if (!split.ok) throw new Error("not split");
  const saved = normalizeTerrainSplines(split.splines) as WorldTerrainSpline[];
  expect(saved[0]!.segments.filter(({ deck }) => deck?.style === "stone")).toHaveLength(2);
  expect(bridgeRuns(saved, all.bridges)).toHaveLength(1);
});

test("a road crosses a river on a deck its own width, just below its surface, and the deck follows a new section", () => {
  const world = recipe();
  world.plan.water = [{ id: "river", kind: "river", path: [[0, -200], [0, 200]], width: 6 } as never];
  world.plan.roadGraph = { nodes: [node("a", [-150, 0]), node("b", [150, 0])], edges: [edge("ab", "a", "b", "local")] };
  const run = runStage(roadsStage, input(world, (x) => (Math.abs(x) < 8 ? 0 : 3)));
  const { spline } = run.splines.find(({ spline: { id } }) => id === roadSplineId("ab"))!;
  const spans = spline.segments.filter(({ deck }) => deck);
  expect(spans).toHaveLength(1);
  expect(spans[0]).toMatchObject({ deform: { enabled: false } });
  expect(spans[0]!.paint).toBeUndefined();
  const { deck, startPointId } = spans[0]!, level = spline.points.find(({ id }) => id === startPointId)!.position[1];
  const cube = structuredClone(run.placements.find(({ placement }) => placement.role === "structure.bridge")!);
  const size = (cube.placement.scale as number[]).map((value) => value * SHAPE_PRIMITIVE_SIZE);
  expect(size[2]).toBeCloseTo(deck!.width, 2);
  expect(cube.placement.position[1] + size[1]! / 2).toBeCloseTo(level - 0.03, 2);
  fitDecks({ instances: [{ assetId: cube.assetId, placements: [cube.placement] }] }, [{ ...spline, segments: spline.segments.map((segment) => (segment.deck ? { ...segment, deck: { width: 8.8 } } : segment)) }]);
  expect((cube.placement.scale as number[])[2]! * SHAPE_PRIMITIVE_SIZE).toBeCloseTo(8.8, 2);
});
