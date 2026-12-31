/**
 * World Builder F1, step 3: the region profile (plan v0.4 §13.3 L0, §13.4).
 * Everything cultural the settlement generators read lives here; the neutral
 * fixture is the profile Forge's own tests build with.
 */
// Ported from Forge WebGL tests/engine/regionProfile.test.ts @ forge-webgl-final (04b5fb23): checks unchanged, run by
// Vitest; 2 check(s) not yet portable left out. docs/PORT_LOG.md §2.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { applyRoadVariant, extendRegionProfile, landUseCompatibility, normalizeRegionProfile, regionProfileAssetIds, resolveRegionProfileRoads, type RegionProfile } from "./regionProfile.ts";
import { resolveStreetClass } from "./roadClass.ts";
import { test } from "vitest";


type Check = (label: string, fn: () => void) => void;

const NEUTRAL_PATH = "tests/engine/fixtures/neutral.regionprofile.json";

test("door bands inherit each offset and reject missing, non-finite or negative distances", () => {
  const base = neutral(), role = "building.commercial.shop";
  base.roles[role].doorLevel = { below: 0, above: 0.1 };
  const extended = extendRegionProfile(base, { roles: { [role]: { doorLevel: { above: 0.25 } } } });
  const result = normalizeRegionProfile(extended);
  assert.deepEqual(result.issues, []);
  assert.deepEqual(result.profile!.roles[role]!.doorLevel, { below: 0, above: 0.25 });
  for (const value of [null, { below: -1, above: 0 }, { below: 0, above: Infinity }, { above: 1 }]) {
    base.roles[role].doorLevel = value;
    const { profile, issues } = normalizeRegionProfile(base);
    assert.ok(issues.some(issue => issue.includes("doorLevel")));
    assert.equal(profile!.roles[role]!.doorLevel, undefined);
  }
});

test("square counts are bounded and its optional materials participate in asset resolution", () => {
  const paving = { surface: "stone", kerb: "edge", square: "pavers", soil: "earth" };
  const rule = { role: "prop.seat.bench", placement: "square", count: 4, size: [1.8, 1, 0.5] };
  const input = { ...neutral(), paving, streetFurniture: [rule] };
  const { profile, issues } = normalizeRegionProfile(input);
  assert.deepEqual(issues, []);
  assert.equal(profile!.streetFurniture[0]!.count, 4);
  assert.deepEqual(regionProfileAssetIds(profile!).filter(p => p.where.startsWith("paving.")).map(p => p.id), Object.values(paving));
  for (const count of [0, 13, 1.5, undefined]) {
    assert.match(normalizeRegionProfile({ ...input, streetFurniture: [{ ...rule, count }] }).issues[0]!, /count/);
  }
  const gate = { ...rule, placement: "gate", roadClasses: ["local"] };
  assert.match(normalizeRegionProfile({ ...input, streetFurniture: [gate] }).issues[0]!, /count/);
  assert.match(normalizeRegionProfile({ ...input, paving: { ...paving, soil: "" } }).issues[0]!, /paving.soil/);
});

function neutral(): Record<string, any> {
  return JSON.parse(readFileSync(NEUTRAL_PATH, "utf8")) as Record<string, any>;
}

function neutralProfile(): RegionProfile {
  const { profile, issues } = normalizeRegionProfile(neutral());
  assert.deepEqual(issues, []);
  return profile!;
}

export function registerRegionProfileTests(check: Check): void {

  check("region profile: not-a-profile documents normalize to null", () => {
    assert.equal(normalizeRegionProfile([]).profile, null);
    assert.equal(normalizeRegionProfile({ ...neutral(), schemaVersion: 2 }).profile, null);
    assert.equal(normalizeRegionProfile({ ...neutral(), id: "has space" }).profile, null);
    assert.equal(normalizeRegionProfile({ ...neutral(), label: "  " }).profile, null);
  });

  check("region profile: land-use compatibility reads either direction with same/different defaults", () => {
    const profile = neutralProfile();
    assert.equal(landUseCompatibility(profile, "industrial", "residential"), -0.8);
    assert.equal(landUseCompatibility(profile, "residential", "industrial"), -0.8);
    assert.equal(landUseCompatibility(profile, "civic", "commercial"), 0.6);
    assert.equal(landUseCompatibility(profile, "residential", "residential"), 1);
    assert.equal(landUseCompatibility(profile, "agricultural", "transport"), 0);
  });

  check("region profile: bad entries and broken cross-references are dropped with a path", () => {
    const input = neutral();
    input.roads.motorway = { width: 12, shoulder: 2, maxSlopeDeg: 5, minTurnRadius: 200 };
    input.roads.path = { width: 0.1, shoulder: 0, maxSlopeDeg: 30, minTurnRadius: 2 };
    input.zoning.compatibility.commercial = { civic: 0.2, residential: 2 };
    input.roles["building.transport.station"] = { landUse: "transport", footprint: { width: [10, 20], depth: [10, 20] }, storeys: [1, 1], storeyHeight: 4, entrance: "street" };
    input.roles["building.residential.tower"] = { landUse: "residential", footprint: { width: [10, 20], depth: [10, 20] }, storeys: [3, 1.5], storeyHeight: 3, entrance: "street" };
    input.roles["building.residential.detached"].placeholderColor = "orange";
    input.roles["building.civic.hall"].fence = { role: "prop.fence.wall", height: 2, thickness: 0.3, front: false, gap: 4, placeholderColor: "#AABBCC" };
    input.roles["building.commercial.shop"].fence = { role: "Fence", height: 1 };
    input.program.push({ role: "building.civic.clinic", count: 1 });
    input.program.push({ role: "building.civic.hall", count: 1, perResidents: 100 });
    input.program.push({ role: "building.commercial.shop", perResidents: 80, siting: "rooftop" });
    input.streetFurniture.push({ role: "prop.bench", roadClasses: ["local"], placement: "interval", size: [1.5, 0.5, 0.5] });
    input.streetFurniture.push({ role: "prop.bollard", roadClasses: ["highway"], placement: "junction", size: [0.2, 1, 0.2] });

    const { profile, issues } = normalizeRegionProfile(input);
    assert.deepEqual(issues, [
      "roads.motorway: key must be a road class",
      "roads.path.width: must be a number 0.5..100",
      "roles.building.commercial.shop.fence.role: must be a semantic role",
      "roles.building.residential.detached.placeholderColor: must be #rrggbb",
      "roles.building.residential.tower.storeys: must be [low, high] integers within 0..200, low ≤ high",
      "roles.building.transport.station.landUse: has no parcels.transport spec",
      "zoning.compatibility.commercial.residential: must be a number -1..1",
      "zoning.compatibility.civic.commercial: disagrees with commercial.civic; civic.commercial wins",
      "program[5].role: must name a profile role",
      "program[6]: needs exactly one of perResidents or count",
      "program[7].siting: must be one of center, mainRoad, edge, downstream, entrance, any",
      "streetFurniture[2].spacing: must be a number 1..10000",
      "streetFurniture[3].roadClasses[0]: has no roads.highway spec",
      "streetFurniture[3].roadClasses: must list at least one defined road class",
    ]);
    assert.deepEqual(Object.keys(profile!.roads), ["collector", "local", "track"]);
    assert.equal(profile!.roles["building.transport.station"], undefined);
    assert.equal(profile!.roles["building.residential.tower"], undefined);
    assert.equal(profile!.roles["building.residential.detached"]!.placeholderColor, undefined);
    assert.deepEqual(profile!.roles["building.civic.hall"]!.fence, { role: "prop.fence.wall", height: 2, thickness: 0.3, front: false, gap: 4, placeholderColor: "#aabbcc" });
    assert.equal(profile!.roles["building.commercial.shop"]!.fence, undefined, "a bad fence is dropped, its role stays");
    assert.equal(profile!.program.length, 6);
    assert.equal(profile!.program[5]!.siting, "any");
    assert.equal(profile!.streetFurniture.length, 2);
    assert.equal(landUseCompatibility(profile!, "commercial", "civic"), 0.2);
    assert.equal(landUseCompatibility(profile!, "civic", "commercial"), 0.6);
  });

  check("region profile: empty roads are reported and legacy street weights are ignored", () => {
    const input = neutral();
    input.roads = {};
    input.streetPattern = { linear: 0, grid: 0, organic: 0, radial: 0, contourFollow: 0, blockSize: [40, 110] };
    input.streetFurniture = [];
    const { profile, issues } = normalizeRegionProfile(input);
    assert.deepEqual(issues, ["roads: must define at least one road class"]);
    assert.deepEqual(profile!.streetPattern, { blockSize: [40, 110] });
  });

  check("region profile: a road's old surfaceLayer is reported as removed (PRI-K1)", () => {
    const input = neutral();
    input.roads.track.surfaceLayer = "Dirt";
    const { profile, issues } = normalizeRegionProfile(input);
    assert.deepEqual(issues, [
      "roads.track.surfaceLayer: was removed (PRI-K1): every road paints its ground cover's road layer (roles.road); the field is ignored",
    ]);
    assert.ok(profile!.roads.track && !("surfaceLayer" in profile!.roads.track));
  });
}

registerRegionProfileTests(test as unknown as Parameters<typeof registerRegionProfileTests>[0]);

const limits = { maxSlopeDeg: 10, minTurnRadius: 8 };
const stone = { ...limits, recipe: "recipe:stone" };
const gravel = { ...limits, width: 4, shoulder: 0.25, meshAsset: "mesh:gravel" };

test("street and cover choices normalize both road forms and list their asset paths", () => {
  const base = neutralProfile();
  assert.ok(!Object.hasOwn(base, "streets") && !Object.hasOwn(base, "roadVariants"));
  const { profile, issues } = normalizeRegionProfile({
    ...neutral(), streets: stone, roadVariants: [
      { covers: ["forest", "steppe"], roads: { local: gravel }, streets: gravel },
      { covers: ["forest"], streets: { ...stone, recipe: "recipe:brick" } },
      { covers: ["steppe"], groundRoads: { track: { soft: gravel } } },
      { landforms: ["mountains"], roads: { collector: gravel } },
    ],
    settlementRoads: { town: { roads: { collector: gravel }, streets: stone } },
    groundRoads: { track: { soft: stone, rocky: gravel } },
  });
  assert.deepEqual(issues, []);
  assert.ok(profile);
  const { streets, roadVariants, settlementRoads, groundRoads, ...rest } = profile;
  assert.deepEqual(rest, base);
  assert.deepEqual(streets, { ...stone, width: 0, shoulder: 0 });
  assert.deepEqual(settlementRoads, { town: { roads: { collector: gravel }, streets: { ...stone, width: 0, shoulder: 0 } } });
  assert.deepEqual(groundRoads, { track: { rocky: gravel, soft: { ...stone, width: 0, shoulder: 0 } } });
  assert.deepEqual(roadVariants, [
    { covers: ["forest", "steppe"], roads: { local: gravel }, streets: gravel },
    { covers: ["forest"], streets: { ...stone, recipe: "recipe:brick", width: 0, shoulder: 0 } },
    { covers: ["steppe"], groundRoads: { track: { soft: gravel } } },
    { landforms: ["mountains"], roads: { collector: gravel } },
  ]);
  assert.deepEqual(regionProfileAssetIds(profile).slice(1, 9), [
    { id: "recipe:stone", where: "streets.recipe" },
    { id: "mesh:gravel", where: "groundRoads.track.rocky.meshAsset" },
    { id: "recipe:stone", where: "groundRoads.track.soft.recipe" },
    { id: "mesh:gravel", where: "settlementRoads.town.roads.collector.meshAsset" },
    { id: "recipe:stone", where: "settlementRoads.town.streets.recipe" },
    { id: "mesh:gravel", where: "roadVariants[0].roads.local.meshAsset" },
    { id: "mesh:gravel", where: "roadVariants[0].streets.meshAsset" },
    { id: "recipe:brick", where: "roadVariants[1].streets.recipe" },
  ]);

  for (const cover of ["forest", "steppe", "meadow", null]) {
    const selected: RegionProfile = structuredClone(profile);
    applyRoadVariant(selected, cover);
    assert.ok(!Object.hasOwn(selected, "roadVariants"));
    const matches = cover === "forest" || cover === "steppe";
    assert.deepEqual(selected.roads, matches ? { ...base.roads, local: gravel } : base.roads);
    assert.deepEqual(selected.groundRoads, cover === "steppe" ? { track: { soft: gravel } } : groundRoads);
    // Every variant of the cover applies, the later one last.
    assert.deepEqual(selected.streets, cover === "forest" ? roadVariants![1]!.streets : matches ? gravel : streets);
    // A landform's variant holds under any cover, and only on that landform.
    for (const landform of ["hills", "mountains"] as const) {
      const onLand: RegionProfile = structuredClone(profile);
      applyRoadVariant(onLand, cover, landform);
      assert.deepEqual(onLand.roads, landform === "mountains" ? { ...selected.roads, collector: gravel } : selected.roads);
    }
  }
});

test("invalid streets and variants report their paths", () => {
  const { profile, issues } = normalizeRegionProfile({
    ...neutral(), streets: { ...gravel, width: 0 },
    roadVariants: [
      { covers: ["forest"], roads: { local: { ...stone, recipe: "" } } },
      { covers: [], streets: stone },
      { covers: ["bad cover"], streets: gravel },
      { covers: ["steppe"] },
      { landforms: ["swamp"], streets: stone },
    ],
    settlementRoads: { town: {} },
  });
  assert.deepEqual(issues, [
    "streets.width: must be a number 0.5..100",
    "roadVariants[0].roads.local.recipe: must be a road recipe asset id",
    "roadVariants[0]: must define at least one road class or streets",
    "roadVariants[1].covers: must list at least one ground cover id or landform",
    "roadVariants[2].covers[0]: must be a ground cover id",
    "roadVariants[2].covers: must list at least one ground cover id or landform",
    "roadVariants[3]: must define at least one road class or streets",
    "roadVariants[4].landforms[0]: must be one of plain, hills, mountains, valley, island",
    "roadVariants[4].covers: must list at least one ground cover id or landform",
    "settlementRoads.town: must define at least one road class or streets",
  ]);
  assert.deepEqual(profile, neutralProfile());
});

test("street recipes supply the corridor, module and optional spline settings", () => {
  const { profile } = normalizeRegionProfile({ ...neutral(), streets: stone });
  assert.ok(profile);
  assert.deepEqual(resolveRegionProfileRoads(profile, () => null), [
    "streets.recipe: recipe:stone is not a readable road recipe",
  ]);
  const summary = { corridorWidth: 4, groundWidth: 4.5, meshAsset: "mesh:stone" };
  assert.deepEqual(resolveRegionProfileRoads(profile, (id) => id === stone.recipe
    ? { ...summary, paintStrength: 0, clear: [[-2, -1], [1, 2]] } : null), []);
  assert.deepEqual(resolveStreetClass(profile), {
    roadClass: "local", width: 4, groundWidth: 4.5, meshWidth: 4, ...limits, meshAsset: "mesh:stone", paintStrength: 0,
    clear: [[-2, -1], [1, 2]], specified: true,
  });
  assert.ok(regionProfileAssetIds(profile).some(({ id, where }) => id === "mesh:stone" && where === "streets.recipe (module)"));

  assert.deepEqual(resolveRegionProfileRoads(profile, () => summary), []);
  assert.ok(!Object.hasOwn(profile.streets!, "paintStrength") && !Object.hasOwn(profile.streets!, "clear"));
  assert.deepEqual(resolveStreetClass(profile), {
    roadClass: "local", width: 4, groundWidth: 4.5, meshWidth: 4, ...limits, meshAsset: "mesh:stone", specified: true,
  });
});
