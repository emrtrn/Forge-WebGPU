import { terrainPad } from "./banks.ts";
import { readFileSync } from "node:fs";
import { expect, test } from "vitest";
import { applyTerrainUndoPatches, createTerrainEditWorld } from "../terrain/terrainEdit.ts";
import { terrainHeightAt } from "../terrain/terrainHeightQuery.ts";
import { createTerrainPadPatches } from "../terrain/terrainPads.ts";
import { createFlatTerrainTile, tileKey, type WorldTerrainDef } from "../terrain/terrainTypes.ts";
import type { BriefTerrain } from "./briefTerrain.ts";
import { settlementTrees } from "./build/settlementTrees.ts";
import { squareCuts } from "./build/squareCut.ts";
import { applyStageRun, runStage } from "./build/stageRun.ts";
import { createWorldRecipe, normalizeWorldRecipe } from "./recipe.ts";
import { normalizeRegionProfile } from "./regionProfile.ts";
import { squareCrossing, squarePlane } from "./square.ts";
import { crossingZone } from "./furniture.ts";
import { squareFrame, squareLayout } from "./squareLayout.ts";
import type { StageInput } from "./stage.ts";
import { buildingsStage } from "./stages/buildings.ts";
import { furnitureStage } from "./stages/furniture.ts";
import type { WorldBrief } from "./worldBrief.ts";

function town(grade: number): StageInput {
  const recipe = createWorldRecipe("market", 11);
  recipe.plan.settlements.push({ id: "s", type: "town", source: "manual", center: [0, 10] });
  recipe.generated.sites.push({ settlement: "s", center: [0, 10], coreRadius: 80, score: 1, dwellings: 10, program: [] });
  recipe.generated.parcels.push({ id: "lot", settlement: "s", role: "open.square", landUse: "open",
    polygon: [[-22, 5], [22, 5], [22, 35], [-22, 35]] });
  const profile = normalizeRegionProfile(JSON.parse(readFileSync("tests/engine/fixtures/neutral.regionprofile.json", "utf8"))).profile!;
  profile.roles["open.square"]!.footprint = { width: [29, 29], depth: [22, 22] };
  profile.streetFurniture = [
    { placement: "square", count: 4, role: "prop.seat.bench", assetIds: ["bench"], size: [1.8, 1, 0.55] },
    { placement: "square", count: 1, role: "prop.light.square", assetIds: ["lamp"], size: [0.42, 4, 0.42] },
    { placement: "square", count: 1, role: "prop.bin.square", assetIds: ["bin"], size: [0.42, 1, 0.42] },
  ];
  profile.paving = { surface: "stone", square: "pavers", soil: "earth", kerb: "kerb" };
  return {
    recipe, profile, roadSections: true, layout: { instances: [] }, sampleHeight: () => 10,
    terrains: [{ id: "t", min: [-80, -80], max: [80, 80], locked: false, layers: [], spacing: 2, splines: [{
      id: "main", name: "Main", coordinateSpace: "world", smooth: false,
      points: [-50, 50].map((x, i) => ({ id: `p${i}`, position: [x, 10 + x * grade, 0], width: 6, falloff: 3 })),
      segments: [{ id: "leg", startPointId: "p0", endPointId: "p1", deform: { enabled: true, flatten: true, raiseTerrain: true, lowerTerrain: true } }],
    }] }],
  };
}

test.each([0, 0.05, -0.05, 0.12])("grade %s keeps at least half the front step-free", grade => {
  const input = town(grade), result = buildingsStage.run(input);
  const frame = squareFrame(result.generated!.pads!);
  expect(frame.slope).toBeCloseTo(Math.sign(grade) * 0.03, 4);
  expect(result.placements[0]!.placement).toMatchObject({ id: "wb-building-lot", role: "open.square" });
  expect(result.placements[0]!.assetId).toBe("structure:paving#pavers,kerb");
  let open = 0, width = 0;
  for (const { placement: p } of result.placements) {
    if (!p.points) continue;
    expect(p.position).toEqual(result.placements[0]!.placement.position);
    expect(p.rotation).toEqual(result.placements[0]!.placement.rotation);
    const [a, b, c, d] = p.points.map(({ at }) => at);
    if (a![2] >= 0) continue;
    const length = b![0] - a![0];
    expect(length).toBeLessThanOrEqual(4);
    width += length;
    for (const [edge, toe] of [[a!, d!], [b!, c!]] as const) {
      expect(Math.abs(edge[1] - toe[1])).toBeLessThanOrEqual(-edge[2] * 0.1 + 1e-6);
    }
    if ([c!, d!].every(([x, y]) => Math.abs(frame.level(x) - y - p.position[1]) < 1e-5)) open += length;
  }
  expect(width).toBeCloseTo(32);
  expect(open).toBeGreaterThanOrEqual(width / 2);
  if (!grade) expect(open).toBeCloseTo(width);
  if (grade === 0.12) expect(result.placements.some(p => p.placement.id.startsWith("wb-building-lot-wall-"))).toBe(true);
});

test("the flight tapers to the landing, strips follow its plane and the rear retreats from excessive cut", () => {
  const input = town(0.05);
  const built = buildingsStage.run({ ...input, sampleHeight: (_, z) => z > 20 ? 15 : 10 });
  const pads = built.generated!.pads!, frame = squareFrame(pads);
  expect(frame.depth).toBeGreaterThanOrEqual(12);
  expect(frame.depth).toBeLessThanOrEqual(15);
  for (const p of pads) {
    expect(p.building).toBe(frame.id);
    expect(p.polygon[1]![0] - p.polygon[0]![0]).toBeLessThanOrEqual(4);
    for (const [x] of p.polygon) {
      const clearance = frame.level(x + 16) - p.height;
      expect(clearance).toBeGreaterThan(0);
      expect(clearance).toBeLessThanOrEqual(0.12);
    }
  }
  const steps = built.placements.filter(p => p.placement.id.includes("-step-"));
  expect(steps.length).toBeGreaterThan(1);
  expect(steps.length).toBeLessThanOrEqual(6);
  let span = frame.width, last = 0;
  for (const { placement: p } of steps) {
    const [a, b, c] = p.points!.map(q => q.at);
    expect(c![2] - b![2]).toBeCloseTo(0.35);
    expect(b![0]).toBeLessThan(span);
    expect(last - a![1]).toBeLessThanOrEqual(0.17);
    expect(built.placements.some(({ placement }) => placement.points?.[0]?.at[2]! < 0
      && placement.points!.some(({ at }) => Math.abs(at[0] - b![0]) < 1e-5 && Math.abs(at[1] - b![1]) < 1e-5))).toBe(true);
    span = b![0];
    last = a![1];
  }
});

test("a bake and recipe round trip preserve the square. Legacy and unrealised streets keep slabs", () => {
  const input = town(0.05), first = runStage(buildingsStage, input);
  expect(first.errors).toEqual([]);
  const def: WorldTerrainDef = {
    schema: 1, type: "worldTerrain", name: "Square", tileQuads: 32, spacing: 2, tilesX: 1, tilesZ: 1,
    origin: [-32, 10, -32], heightMin: -64, heightMax: 64, layers: [{ id: "grass", name: "Grass", color: "#ffffff" }],
    tiles: [{ key: tileKey(0, 0), minHeight: 0, maxHeight: 0 }], collision: true,
  };
  const world = createTerrainEditWorld(def, [createFlatTerrainTile(def, 0, 0)]);
  const pads = first.recipeAfter.generated.pads, layout = { instances: [] };
  applyStageRun(layout, first);
  applyTerrainUndoPatches(world, createTerrainPadPatches(world, pads.map(terrainPad)));
  applyTerrainUndoPatches(world, squareCuts(world, pads, layout));
  const again = runStage(buildingsStage, { ...input, recipe: normalizeWorldRecipe(first.recipeAfter).recipe!, sampleHeight: (x, z) => terrainHeightAt(def, world, x, z) });
  expect(again.recipeAfter).toEqual(first.recipeAfter);
  expect(again.placements).toEqual(first.placements);
  const { roadSections: _, ...legacy } = input;
  expect(buildingsStage.run(legacy).placements[0]!.assetId).toBe("shape:cube");
  expect(buildingsStage.run({ ...input, terrains: [] })).toEqual(buildingsStage.run({ ...legacy, terrains: [] }));
});

test("a flat street allows the closest feasible natural level", () => {
  const plane = squarePlane([0, 4, 8, 12].map(x => ({ x, street: 10, run: 3 })), 10.1);
  expect(plane.y).toBeCloseTo(10.1);
  expect(plane.open).toBe(12);
});

test("planting and props share the finished surface and leave the middle and the approach clear", () => {
  const input = town(0.05), run = runStage(buildingsStage, input);
  const recipe = run.recipeAfter, frame = squareFrame(recipe.generated.pads);
  applyStageRun(input.layout, run);
  const trees = settlementTrees({ settlements: recipe.plan.settlements, models: [{ role: "vegetation.tree" }] } as unknown as WorldBrief,
    {} as BriefTerrain, recipe, []).placements;
  expect(trees.map(t => t.id)).toEqual(["s-tree", "s-tree-2", "s-tree-3"]);
  expect(run.placements.filter(p => p.assetId === "structure:paving#earth,kerb")).toHaveLength(3);
  const props = furnitureStage.run({ ...input, recipe }).placements;
  expect(props.map(p => p.assetId).sort()).toEqual(["bench", "bench", "bench", "bench", "bin", "lamp"]);
  for (const { at: [x], y } of trees) expect(y).toBeCloseTo(frame.level(x + 16) + 0.02, 3);
  for (const { placement: p } of props) {
    const [x, y, z] = p.position;
    expect(y).toBe(Number(frame.level(x + 16).toFixed(3)));
    const yaw = p.rotation![1] * Math.PI / 180;
    expect(-x * Math.sin(yaw) + (5 + frame.depth / 2 - z) * Math.cos(yaw)).toBeGreaterThan(0);
  }
  for (const [x, z] of [...trees.map(t => t.at), ...props.map(p => [p.placement.position[0], p.placement.position[2]] as const)]) {
    expect(Math.abs(x) > 6 || z > 10 + frame.depth / 2).toBe(true);
  }
  const village = squareLayout(frame, true, input.profile!.streetFurniture);
  expect(village.trees).toHaveLength(1);
  expect(village.props.filter(p => p.rule === 0)).toHaveLength(2);
});

test("a crossing lies straight ahead of the nearest door that looks onto the square", () => {
  const strip = (i: number) => ({
    id: `a-strip-${i}`, settlement: "town", building: "a", height: 0,
    polygon: [[i * 10, 10], [i * 10 + 10, 10], [i * 10 + 10, 30], [i * 10, 30]] as [number, number][],
  });
  const square = squareFrame([strip(0), strip(1)]);
  const door = (x: number, z: number, outward: [number, number] = [0, 1]) => ({ at: [x, z] as [number, number], outward, room: 4 });
  expect(squareCrossing(square, [door(5, -20), door(12, -8)])).toEqual([12, 3]);
  // Turned away, past the end of the front, and too far down the road.
  expect(squareCrossing(square, [door(12, -8, [0, -1]), door(26, -8), door(12, -60)])).toBeNull();
});

test("a crossing's ground reaches over the sidewalks at both its ends", () => {
  const street = { id: "s", points: [[0, 0], [40, 0]] as [number, number][], halfWidths: [4, 4], walks: [{ width: 2, height: 0.15, to: 6.5 }] };
  const zone = crossingZone([10, 0.2], 3, [street as never])!;
  expect([Math.min(...zone.map(p => p[0])), Math.max(...zone.map(p => p[0]))]).toEqual([8.5, 11.5]);
  expect(Math.min(...zone.map(p => p[1]))).toBeLessThan(-6.5);
  expect(Math.max(...zone.map(p => p[1]))).toBeGreaterThan(6.5);
  expect(crossingZone([10, 9], 3, [street as never])).toBeNull();
});
