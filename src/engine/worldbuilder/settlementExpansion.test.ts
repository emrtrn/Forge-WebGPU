import { expect, test } from "vitest";
import { createWorldRecipe, normalizeWorldRecipe, type GeneratedSite } from "./recipe.ts";
import { districtSites, fitSettlement } from "./settlementCapacity.ts";
import { estimateCoreRadius } from "./siteSelection.ts";
import { availableSettlementLayouts, chooseSettlementLayout } from "./settlementLayout.ts";
import { randomWorldBrief } from "./randomWorld.ts";
import { randomWorldRequest, readRandomWorldChoices } from "./randomWorldChoices.ts";
import { normalizeWorldBrief } from "./worldBrief.ts";
import { streetBlocks } from "./streetBlocks.ts";
import type { StreetLine } from "./masks.ts";
import type { StageInput } from "./stage.ts";

const avenue: StreetLine = { id: "avenue", edge: "main", points: [[-400, 0], [400, 0]], halfWidths: [4, 4], heights: [0, 0] };

test("PSL.5 a second centre requires a continuous realised road and round-trips with a single program", () => {
  const recipe = createWorldRecipe("secondary", 1);
  const site: GeneratedSite = {
    settlement: "v", center: [0, 0], coreRadius: 75, dwellings: 50,
    core: [[-60, -60], [60, -60], [60, 60], [-60, 60]],
    program: [{ role: "building.civic.hall", count: 1, source: "profile", siting: "center" }],
  };
  recipe.plan.settlements.push({ id: "v", type: "town", center: [0, 0], population: 150, source: "manual" });
  recipe.generated.sites.push(site);
  const input: StageInput = { recipe, profile: null, sampleHeight: () => 0, terrains: [], layout: { instances: [] } };
  const town = recipe.plan.settlements[0]!;
  const { heights, ...unbuilt } = avenue;
  expect(heights).toBeDefined();
  expect(districtSites(input, town, site, [unbuilt], 24)).toEqual([]);
  expect(districtSites(input, town, site, [{ ...avenue, points: [[0, 160], [400, 160]] }], 24)).toEqual([]);
  const near: StreetLine = { ...avenue, points: [[-80, 0], [80, 0]] };
  const far: StreetLine = { ...avenue, id: "spur", points: [[80, 0], [380, 0]] };
  expect(districtSites(input, town, site, [near, far], 24).length).toBeGreaterThan(0);
  expect(districtSites(input, town, site, [near, { ...far, points: [[86, 0], [380, 0]] }], 24)).toEqual([]);
  const [district] = districtSites(input, town, site, [avenue], 24);
  expect(district).toBeDefined();
  expect(Math.abs(district!.center[0])).toBeGreaterThan(site.coreRadius + district!.radius);
  site.district = district!;
  const loaded = normalizeWorldRecipe(JSON.parse(JSON.stringify(recipe)));
  expect(loaded.issues).toEqual([]);
  expect(loaded.recipe!.generated.sites).toEqual([site]);
});

test("PSL.6 road raster separates blocks including the walk and keeps the openings connected", () => {
  const ring: StreetLine = {
    id: "block", points: [[-35, -35], [35, -35], [35, 35], [-35, 35], [-35, -35]], halfWidths: [6, 6, 6, 6, 6],
  };
  const closed = streetBlocks([0, 0], 100, [ring]);
  expect(closed.at([30, 0])).toBe(0);
  expect(closed.at([0, 0])).not.toEqual(closed.at([80, 0]));
  expect(streetBlocks([0, 0], 100, [{ ...ring, points: ring.points.slice(1) }]).count).toBe(1);
  expect(availableSettlementLayouts("plain")).toEqual(expect.arrayContaining(["grid", "radial", "hybrid"]));
  expect(availableSettlementLayouts("island")).not.toContain("grid");
  expect(availableSettlementLayouts("hills")).not.toContain("radial");
  expect(chooseSettlementLayout("grid", "mountains", null).reason).toContain("forbidden");
});

test("PSL.7 City passes through the shared choices and brief, but mountains reject it", () => {
  const choices = readRandomWorldChoices({ settlements: ["city"], landform: "plain", settlementLayouts: ["grid"] });
  const request = randomWorldRequest(choices);
  expect(request.settlements).toEqual([{ type: "city", layout: "grid" }]);
  expect(() => randomWorldBrief({ ...request, landform: "mountains", id: "city", name: "City" })).toThrow(/City/);
  const data = { id: "city", type: "city", center: [0, 0], layout: "grid" };
  const base = { ...request, id: "test", name: "test", settlements: [], roads: false as const };
  const plain = randomWorldBrief(base).brief;
  const town = normalizeWorldBrief({ ...plain, settlements: [data] });
  expect(town.issues).toEqual([]);
  expect(town.brief!.settlements[0]).toMatchObject({ population: 1800, radius: 550 });
  const mountains = randomWorldBrief({ ...base, landform: "mountains" }).brief;
  expect(normalizeWorldBrief({ ...mountains, settlements: [data] }).issues.join()).toContain("City");
});

test.each(["auto", "grid", "radial"] as const)("PSL.7 a short %s City grows its core inside the search radius", layout => {
  const recipe = createWorldRecipe("city-growth", 1);
  const coreRadius = estimateCoreRadius({ dwellings: 150, lines: [] }, null);
  const half = coreRadius / Math.SQRT2;
  const site: GeneratedSite = {
    settlement: "c", center: [0, 0], coreRadius, dwellings: 150, program: [],
    core: [[-half, -half], [half, -half], [half, half], [-half, half]],
  };
  recipe.plan.settlements.push({ id: "c", type: "city", center: [0, 0], radius: 550, population: 1800, layout, source: "manual" });
  recipe.generated.sites.push(site);
  const input: StageInput = { recipe, profile: null, sampleHeight: () => 0, terrains: [], layout: { instances: [] } };
  // Stands for sloping ground: the first core holds too few homes, a wider one holds them all.
  const fitted = fitSettlement(input, recipe.plan.settlements[0]!, site, candidate => {
    const missing = candidate.coreRadius > coreRadius * 1.2 ? 0 : 85;
    return {
      site: candidate,
      capacity: {
        parcels: 150 - missing, steep: 0, usableFrontage: 0, rejectedBuildings: 0, geometryIssues: 0,
        unmet: missing ? [{ role: "building.residential.detached", count: 150, missing, reason: "tooSmall" as const }] : [],
      },
    };
  });
  expect(fitted.capacity.unmet).toEqual([]);
  expect(fitted.site.coreRadius).toBeGreaterThan(coreRadius * 1.2);
  expect(fitted.site.coreRadius).toBeLessThanOrEqual(550);
});

test.each(["auto", "grid"] as const)("PSL.8 a %s City that holds its buildings gets no second neighbourhood", layout => {
  const recipe = createWorldRecipe("city-fits", 1);
  const site: GeneratedSite = { settlement: "c", center: [0, 0], coreRadius: 120, dwellings: 150, program: [], core: [[-85, -85], [85, -85], [85, 85], [-85, 85]] };
  recipe.plan.settlements.push({ id: "c", type: "city", center: [0, 0], radius: 550, population: 1800, layout, source: "manual" });
  recipe.generated.sites.push(site);
  const input: StageInput = { recipe, profile: null, sampleHeight: () => 0, terrains: [], layout: { instances: [] } };
  const tried: GeneratedSite[] = [];
  const fitted = fitSettlement(input, recipe.plan.settlements[0]!, site, candidate => {
    tried.push(candidate);
    return { site: candidate, capacity: { parcels: 160, steep: 0, usableFrontage: 0, rejectedBuildings: 0, geometryIssues: 0, unmet: [] } };
  });
  expect(tried).toEqual([site]);
  expect(fitted.site.district).toBeUndefined();
});
