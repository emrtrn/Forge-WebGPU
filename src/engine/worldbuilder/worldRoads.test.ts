/**
 * World Builder F1, step 6: the Stage Runner's spline output and the `roads`
// World Builder option B (user decision 2026-11-12): fixtures and provenance reads use the
// new recipe fields (`ownership.protectedRegions` -> `protectedRegions`, `ownership.splines` /
// `.placements` -> `generatedBy.*`); check bodies and assertions are otherwise Forge's.
 * stage (plan v0.4 §13, decision 19: spline data only). Road edges become
 * World Terrain splines owned through `recipe.generatedBy.splines`, under the
 * same rules as placements: manual / other-stage / protected / locked ids are
 * blocked, hand edits and deletions are kept, and a re-run — also after a
 * save + reload — is empty.
 */
// Ported from Forge WebGL tests/engine/worldRoads.test.ts @ forge-webgl-final (04b5fb23): checks unchanged, run by
// Vitest; 4 check(s) not yet portable left out. docs/PORT_LOG.md §2.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import type { RoomLayout } from "../../../tests/reference/forge-webgl/layout.ts";
import { normalizeTerrainSplines } from "../terrain/terrainSplineData.ts";
import { type TerrainSpline } from "../terrain/terrainTypes.ts";
import { applyPlacementGroupChanges, planStage, type StagePlan, type TerrainSplineChange } from "../../../tests/reference/forge-webgl/worldStagePlan.ts";
import { createWorldRecipe, normalizeWorldRecipe, type WorldRecipe } from "./recipe.ts";
import { normalizeRegionProfile, type RegionProfile } from "./regionProfile.ts";
import { type StageInput, type StageTerrain } from "./stage.ts";
import { buildWorldFromBrief } from "./build/worldBuild.ts";
import { LANDFORMS, randomWorldBrief, type Landform } from "./randomWorld.ts";
import { roadNetworkIssues } from "./roadNetworkCheck.ts";
import { roadSpline } from "./roadSpline.ts";
import { normalizeWorldBrief, type WorldBrief } from "./worldBrief.ts";
import { roadsStage } from "./stages/roads.ts";
import { test } from "vitest";


type Check = (label: string, fn: () => void) => void;

const WEST = "terrain-west";
const EAST = "terrain-east";

function profile(): RegionProfile {
  const { profile: value } = normalizeRegionProfile(
    JSON.parse(readFileSync("tests/engine/fixtures/neutral.regionprofile.json", "utf8")),
  );
  return value!;
}

function recipe(): WorldRecipe {
  const value = createWorldRecipe("roads_test", 3);
  value.plan.roadGraph.nodes.push(
    { id: "a", source: "manual", position: [-80, 0], kind: "end" },
    { id: "b", source: "manual", position: [-60, 0], kind: "junction" },
    { id: "c", source: "manual", position: [-60, 30], kind: "end" },
  );
  value.plan.roadGraph.edges.push(
    { id: "main", source: "manual", from: "a", to: "b", roadClass: "collector" },
    { id: "spur", source: "manual", from: "b", to: "c", roadClass: "track", guide: [[-50, 10], [-50, 20]] },
  );
  return value;
}

interface World {
  layout: RoomLayout;
  terrains: StageTerrain[];
}

function world(): World {
  const terrain = (id: string, min: [number, number], max: [number, number], splines: TerrainSpline[] = []): StageTerrain => ({
    id, min, max, locked: false, splines,
    layers: [{ id: "grass", name: "Grass" }, { id: "road", name: "Road" }, { id: "dirt", name: "Dirt" }], roadLayer: "road",
  });
  const manual: TerrainSpline = {
    id: "spline-1", coordinateSpace: "world",
    points: [{ id: "p0", position: [-10, 0, 0], width: 6, falloff: 3 }, { id: "p1", position: [-5, 0, 0], width: 6, falloff: 3 }],
    segments: [{ id: "s0", startPointId: "p0", endPointId: "p1" }],
  };
  return {
    // @ts-expect-error Forge never type-checked its tests: the fixture is Forge's whole level document; the stages' input type keeps only its placement groups (type-only).
    layout: { schema: 1, name: "Roads test", loadGroups: [], characters: [], instances: [] },
    terrains: [terrain(WEST, [-100, -100], [0, 100], [manual]), terrain(EAST, [0, -100], [100, 100])],
  };
}

/** Height falls 0.1 m per metre east; nothing outside |x| ≤ 100. */
const sampleHeight = (x: number, _z: number): number | null => (Math.abs(x) <= 100 ? 10 - x * 0.1 : null);

function input(recipeValue: WorldRecipe, state: World, profileValue: RegionProfile | null = profile()): StageInput {
  return { recipe: recipeValue, layout: state.layout, profile: profileValue, sampleHeight, terrains: state.terrains };
}

function applySplines(terrains: StageTerrain[], changes: readonly TerrainSplineChange[], side: "before" | "after"): StageTerrain[] {
  return terrains.map((terrain) => {
    const change = changes.find((entry) => entry.landscapeId === terrain.id);
    return change ? { ...terrain, splines: structuredClone(change[side]) } : terrain;
  });
}

function run(recipeValue: WorldRecipe, state: World, profileValue: RegionProfile | null = profile()) {
  const plan = planStage(roadsStage, input(recipeValue, state, profileValue));
  const layout = structuredClone(state.layout);
  applyPlacementGroupChanges(layout, plan.groupChanges, "after");
  return { plan, state: { layout, terrains: applySplines(state.terrains, plan.splineChanges, "after") }, recipe: plan.recipeAfter };
}

function spline(state: World, terrainId: string, id: string): TerrainSpline {
  const found = state.terrains.find((terrain) => terrain.id === terrainId)!.splines.find((entry) => entry.id === id);
  assert.ok(found, `${terrainId}/${id}`);
  return found!;
}

/** The terrain save + reload of the spline lists, and the recipe save + reload. */
function reload(state: World, recipeValue: WorldRecipe): { state: World; recipe: WorldRecipe } {
  const { recipe: reloaded, issues } = normalizeWorldRecipe(JSON.parse(JSON.stringify(recipeValue)));
  assert.deepEqual(issues, []);
  return {
    recipe: reloaded!,
    state: {
      layout: state.layout,
      terrains: state.terrains.map((terrain) => ({
        ...terrain, splines: normalizeTerrainSplines(JSON.parse(JSON.stringify(terrain.splines))),
      })),
    },
  };
}

function ids(plan: StagePlan) {
  return { added: plan.added, updated: plan.updated, removed: plan.removed, kept: plan.kept, blocked: plan.blocked };
}

test("road splines round paint strength and clear strips on road segments", () => {
  const terrain = world().terrains[0]!;
  const road = {
    roadClass: "track", width: 3.5, groundWidth: 4, meshWidth: 3.8, maxSlopeDeg: 20, minTurnRadius: 8,
    meshAsset: "mesh:track", specified: true,
  } as const;
  const splineFor = (spec: Parameters<typeof roadSpline>[4]) =>
    roadSpline("track", "Track", [[-80, 0], [-60, 0], [-40, 0]], [0, 0, 0], spec, terrain, () => {}, new Set([1]));
  const plain = splineFor(road);
  assert.deepEqual(plain.segments[0]!.paint, { enabled: true, layerId: "road", strength: 1 });
  assert.deepEqual(plain.segments[0]!.mesh, {
    enabled: true, assetId: "mesh:track", alignToTerrain: true, deform: true, collision: true,
  });
  const strips = splineFor({ ...road, paintStrength: 0.1246, clear: [[-1.7026, -0.7934], [0.7934, 1.7026]] });
  assert.deepEqual(strips.segments[0]!.paint, { enabled: true, layerId: "road", strength: 0.125 });
  assert.deepEqual(strips.segments[0]!.mesh, {
    ...plain.segments[0]!.mesh, clear: [[-1.703, -0.793], [0.793, 1.703]],
  });
  // A bridge carries the road's own mesh on a deck as wide as it, and leaves the ground alone.
  assert.deepEqual(plain.segments[1], {
    id: "s1", startPointId: "p1", endPointId: "p2", deck: { width: 3.8 },
    deform: { enabled: false, raiseTerrain: false, lowerTerrain: false, flatten: false }, mesh: plain.segments[0]!.mesh,
  });
  assert.deepEqual(strips.segments[1]!.mesh, strips.segments[0]!.mesh);
  const narrow = splineFor({ ...road, paint: { width: 3.2004, falloff: 1.5 } });
  assert.deepEqual(narrow.points, plain.points);
  assert.deepEqual(narrow.segments[0]!.paint, { enabled: true, layerId: "road", strength: 1, width: 3.2, falloff: 1.5 });
});

export function registerWorldRoadsTests(check: Check): void {

  check("world roads: a re-run is empty, also after the terrain and recipe save + reload (WB-02)", () => {
    const first = run(recipe(), world());
    const again = planStage(roadsStage, input(first.recipe, first.state));
    assert.equal(again.empty, true);
    assert.equal(again.unchanged, 2);

    const reloaded = reload(first.state, first.recipe);
    const afterSave = planStage(roadsStage, input(reloaded.recipe, reloaded.state));
    assert.equal(afterSave.empty, true);
    assert.deepEqual(afterSave.kept, []);
    assert.equal(JSON.stringify(run(recipe(), world()).plan), JSON.stringify(first.plan), "deterministic (WB-01)");
  });

  check("world roads: plan edits update, move between terrains and remove only the stage's splines", () => {
    const first = run(recipe(), world());
    const changed = structuredClone(first.recipe);
    changed.plan.roadGraph.nodes[0]!.position = [20, 0];
    changed.plan.roadGraph.edges = changed.plan.roadGraph.edges.filter((edge) => edge.id === "main");
    const { plan, state, recipe: next } = run(changed, first.state);
    assert.deepEqual(ids(plan), { added: [], updated: ["wb-road-main"], removed: ["wb-road-spur"], kept: [], blocked: [] });
    assert.deepEqual(state.terrains[0]!.splines.map((entry) => entry.id), ["spline-1"]);
    assert.deepEqual(state.terrains[1]!.splines.map((entry) => entry.id), ["wb-road-main"], "the start node moved east");
    assert.deepEqual(plan.splineChanges.map((change) => change.landscapeId), [WEST, EAST]);
    assert.deepEqual(Object.keys(next.generatedBy.splines), ["wb-road-main"]);

    const undone = applySplines(state.terrains, plan.splineChanges, "before");
    assert.deepEqual(undone, first.state.terrains, "applying before restores every touched list exactly");
  });

  check("world roads: missing profile specs, off-terrain ends and bad stage output are reported", () => {
    const value = recipe();
    value.plan.roadGraph.nodes.push(
      { id: "far", source: "manual", position: [300, 0], kind: "end" },
      { id: "farther", source: "manual", position: [400, 0], kind: "end" },
      { id: "edge", source: "manual", position: [95, 0], kind: "end" },
    );
    value.plan.roadGraph.edges.push(
      { id: "lost", source: "manual", from: "far", to: "farther", roadClass: "local" },
      { id: "out", source: "manual", from: "edge", to: "far", roadClass: "local" },
    );
    const { plan, state } = run(value, world(), null);
    assert.deepEqual(plan.errors, []);
    assert.deepEqual(plan.warnings, [
      "no region profile road spec for collector; using 7 m and no mesh",
      "no region profile road spec for track; using 3.5 m and no mesh",
      "road lost has neither end on a World Terrain; skipped",
      "no region profile road spec for local; using 5 m and no mesh",
      "road out leaves the terrain; off-terrain points take the nearest height",
    ]);
    const out = spline(state, EAST, "wb-road-out");
    assert.ok(out.points.slice(1).every((point) => point.position[1] === out.points[1]!.position[1]));
    assert.deepEqual(spline(state, WEST, "wb-road-main").segments[0]!.paint, { enabled: true, layerId: "road", strength: 1 },
      "with no profile spec a road still paints the terrain's road layer (PRI-K1)");

    const broken = planStage({
      // @ts-expect-error Forge never type-checked its tests: Forge stages carried a generator version, cut with the re-run surface (type-only).
      id: "broken", label: "Broken", version: 1,
      run: () => ({
        placements: [], warnings: [],
        splines: [
          { landscapeId: "nowhere", spline: { id: "a", coordinateSpace: "world", points: [], segments: [] } },
          { landscapeId: WEST, spline: { id: "b", coordinateSpace: "world", points: [{ id: "p", position: [0, 0, 0], width: 0, falloff: 0 }], segments: [] } },
          { landscapeId: WEST, spline: { id: "has space", coordinateSpace: "world", points: [], segments: [] } },
        ],
      }),
    }, input(recipe(), world()));
    assert.deepEqual(broken.errors, [
      'stage output spline a: terrain "nowhere" is not loaded',
      "stage output spline b: invalid landscape.splines[0].points[0].width: 0",
      "stage output splines[2]: id must be an id",
    ]);
  });
}

registerWorldRoadsTests(test as unknown as Parameters<typeof registerWorldRoadsTests>[0]);

function networkBrief(landform: Landform): WorldBrief {
  const { brief } = randomWorldBrief({ id: "roads", name: "Roads", size: "1km", seed: 2, landform,
    mountainHeight: "medium", settlements: [], rivers: 0, lakes: 0 });
  // Keep the full map and road graph on a light terrain grid.
  const world = normalizeWorldBrief(brief).brief!;
  world.terrain.spacing = 8;
  return world;
}

function buildRoads(brief: WorldBrief) {
  return buildWorldFromBrief({ brief, cover: null, profile: null, assetIdForFile: () => null });
}

for (const landform of LANDFORMS) {
  test(`built ${landform} roads report saved geometry and plan connectivity`, () => {
    const brief = networkBrief(landform);
    const { def, roadNetwork: network, warnings } = buildRoads(brief);
    const roads = def.splines!.filter(spline => spline.id.startsWith("wb-road-"));
    assert.equal(network.report.edges, roads.length);
    assert.equal(roads.length, brief.roads.edges.length);
    assert.deepEqual(network.omittedEdges, []);
    assert.deepEqual(network.report.bandEdges, []);
    assert.equal(network.report.components, 1);
    assert.deepEqual(network.issues, roadNetworkIssues(network.report));
    for (const issue of network.issues) assert.ok(warnings.includes(`roads: ${issue}`));
    assert.ok(network.meanDeviationM >= 0 && network.worstDeviationM >= network.meanDeviationM);
    let metres = 0;
    for (const { points } of roads) for (let i = 1; i < points.length; i++) {
      const a = points[i - 1]!.position, b = points[i]!.position;
      metres += Math.hypot(b[0] - a[0], b[2] - a[2]);
    }
    assert.equal(network.report.totalKm, Math.round(metres / 10) / 100);
  });
}

test("an omitted collector breaks the built ring and carries its reason", () => {
  const brief = networkBrief("plain");
  const edge = brief.roads.edges.find(e => e.roadClass === "collector")!;
  edge.corridor = Array.from({ length: 255 }, () => brief.roads.nodes[0]!.at);
  const { roadNetwork, warnings } = buildRoads(brief);
  assert.equal(roadNetwork.report.edges, brief.roads.edges.length - 1);
  assert.equal(roadNetwork.omittedEdges[0]!.edge, edge.id);
  assert.match(roadNetwork.omittedEdges[0]!.reason, /guide points/);
  assert.ok(roadNetwork.report.mainCutEdges.length > 0);
  assert.ok(roadNetwork.issues.length > 0);
  for (const issue of roadNetwork.issues) assert.ok(warnings.includes(`roads: ${issue}`));
});

test("a hand-written open road is measured without closed-network warnings", () => {
  const brief = networkBrief("plain");
  const edge = brief.roads.edges[0]!;
  brief.roads.edges = [{ ...edge, id: "lane" }];
  const { roadNetwork, warnings } = buildRoads(brief);
  assert.equal(roadNetwork.report.edges, 1);
  assert.deepEqual(roadNetwork.issues, []);
  const issues = roadNetworkIssues(roadNetwork.report);
  assert.ok(issues.length);
  assert.ok(!issues.some(issue => warnings.includes(`roads: ${issue}`)));
});
