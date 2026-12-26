// Ported from Forge WebGL tools/world/randomWorldRequest.ts @ forge-webgl-final (04b5fb23); docs/PORT_LOG.md §2.
// Adapted (plan 2b): `out` is a level folder of the new format, not a `.level.json` under `assets/`.
/**
 * The editor's World Builder window asks the dev server for a random world
 * (`POST /__forge/world-random`, tools/server/worldBuilder.ts). This is the request's
 * allowlist: every choice must be one the generator knows, and the level must
 * be a level folder inside the project with plain names (generated levels live
 * with the content, so the Content Browser shows them; the save service keeps
 * the write inside a content root). Unknown fields reject the request.
 *
 * Pure; the dev server and `npm run world:random` both run it.
 */
import { CITY_MOUNTAIN_ERROR, SETTLEMENT_LAYOUTS } from "../../src/engine/worldbuilder/settlementLayout.ts";
import { isId } from "../../src/core/index.ts";
import { COVER_DENSITY_KEYS, COVER_DENSITY_LEVELS, isGroundVegetationFactor, MAX_GROUND_VEGETATION_FACTOR } from "../../src/engine/worldbuilder/worldBrief.ts";
import { maxRandomWater } from "../../src/engine/worldbuilder/randomWater.ts";
import { SEA_SIDES } from "../../src/engine/worldbuilder/island.ts";
import { ISLAND_FORMS } from "../../src/engine/worldbuilder/islandShape.ts";
import {
  COVERS,
  LANDFORMS,
  MOUNTAIN_HEIGHTS,
  SETTLEMENT_TYPES,
  WORLD_SIZES,
  oceanWorldSizeSupported,
  OCEAN_SIZE_ERROR,
  ROADLESS_SETTLEMENTS_ERROR,
} from "../../src/engine/worldbuilder/randomWorld.ts";
import { MAX_RANDOM_SETTLEMENTS, plainFolderName, type RandomWorldRequestChoices } from "../../src/engine/worldbuilder/randomWorldChoices.ts";
import { normalizeTerrainGeologySelection } from "../../src/engine/terrain/terrainGeology.ts";
import { GEOLOGY_PROFILES } from "../../src/engine/worldbuilder/geologyProfile.ts";
import { ROCK_FAMILY_NAMES } from "../../src/engine/worldbuilder/rockFamilies.ts";

export interface RandomWorldRequest {
  /** Project-relative level folder, e.g. `content/levels/My World`. */
  out: string;
  /** Replace an existing level (and its brief). */
  force: boolean;
  world: RandomWorldRequestChoices;
}

const FACTOR_KEYS = ["groundVegetationFactor", "meadowBaseFactor"] as const;
const WORLD_KEYS = ["seed", "size", "landform", "mountainHeight", "roads", "settlements", "rivers", "lakes", "cover", "densities", "seaSide", "islandForm", "lakeEcosystem", "riverEcosystem", "geology", "terrainVersion", "rockFamily", "naturalHills", "naturalShore", ...FACTOR_KEYS];

function record(value: unknown, label: string): Record<string, unknown> {
  if (!value || typeof value !== "object" || Array.isArray(value)) throw new Error(`${label} must be an object`);
  return value as Record<string, unknown>;
}

function onlyKeys(value: Record<string, unknown>, keys: readonly string[], label: string): void {
  const unknown = Object.keys(value).filter((key) => !keys.includes(key));
  if (unknown.length) throw new Error(`${label}: unknown field(s) ${unknown.join(", ")}`);
}

function oneOf<T extends string>(value: unknown, allowed: readonly T[], label: string): T {
  if (typeof value !== "string" || !allowed.includes(value as T)) throw new Error(`${label} must be one of ${allowed.join(", ")}`);
  return value as T;
}

function count(value: unknown, max: number, label: string): number {
  if (typeof value !== "number" || !Number.isInteger(value) || value < 0 || value > max) throw new Error(`${label} must be a whole number 0–${max}`);
  return value;
}

/**
 * A project-relative level folder below a content root (at least two folders
 * deep), with plain folder names. Forge WebGL asked for `assets/…/<Name>.level.json`.
 */
export function validateRandomWorldLevelFolder(value: unknown): string {
  if (typeof value !== "string") throw new Error("out must be a path");
  const path = value.replace(/\\/g, "/");
  const parts = path.split("/");
  if (parts.length < 2) throw new Error(`out must be a level folder inside a content root, e.g. content/levels/<Name>: ${value}`);
  for (const part of parts) {
    if (!plainFolderName(part)) {
      throw new Error(`out has an unusable folder name "${part}": letters, digits, space, _ . - only`);
    }
  }
  return path;
}

export function validateRandomWorldRequest(body: unknown): RandomWorldRequest {
  const input = record(body, "request");
  onlyKeys(input, ["out", "force", "world"], "request");
  const out = validateRandomWorldLevelFolder(input.out);
  if (input.force !== undefined && typeof input.force !== "boolean") throw new Error("force must be true or false");
  const world = record(input.world, "world");
  onlyKeys(world, WORLD_KEYS, "world");
  if ((world.landform === "island" || world.landform === "coast") && !oceanWorldSizeSupported(world.size, world.landform)) throw new Error(OCEAN_SIZE_ERROR);
  if (world.landform === "island" && (world.rivers ?? 0) !== 0) throw new Error("Island rivers require the river-mouth integration; choose 0 rivers");
  const seed = world.seed;
  if (typeof seed !== "number" || !Number.isInteger(seed) || seed < 0 || seed > 0xffffffff) throw new Error("world.seed must be a whole number 0–4294967295");
  if (!Array.isArray(world.settlements) || world.settlements.length > MAX_RANDOM_SETTLEMENTS) {
    throw new Error(`world.settlements must be a list of at most ${MAX_RANDOM_SETTLEMENTS}`);
  }
  const settlements = world.settlements.map((entry, index) => {
    const settlement = record(entry, `world.settlements[${index}]`);
    const path = `world.settlements[${index}]`;
    onlyKeys(settlement, ["type", "layout"], path);
    if (world.landform === "mountains" && settlement.type === "city") throw new Error(CITY_MOUNTAIN_ERROR);
    const layout = settlement.layout === undefined ? undefined : oneOf(settlement.layout, SETTLEMENT_LAYOUTS, `${path}.layout`);
    return {
      type: oneOf(settlement.type, Object.keys(SETTLEMENT_TYPES) as Array<keyof typeof SETTLEMENT_TYPES>, `${path}.type`),
      ...(layout ? { layout } : {}),
    };
  });
  if (world.roads !== undefined && typeof world.roads !== "boolean") throw new Error("world.roads must be true or false");
  if (world.roads === false && settlements.length) throw new Error(ROADLESS_SETTLEMENTS_ERROR);
  const densities = world.densities === undefined ? {} : record(world.densities, "world.densities");
  onlyKeys(densities, COVER_DENSITY_KEYS, "world.densities");
  const factors: Partial<Record<(typeof FACTOR_KEYS)[number], number>> = {};
  for (const key of FACTOR_KEYS) {
    const factor = world[key];
    if (isGroundVegetationFactor(factor)) factors[key] = factor;
    else if (factor !== undefined) throw new Error(`world.${key} must be a number 0..${MAX_GROUND_VEGETATION_FACTOR}`);
  }
  const mostWater = maxRandomWater(world.size as keyof typeof WORLD_SIZES);
  const { lakeEcosystem, riverEcosystem } = world;
  const geology = world.geology === undefined ? undefined : normalizeTerrainGeologySelection(world.geology);
  if (world.terrainVersion !== undefined && (world.terrainVersion !== 3 || geology?.generatorVersion !== 5 ||
    world.naturalHills !== undefined || world.naturalShore !== undefined)) {
    throw new Error("world.terrainVersion requires version 3 and v5 geology without legacy terrain options");
  }
  const active = geology?.generatorVersion === 5 && geology.density !== 0;
  if (world.naturalShore === 2) {
    if (!active || (world.landform !== "coast" && world.landform !== "island"))
      throw new Error("world.naturalShore version 2 requires Coast or Island and active v5 geology");
  } else if (world.naturalShore !== undefined && (world.naturalShore !== 1 || world.cover !== "meadow" ||
    geology?.generatorVersion !== 5 || geology.density === 0 ||
    !(world.landform === "coast" || (world.landform === "island" && world.islandForm === "shelteredBay")))) {
    throw new Error("world.naturalShore requires version 1, a Coast or Sheltered Bay, Meadow and active v5 geology");
  }
  if (world.naturalHills === 2) {
    if (!active || world.landform !== "hills" || !["1km", "2km", "4km"].includes(String(world.size)))
      throw new Error("world.naturalHills version 2 requires Hills up to 4 km and active v5 geology");
  } else if (world.naturalHills !== undefined && (world.naturalHills !== 1 || world.size !== "1km" || world.landform !== "hills" ||
    world.cover !== "meadow" || geology?.character !== "rugged" || geology.generatorVersion !== 5 || geology.profile !== GEOLOGY_PROFILES.granite ||
    settlements.length || world.rivers || world.lakes)) {
    throw new Error("world.naturalHills requires version 1, 1 km Hills, Meadow, Rugged v5 and no settlements or water");
  }
  if (lakeEcosystem !== undefined && typeof lakeEcosystem !== "boolean" && !isId(lakeEcosystem, "asset")) {
    throw new Error("world.lakeEcosystem must be a boolean or a lake ecosystem profile asset id");
  }
  if (riverEcosystem !== undefined && typeof riverEcosystem !== "boolean" && !isId(riverEcosystem, "asset")) {
    throw new Error("world.riverEcosystem must be a boolean or a river ecosystem profile asset id");
  }
  return {
    out,
    force: input.force === true,
    world: {
      seed,
      size: oneOf(world.size, Object.keys(WORLD_SIZES) as Array<keyof typeof WORLD_SIZES>, "world.size"),
      landform: oneOf(world.landform, LANDFORMS, "world.landform"),
      ...(world.islandForm !== undefined ? { islandForm: oneOf(world.islandForm, ISLAND_FORMS, "world.islandForm") } : {}),
      ...(world.seaSide !== undefined ? { seaSide: oneOf(world.seaSide, SEA_SIDES, "world.seaSide") } : {}),
      mountainHeight: oneOf(world.mountainHeight, MOUNTAIN_HEIGHTS, "world.mountainHeight"),
      ...(world.roads === false ? { roads: false } : {}),
      settlements,
      rivers: count(world.rivers ?? 0, mostWater, "world.rivers"),
      lakes: count(world.lakes ?? 0, mostWater, "world.lakes"),
      cover: oneOf(world.cover, Object.keys(COVERS) as Array<keyof typeof COVERS>, "world.cover"),
      densities: Object.fromEntries(
        Object.entries(densities).map(([key, level]) => [key, oneOf(level, COVER_DENSITY_LEVELS, `world.densities.${key}`)]),
      ),
      ...factors,
      ...(geology ? { geology } : {}),
      ...(world.terrainVersion === 3 ? { terrainVersion: 3 } : {}),
      ...(world.rockFamily !== undefined ? { rockFamily: oneOf(world.rockFamily, ROCK_FAMILY_NAMES, "world.rockFamily") } : {}),
      ...(world.naturalHills === 1 || world.naturalHills === 2 ? { naturalHills: world.naturalHills } : {}),
      ...(world.naturalShore === 1 || world.naturalShore === 2 ? { naturalShore: world.naturalShore } : {}),
      ...(lakeEcosystem === undefined ? {} : { lakeEcosystem }),
      ...(riverEcosystem === undefined ? {} : { riverEcosystem }),
    },
  };
}
