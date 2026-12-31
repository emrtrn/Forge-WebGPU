import { expect, test } from "vitest";
import { easeNeighbours, gradedGround } from "./banks.ts";
import { FOUNDATION, planBuilding } from "./buildings.ts";
import { doorBand, padLevel } from "./doorLevel.ts";
import { planEntrance } from "./entrance.ts";
import type { WorldPoint } from "./normalize.ts";
import { createWorldRecipe, type GeneratedParcel } from "./recipe.ts";
import type { StageInput } from "./stage.ts";
import { buildingsStage } from "./stages/buildings.ts";
import { landUseStage } from "./stages/landUse.ts";

const home = "building.residential.house", shop = "building.commercial.shop";
const lot = (id: string, x: number, depth = 35): GeneratedParcel => ({
  id, settlement: "s1", polygon: [[x - 10, 8], [x + 10, 8], [x + 10, 8 + depth], [x - 10, 8 + depth]],
});
const street = { points: [[-120, 0], [120, 0]] as WorldPoint[], halfWidths: [3, 3], heights: [10, 10] };

function slope(mean: number, grade = 0.2) {
  return planBuilding({
    lot: [lot("a", 0)], landUse: "residential", spec: undefined, parcel: undefined,
    random: () => 0, sampleHeight: x => mean + grade * x, roadGround: () => 10,
    corridors: [street], doorLevel: doorBand("residential")!,
  })!;
}

test("the nearest permitted level keeps the natural mean in band and limits both cut and fill at the pad edge", () => {
  // An 8 m footprint and 1.5 m margins give 1.1 m of relief either side of the mean.
  for (const [mean, level] of [[10.5, 10.5], [11, 10.6], [8, 9.4], [14, 11.6], [4, 6.4], [16, 13.6]] as const) {
    const building = slope(mean);
    expect(building.pad.height).toBe(level);
    expect(building.base).toBeCloseTo(level - FOUNDATION);
    expect(building.approach!.level).toBe(level);
    expect(building.grading).toBeCloseTo(Math.abs(level - mean) + 0.8);
    expect(planEntrance(building.approach!).fits).toBe(true);
  }
  expect(slope(4, 1).pad.height).toBe(4);
  expect(padLevel(4, 10, { below: 0, above: 0 }, [0, 9])).toBe(5);
});

function town(parcels: GeneratedParcel[], sampleHeight: StageInput["sampleHeight"], grade = 0): StageInput {
  const recipe = createWorldRecipe("doors", 7);
  recipe.plan.settlements.push({ id: "s1", type: "village", source: "manual", center: [0, 0] });
  recipe.generated.parcels = parcels;
  return {
    recipe, profile: null, roadSections: true, layout: { instances: [] }, sampleHeight,
    terrains: [{ id: "t", min: [-150, -150], max: [150, 150], locked: false, layers: [], splines: [{
      id: "s", name: "street", coordinateSpace: "world", smooth: false,
      points: street.points.map(([x, z], i) => ({ id: `p${i}`, position: [x, 10 + grade * x, z], width: 6, falloff: 3 })),
      segments: [{ id: "seg", startPointId: "p0", endPointId: "p1", deform: { enabled: true, flatten: true, raiseTerrain: true, lowerTerrain: true } }],
    }] }],
  };
}

test("only a step-free home drops the kerb, and legacy roads and unrealised streets keep the natural mean", () => {
  const parcels = [shop, "building.civic.hall", home].map((role, i) => ({ ...lot(String(i), i * 35), role }));
  const input = town(parcels, (x, z) => z < 8 || x > 55 ? 10 : 8);
  const built = buildingsStage.run(input);
  expect(built.generated!.pads!.map(p => [p.height, p.stairs])).toEqual([[10, undefined], [10, undefined], [10, undefined]]);
  expect(built.changedSplines![0]!.spline.entrances).toMatchObject([{ position: [70, 10, 3] }]);
  expect(built.warnings.join(" ")).not.toContain("off the street");
  const { roadSections: _, ...legacy } = input;
  expect(buildingsStage.run(legacy).generated!.pads!.map(p => p.height)).toEqual([8, 8, 10]);
  expect(buildingsStage.run({ ...input, terrains: [] })).toEqual(buildingsStage.run({ ...legacy, terrains: [] }));
});

test("overlapping boxes follow the shop, or the mean of the shops, before reporting", () => {
  const parcels = [home, shop, shop].map((role, i) => ({ ...lot(String(i), i * 2, 12), role }));
  const input = town(parcels, (x, z) => z < 8 ? 10 + x / 10 : 12, 0.1);
  const { roadSections: _, ...legacy } = input;
  const noStreet = { ...legacy, terrains: [], sampleHeight: (x: number) => 10 + x / 10 };
  expect(buildingsStage.run({ ...noStreet, roadSections: true })).toEqual(buildingsStage.run(noStreet));
  const single = buildingsStage.run(town(parcels.slice(0, 2), input.sampleHeight, 0.1));
  expect(single.generated!.pads!.map(p => p.height)).toEqual([10.2, 10.2]);
  const group = buildingsStage.run(input);
  expect(group.generated!.pads!.map(p => p.height)).toEqual([10.3, 10.3, 10.3]);
  expect(group.warnings.filter(w => w.includes("off the street"))).toEqual([
    "settlement s1: 2 doors off the street's level: 2 building.commercial.shop (up to 0.1 m below and 0.1 m above)",
  ]);
});

test("a flush shop passes over excessive fill, keeps the home and stays put on baked ground", () => {
  const input = town([lot("near", 0), lot("far", 90)], (x, z) => z < 8 ? 10 : x < 30 ? 6 : 7);
  input.recipe.generated.sites.push({ settlement: "s1", center: [0, 0], score: 1, coreRadius: 100, dwellings: 1,
    program: [{ role: shop, count: 1, siting: "mainRoad", source: "profile" }] });
  const { roadSections: _, ...legacy } = input;
  expect(landUseStage.run(legacy).generated!.parcels![0]!.role).toBe(shop);
  const close = town([lot("near", 0), lot("far", 40)], (x, z) => z < 8 || x > 20 ? 10 : 7);
  close.recipe.generated.sites = input.recipe.generated.sites;
  expect(landUseStage.run(close).generated!.parcels![1]!.role).toBe(shop);
  const assigned = landUseStage.run(input).generated!.parcels!;
  expect(assigned.map(p => p.landUse)).toEqual(["residential", "commercial"]);
  input.recipe.generated.parcels = assigned;
  const built = buildingsStage.run(input).generated!;
  expect(built.pads![1]!.height).toBe(10);
  Object.assign(input.recipe.generated, built);
  expect(landUseStage.run({ ...input, sampleHeight: () => 10 }).generated!.parcels).toEqual(built.parcels);
});

test("a limited pad and its step-back survive a bake that would let an earlier candidate fit", () => {
  const input = town([{ ...lot("a", 0), role: home }], (_x, z) => z < 8 ? 10 : 2);
  const first = buildingsStage.run(input);
  const pad = first.generated!.pads![0]!;
  expect(pad.height).toBe(6.5);
  expect(pad.stairs).toHaveLength(1);
  expect(first.warnings).toContain("settlement s1: 1 door off the street's level: 1 building.residential.house (up to 3.5 m below)");
  Object.assign(input.recipe.generated, first.generated);
  const rerun = buildingsStage.run({ ...input, sampleHeight: (_x, z) => z < 8 ? 10 : pad.height });
  expect(rerun.generated).toEqual(first.generated);
  expect(rerun.placements).toEqual(first.placements);
});

test("houses on a hillside street stand on soft banks: no wall, no steps, and a re-run on the baked ground changes nothing", () => {
  const parcels = [-26, 0, 26].map((x, i) => ({ ...lot(String(i), x), role: home }));
  // The street climbs 8% and the hillside 20% away from it.
  const natural = (x: number, z: number): number => 10 + 0.08 * x + 0.2 * z;
  const input = town(parcels, natural, 0.08);
  const first = buildingsStage.run(input);
  const pads = first.generated!.pads!;
  expect(pads.every((pad) => pad.bank! > 0 && !pad.walls && !pad.stairs)).toBe(true);
  expect(first.warnings.join(" ")).not.toContain("off the street");
  const baked = gradedGround(input, pads, natural);
  // Behind the middle house the ground is back on the hillside, and never steeper than a bank on the way.
  const [x, back] = [0, Math.max(...pads[1]!.polygon.map(([, z]) => z))];
  expect(baked(x, back)).toBeCloseTo(pads[1]!.height, 6);
  expect(baked(x, back + 25)).toBe(natural(x, back + 25));
  for (let d = 0; d < 25; d += 1) expect(Math.abs(baked(x, back + d + 1)! - baked(x, back + d)!)).toBeLessThan(0.6);
  Object.assign(input.recipe.generated, first.generated);
  const rerun = buildingsStage.run({ ...input, sampleHeight: baked });
  expect(rerun.generated).toEqual(first.generated);
  expect(rerun.placements).toEqual(first.placements);
});

test("close neighbours on a steep street move towards each other inside their door bands, unless a level is fixed", () => {
  const street = { points: [[-60, 0], [60, 0]] as WorldPoint[], halfWidths: [3, 3], heights: [4, 16] };
  const plan = (x: number) => planBuilding({
    lot: [lot("a", x)], landUse: "residential", spec: undefined, parcel: undefined, random: () => 0, banked: true,
    sampleHeight: (u) => 10 + 0.1 * u, roadGround: (u) => 10 + 0.1 * u, corridors: [street], doorLevel: doorBand("residential")!,
  })!;
  const row = (fixed: boolean) => [-6, 6].map((x) => ({ building: plan(x), band: doorBand("residential"), fixed }));
  const step = (pair: ReturnType<typeof row>) => pair[1]!.building.pad.height - pair[0]!.building.pad.height;
  const before = step(row(false));
  const eased = row(false);
  easeNeighbours(eased, (u) => 10 + 0.1 * u);
  expect(step(eased)).toBeLessThan(before - 0.5);
  for (const { building } of eased) expect(Math.abs(building.pad.height - (10 + 0.1 * building.entrance[0]))).toBeLessThanOrEqual(0.601);
  const kept = row(true);
  easeNeighbours(kept, (u) => 10 + 0.1 * u);
  expect(step(kept)).toBe(before);
});
