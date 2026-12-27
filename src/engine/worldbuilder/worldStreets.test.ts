import { checkedStreetProfile, civicFrontage, connectSettlementTier } from "./settlementAccess.ts";
import { MAX_LANDSCAPE_SPLINES } from "../terrain/landscapeSplineValidation.ts";
import { layoutAt } from "./settlementLayout.ts";
/**
 * World Builder F1: inner streets (plan v0.4 §13.5 L3 "yerleşim içi"), organic
// World Builder option B (user decision 2026-11-12): fixtures and provenance reads use the
// new recipe fields (`ownership.protectedRegions` -> `protectedRegions`, `ownership.splines` /
// `.placements` -> `generatedBy.*`); check bodies and assertions are otherwise Forge's.
 * and contour-following. Streets start on an existing street's edge, stay in
 * the core, keep the local slope limit (contour streets stay nearly level),
 * keep off water, end on a street they meet, are deterministic, give the
 * parcel stage more street front, and a re-run — also after a save + reload —
 * is empty.
 */
// Ported from Forge WebGL tests/engine/worldStreets.test.ts @ forge-webgl-final (04b5fb23): checks unchanged, run by
// Vitest; whole file. docs/PORT_LOG.md §2.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { normalizeTerrainSplines } from "../terrain/terrainSplineData.ts";
import { type TerrainSpline } from "../terrain/terrainTypes.ts";
import { planStage } from "../../../tests/reference/forge-webgl/worldStagePlan.ts";
import { sourceDistance } from "./field.ts";
import { type StreetLine } from "./masks.ts";
import { type WorldPoint } from "./normalize.ts";
import { createWorldRecipe, normalizeWorldRecipe, type WorldRecipe } from "./recipe.ts";
import { normalizeRegionProfile, type RegionProfile } from "./regionProfile.ts";
import { type StageInput, type StageTerrain } from "./stage.ts";
import { parcelsStage } from "./stages/parcels.ts";
import { roadsStage } from "./stages/roads.ts";
import { streetsStage } from "./stages/streets.ts";
import { growInnerStreets, type InnerStreetRequest, type PlannedStreet } from "./streets.ts";
import { test } from "vitest";


type Check = (label: string, fn: () => void) => void;

const TERRAIN = "terrain-1";
const COLLECTOR_HALF = 4.5;

function profile(edit?: (raw: Record<string, any>) => void): RegionProfile {
  const raw = JSON.parse(readFileSync("tests/engine/fixtures/neutral.regionprofile.json", "utf8"));
  edit?.(raw);
  const { profile: value, issues } = normalizeRegionProfile(raw);
  assert.deepEqual(issues, []);
  return value!;
}

/** Ground rising `slopeDeg` towards +z; nothing beyond ±500 m. */
function ground(slopeDeg = 0): (x: number, z: number) => number | null {
  const grade = Math.tan((slopeDeg * Math.PI) / 180);
  return (x, z) => (Math.abs(x) <= 500 && Math.abs(z) <= 500 ? z * grade : null);
}

/** A N–S collector through the origin. */
const MAIN: StreetLine = { id: "main", edge: "main", roadClass: "collector", points: [[0, -300], [0, 300]], halfWidths: [COLLECTOR_HALF, COLLECTOR_HALF] };

function request(overrides: Partial<InnerStreetRequest> = {}): InnerStreetRequest {
  return {
    idPrefix: "wb-street-v1", center: [0, 0], coreRadius: 110, streets: [MAIN],
    width: 5, maxSlopeDeg: 14, spacing: 64, length: [40, 110],
    layoutAt: () => "organic", targetFrontage: 1100, seed: 7,
    sampleHeight: ground(), blockedAt: () => false,
    ...overrides,
  };
}

function legs(street: PlannedStreet, sampleHeight: (x: number, z: number) => number | null): number[] {
  return street.points.slice(1).map((point, index) => {
    const from = street.points[index]!;
    return (Math.atan(Math.abs(sampleHeight(point[0], point[1])! - sampleHeight(from[0], from[1])!) / Math.hypot(point[0] - from[0], point[1] - from[1])) * 180) / Math.PI;
  });
}

const polyline = (points: WorldPoint[], half: number) => ({ kind: "polyline" as const, points, radii: points.map(() => half) });

function recipe(dwellings = 40): WorldRecipe {
  const value = createWorldRecipe("streets_test", 5);
  value.plan.settlements.push({ id: "v1", source: "manual", center: [0, 0], type: "village", population: dwellings * 3 });
  value.plan.roadGraph.nodes.push(
    { id: "s", source: "manual", position: [0, -300], kind: "end" },
    { id: "n", source: "manual", position: [0, 300], kind: "end" },
  );
  value.plan.roadGraph.edges.push({ id: "main", source: "manual", from: "s", to: "n", roadClass: "collector" });
  value.generated.sites.push({
    settlement: "v1", center: [0, 0], coreRadius: 110, score: 0.9, dwellings,
    program: [{ role: "open.square", count: 1, siting: "center", source: "profile" }],
  });
  return value;
}

interface World {
  recipe: WorldRecipe;
  terrains: StageTerrain[];
}

function world(value = recipe()): World {
  return { recipe: value, terrains: [{ id: TERRAIN, min: [-500, -500], max: [500, 500], locked: false, splines: [], layers: [] }] };
}

function input(state: World, regionProfile: RegionProfile | null = profile(), slopeDeg = 0): StageInput {
  return {
    recipe: state.recipe, profile: regionProfile, sampleHeight: ground(slopeDeg), terrains: state.terrains,
    // @ts-expect-error Forge never type-checked its tests: the fixture is Forge's whole level document; the stages' input type keeps only its placement groups (type-only).
    layout: { schema: 1, name: "Streets", loadGroups: [], characters: [], instances: [] },
  };
}

/** Runs the stage and applies its spline changes and recipe. */
function apply(state: World, regionProfile = profile(), slopeDeg = 0) {
  const plan = planStage(streetsStage, input(state, regionProfile, slopeDeg));
  assert.deepEqual(plan.errors, []);
  const terrains = state.terrains.map((terrain) => {
    const change = plan.splineChanges.find((entry) => entry.landscapeId === terrain.id);
    return change ? { ...terrain, splines: structuredClone(change.after) } : terrain;
  });
  return { plan, state: { recipe: plan.recipeAfter, terrains } };
}

export function registerWorldStreetTests(check: Check): void {
  check("world streets: organic streets start on a street's edge, stay in the core and keep the slope limit", () => {
    const sampleHeight = ground(8);
    const result = growInnerStreets(request({ sampleHeight }));
    assert.ok(result.streets.length >= 2, `${result.streets.length} streets`);
    assert.deepEqual(result.streets.map((street) => street.id).slice(0, 2), ["wb-street-v1-1", "wb-street-v1-2"]);
    const lines: Array<{ points: WorldPoint[]; half: number }> = [{ points: MAIN.points, half: COLLECTOR_HALF }];
    for (const street of result.streets) {
      assert.equal(street.pattern, "organic");
      // The start lies on the edge of an earlier street.
      const start = street.points[0]!;
      assert.ok(lines.some((line) => Math.abs(sourceDistance(start, polyline(line.points, line.half))) < 0.05), `${street.id} starts at ${start}`);
      for (const point of street.points) assert.ok(Math.hypot(point[0], point[1]) <= 110 + 1e-6, `${street.id} leaves the core at ${point}`);
      for (const grade of legs(street, sampleHeight)) assert.ok(grade <= 14 + 1e-6, `${street.id} leg at ${grade}°`);
      lines.push({ points: street.points, half: 2.5 });
    }
    assert.ok(result.frontage.after > result.frontage.before);
  });

  check("world streets: on a slope contour streets stay level; a flat core grows them as organic", () => {
    const sampleHeight = ground(10);
    const result = growInnerStreets(request({ layoutAt: point => layoutAt(point, "auto", "mountains", sampleHeight).layout, sampleHeight }));
    assert.ok(result.streets.length >= 1);
    for (const street of result.streets) {
      assert.equal(street.pattern, "contourFollow");
      for (const grade of legs(street, sampleHeight)) assert.ok(grade < 2, `${street.id} leg at ${grade}°`);
    }
    const flat = growInnerStreets(request({ layoutAt: point => layoutAt(point, "contourFollow", "mountains", ground()).layout }));
    assert.ok(flat.streets.length > 0 && flat.streets.every((street) => street.pattern === "organic"));
  });

  check("world streets: a flat area and a hillside in the same core use different patterns", () => {
    const sampleHeight = (_x: number, z: number) => Math.max(0, z) * 0.16;
    const plan = growInnerStreets(request({
      sampleHeight, targetFrontage: 10000,
      layoutAt: point => layoutAt(point, "organic", "hills", sampleHeight).layout,
    }));
    assert.ok(plan.streets.some(street => street.pattern === "organic"));
    assert.ok(plan.streets.some(street => street.pattern === "contourFollow"));
    for (const street of plan.streets.filter(street => street.pattern === "organic")) {
      assert.ok(street.points.every(point => layoutAt(point, "organic", "hills", sampleHeight).layout === "organic"));
    }
  });

  check("world streets: streets keep off blocked ground, keep their distance and are deterministic", () => {
    const pond = { kind: "polygon" as const, polygon: [[20, 20], [90, 20], [90, 80], [20, 80]] as WorldPoint[] };
    const result = growInnerStreets(request({ blockedAt: (point) => sourceDistance(point, pond) <= 8 }));
    assert.ok(result.streets.length > 0);
    for (const street of result.streets) {
      for (const point of street.points) assert.ok(sourceDistance(point, pond) > 8, `${street.id} at ${point} is by the pond`);
    }
    // Apart from the legs where one starts or ends on another, streets do not touch.
    const inner = (street: PlannedStreet) => street.points.slice(1, street.joined ? -1 : undefined);
    for (const a of result.streets) {
      for (const b of result.streets) {
        if (a === b || inner(b).length < 2) continue;
        for (const point of inner(a)) {
          assert.ok(sourceDistance(point, polyline(inner(b), 2.5)) > 2.5 - 1e-6, `${a.id} at ${point} touches ${b.id}`);
        }
      }
    }
    assert.deepEqual(growInnerStreets(request()), growInnerStreets(request()));
    assert.notDeepEqual(growInnerStreets(request()).streets, growInnerStreets(request({ seed: 8 })).streets);
    assert.deepEqual(growInnerStreets(request({ targetFrontage: 100 })).streets, [], "the main street already offers enough");
  });

  check("world streets: the stage writes local-road splines the parcel stage builds on", () => {
    const state = world();
    const parcelsBefore = planStage(parcelsStage, input(state)).recipeAfter.generated.parcels.length;
    const { plan, state: after } = apply(state);
    assert.ok(plan.added.length >= 2);
    assert.deepEqual(plan.added.slice(0, 2), ["wb-street-v1-1", "wb-street-v1-2"]);
    const spline = after.terrains[0]!.splines.find((entry) => entry.id === "wb-street-v1-1")!;
    assert.equal(spline.coordinateSpace, "world");
    assert.ok(spline.points.every((point) => point.width === 6), "local: 5 m + 2 × 0.5 m shoulder");
    assert.deepEqual(after.recipe.generatedBy.splines["wb-street-v1-1"]!.stage, "streets");
    assert.match(plan.warnings.find((warning) => warning.startsWith("settlement v1:"))!,
      /^settlement v1: \d+ inner streets \(\d+ organic\), \d+ m; street frontage \d+ m of \d+ m for 41 program needs$/);

    const parcelsAfter = planStage(parcelsStage, input(after)).recipeAfter.generated.parcels;
    assert.ok(parcelsAfter.length > parcelsBefore, `${parcelsAfter.length} parcels, ${parcelsBefore} before`);
    assert.ok(parcelsAfter.some((parcel) => parcel.frontage === undefined), "inner streets front parcels");
  });

  check("world streets: inner streets and local plan edges use their own mesh and width", () => {
    const state = world();
    state.recipe.plan.roadGraph.edges[0]!.roadClass = "local";
    const region = profile(raw => {
      raw.roads.local.meshAsset = "mesh:asphalt";
      raw.streets = { ...raw.roads.local, width: 4, shoulder: 0, meshAsset: "mesh:stone" };
    });
    const road = roadsStage.run(input(state, region)).splines?.[0]?.spline;
    assert.ok(road);
    assert.ok(road.points.every(point => point.width === 6));
    assert.ok(road.segments.every(segment => segment.mesh?.assetId === "mesh:asphalt"));
    state.terrains[0] = { ...state.terrains[0]!, splines: [road] };
    state.recipe.generatedBy.splines[road.id] = { stage: roadsStage.id, edge: "main" };
    const result = streetsStage.run(input(state, region));
    assert.ok(result.splines?.length);
    for (const { spline } of result.splines) {
      assert.ok(spline.points.every(point => point.width === 4));
      assert.ok(spline.segments.every(segment => segment.mesh?.assetId === "mesh:stone"));
    }
    delete region.streets!.meshAsset;
    assert.ok(streetsStage.run(input(state, region)).warnings.some(warning => warning.startsWith("streets have no meshAsset")));
  });

  check("world streets: a re-run is empty, also after the terrain and recipe save + reload (WB-02)", () => {
    const { state } = apply(world(), profile(), 10);
    assert.equal(planStage(streetsStage, input(state, profile(), 10)).empty, true);
    const { recipe: reloaded, issues } = normalizeWorldRecipe(JSON.parse(JSON.stringify(state.recipe)));
    assert.deepEqual(issues, []);
    const saved: World = {
      recipe: reloaded!,
      terrains: state.terrains.map((terrain) => ({ ...terrain, splines: normalizeTerrainSplines(JSON.parse(JSON.stringify(terrain.splines))) as TerrainSpline[] })),
    };
    assert.equal(planStage(streetsStage, input(saved, profile(), 10)).empty, true);

    // A protected settlement keeps its streets even when its seed changes.
    saved.recipe.plan.settlements[0]!.protected = true;
    saved.recipe.plan.settlements[0]!.seed = 99;
    assert.equal(planStage(streetsStage, input(saved, profile(), 10)).empty, true);
    saved.recipe.plan.settlements[0]!.protected = false;
    assert.equal(planStage(streetsStage, input(saved, profile(), 10)).empty, false);
  });

  check("world streets: the terrain spline limit caps a high-population plan", () => {
    const state = world(recipe(400));
    state.terrains[0] = {
      ...state.terrains[0]!,
      splines: Array.from({ length: MAX_LANDSCAPE_SPLINES - 1 }, (_, index) => ({
        id: `existing-${index}`, points: [], segments: [],
      })),
    };
    const result = streetsStage.run(input(state));
    assert.equal(result.splines?.length, 1);
    assert.ok(result.warnings.some(warning => warning.includes("terrain spline budget (1)")));
  });

  check("world streets: a broad valley floor can add organic streets after linear frontage fills", () => {
    const flat = ground();
    assert.equal(layoutAt([0, 0], "auto", "valley", flat).layout, "linear");
    assert.equal(layoutAt([0, 0], "auto", "valley", flat, true).layout, "organic");
    const narrow = (x: number) => Math.max(0, Math.abs(x) - 15) * 0.18;
    assert.equal(layoutAt([0, 0], "auto", "valley", narrow, true).layout, "linear");
  });

  check("world streets: linear-only patterns, missing sites and a full core are reported", () => {
    const linear = world();
    linear.recipe.plan.settlements[0]!.layout = "linear";
    const flat = planStage(streetsStage, input(linear));
    assert.deepEqual(flat.added, []);
    assert.ok(flat.warnings.includes("settlement v1: linear frontage; no inner streets"), flat.warnings.join(" | "));

    const grid = world();
    grid.recipe.plan.settlements[0]!.layout = "grid";
    const mountains = { ...input(grid, profile(), 10), landform: "mountains" as const };
    const report = streetsStage.run(mountains).streetPatterns![0]!;
    assert.deepEqual(report.layout?.restrictions, ["grid and radial are forbidden in mountains"]);
    assert.equal(report.organic, 0);
    assert.ok(report.contourFollow > 0);

    const unsited = world();
    unsited.recipe.generated.sites = [];
    assert.deepEqual(planStage(streetsStage, input(unsited)).warnings, ["no settlement has a site yet; run Settlement sites first"]);

    const crowded = planStage(streetsStage, input(world(recipe(400))));
    assert.ok(crowded.warnings.some((warning) => /^settlement v1: no room for more streets in its 110 m core .*; short of \d+ m frontage$/.test(warning)), crowded.warnings.join(" | "));
  });
}

registerWorldStreetTests(test as unknown as Parameters<typeof registerWorldStreetTests>[0]);

test("an opposite street can grow away from the end of an existing street", () => {
  const access: StreetLine = { id: "access", points: [[0, -48], [0, 8]], halfWidths: [4.5, 4.5] };
  const opposite: StreetLine = { id: "opposite", points: [[-85, 0], [-5, 0]], halfWidths: [2.5, 2.5] };
  const result = growInnerStreets(request({
    streets: [access, opposite], spacing: 48, length: [40, 55], coreRadius: 72,
    blockedAt: ([x, z]) => x < 0 || Math.abs(z) > 30,
  }));
  assert.ok(result.streets.some(street => street.points.at(-1)![0] > 48));
});


test("a diagonal spur reaches another tier and starts at the realised main-road height", () => {
  const hillside = (x: number, z: number) => x * 0.05 + z * 0.16;
  const main: StreetLine = {
    id: "main", edge: "main", roadClass: "collector", points: [[-160, 0], [-120, 0], [-80, 0], [-40, 0], [0, 0], [40, 0], [80, 0], [120, 0], [160, 0]],
    halfWidths: Array<number>(9).fill(4), heights: [-8, -6, -4, -2, 0, 2, 4, 6, 8],
  };
  const context = { ...input(world()), landform: "mountains" as const, sampleHeight: hillside };
  const trial = request({ coreRadius: 145, streets: [main], sampleHeight: hillside });
  const connection = connectSettlementTier(context, trial);
  assert.ok(connection);
  assert.ok(Math.abs(connection.heights[0]! - hillside(connection.points[0]![0], 0)) < 1e-6);
  assert.ok(Math.abs(connection.heights.at(-1)! - connection.heights[0]!) >= 4);
  for (let i = 1; i < connection.points.length; i++) {
    const a = connection.points[i - 1]!, b = connection.points[i]!;
    assert.ok(Math.abs(connection.heights[i]! - connection.heights[i - 1]!) <= 0.1401 * Math.hypot(b[0] - a[0], b[1] - a[1]));
  }
  assert.equal(checkedStreetProfile([[0, 0], [10, 0]], trial, 6, [{ index: 0, height: 5 }]), null);
});

test("the civic centre uses a level segment of a realised main road", () => {
  const state = world();
  const settlement = state.recipe.plan.settlements[0]!;
  const front = civicFrontage(input(state), settlement, { center: [0, 0], radius: 110 }, [{
    id: "main", edge: "main", roadClass: "collector",
    points: [[-20, 0], [-10, 0], [0, 0], [10, 0], [20, 0], [30, 0], [40, 0], [50, 0]],
    halfWidths: [4, 4, 4, 4, 4, 4, 4, 4], heights: [-8, -4, 0, 4, 4, 4, 4, 4],
  }]);
  assert.ok(front);
  assert.equal(front.edge, "main");
  assert.ok(front.point[0] >= 20 && front.point[0] <= 40);
});

test("PSL.6: the rotated grid, ring with spokes and organic expansion attach to an existing avenue", () => {
  const avenue: StreetLine = { ...MAIN, points: [[-240, -180], [240, 180]], heights: [0, 0] };
  for (const layout of ["grid", "radial", "hybrid"] as const) {
    const options = request({ streets: [avenue], coreRadius: 195, layoutAt: () => layout, targetFrontage: 5000 });
    const { streets } = growInnerStreets(options);
    assert.ok(streets.length >= 4, layout);
    // Each street ends on the avenue or on a street that is reached from it, whichever was laid first.
    const connected = [polyline(avenue.points, COLLECTOR_HALF)];
    const meets = (a: WorldPoint[], road: ReturnType<typeof polyline>) => [a[0]!, a.at(-1)!].some(p => sourceDistance(p, road) <= .011);
    let waiting = [...streets];
    for (let before = -1; before !== waiting.length;) {
      before = waiting.length;
      waiting = waiting.filter(({ points }) => {
        const street = polyline(points, options.width / 2);
        if (!connected.some(road => meets(points, road) || (road !== connected[0] && meets(road.points, street)))) return true;
        connected.push(street);
        return false;
      });
    }
    assert.deepEqual(waiting.map(({ id }) => id), [], layout);
    for (const { points } of streets) for (const [x, z] of points) assert.ok(Math.hypot(x, z) <= 195.01);
    if (layout === "radial") {
      assert.ok(streets.some(s => s.joined && s.points.length > 10));
      assert.ok(streets.some(s => Math.hypot(...s.points.at(-1)!) > 150));
    } else {
      assert.ok(streets.some(s => s.pattern === "grid" && s.joined));
      for (const s of streets.filter(s => s.pattern === "grid")) {
        // On the lattice but for the rounded corner where it turns into the next row.
        const onAxis = s.points.slice(1).map(([x, z], i) => {
          const [u, v] = s.points[i]!, length = Math.hypot(x - u, z - v);
          return Math.min(Math.abs(4 * (x - u) + 3 * (z - v)), Math.abs(3 * (x - u) - 4 * (z - v))) < .01 ? length : 0;
        });
        assert.ok(onAxis.reduce((a, b) => a + b, 0) > .4 * s.points.slice(1).reduce((sum, [x, z], i) => sum + Math.hypot(x - s.points[i]![0], z - s.points[i]![1]), 0));
      }
      if (layout === "hybrid") assert.ok(streets.some(s => s.pattern === "organic"));
    }
    assert.deepEqual(growInnerStreets(options).streets, streets);
    assert.deepEqual(growInnerStreets({ ...options, streets: [] }).streets, []);
    const cut = growInnerStreets({ ...options, blockedAt: ([x]) => x > 30, maxStreets: 4 });
    assert.ok(cut.streets.length <= 4 && cut.streets.every(s => s.points.every(([x]) => x <= 30)));
  }
});
