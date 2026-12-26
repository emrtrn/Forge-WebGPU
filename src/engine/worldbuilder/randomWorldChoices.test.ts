import { describe, expect, test } from "vitest";
import { randomWorldBrief } from "./randomWorld.ts";
import {
  asksForWater, DEFAULT_RANDOM_WORLD_CHOICES, overviewCameraPose, parseRandomWorldEvent, plainFolderName, randomWorldRequest,
  readRandomWorldChoices, readWorldBuilderChoices, settleRandomWorldChoices, worldBuilderRequest, worldTargetProblem,
} from "./randomWorldChoices.ts";
import { normalizeWorldBrief } from "./worldBrief.ts";

describe("random world choices", () => {
  test("all supported landforms and sizes use shared terrain, even with old stored switches", () => {
    for (const landform of ["plain", "hills", "valley", "mountains", "island", "coast"]) {
      for (const size of ["1km", "2km", "4km", "8km", "16km"]) {
        const choices = readRandomWorldChoices({ landform, size, seed: 444, classicTerrain: true, naturalHills: 1, naturalShore: 1 });
        const world = randomWorldRequest(choices);
        expect(world).toMatchObject({ terrainVersion: 3, seed: 444, landform, geology: { character: "auto" } });
        expect(world.naturalHills).toBeUndefined();
        expect(world.naturalShore).toBeUndefined();
        expect(randomWorldRequest({ ...choices, geology: false })).toMatchObject({ terrainVersion: 3, geology: { density: 0 } });
      }
    }
  });

  test("4 km stays selected for an island, with no rivers, but not for Coast", () => {
    const island = settleRandomWorldChoices({ ...DEFAULT_RANDOM_WORLD_CHOICES, landform: "island", size: "4km", rivers: 2 });
    expect(island).toMatchObject({ size: "4km", rivers: 0 });
    expect(randomWorldRequest(readRandomWorldChoices(island)).size).toBe("4km");
    expect(settleRandomWorldChoices({ ...island, landform: "coast" }).size).toBe("1km");
    expect(settleRandomWorldChoices({ ...island, size: "8km" }).size).toBe("1km");
    expect(settleRandomWorldChoices({ ...DEFAULT_RANDOM_WORLD_CHOICES, landform: "coast", rivers: 2 })).toMatchObject({ size: "2km", rivers: 2 });
    expect(asksForWater(DEFAULT_RANDOM_WORLD_CHOICES)).toBe(false);
    expect(asksForWater(island)).toBe(true);
  });

  test("a 1 km world takes one river and one lake at most", () => {
    const choices = { ...DEFAULT_RANDOM_WORLD_CHOICES, rivers: 3, lakes: 2 };
    expect(settleRandomWorldChoices({ ...choices, size: "1km" })).toMatchObject({ rivers: 1, lakes: 1 });
    expect(settleRandomWorldChoices({ ...choices, size: "2km" })).toMatchObject({ rivers: 3, lakes: 2 });
  });

  test("stored choices: usable fields are kept, the others fall back", () => {
    expect(readRandomWorldChoices(null)).toEqual(DEFAULT_RANDOM_WORLD_CHOICES);
    const read = readRandomWorldChoices({ seed: 7, size: "huge", cover: "alpine", lakes: 9, settlements: ["town", "unknown", 3], forest: "high" });
    expect(read).toEqual({ ...DEFAULT_RANDOM_WORLD_CHOICES, seed: 7, cover: "alpine", settlements: ["town"], forest: "high" });
    expect(readRandomWorldChoices({ settlements: ["unknown"] }).settlements).toEqual(DEFAULT_RANDOM_WORLD_CHOICES.settlements);
  });

  test("the request carries the densities as a group and settlements as entries", () => {
    expect(randomWorldRequest(DEFAULT_RANDOM_WORLD_CHOICES)).toMatchObject({
      settlements: [{ type: "village" }, { type: "hamlet" }], densities: { forest: "medium", rocks: "medium", fields: "medium" },
    });
  });

  test("a world without roads keeps the ground and water, and leaves out what hangs on roads", () => {
    const choices = { ...DEFAULT_RANDOM_WORLD_CHOICES, size: "1km", landform: "hills", rivers: 1, lakes: 1 } as const;
    const off = readRandomWorldChoices({ ...choices, roads: false });
    // The chosen settlements wait for the roads to come back.
    expect(off.settlements).toEqual(choices.settlements);
    expect(randomWorldRequest(off)).toMatchObject({ roads: false, settlements: [] });
    expect(randomWorldRequest(choices)).not.toHaveProperty("roads");
    const build = (roads: boolean) => randomWorldBrief({ id: "nature", name: "Nature", ...randomWorldRequest({ ...choices, roads, settlements: [] }) }).brief;
    const [bare, roaded] = [build(false), build(true)];
    expect(normalizeWorldBrief(structuredClone(bare)).issues).toEqual([]);
    expect(bare).toMatchObject({ roads: { nodes: [], edges: [] }, landmarks: [], settlements: [] });
    expect((roaded.roads as { edges: unknown[] }).edges.length).toBeGreaterThan(0);
    expect({ ...bare, roads: null, landmarks: null }).toEqual({ ...roaded, roads: null, landmarks: null });
    expect(() => randomWorldBrief({ id: "n", name: "N", ...randomWorldRequest(choices), roads: false })).toThrow(/need roads/);
  });

  test("settlement layout choices keep their positions and omit Auto from requests", () => {
    const choices = readRandomWorldChoices({
      landform: "mountains",
      settlements: ["town", "city", "hamlet"],
      settlementLayouts: ["contourFollow", "grid", "organic"],
    });
    expect(randomWorldRequest(choices).settlements).toEqual([
      { type: "town", layout: "contourFollow" }, { type: "hamlet", layout: "organic" },
    ]);
    const hills = readRandomWorldChoices({ landform: "hills", settlements: ["town"], settlementLayouts: ["linear"] });
    expect(randomWorldRequest(hills).settlements).toEqual([{ type: "town" }]);
  });

  test("the island form survives stored choices and is only sent for an island", () => {
    for (const islandForm of ["broadBody", "longRidge", "twoRegions", "triangular", "shelteredBay"]) {
      const choices = readRandomWorldChoices({ landform: "island", islandForm });
      expect(randomWorldRequest(choices).islandForm).toBe(islandForm);
      expect(randomWorldRequest({ ...choices, landform: "coast" }).islandForm).toBeUndefined();
    }
    expect(readRandomWorldChoices({ landform: "island", islandForm: "varied" }).islandForm).toBe("broadBody");
  });

  test("lake profile choices preserve legacy toggles and write a selected profile into the brief", () => {
    expect(readRandomWorldChoices({ lakeEcosystem: true }).lakeEcosystem).toBe("cover");
    expect(randomWorldRequest(readRandomWorldChoices({ lakeEcosystem: false })).lakeEcosystem).toBe(false);
    expect(randomWorldRequest(readRandomWorldChoices({ lakeEcosystem: "cover" })).lakeEcosystem).toBeUndefined();
    const profile = `ast_${"1".repeat(32)}`;
    const world = randomWorldRequest(readRandomWorldChoices({ size: "2km", lakes: 2, lakeEcosystem: profile }));
    expect(world.lakeEcosystem).toBe(profile);
    expect(randomWorldBrief({ id: "lakes", name: "Lakes", ...world }).brief.cover).toMatchObject({ lakeEcosystem: profile });
    expect(randomWorldBrief({ id: "lakes", name: "Lakes", ...world, lakeEcosystem: false }).brief.cover).toMatchObject({ lakeEcosystem: "none" });
  });

  test("a river profile, or none, reaches the brief; the cover's own needs no field", () => {
    const profile = `ast_${"2".repeat(32)}`;
    const cover = (riverEcosystem?: string) => randomWorldBrief({ id: "rivers", name: "Rivers",
      ...randomWorldRequest(readRandomWorldChoices({ size: "2km", rivers: 1, riverEcosystem })) }).brief.cover;
    expect(cover(profile)).toMatchObject({ riverEcosystem: profile });
    expect(cover("none")).toMatchObject({ riverEcosystem: "none" });
    expect(cover()).not.toHaveProperty("riverEcosystem");
  });

  test("the active ground preset uses its edited multiplier, including zero", () => {
    const choices = readRandomWorldChoices({ groundVegetation: "low", groundLow: 0, groundMedium: 2.4, groundHigh: -1 });
    expect(choices).toMatchObject({ groundLow: 0, groundMedium: 2.4, groundHigh: DEFAULT_RANDOM_WORLD_CHOICES.groundHigh });
    expect(randomWorldRequest(choices)).toMatchObject({ densities: { groundVegetation: "low" }, groundVegetationFactor: 0 });
    expect(randomWorldRequest({ ...choices, groundVegetation: "medium" }).groundVegetationFactor).toBe(2.4);
  });

  test.each([
    ["low", 0.5, 0.4],
    ["medium", 1, 0.6],
    ["high", 2, 0.8],
  ] as const)("World Builder saves the %s natural density values in its brief", (level, groundFactor, geologyDensity) => {
    const choices = readWorldBuilderChoices({ cover: "meadow", naturalDensity: level, fields: "low", geology: false, baseHigh: 0 });
    const request = worldBuilderRequest(choices);
    expect(request.densities).toEqual({ forest: level, rocks: level, groundVegetation: level, fields: "low" });
    const { brief } = randomWorldBrief({ id: "density", name: "Density", ...request });
    expect(brief.cover).toMatchObject({
      groundVegetation: level, fields: "low", groundVegetationFactor: groundFactor, meadowBaseFactor: groundFactor,
    });
    expect(brief.geology).toMatchObject({ character: "auto", density: geologyDensity });
  });

  test.each([
    [{ landform: "hills", cover: "meadow" }, "granite"], [{ landform: "hills", cover: "steppe" }, "limestone"],
    [{ landform: "island", cover: "forest" }, "basalt"], [{ landform: "coast", cover: "forest" }, "limestone"], [{ landform: "island", cover: "desert" }, "sandstone"],
  ])("the ground %o stands on %s, and the brief names it", (world, family) => {
    const { brief } = randomWorldBrief({ id: "rocks", name: "Rocks", ...worldBuilderRequest(readWorldBuilderChoices({ ...world, size: "2km", settlements: [], rivers: 0, lakes: 0 })) });
    expect(normalizeWorldBrief(brief)).toMatchObject({ issues: [], brief: { rockFamily: family } });
    expect(normalizeWorldBrief({ ...brief, rockFamily: "cheese" }).issues).toEqual([expect.stringContaining("rockFamily")]);
  });

  test("World Builder restores shared densities and keeps other stored choices", () => {
    const legacy = { landform: "valley", cover: "meadow", seed: 42, forest: "high", rocks: "high", groundVegetation: "high" };
    expect(readWorldBuilderChoices(legacy)).toMatchObject({ landform: "valley", cover: "meadow", seed: 42, naturalDensity: "high" });
    expect(readWorldBuilderChoices({ ...legacy, rocks: "low" }).naturalDensity).toBe("medium");
    expect(readWorldBuilderChoices({ ...legacy, naturalDensity: "low" }).naturalDensity).toBe("low");
  });

  test("folder names, and the levels a world can be built into", () => {
    expect(["My World", "a-1_b.c"].every(plainFolderName)).toBe(true);
    expect(["", ".a", "a ", "a.", "a/b", "dünya"].some(plainFolderName)).toBe(false);
    expect(worldTargetProblem("content/levels/My World")).toBeNull();
    expect(worldTargetProblem("engine:content/packs/starter/levels/a")).toContain("projenin");
    expect(worldTargetProblem("main")).toContain("projenin");
    expect(worldTargetProblem("content/levels/dünya")).toContain("karakter");
  });

  test("event lines: known ones are read, anything else is not an event", () => {
    expect(parseRandomWorldEvent('{"type":"progress","step":"paint"}')).toEqual({ type: "progress", step: "paint" });
    expect(parseRandomWorldEvent('{"type":"progress","step":"tea"}')).toBeNull();
    expect(parseRandomWorldEvent('{"type":"error"}')).toEqual({ type: "error", message: "The build failed." });
    expect(parseRandomWorldEvent("not json")).toBeNull();
  });

  test("the opening view looks 52° down, north up, at the ground north of the middle", () => {
    const pose = overviewCameraPose(1024, 10);
    // Forward (0, 0, -1) turned by the quaternion about X.
    const [x, , , w] = pose.quaternion;
    const forward = [0, 2 * x! * w!, -(1 - 2 * x! * x!)];
    const t = (10 - pose.position[1]) / forward[1]!;
    expect(pose.position[2] + t * forward[2]!).toBeCloseTo(-102.4, 6);
    expect(Math.atan2(-forward[1]!, -forward[2]!) * (180 / Math.PI)).toBeCloseTo(52, 6);
  });
});
