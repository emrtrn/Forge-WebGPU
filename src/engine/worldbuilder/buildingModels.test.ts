// Models of building roles on the lots (buildings plan §7.2, PB0a): which model stands where, its pad, and what
// the stages after it read. Without models the output is what it was.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, expect, test } from "vitest";
import type { AssetId } from "../../core/index.ts";
import { stableHex } from "../forgeImport/ids.ts";
import { applyStageRun, runStage } from "./build/stageRun.ts";
import { buildingModelIds, resolveBuildingModels } from "./build/modelResolver.ts";
import { modelFootprint, modelOrder, type BuildingModel, type BuildingModels } from "./buildingModels.ts";
import { PAD_MARGIN, planBuilding, type BuildingRequest } from "./buildings.ts";
import { insidePolygon } from "./field.ts";
import { buildingFootprint } from "./furniture.ts";
import type { GeneratedSource } from "./generatedModels.ts";
import type { WorldPoint } from "./normalize.ts";
import { mulberry32, polygonsOverlap } from "./parcels.ts";
import { createWorldRecipe, type WorldRecipe } from "./recipe.ts";
import { normalizeRegionProfile, type RegionProfile } from "./regionProfile.ts";
import type { GeneratedPlacement, StageInput, StageLayout, WorldStage } from "./stage.ts";
import { buildingsStage } from "./stages/buildings.ts";
import { fencesStage } from "./stages/fences.ts";
import { furnitureStage } from "./stages/furniture.ts";
import { landUseStage } from "./stages/landUse.ts";
import { parcelsStage } from "./stages/parcels.ts";
import type { CorridorLine } from "./streetCorridor.ts";
import type { WorldBrief } from "./worldBrief.ts";

const HOUSE = "building.residential.detached";

const profile = (): RegionProfile =>
  normalizeRegionProfile(JSON.parse(readFileSync("tests/engine/fixtures/neutral.regionprofile.json", "utf8"))).profile!;

const model = (name: string, width: number, depth: number, offset: WorldPoint = [0, 0]): BuildingModel =>
  ({ assetId: `ast_${stableHex(name)}`, name, width, depth, offset, fromBounds: false });
const NARROW = model("Narrow", 7, 8.5), WIDE = model("Wide", 11, 9), DEEP = model("Deep", 9, 11, [0.4, 0.6]);

/** A village with a W–E collector and an N–S local street through every stage up to its fences. */
function village(buildingModels?: BuildingModels, sampleHeight: StageInput["sampleHeight"] = () => 0, region = profile()) {
  let recipe: WorldRecipe = createWorldRecipe("models_test", 5);
  recipe.plan.settlements.push({ id: "v1", source: "manual", center: [0, 0], type: "village", population: 90 });
  recipe.plan.roadGraph.nodes.push(
    { id: "w", source: "manual", position: [-300, 0], kind: "end" }, { id: "e", source: "manual", position: [300, 0], kind: "end" },
    { id: "s", source: "manual", position: [0, -200], kind: "end" }, { id: "n", source: "manual", position: [0, 200], kind: "end" },
  );
  recipe.plan.roadGraph.edges.push(
    { id: "main", source: "manual", from: "w", to: "e", roadClass: "collector" }, { id: "cross", source: "manual", from: "s", to: "n", roadClass: "local" },
  );
  recipe.generated.sites.push({
    settlement: "v1", center: [0, 0], coreRadius: 110, score: 0.9, dwellings: 24, program: [
      { role: "open.square", count: 1, siting: "center", source: "profile" }, { role: "building.commercial.shop", count: 2, siting: "mainRoad", source: "profile" },
    ],
  });
  const layout: StageLayout = { instances: [] };
  const run = (stage: WorldStage) => {
    const result = runStage(stage, { recipe, layout, profile: region, sampleHeight, terrains: [], ...(buildingModels ? { buildingModels } : {}) });
    assert.deepEqual(result.errors, []);
    applyStageRun(layout, result);
    recipe = result.recipeAfter;
    return result;
  };
  [parcelsStage, landUseStage].forEach(run);
  const buildings = run(buildingsStage);
  const [furniture, fences] = [furnitureStage, fencesStage].map(run);
  return { recipe, buildings, furniture: furniture!, fences: fences! };
}

/** A strip parcel north of a W–E street: front edge at z = 5, 30 m deep. */
const strip = (x0: number, x1: number): { polygon: WorldPoint[] } => ({ polygon: [[x0, 5], [(x0 + x1) / 2, 5], [x1, 5], [x1, 35], [(x0 + x1) / 2, 35], [x0, 35]] });
const street: CorridorLine = { points: [[-20, 0], [40, 0]], halfWidths: [4.5, 4.5] };
const request = (list: BuildingModel[], rest: Partial<BuildingRequest> = {}): BuildingRequest => ({
  lot: [strip(0, 16)], landUse: "residential", spec: profile().roles[HOUSE], parcel: { frontage: [16, 16], depth: [30, 30], setback: 3, coverage: 0.5 },
  corridors: [street], random: mulberry32(3), sampleHeight: () => 2, models: { list, pick: 0.99 }, ...rest,
});

describe("a model's footprint", () => {
  const bounds = { min: [-7, -6, -5] as [number, number, number], max: [7, 11, 6.4] as [number, number, number] };

  test("is the outline of its collision boxes, not of its eaves", () => {
    expect(modelFootprint("House", { primitives: [{ shape: "box", size: [10, 5, 8], center: [0, 2, 0] }, { shape: "box", size: [4, 3, 4], center: [2, 1, 5] }] }, bounds))
      .toEqual({ name: "House", width: 10, depth: 11, offset: [0, 1.5], fromBounds: false });
    expect(modelFootprint("Turned", { primitives: [{ shape: "box", size: [10, 5, 8], rotation: [0, 90, 0] }] }, null))
      .toMatchObject({ width: 8, depth: 10 });
  });

  test("falls back to the bounding box, and says so", () => {
    expect(modelFootprint("Bare", { primitives: [{ shape: "sphere", size: [1, 1, 1] }] }, bounds)).toEqual({ name: "Bare", width: 14, depth: 11.4, offset: [0, 0.7], fromBounds: true });
    expect(modelFootprint("Nothing", undefined, null)).toBeNull();
  });
});

test("a model's main entrance is measured along its front from the middle of its footprint", () => {
  const boxes = { primitives: [{ shape: "box", size: [10, 5, 8], center: [1, 2, 0] }] };
  expect(modelFootprint("House", boxes, null, [{ position: [-2, 0.4, 4] }, { position: [5, 0, 0] }])).toMatchObject({ offset: [1, 0], entrance: -3 });
  expect(modelFootprint("House", boxes, null, [{ position: [1, 0.4, 4] }])).not.toHaveProperty("entrance");
});

describe("which model a lot takes", () => {
  test("a seeded one of those that fit, not the one next door", () => {
    const room = { width: 11, depth: 9 };
    expect(modelOrder([WIDE, NARROW, DEEP], room, 0).map(({ name }) => name)).toEqual(["Narrow"]);
    expect(modelOrder([WIDE, NARROW, DEEP], room, 0.99).map(({ name }) => name)).toEqual(["Wide", "Narrow"]);
    expect(modelOrder([WIDE, NARROW, DEEP], room, 0.99, [WIDE.assetId])[0]).toBe(NARROW);
    // Both that fit stand next door: the nearer one is still avoided.
    expect(modelOrder([WIDE, NARROW], room, 0, [NARROW.assetId, WIDE.assetId])[0]).toBe(NARROW);
    expect(modelOrder([WIDE, DEEP, NARROW], { width: 5, depth: 5 }, 0.99)).toEqual([NARROW]);
  });

  test("never scaled: a smaller one where a road is in the way, the smallest on a lot too narrow, none over a neighbour", () => {
    const plain = planBuilding(request([NARROW, WIDE]))!;
    expect(plain).toMatchObject({ model: WIDE, width: 11, depth: 9, squeezed: false });
    const xs = plain.pad.polygon.map(([x]) => x);
    expect(Math.max(...xs) - Math.min(...xs)).toBeCloseTo(11 + 2 * PAD_MARGIN, 3);

    // A lane beside the lot crosses the wide pad only.
    const lane: CorridorLine = { points: [[1.5, 5], [1.5, 40]], halfWidths: [0.5, 0.5] };
    expect(planBuilding(request([NARROW, WIDE], { corridors: [street, lane] }))).toMatchObject({ model: NARROW, width: 7, depth: 8.5, squeezed: false });

    const narrow = request([NARROW, WIDE], { lot: [strip(0, 9)] });
    expect(planBuilding(narrow)).toMatchObject({ model: NARROW, width: 7, squeezed: true });
    // A box would overlap here; a model leaves the lot empty.
    const taken: WorldPoint[][] = [[[-40, 5], [60, 5], [60, 60], [-40, 60]]];
    expect(planBuilding({ ...narrow, taken })).toBeNull();
    const { models: _models, ...box } = narrow;
    expect(planBuilding({ ...box, taken })).not.toBeNull();
  });
});

/** The panels of a fence placement, in the ground plan. */
const panelsOf = ({ placement: { position, points } }: GeneratedPlacement): [WorldPoint, WorldPoint][] => points!.flatMap(({ at, next }, i): [WorldPoint, WorldPoint][] => {
  const to = points![(i + 1) % points!.length]!.at;
  return next === "panel" ? [[[position[0] + at[0], position[2] + at[2]], [position[0] + to[0], position[2] + to[2]]]] : [];
});

describe("a village with models", () => {
  const models: BuildingModels = new Map([[HOUSE, [NARROW, WIDE, DEEP]]]);
  const byAsset = new Map([NARROW, WIDE, DEEP].map((one) => [one.assetId, one]));

  test("they stand unscaled on their own pads, entrance to the street, clear of each other", () => {
    for (const sampleHeight of [() => 0, (_x: number, z: number) => 100 + z * 0.15]) {
      const { recipe, buildings, furniture, fences } = village(models, sampleHeight);
      const houses = buildings.placements.filter(({ placement }) => placement.role === HOUSE);
      expect(houses.length).toBeGreaterThan(10);
      expect(new Set(houses.map(({ assetId }) => assetId)).size).toBe(3);
      const footprints = houses.map(({ assetId, placement }) => {
        const pad = recipe.generated.pads.find(({ id }) => id === placement.id)!;
        const { footprint, center, face, halfDepth } = buildingFootprint(assetId, placement, byAsset.get(assetId)!);
        expect([placement.scale, placement.color]).toEqual([undefined, undefined]);
        expect(placement.position[1]).toBe(pad.height);
        // The pad is the footprint and its margin: the front edge's middle is the opening the steps and the fence leave.
        expect(footprint.every(([x, z]) => insidePolygon(x, z, pad.polygon))).toBe(true);
        const side = Math.hypot(pad.polygon[1]![0] - pad.polygon[0]![0], pad.polygon[1]![1] - pad.polygon[0]![1]);
        expect(side).toBeCloseTo(byAsset.get(assetId)!.width + 2 * PAD_MARGIN, 1);
        const parcel = recipe.generated.parcels.find((one) => one.placement === placement.id)!;
        const half = parcel.polygon.length / 2, front = parcel.polygon.slice(0, half), back = parcel.polygon.slice(half);
        const distanceTo = (points: readonly WorldPoint[]) => Math.min(...points.map(([x, z]) => Math.hypot(x - center[0] - face[0] * halfDepth * 2, z - center[1] - face[1] * halfDepth * 2)));
        expect(distanceTo(front)).toBeLessThan(distanceTo(back));
        return footprint;
      });
      footprints.forEach((one, i) => footprints.slice(i + 1).forEach((other) => expect(polygonsOverlap(one, other)).toBe(false)));
      expect(buildings.sceneIssues!.filter(({ kind }) => kind === "buildingOverlap")).toEqual([]);

      // Furniture and fences read the model's footprint.
      expect(fences.placements.length).toBeGreaterThan(0);
      for (const { assetId, placement } of furniture.placements) {
        const { footprint } = buildingFootprint(assetId, placement, undefined);
        expect(footprints.some((one) => polygonsOverlap(one, footprint))).toBe(false);
      }
      for (const [a, b] of fences.placements.flatMap(panelsOf)) {
        for (let k = 0; k <= 20; k += 1) expect(footprints.some((one) => insidePolygon(a[0] + (b[0] - a[0]) * k / 20, a[1] + (b[1] - a[1]) * k / 20, one))).toBe(false);
      }
      expect(buildings.warnings.some((line) => /^settlement v1: models: \d+ Deep, \d+ Narrow, \d+ Wide$/.test(line))).toBe(true);
    }
  });

  test("a lot is entered in front of its model's door: steps and fence opening alike", () => {
    const doors: BuildingModel[] = [{ ...NARROW, entrance: -2 }, { ...WIDE, entrance: 3.5 }, { ...DEEP, entrance: 1 }];
    const { recipe, buildings, fences } = village(new Map([[HOUSE, doors]]), (_x, z) => 100 + z * 0.15);
    let flights = 0;
    for (const { assetId, placement } of buildings.placements.filter(({ placement: { role } }) => role === HOUSE)) {
      const { center, face, halfDepth } = buildingFootprint(assetId, placement, byAsset.get(assetId)!);
      const yaw = placement.rotation![1] * Math.PI / 180, offset = doors.find((one) => one.assetId === assetId)!.entrance!;
      // Local +X at this yaw: the door, as the model draws it.
      const door: WorldPoint = [center[0] + face[0] * halfDepth + Math.cos(yaw) * offset, center[1] + face[1] * halfDepth - Math.sin(yaw) * offset];
      const across = ([x, z]: readonly number[]) => Math.abs((x! - door[0]) * Math.cos(yaw) - (z! - door[1]) * Math.sin(yaw));
      const ahead = ([x, z]: readonly number[]) => (x! - door[0]) * face[0] + (z! - door[1]) * face[1];
      for (const stair of recipe.generated.pads.find(({ id }) => id === placement.id)!.stairs ?? []) {
        expect(across(stair.foot)).toBeLessThan(0.05);
        flights += 1;
      }
      for (const [a, b] of fences.placements.flatMap(panelsOf)) for (let k = 0; k <= 40; k += 1) {
        const spot = [a[0] + (b[0] - a[0]) * k / 40, a[1] + (b[1] - a[1]) * k / 40];
        expect(across(spot) < 0.6 && ahead(spot) > 0 && ahead(spot) < 6).toBe(false);
      }
    }
    expect(flights).toBeGreaterThan(3);
  });

  test("a role's lots are large enough for its smallest model", () => {
    const large = model("Large", 16, 12);
    const { recipe, buildings } = village(new Map([[HOUSE, [large]]]));
    const houses = buildings.placements.filter(({ placement }) => placement.role === HOUSE);
    expect(houses.length).toBeGreaterThan(0);
    expect(recipe.generated.parcels.some(({ partOf }) => partOf !== undefined)).toBe(true);
    expect(buildings.warnings.filter((line) => line.includes("fit none"))).toEqual([]);
  });

  test("without models the buildings are the boxes they were", () => {
    const steep = village(undefined, (_x, z) => 100 + z * 0.15);
    // Taken from the stage before models were read (e46ce692), without its walls and steps: those became structures in PB1.
    const boxes = steep.buildings.placements.filter(({ placement }) => !placement.role?.startsWith("structure."));
    expect(boxes.length).toBeLessThan(steep.buildings.placements.length);
    expect(stableHex(JSON.stringify([boxes, steep.recipe.generated, steep.furniture.placements]))).toBe("6c7794ca8719320a032ff70a0c0202ab");
    // A role without models keeps its boxes' sizes beside one that has them.
    const sizes = (run: ReturnType<typeof village>) => run.buildings.placements.filter(({ placement }) => placement.role === "building.commercial.shop").map(({ assetId, placement }) => [assetId, placement.scale]);
    expect(sizes(village(models))).toEqual(sizes(village()));
  });
});

describe("the colour of a model", () => {
  const colored = (colors: string[]) => {
    const own = profile();
    own.roles[HOUSE]!.colors = colors;
    return village(new Map([[HOUSE, [NARROW]]]), undefined, own).buildings.placements.filter(({ placement }) => placement.role === HOUSE).map(({ placement }) => placement.color);
  };
  test("comes from the role's list, more than one of them, and only when it has one", () => {
    const colors = ["#f2ece0", "#d9c3a0", "#b9c6d0"], houses = colored(colors);
    expect(houses.length).toBeGreaterThan(2);
    expect(houses.every((color) => colors.includes(color!))).toBe(true);
    expect(new Set(houses).size).toBeGreaterThan(1);
    expect(new Set(colored([]))).toEqual(new Set([undefined]));
  });
});

test("a share of a role's models stands worn, within its range; without one all are clean", () => {
  const wears = (wear?: { share: number; amount: [number, number] }) => {
    const own = profile();
    if (wear) own.roles[HOUSE]!.wear = wear;
    return village(new Map([[HOUSE, [NARROW]]]), undefined, own).buildings.placements.filter(({ placement }) => placement.role === HOUSE).map(({ placement }) => placement.wear);
  };
  expect(new Set(wears())).toEqual(new Set([undefined]));
  const some = wears({ share: 0.5, amount: [0.3, 0.6] }), worn = some.filter((wear) => wear !== undefined);
  expect(worn.length).toBeGreaterThan(0);
  expect(worn.length).toBeLessThan(some.length);
  expect(worn.every((wear) => wear >= 0.3 && wear <= 0.6)).toBe(true);
});

describe("where a role's models come from", () => {
  const [ready, listed, first, second, recipe] = ["ready", "listed", "first", "second", "recipe"].map((name) => `ast_${stableHex(name)}`) as [AssetId, AssetId, AssetId, AssetId, AssetId];
  const source = (state: GeneratedSource["state"]): GeneratedSource =>
    ({ recipe, name: "House", state, approval: null, placements: state === "built" ? [first, second] : [], foliageTypes: [], youngFoliageTypes: [] });
  const input = (models: WorldBrief["models"], state: GeneratedSource["state"] = "built") => {
    const own = profile();
    own.roles[HOUSE]!.assetIds = [listed];
    own.roles["open.square"]!.assetIds = [listed];
    return { brief: { models } as WorldBrief, profile: own, assetIdForFile: (file: string) => (file === ready ? file : null), generated: (id: AssetId) => (id === recipe ? source(state) : null) };
  };

  test("the profile's list, or the brief's rows over it; a recipe's prototypes through the same rows", () => {
    expect(buildingModelIds(input([])).get(HOUSE)).toEqual([listed]);
    expect(buildingModelIds(input([{ role: HOUSE, source: "ready", file: ready }, { role: HOUSE, source: "generated", recipe }])).get(HOUSE)).toEqual([ready, first, second]);
    const own = input([]);
    own.profile.roles[HOUSE]!.assetIds = [recipe, listed, first];
    expect(buildingModelIds(own).get(HOUSE)).toEqual([first, second, listed]);
    // Rows that give nothing leave the box, not the profile's list.
    expect(buildingModelIds(input([{ role: HOUSE, source: "generated", recipe }], "missing")).has(HOUSE)).toBe(false);
  });

  test("open ground and an asset nothing measures are reported and left out", () => {
    const { buildingModels, warnings } = resolveBuildingModels(input([{ role: HOUSE, source: "ready", file: ready }, { role: HOUSE, source: "generated", recipe }]),
      (id) => (id === second ? null : { name: id, width: 8, depth: 8, offset: [0, 0], fromBounds: false }));
    expect(buildingModels.get(HOUSE)?.map(({ assetId }) => assetId)).toEqual([ready, first]);
    expect([...buildingModels.keys()]).toEqual([HOUSE]);
    expect(warnings).toEqual([expect.stringContaining(second), "open.square is open ground; its models are not used"]);
  });
});
