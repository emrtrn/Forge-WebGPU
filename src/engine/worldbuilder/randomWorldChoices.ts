// What the World Builder window asks for (plan 5d step 8, INV-B13; Forge WebGL
// src/editor/panels/world/randomWorldPanel.ts @ forge-webgl-final): the
// choices, the rules between them, the level folder they are built into, the
// build's event lines and the view a new world opens with. Pure; the window,
// the dev server and `npm run world:random` share it.

import { isId, type AssetId, type JsonObject } from "../../core/index.ts";
import { worldGeologySelection } from "./geologyProfile.ts";
import { worldRockFamily } from "./rockFamilies.ts";
import { SEA_SIDES, type SeaSide } from "./island.ts";
import { DEFAULT_ISLAND_FORM, ISLAND_FORMS, type IslandForm } from "./islandShape.ts";
import { cityAllowed, availableSettlementLayouts, type SettlementLayout } from "./settlementLayout.ts";
import { maxRandomWater } from "./randomWater.ts";
import {
  COVERS, LANDFORMS, MOUNTAIN_HEIGHTS, oceanWorldSizeSupported, SETTLEMENT_TYPES, WORLD_SIZES,
  type CoverName, type Landform, type MountainHeight, type RandomWorldOptions, type SettlementType, type WorldSize,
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

const GROUND_FACTOR_FIELDS = { low: "groundLow", medium: "groundMedium", high: "groundHigh" } as const;
const MEADOW_BASE_FACTOR_FIELDS = { low: "baseLow", medium: "baseMedium", high: "baseHigh" } as const;
const WORLD_BUILDER_GROUND_FACTORS: Readonly<Record<CoverDensityLevel, number>> = { low: 0.5, medium: 1, high: 2 };
const WORLD_BUILDER_GEOLOGY_DENSITIES: Readonly<Record<CoverDensityLevel, number>> = { low: 0.4, medium: 0.6, high: 0.8 };
export type WaterEcosystemChoice = "cover" | "none" | AssetId;

interface WorldLayoutChoices {
  readonly seed: number;
  readonly size: WorldSize;
  readonly landform: Landform;
  readonly islandForm: IslandForm;
  readonly seaSide: SeaSide;
  readonly mountainHeight: MountainHeight;
  /** Off: only nature; the chosen settlements are kept but not asked for. */
  readonly roads: boolean;
  readonly settlements: readonly SettlementType[];
  readonly settlementLayouts?: readonly SettlementLayout[];
  readonly rivers: number;
  readonly lakes: number;
  readonly cover: CoverName;
  readonly fields: CoverDensityLevel;
  readonly lakeEcosystem: WaterEcosystemChoice;
  readonly riverEcosystem: WaterEcosystemChoice;
}

export interface WorldBuilderChoices extends WorldLayoutChoices {
  readonly naturalDensity: CoverDensityLevel;
}

export interface RandomWorldChoices extends WorldLayoutChoices {
  readonly geology: boolean;
  readonly geologyDensity?: number | undefined;
  readonly forest: CoverDensityLevel;
  readonly groundVegetation: CoverDensityLevel;
  readonly groundLow: number;
  readonly groundMedium: number;
  readonly groundHigh: number;
  readonly baseLow: number;
  readonly baseMedium: number;
  readonly baseHigh: number;
  readonly rocks: CoverDensityLevel;
}

/** Forge's default selection starts with no river. */
const DEFAULT_WORLD_LAYOUT: WorldLayoutChoices = {
  seed: 1, size: "2km", landform: "hills", islandForm: DEFAULT_ISLAND_FORM, seaSide: "west", mountainHeight: "medium", roads: true, settlements: ["village", "hamlet"],
  rivers: 0, lakes: 0, cover: "forest", fields: "medium", lakeEcosystem: "cover", riverEcosystem: "cover",
};

export const DEFAULT_WORLD_BUILDER_CHOICES: WorldBuilderChoices = { ...DEFAULT_WORLD_LAYOUT, naturalDensity: "medium" };

export const DEFAULT_RANDOM_WORLD_CHOICES: RandomWorldChoices = {
  ...DEFAULT_WORLD_LAYOUT, forest: "medium", rocks: "medium", geology: true,
  groundVegetation: "medium", groundLow: GROUND_VEGETATION_FACTORS.low,
  groundMedium: GROUND_VEGETATION_FACTORS.medium, groundHigh: GROUND_VEGETATION_FACTORS.high,
  baseLow: GROUND_VEGETATION_FACTORS.low, baseMedium: GROUND_VEGETATION_FACTORS.medium, baseHigh: GROUND_VEGETATION_FACTORS.high,
};

/** An island or a coast: the world meets the sea. */
export const isOceanLandform = (landform: Landform): landform is "island" | "coast" => landform === "island" || landform === "coast";

/** Whether the generated world contains Lake, River or Ocean actors. */
export const asksForWater = (choices: WorldLayoutChoices): boolean => choices.rivers > 0 || choices.lakes > 0 || isOceanLandform(choices.landform);

/** Stored counts up to the largest worlds' are read, then settled for the size. */
const MOST_WATER = maxRandomWater("16km");

/** The choices with the generator's rules between them kept (Forge's window did the same on every change). */
export function settleRandomWorldChoices<T extends WorldLayoutChoices>(choices: T): T {
  const island = choices.landform === "island";
  const size = isOceanLandform(choices.landform) && !oceanWorldSizeSupported(choices.size, choices.landform) ? "1km" : choices.size;
  const most = maxRandomWater(size);
  return {
    ...choices, size,
    ...(!cityAllowed(choices.landform) && choices.settlements.includes("city") ? {
      settlements: choices.settlements.filter(type => type !== "city"),
      ...(choices.settlementLayouts ? { settlementLayouts: choices.settlementLayouts.filter((_, i) => choices.settlements[i] !== "city") } : {}),
    } : {}),
    rivers: Math.min(most, choices.rivers), lakes: Math.min(most, choices.lakes),
    ...(island ? { rivers: 0 } : {}),
  };
}

function pickChoice<T extends string>(value: unknown, allowed: readonly T[], fallback: T): T {
  return allowed.includes(value as T) ? value as T : fallback;
}

function readWorldLayout(given: Record<string, unknown>, fallback: WorldLayoutChoices): WorldLayoutChoices {
  const pick = <T extends string>(key: string, allowed: readonly T[], current: T): T => pickChoice(given[key], allowed, current);
  const whole = (key: string, max: number, current: number): number => {
    const value = given[key];
    return typeof value === "number" && Number.isInteger(value) && value >= 0 && value <= max ? value : current;
  };
  const settlements = Array.isArray(given.settlements)
    ? given.settlements.filter((type): type is SettlementType => typeof type === "string" && Object.hasOwn(SETTLEMENT_TYPES, type)).slice(0, MAX_RANDOM_SETTLEMENTS)
    : [];
  const landform = pick("landform", LANDFORMS, fallback.landform);
  const availableLayouts = availableSettlementLayouts(landform);
  const storedLayouts = Array.isArray(given.settlementLayouts) ? given.settlementLayouts : [];
  const settlementLayouts = Array.isArray(given.settlements)
    ? given.settlements.slice(0, MAX_RANDOM_SETTLEMENTS).flatMap((type, index): SettlementLayout[] => {
      if (typeof type !== "string" || !Object.hasOwn(SETTLEMENT_TYPES, type)) return [];
      const layout = availableLayouts.find(layout => layout === storedLayouts[index]);
      return [layout ?? "auto"];
    })
    : fallback.settlementLayouts;
  const ecosystem = (key: "lakeEcosystem" | "riverEcosystem"): WaterEcosystemChoice => {
    const value = given[key];
    return value === false || value === "none" ? "none" : value === true || value === "cover" ? "cover" : isId(value, "asset") ? value : fallback[key];
  };
  return settleRandomWorldChoices({
    seed: whole("seed", 0xffffffff, fallback.seed),
    size: pick("size", Object.keys(WORLD_SIZES) as WorldSize[], fallback.size),
    landform,
    islandForm: pick("islandForm", ISLAND_FORMS, fallback.islandForm),
    seaSide: pick("seaSide", SEA_SIDES, fallback.seaSide),
    mountainHeight: pick("mountainHeight", MOUNTAIN_HEIGHTS, fallback.mountainHeight),
    roads: typeof given.roads === "boolean" ? given.roads : fallback.roads,
    settlements: settlements.length > 0 || (Array.isArray(given.settlements) && !given.settlements.length) ? settlements : fallback.settlements,
    ...(settlementLayouts?.some(layout => layout !== "auto") ? { settlementLayouts } : {}),
    rivers: whole("rivers", MOST_WATER, fallback.rivers),
    lakes: whole("lakes", MOST_WATER, fallback.lakes),
    cover: pick("cover", Object.keys(COVERS) as CoverName[], fallback.cover),
    fields: pick("fields", COVER_DENSITY_LEVELS, fallback.fields),
    lakeEcosystem: ecosystem("lakeEcosystem"),
    riverEcosystem: ecosystem("riverEcosystem"),
  });
}

/** Keep a previously shared level, or fall back to Medium for mixed settings. */
export function readWorldBuilderChoices(raw: unknown, fallback: WorldBuilderChoices = DEFAULT_WORLD_BUILDER_CHOICES): WorldBuilderChoices {
  if (typeof raw !== "object" || raw === null) return fallback;
  const given = raw as Record<string, unknown>;
  const legacyLevel = given.forest === given.rocks && given.forest === given.groundVegetation ? given.forest : undefined;
  return {
    ...readWorldLayout(given, fallback),
    naturalDensity: pickChoice(given.naturalDensity, COVER_DENSITY_LEVELS, pickChoice(legacyLevel, COVER_DENSITY_LEVELS, fallback.naturalDensity)),
  };
}

/** Read individual densities and explicit overrides for existing callers. */
export function readRandomWorldChoices(raw: unknown, fallback: RandomWorldChoices = DEFAULT_RANDOM_WORLD_CHOICES): RandomWorldChoices {
  if (typeof raw !== "object" || raw === null) return fallback;
  const given = raw as Record<string, unknown>;
  const factor = (key: (typeof GROUND_FACTOR_FIELDS | typeof MEADOW_BASE_FACTOR_FIELDS)[CoverDensityLevel]): number => {
    const value = given[key];
    return isGroundVegetationFactor(value) ? value : fallback[key];
  };
  const geologyDensity = given.geologyDensity;
  return {
    ...readWorldLayout(given, fallback),
    geology: typeof given.geology === "boolean" ? given.geology : fallback.geology,
    geologyDensity: typeof geologyDensity === "number" && geologyDensity >= 0 && geologyDensity <= 1 ? geologyDensity : fallback.geologyDensity,
    forest: pickChoice(given.forest, COVER_DENSITY_LEVELS, fallback.forest),
    groundVegetation: pickChoice(given.groundVegetation, COVER_DENSITY_LEVELS, fallback.groundVegetation),
    groundLow: factor("groundLow"), groundMedium: factor("groundMedium"), groundHigh: factor("groundHigh"),
    baseLow: factor("baseLow"), baseMedium: factor("baseMedium"), baseHigh: factor("baseHigh"),
    rocks: pickChoice(given.rocks, COVER_DENSITY_LEVELS, fallback.rocks),
  };
}

function worldLayoutRequest(choices: WorldLayoutChoices) {
  return {
    seed: choices.seed, size: choices.size, landform: choices.landform, seaSide: choices.seaSide, mountainHeight: choices.mountainHeight,
    ...(choices.landform === "island" ? { islandForm: choices.islandForm } : {}),
    ...(choices.roads ? {} : { roads: false }),
    settlements: (choices.roads ? choices.settlements : []).map((type, index) => {
      const layout = choices.settlementLayouts?.[index];
      return { type, ...(layout && layout !== "auto" ? { layout } : {}) };
    }), rivers: choices.rivers, lakes: choices.lakes,
    cover: choices.cover,
    terrainVersion: 3 as const,
    rockFamily: worldRockFamily(choices.cover, choices.landform),
    ...(choices.lakeEcosystem === "cover" ? {} : { lakeEcosystem: choices.lakeEcosystem === "none" ? false as const : choices.lakeEcosystem }),
    ...(choices.riverEcosystem === "cover" ? {} : { riverEcosystem: choices.riverEcosystem === "none" ? false as const : choices.riverEcosystem }),
  };
}

/** The panel shares a request between preview and Create, with the chosen values saved in the brief. */
export function worldBuilderRequest(choices: WorldBuilderChoices): RandomWorldRequestChoices {
  const level = choices.naturalDensity;
  const groundFactor = WORLD_BUILDER_GROUND_FACTORS[level];
  return {
    ...worldLayoutRequest(choices),
    densities: { forest: level, rocks: level, groundVegetation: level, fields: choices.fields },
    geology: worldGeologySelection("auto", "granite", WORLD_BUILDER_GEOLOGY_DENSITIES[level]),
    groundVegetationFactor: groundFactor,
    ...(choices.cover === "meadow" ? { meadowBaseFactor: groundFactor } : {}),
  };
}

/** The request's `world`, with individually specified densities. */
export function randomWorldRequest(choices: RandomWorldChoices): RandomWorldRequestChoices {
  return {
    ...worldLayoutRequest(choices),
    densities: { forest: choices.forest, rocks: choices.rocks, fields: choices.fields, groundVegetation: choices.groundVegetation },
    geology: worldGeologySelection("auto", "granite", choices.geology ? choices.geologyDensity : 0),
    groundVegetationFactor: choices[GROUND_FACTOR_FIELDS[choices.groundVegetation]],
    ...(choices.cover === "meadow" ? { meadowBaseFactor: choices[MEADOW_BASE_FACTOR_FIELDS[choices.groundVegetation]] } : {}),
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
