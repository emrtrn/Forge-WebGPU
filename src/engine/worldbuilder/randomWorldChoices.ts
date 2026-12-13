// What the World Builder window asks for (plan 5d step 8, INV-B13; Forge WebGL
// src/editor/panels/world/randomWorldPanel.ts @ forge-webgl-final): the
// choices, the rules between them, the level folder they are built into, the
// build's event lines and the view a new world opens with. Pure; the window,
// the dev server and `npm run world:random` share it.

import { isId, type AssetId, type JsonObject } from "../../core/index.ts";
import { TERRAIN_CHARACTERS, type TerrainCharacter } from "../terrain/terrainGeology.ts";
import { GEOLOGY_PROFILES, worldGeologySelection, type GeologyProfileName } from "./geologyProfile.ts";
import { SEA_SIDES, type SeaSide } from "./island.ts";
import { DEFAULT_ISLAND_FORM, ISLAND_FORMS, type IslandForm } from "./islandShape.ts";
import { MAX_RANDOM_WATER } from "./randomWater.ts";
import {
  COVERS, LANDFORMS, MOUNTAIN_HEIGHTS, oceanWorldSizeSupported, ROAD_NETWORKS, SETTLEMENT_TYPES, WORLD_SIZES,
  type CoverName, type Landform, type MountainHeight, type RandomWorldOptions, type RoadNetwork, type SettlementType, type WorldSize,
} from "./randomWorld.ts";
import {
  COVER_DENSITY_LEVELS, GROUND_VEGETATION_FACTORS, isGroundVegetationFactor, WORLD_BUILD_STEPS,
  type CoverDensityLevel, type WorldBuildStep,
} from "./worldBrief.ts";

/** Most settlements the window may ask for. */
export const MAX_RANDOM_SETTLEMENTS = 8;
/** The content pack World Builder's ground covers and region profile are in. */
export const WORLD_BUILDER_PACK = "worldbuilder";

/** A request's world, without what the build adds (id, name, profile, models). */
export type RandomWorldRequestChoices = Omit<RandomWorldOptions, "id" | "name" | "regionProfile" | "models">;

export const GROUND_FACTOR_FIELDS = { low: "groundLow", medium: "groundMedium", high: "groundHigh" } as const;
export const MEADOW_BASE_FACTOR_FIELDS = { low: "baseLow", medium: "baseMedium", high: "baseHigh" } as const;
export type LakeEcosystemChoice = "cover" | "none" | AssetId;

export interface RandomWorldChoices {
  readonly seed: number;
  readonly size: WorldSize;
  readonly landform: Landform;
  readonly islandForm: IslandForm;
  readonly seaSide: SeaSide;
  readonly mountainHeight: MountainHeight;
  readonly settlements: readonly SettlementType[];
  readonly roads: RoadNetwork;
  readonly rivers: number;
  readonly lakes: number;
  readonly cover: CoverName;
  readonly terrainCharacter: TerrainCharacter;
  readonly geologyProfile: GeologyProfileName;
  readonly geologyDensity?: number | undefined;
  readonly naturalHills?: 1 | undefined;
  readonly naturalShore?: 1 | undefined;
  readonly forest: CoverDensityLevel;
  readonly groundVegetation: CoverDensityLevel;
  readonly groundLow: number;
  readonly groundMedium: number;
  readonly groundHigh: number;
  readonly baseLow: number;
  readonly baseMedium: number;
  readonly baseHigh: number;
  readonly rocks: CoverDensityLevel;
  readonly fields: CoverDensityLevel;
  readonly lakeEcosystem: LakeEcosystemChoice;
}

/** Forge's default selection starts with no river. */
export const DEFAULT_RANDOM_WORLD_CHOICES: RandomWorldChoices = {
  seed: 1, size: "2km", landform: "hills", islandForm: DEFAULT_ISLAND_FORM, seaSide: "west", mountainHeight: "medium", settlements: ["village", "hamlet"], roads: "exits",
  rivers: 0, lakes: 0, cover: "forest", forest: "medium", rocks: "medium", fields: "medium", lakeEcosystem: "cover",
  terrainCharacter: "legacy", geologyProfile: "granite",
  groundVegetation: "medium", groundLow: GROUND_VEGETATION_FACTORS.low,
  groundMedium: GROUND_VEGETATION_FACTORS.medium, groundHigh: GROUND_VEGETATION_FACTORS.high,
  baseLow: GROUND_VEGETATION_FACTORS.low, baseMedium: GROUND_VEGETATION_FACTORS.medium, baseHigh: GROUND_VEGETATION_FACTORS.high,
};

/** The reviewed relief and cover preset. Applying it only changes the form. */
export function naturalHills91(): RandomWorldChoices {
  return {
    ...DEFAULT_RANDOM_WORLD_CHOICES, naturalHills: 1, naturalShore: undefined, seed: 91, size: "1km", settlements: [], roads: "between",
    cover: "meadow", forest: "high", terrainCharacter: "rugged", geologyDensity: undefined,
  };
}

export function naturalShore1203(landform: "coast" | "island"): RandomWorldChoices {
  return {
    ...DEFAULT_RANDOM_WORLD_CHOICES, naturalHills: undefined, naturalShore: 1, seed: 1203, size: "1km",
    landform, islandForm: landform === "island" ? "shelteredBay" : DEFAULT_ISLAND_FORM, seaSide: "west",
    settlements: [], roads: "between", cover: "meadow", terrainCharacter: "rugged", geologyDensity: undefined,
  };
}

export function supportsNaturalShore(c: RandomWorldChoices): boolean {
  return c.cover === "meadow" && c.terrainCharacter !== "legacy" && c.geologyDensity !== 0 &&
    (c.landform === "coast" || (c.landform === "island" && c.islandForm === "shelteredBay"));
}

export function supportsNaturalHills(c: RandomWorldChoices): boolean {
  return c.size === "1km" && c.landform === "hills" && c.cover === "meadow" &&
    c.terrainCharacter === "rugged" && c.geologyProfile === "granite" && c.roads === "between" &&
    !c.settlements.length && !c.lakes && !c.rivers;
}

/** An island or a coast: the world meets the sea. */
export const isOceanLandform = (landform: Landform): landform is "island" | "coast" => landform === "island" || landform === "coast";

/** Whether the generated world contains Lake, River or Ocean actors. */
export const asksForWater = (choices: RandomWorldChoices): boolean => choices.rivers > 0 || choices.lakes > 0 || isOceanLandform(choices.landform);

/** The choices with the generator's rules between them kept (Forge's window did the same on every change). */
export function settleRandomWorldChoices(choices: RandomWorldChoices): RandomWorldChoices {
  const island = choices.landform === "island";
  const size = isOceanLandform(choices.landform) && !oceanWorldSizeSupported(choices.size, choices.landform) ? "1km" : choices.size;
  const settled = { ...choices, size, ...(island ? { roads: "between" as const, rivers: 0 } : {}) };
  if (!supportsNaturalHills(settled)) delete settled.naturalHills;
  if (!supportsNaturalShore(settled)) delete settled.naturalShore;
  return settled;
}

/** Stored choices, each field checked; anything unusable falls back to `fallback`. */
export function readRandomWorldChoices(raw: unknown, fallback: RandomWorldChoices = DEFAULT_RANDOM_WORLD_CHOICES): RandomWorldChoices {
  if (typeof raw !== "object" || raw === null) return fallback;
  const given = raw as Record<string, unknown>;
  const pick = <T extends string>(key: string, allowed: readonly T[], current: T): T => (allowed.includes(given[key] as T) ? (given[key] as T) : current);
  const whole = (key: string, max: number, current: number): number => {
    const value = given[key];
    return typeof value === "number" && Number.isInteger(value) && value >= 0 && value <= max ? value : current;
  };
  const factor = (key: (typeof GROUND_FACTOR_FIELDS | typeof MEADOW_BASE_FACTOR_FIELDS)[CoverDensityLevel]): number => {
    const value = given[key];
    return isGroundVegetationFactor(value) ? value : fallback[key];
  };
  const settlements = Array.isArray(given.settlements)
    ? given.settlements.filter((type): type is SettlementType => typeof type === "string" && Object.hasOwn(SETTLEMENT_TYPES, type)).slice(0, MAX_RANDOM_SETTLEMENTS)
    : [];
  const lakeEcosystem = given.lakeEcosystem;
  const geologyDensity = given.geologyDensity;
  return settleRandomWorldChoices({
    seed: whole("seed", 0xffffffff, fallback.seed),
    size: pick("size", Object.keys(WORLD_SIZES) as WorldSize[], fallback.size),
    landform: pick("landform", LANDFORMS, fallback.landform),
    islandForm: pick("islandForm", ISLAND_FORMS, fallback.islandForm),
    seaSide: pick("seaSide", SEA_SIDES, fallback.seaSide),
    mountainHeight: pick("mountainHeight", MOUNTAIN_HEIGHTS, fallback.mountainHeight),
    settlements: settlements.length > 0 || (Array.isArray(given.settlements) && !given.settlements.length) ? settlements : fallback.settlements,
    ...(given.naturalHills === 1 ? { naturalHills: 1 } : {}),
    ...(given.naturalShore === 1 ? { naturalShore: 1 } : {}),
    roads: pick("roads", ROAD_NETWORKS, fallback.roads),
    rivers: whole("rivers", MAX_RANDOM_WATER, fallback.rivers),
    lakes: whole("lakes", MAX_RANDOM_WATER, fallback.lakes),
    cover: pick("cover", Object.keys(COVERS) as CoverName[], fallback.cover),
    terrainCharacter: pick("terrainCharacter", TERRAIN_CHARACTERS, fallback.terrainCharacter),
    geologyProfile: pick("geologyProfile", Object.keys(GEOLOGY_PROFILES) as GeologyProfileName[], fallback.geologyProfile),
    geologyDensity: typeof geologyDensity === "number" && geologyDensity >= 0 && geologyDensity <= 1 ? geologyDensity : fallback.geologyDensity,
    forest: pick("forest", COVER_DENSITY_LEVELS, fallback.forest),
    groundVegetation: pick("groundVegetation", COVER_DENSITY_LEVELS, fallback.groundVegetation),
    groundLow: factor("groundLow"), groundMedium: factor("groundMedium"), groundHigh: factor("groundHigh"),
    baseLow: factor("baseLow"), baseMedium: factor("baseMedium"), baseHigh: factor("baseHigh"),
    rocks: pick("rocks", COVER_DENSITY_LEVELS, fallback.rocks),
    fields: pick("fields", COVER_DENSITY_LEVELS, fallback.fields),
    lakeEcosystem: lakeEcosystem === false || lakeEcosystem === "none" ? "none"
      : lakeEcosystem === true || lakeEcosystem === "cover" ? "cover"
        : isId(lakeEcosystem, "asset") ? lakeEcosystem : fallback.lakeEcosystem,
  });
}

/** The request's `world`. */
export function randomWorldRequest(choices: RandomWorldChoices): RandomWorldRequestChoices {
  return {
    seed: choices.seed, size: choices.size, landform: choices.landform, seaSide: choices.seaSide, mountainHeight: choices.mountainHeight,
    ...(choices.landform === "island" ? { islandForm: choices.islandForm } : {}),
    settlements: choices.settlements.map((type) => ({ type })), roads: choices.roads, rivers: choices.rivers, lakes: choices.lakes,
    cover: choices.cover, densities: { forest: choices.forest, rocks: choices.rocks, fields: choices.fields, groundVegetation: choices.groundVegetation },
    ...(choices.terrainCharacter === "legacy" ? {} : { geology: worldGeologySelection(choices.terrainCharacter, choices.geologyProfile, choices.geologyDensity) }),
    ...(choices.naturalHills === 1 && supportsNaturalHills(choices) ? { naturalHills: 1 as const } : {}),
    ...(choices.naturalShore === 1 && supportsNaturalShore(choices) ? { naturalShore: 1 as const } : {}),
    groundVegetationFactor: choices[GROUND_FACTOR_FIELDS[choices.groundVegetation]],
    ...(choices.cover === "meadow" ? { meadowBaseFactor: choices[MEADOW_BASE_FACTOR_FIELDS[choices.groundVegetation]] } : {}),
    ...(choices.lakeEcosystem === "cover" ? {} : { lakeEcosystem: choices.lakeEcosystem === "none" ? false : choices.lakeEcosystem }),
  };
}

/** Whether a folder name can hold a generated level: plain names, no dot or space at the end. */
export function plainFolderName(name: string): boolean {
  return /^[A-Za-z0-9][A-Za-z0-9 _.-]*$/.test(name) && !name.endsWith(".") && !name.endsWith(" ");
}

/** Why a world cannot be built into the level in `folder` (the request's rule, `validateRandomWorldRequest`), or null when it can. */
export function worldTargetProblem(folder: string): string | null {
  const parts = folder.split("/");
  if (folder.includes(":") || parts.length < 2) return "Bu level projenin içerik klasöründe değil; World Builder yalnız projenin kendi level'larına kurar.";
  if (!parts.every(plainFolderName)) return "Level'ın klasör adında kullanılamayan bir karakter var (yalnız harf, rakam, boşluk, _ . -). Level'ı yeniden adlandırın.";
  return null;
}

/** The summary of a finished build (`world:random`'s `done` event). */
export interface RandomWorldDone {
  readonly type: "done";
  /** Project-relative level folder. */
  readonly level: string;
  readonly brief: string;
  readonly buildings: number;
  readonly bridges: number;
  readonly rivers: number;
  readonly lakes: number;
  readonly actors: number;
  readonly placeholders: number;
  readonly files: number;
  readonly seconds: number;
  readonly notes: readonly string[];
  readonly deferred: readonly string[];
  /** Generated families in it the user has not approved (`WorldBuild.review`). */
  readonly review?: readonly string[];
}

export type RandomWorldEvent =
  | { readonly type: "progress"; readonly step: WorldBuildStep }
  | RandomWorldDone
  | { readonly type: "error"; readonly message: string };

/** One event line of a build (JSON), or null when it is not one. */
export function parseRandomWorldEvent(line: string): RandomWorldEvent | null {
  let value: unknown;
  try {
    value = JSON.parse(line);
  } catch {
    return null;
  }
  if (typeof value !== "object" || value === null) return null;
  const event = value as JsonObject;
  if (event.type === "progress") return (WORLD_BUILD_STEPS as readonly unknown[]).includes(event.step) ? (event as unknown as RandomWorldEvent) : null;
  if (event.type === "done") return typeof event.level === "string" ? (event as unknown as RandomWorldEvent) : null;
  if (event.type === "error") return { type: "error", message: typeof event.message === "string" ? event.message : "The build failed." };
  return null;
}

/** Farthest the opening view looks at the ground from, metres: the camera draws to 2.000 m. */
const OVERVIEW_REACH = 1500;
/** How far the opening view looks down, degrees. */
const OVERVIEW_PITCH = 52;

/**
 * A bird's-eye view of a built world from the south (north up, as in the
 * preview), for the editor to open the new level with: aimed a little north of
 * the middle and close enough that the ground stays inside the camera's reach.
 */
export function overviewCameraPose(extent: number, groundHeight = 0): { position: [number, number, number]; quaternion: [number, number, number, number]; up: [number, number, number] } {
  const reach = Math.min(0.8 * extent, OVERVIEW_REACH);
  const pitch = (OVERVIEW_PITCH * Math.PI) / 180;
  return {
    position: [0, groundHeight + reach * Math.sin(pitch), -0.1 * extent + reach * Math.cos(pitch)],
    quaternion: [-Math.sin(pitch / 2), 0, 0, Math.cos(pitch / 2)],
    up: [0, 1, 0],
  };
}
