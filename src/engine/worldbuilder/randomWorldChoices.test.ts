import { describe, expect, test } from "vitest";
import { randomWorldBrief } from "./randomWorld.ts";
import {
  asksForWater, DEFAULT_RANDOM_WORLD_CHOICES, naturalHills91, naturalShore1203, overviewCameraPose, parseRandomWorldEvent, plainFolderName, randomWorldRequest, worldTargetProblem,
  readRandomWorldChoices, settleRandomWorldChoices,
} from "./randomWorldChoices.ts";

describe("random world choices", () => {
  test("shore presets persist across reloads and drop out for incompatible terrain", () => {
    for (const landform of ["coast", "island"] as const) {
      const choices = readRandomWorldChoices(JSON.parse(JSON.stringify(naturalShore1203(landform))));
      expect(randomWorldRequest(choices)).toMatchObject({ naturalShore: 1, landform, seed: 1203, settlements: [] });
      expect(randomWorldRequest({ ...choices, size: "2km", seed: 91 })).toHaveProperty("naturalShore", 1);
      for (const patch of [{ geologyDensity: 0 }, { terrainCharacter: "legacy" }, { cover: "forest" },
        { landform: "island", islandForm: "broadBody" }, { landform: "hills" }]) {
        expect(readRandomWorldChoices({ ...choices, ...patch }).naturalShore).toBeUndefined();
      }
    }
  });

  test("Natural Hills keeps an empty settlement list across reloads, and exits on incompatible changes", () => {
    const choices = readRandomWorldChoices(JSON.parse(JSON.stringify(naturalHills91())));
    expect(randomWorldRequest(choices)).toMatchObject({ naturalHills: 1, settlements: [], seed: 91, densities: { forest: "high" } });
    expect(randomWorldRequest({ ...choices, seed: 1 })).toHaveProperty("naturalHills", 1);
    for (const patch of [{ lakes: 1 }, { rivers: 1 }, { settlements: ["hamlet"] }, { size: "4km" }, { cover: "forest" },
      { landform: "coast" }, { terrainCharacter: "legacy" }, { geologyProfile: "sandstone" }, { roads: "exits" }]) {
      const other = readRandomWorldChoices({ ...choices, ...patch });
      expect(randomWorldRequest(other)).not.toHaveProperty("naturalHills");
    }
    expect(randomWorldRequest({ ...choices, naturalHills: undefined })).not.toHaveProperty("naturalHills");
  });

  test("4 km stays selected for an island, with internal roads and no rivers, but not for Coast", () => {
    const island = settleRandomWorldChoices({ ...DEFAULT_RANDOM_WORLD_CHOICES, landform: "island", size: "4km", rivers: 2, roads: "exits" });
    expect(island).toMatchObject({ size: "4km", rivers: 0, roads: "between" });
    expect(randomWorldRequest(readRandomWorldChoices(island)).size).toBe("4km");
    expect(settleRandomWorldChoices({ ...island, landform: "coast" }).size).toBe("1km");
    expect(settleRandomWorldChoices({ ...island, size: "8km" }).size).toBe("1km");
    expect(settleRandomWorldChoices({ ...DEFAULT_RANDOM_WORLD_CHOICES, landform: "coast", rivers: 2 })).toMatchObject({ size: "2km", rivers: 2, roads: "exits" });
    expect(asksForWater(DEFAULT_RANDOM_WORLD_CHOICES)).toBe(false);
    expect(asksForWater(island)).toBe(true);
  });

  test("stored choices: usable fields are kept, the others fall back", () => {
    expect(readRandomWorldChoices(null)).toEqual(DEFAULT_RANDOM_WORLD_CHOICES);
    const read = readRandomWorldChoices({ seed: 7, size: "huge", cover: "alpine", lakes: 9, settlements: ["town", "city", 3], forest: "high" });
    expect(read).toEqual({ ...DEFAULT_RANDOM_WORLD_CHOICES, seed: 7, cover: "alpine", settlements: ["town"], forest: "high" });
    expect(readRandomWorldChoices({ settlements: ["city"] }).settlements).toEqual(DEFAULT_RANDOM_WORLD_CHOICES.settlements);
  });

  test("the request carries the densities as a group and settlements as entries", () => {
    expect(randomWorldRequest(DEFAULT_RANDOM_WORLD_CHOICES)).toMatchObject({
      settlements: [{ type: "village" }, { type: "hamlet" }], densities: { forest: "medium", rocks: "medium", fields: "medium" },
    });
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
    const world = randomWorldRequest(readRandomWorldChoices({ size: "1km", lakes: 2, lakeEcosystem: profile }));
    expect(world.lakeEcosystem).toBe(profile);
    expect(randomWorldBrief({ id: "lakes", name: "Lakes", ...world }).brief.cover).toMatchObject({ lakeEcosystem: profile });
    expect(randomWorldBrief({ id: "lakes", name: "Lakes", ...world, lakeEcosystem: false }).brief.cover).toMatchObject({ lakeEcosystem: "none" });
  });

  test("the active ground preset uses its edited multiplier, including zero", () => {
    const choices = readRandomWorldChoices({ groundVegetation: "low", groundLow: 0, groundMedium: 2.4, groundHigh: -1 });
    expect(choices).toMatchObject({ groundLow: 0, groundMedium: 2.4, groundHigh: DEFAULT_RANDOM_WORLD_CHOICES.groundHigh });
    expect(randomWorldRequest(choices)).toMatchObject({ densities: { groundVegetation: "low" }, groundVegetationFactor: 0 });
    expect(randomWorldRequest({ ...choices, groundVegetation: "medium" }).groundVegetationFactor).toBe(2.4);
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
