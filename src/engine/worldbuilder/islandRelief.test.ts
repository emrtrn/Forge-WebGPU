import { expect, test } from "vitest";
import { createBriefTerrain } from "./briefTerrain.ts";
import { islandBearing } from "./islandRelief.ts";
import { generateShelteredBay, ISLAND_FORMS, type IslandFamily, type IslandForm } from "./islandShape.ts";
import { randomWorldBrief } from "./randomWorld.ts";
import { normalizeWorldBrief, type BriefPoint } from "./worldBrief.ts";

function familyBrief(islandForm: IslandForm, seed = 4) {
  const result = randomWorldBrief({ id: "relief", name: "Relief", size: "2km", seed, landform: "island",
    islandForm, mountainHeight: "medium", settlements: [] });
  const { brief, issues } = normalizeWorldBrief(JSON.parse(JSON.stringify(result.brief)));
  expect(issues).toEqual([]);
  return brief!;
}

test("the island bearing follows land area even with uneven sampling and reversed winding", () => {
  const east: BriefPoint[] = [[0, 0], [400, 0], [600, 0], [1500, 0], [1500, 400], [0, 400]];
  expect(islandBearing(east, "longRidge")).toBeCloseTo(90);
  const diagonal: BriefPoint[] = east.map(([x, y]) => [x - y, x + y]);
  expect(islandBearing(diagonal.reverse(), "longRidge")).toBeCloseTo(45);
  expect(islandBearing([[-250, -300], [0, 800], [250, -300]], "triangular")).toBe(0);
});

test("each family shapes the mountain lift independently from noise and leaves the seabed intact", () => {
  // Isolate the envelope on the same test shore, with an eastward crest.
  const ground = (form: IslandFamily) => {
    const brief = familyBrief(form);
    brief.terrain.island!.outline = [[-860, -460], [860, -460], [860, 460], [-860, 460]];
    brief.terrain.relief!.hills!.height = 0;
    Object.assign(brief.terrain.relief!.mountains!, { height: 0, lift: 100, directionDeg: 90 });
    return createBriefTerrain(brief).ground;
  };
  const broad = ground("broadBody"), ridge = ground("longRidge"), pair = ground("twoRegions"), tip = ground("triangular");
  expect(Math.abs(broad(0, -180) - broad(0, 180))).toBeGreaterThan(40);
  expect(ridge(0, 0)).toBeGreaterThan(ridge(0, 330) + 40);
  expect(Math.min(pair(-440, 0), pair(440, 0))).toBeGreaterThan(pair(0, 0) + 50);
  expect(tip(-440, 0)).toBeGreaterThan(tip(440, 0) + 40);
  for (const sample of [ridge, pair, tip]) expect(sample(980, 0)).toBe(broad(980, 0));
});

test.each(ISLAND_FORMS)("%s keeps its orientation and height samples on replay", form => {
  const brief = familyBrief(form);
  expect(brief.terrain.island!.reliefForm).toBe(form);
  const replay = normalizeWorldBrief(JSON.parse(JSON.stringify(brief))).brief!;
  const before = createBriefTerrain(brief), after = createBriefTerrain(replay);
  for (const x of [-320, 0, 220]) for (const z of [-260, 0, 390]) expect(after.ground(x, z)).toBe(before.ground(x, z));
  delete replay.terrain.island!.reliefForm;
  expect(normalizeWorldBrief(replay).brief!.terrain.island).not.toHaveProperty("reliefForm");
});

test("invalid relief forms and headland overrides do not silently change an island", () => {
  const brief = familyBrief("longRidge");
  for (const patch of [{ reliefForm: "shelteredBay" }, { headland: { center: [0, 0], radius: 80, height: 35 } }]) {
    const island = { ...brief.terrain.island, ...patch };
    expect(normalizeWorldBrief({ ...brief, terrain: { ...brief.terrain, island } }).issues.join()).toContain("island.reliefForm");
  }
});

test.each(ISLAND_FORMS)("small %s islands keep a ridge above both dry settlements", islandForm => {
  const options = { id: "compact", name: "Compact", size: "1km", landform: "island", islandForm,
    seed: islandForm === "twoRegions" ? 3 : 1, mountainHeight: "medium" } as const;
  const world = randomWorldBrief({ ...options, settlements: [{ type: "village" }, { type: "hamlet" }] });
  expect(world.notes.filter(note => note.startsWith("settlement"))).toEqual([]);
  const brief = normalizeWorldBrief(world.brief).brief!;
  expect(brief.settlements).toHaveLength(2);
  for (const { id } of brief.settlements) expect(brief.roads.edges.some(edge => edge.from === id || edge.to === id)).toBe(true);
  const terrain = createBriefTerrain(brief);
  let summit = 0;
  for (let z = -480; z <= 480; z += 16) for (let x = -480; x <= 480; x += 16) {
    summit = Math.max(summit, terrain.height(x, z));
  }
  for (const { center: [x, north] } of brief.settlements) {
    expect(terrain.ocean!.distance(x, -north)).toBeGreaterThanOrEqual(90);
    expect(summit - terrain.height(x, -north)).toBeGreaterThan(25);
  }
});

test.each(["1km", "2km", "4km"] as const)("sheltered bay keeps its shore and lifts the mainland above the cape at %s", size => {
  const world = randomWorldBrief({ id: "bay", name: "Bay", size, seed: 1, landform: "island", islandForm: "shelteredBay",
    mountainHeight: "medium", settlements: [{ type: "village" }, { type: "hamlet" }] });
  const brief = normalizeWorldBrief(world.brief).brief!;
  const island = brief.terrain.island!, extent = brief.area.east - brief.area.west;
  const original = generateShelteredBay(extent, brief.seed);
  expect(island.outline).toEqual(original.outline);
  expect(island.headland!.center).toEqual(original.headland!.center);
  const { center: [east, north], radius } = island.headland!;
  const terrain = createBriefTerrain(brief);
  let cape = 0, mainland = 0;
  for (let i = -40; i <= 40; i++) for (let j = -40; j <= 40; j++) {
    const x = i * extent / 80, z = j * extent / 80, height = terrain.height(x, z);
    if (Math.hypot(x - east, z + north) < radius) cape = Math.max(cape, height);
    else mainland = Math.max(mainland, height);
  }
  expect(cape).toBeGreaterThan(island.landHeight);
  expect(mainland).toBeGreaterThan(cape + 10);
});

test("small island settlement sizing preserves explicit search radii", () => {
  const world = randomWorldBrief({ id: "custom", name: "Custom", size: "1km", landform: "island", islandForm: "broadBody",
    seed: 1, mountainHeight: "medium", settlements: [{ type: "village", radius: 185 }] });
  expect(normalizeWorldBrief(world.brief).brief!.settlements[0]!.radius).toBe(185);
});
