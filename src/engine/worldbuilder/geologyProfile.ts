import { isId, isJsonObject, type AssetId } from "../../core/index.ts";
import {
  GEOLOGY_FORMATION_KINDS, normalizeGeologyErosion, type GeologyErosion, type GeologyFormationKind, type TerrainCharacter, type TerrainGeologySelection,
} from "../terrain/terrainGeology.ts";
import { normalizeGeologyCoastProfile, type GeologyCoastProfile } from "../terrain/terrainGeologyCoast.ts";

export const GEOLOGY_PROFILES = {
  granite: "engine:content/packs/worldbuilder/profiles/granite-v5.geology.json",
  sandstone: "engine:content/packs/worldbuilder/profiles/layered-sandstone-v5.geology.json",
} as const;
export type GeologyProfileName = keyof typeof GEOLOGY_PROFILES;

export function worldGeologySelection(
  character: TerrainGeologySelection["character"], profile: GeologyProfileName, density?: number,
  version: TerrainGeologySelection["generatorVersion"] = 5,
): TerrainGeologySelection {
  return { character, profile: GEOLOGY_PROFILES[profile].replace(/-v\d+(?=\.geology\.json$)/, `-v${version}`),
    profileVersion: version, generatorVersion: version, ...(density === undefined ? {} : { density }) };
}

export interface BenchProfile {
  cellSize: number;
  density: number;
  radius: number;
  aspect: number;
  baseStep: number;
  run: number;
  riser: number;
  warp: number;
  dip: number;
  slope: [number, number];
  smooth: number;
  transition: number;
}

export interface GullyProfile {
  density: number;
  areaMin: number;
  areaRef: number;
  halfWidth: number;
  depth: number;
}

export interface GeologyCharacterProfile {
  density: number;
  /** Maximum radial reach and fraction across the long axis, in world metres and a unit ratio. */
  radius: number;
  aspect: number;
  rock: number;
  soil: number;
  exclusion: number;
  landforms?: { bench: BenchProfile; gully: GullyProfile; erosion?: GeologyErosion };
  formations?: Record<GeologyFormationKind, number>;
  coast?: GeologyCoastProfile;
}

const FORMATION_MODELS = ["cliff", "cliffLeft", "cliffRight", "outcrop", "shelf", "ledge"] as const;
export type FormationModel = typeof FORMATION_MODELS[number];
interface FormationDimensions { length: number; depth: number; height: number; density: number; relief: number }
type FormationRange = [number, number];
type PlatformProfile = FormationDimensions & { cellSize: number; maxRelief: number; pieces: FormationRange };
export interface FormationProfile {
  /** A rock recipe or a ready model (`forge.model`, its origin at the top front centre); a list shares the placements. */
  models: Record<FormationModel, AssetId | readonly AssetId[]>;
  cliff: FormationDimensions & { spacing: number; maxRelief: number; turn: number; modules: [number, number]; gap: number };
  outcrop: FormationDimensions & { cellSize: number };
  shelf: PlatformProfile;
  ledge: PlatformProfile;
}

export interface GeologyProfile {
  version: number;
  cellSize: number;
  characters: Record<Exclude<TerrainCharacter, "auto">, GeologyCharacterProfile>;
  formations?: FormationProfile;
}

/** Every number of `from` moved the share `t` of the way to `to`, the same shape as both. */
export function blendSettings<T>(from: T, to: T, t: number): T {
  if (typeof from === "number") return (from + ((to as number) - from) * t) as T;
  if (Array.isArray(from)) return from.map((value: unknown, i) => blendSettings(value, (to as unknown[])[i], t)) as T;
  if (typeof from !== "object" || from === null) return from;
  return Object.fromEntries(Object.entries(from).map(([key, value]) =>
    [key, blendSettings(value, (to as Record<string, unknown>)[key], t)])) as T;
}

/** A character's settings for the whole world; `auto` gives the middle of the two. */
export function geologyCharacter(profile: GeologyProfile, character: TerrainCharacter): GeologyCharacterProfile {
  return character === "auto" ? blendSettings(profile.characters.rugged, profile.characters.terraced, 0.5)
    : profile.characters[character];
}

function profileNumber(n: unknown, path: string, min: number, max: number): number {
  if (typeof n !== "number" || !Number.isFinite(n) || n < min || n > max) throw new Error(`invalid geology profile ${path}`);
  return n;
}

function formationFields(value: unknown, path: string, keys: readonly string[]): Record<string, unknown> {
  if (!isJsonObject(value) || Object.keys(value).some((key) => !keys.includes(key))) throw new Error(`invalid geology profile ${path}`);
  return value;
}

function normalizeFormations(value: unknown): FormationProfile {
  const fields = formationFields(value, "formations", ["models", ...GEOLOGY_FORMATION_KINDS]);
  const models = formationFields(fields.models, "formations.models", FORMATION_MODELS);
  const modelIds = Object.fromEntries(FORMATION_MODELS.map((key) => {
    const id = models[key];
    const listed = Array.isArray(id) && id.length > 0 && id.every((entry) => isId(entry, "asset"));
    if (!listed && !isId(id, "asset")) throw new Error(`invalid geology profile formations.models.${key} asset id`);
    return [key, id];
  })) as FormationProfile["models"];
  const dimensions = ["length", "depth", "height", "density", "relief"];
  const reader = (kind: GeologyFormationKind, ...extra: string[]) => {
    const path = `formations.${kind}`;
    const values = formationFields(fields[kind], path, [...dimensions, ...extra]);
    return {
      number: (key: string, min: number, max: number) => profileNumber(values[key], `${path}.${key}`, min, max),
      range(key: string, min: number, max: number): FormationRange {
        const value = values[key];
        if (!Array.isArray(value) || value.length !== 2 || !value.every((n) => Number.isInteger(n) && n >= min && n <= max)
          || value[0] > value[1]) throw new Error(`invalid geology profile ${path}.${key}`);
        return [value[0], value[1]];
      },
    };
  };
  const cliff = reader("cliff", "spacing", "maxRelief", "turn", "modules", "gap");
  const c = cliff.number, o = reader("outcrop", "cellSize").number;
  const shape = (read: typeof c): FormationDimensions => ({
    length: read("length", 1, 64), depth: read("depth", 1, 64), height: read("height", 1, 64),
    density: read("density", 0, 1), relief: read("relief", 0.01, 64),
  });
  const cliffShape = shape(c);
  const platform = (kind: "shelf" | "ledge", min: number, max: number): PlatformProfile => {
    const { number, range } = reader(kind, "cellSize", "maxRelief", "pieces");
    const dims = shape(number);
    return { ...dims, cellSize: number("cellSize", 16, 512), maxRelief: number("maxRelief", dims.relief, 64),
      pieces: range("pieces", min, max) };
  };
  return {
    models: modelIds,
    cliff: { ...cliffShape, spacing: c("spacing", 1, cliffShape.length), maxRelief: c("maxRelief", cliffShape.relief, 64),
      turn: c("turn", 0, 12), modules: cliff.range("modules", 2, 12), gap: c("gap", 1, 256) },
    outcrop: { ...shape(o), cellSize: o("cellSize", 16, 512) },
    shelf: platform("shelf", 1, 3),
    ledge: platform("ledge", 2, 5),
  };
}

function normalizeLandformProfile(value: unknown, character: string): NonNullable<GeologyCharacterProfile["landforms"]> {
  if (!isJsonObject(value) || !isJsonObject(value.bench) || !isJsonObject(value.gully)) {
    throw new Error(`invalid geology profile ${character}.landforms`);
  }
  const { bench, gully, erosion } = value;
  if (Object.keys(value).some((key) => key !== "bench" && key !== "gully" && key !== "erosion")
    || Object.keys(bench).some((key) => !["cellSize", "density", "radius", "aspect", "baseStep", "run", "riser", "warp", "dip", "slope", "smooth", "transition"].includes(key))
    || Object.keys(gully).some((key) => !["density", "areaMin", "areaRef", "depth", "halfWidth"].includes(key))) {
    throw new Error(`invalid geology profile ${character}.landforms fields`);
  }
  const read = (kind: "bench" | "gully", key: string, min: number, max: number): number => {
    const n = (kind === "bench" ? bench : gully)[key];
    if (typeof n !== "number" || !Number.isFinite(n) || n < min || n > max) {
      throw new Error(`invalid geology profile ${character}.landforms.${kind}.${key}`);
    }
    return n;
  };
  const b = (key: string, min: number, max: number): number => read("bench", key, min, max);
  const g = (key: string, min: number, max: number): number => read("gully", key, min, max);
  const { slope } = bench;
  if (!Array.isArray(slope) || slope.length !== 2 || typeof slope[0] !== "number" || typeof slope[1] !== "number"
    || !(slope[0] >= 1 && slope[1] >= slope[0] && slope[1] <= 62)) throw new Error(`invalid geology profile ${character}.landforms.bench.slope`);
  return {
    bench: {
      cellSize: b("cellSize", 32, 1024), density: b("density", 0, 1), radius: b("radius", 4, 512), aspect: b("aspect", 0.1, 1),
      baseStep: b("baseStep", 0.05, 80), run: b("run", 1, 256), riser: b("riser", 0.01, 0.99), warp: b("warp", 0, 64),
      dip: b("dip", 0, 45), slope: [slope[0], slope[1]], smooth: b("smooth", 6, 36), transition: b("transition", 0.01, 512),
    },
    gully: {
      density: g("density", 0, 1), areaMin: g("areaMin", 1, 1e8), areaRef: g("areaRef", 1, 1e8),
      depth: g("depth", 0, 128), halfWidth: g("halfWidth", 1, 256 / 1.4),
    },
    ...(erosion === undefined ? {} : { erosion: normalizeGeologyErosion(erosion, `geology profile ${character}.landforms.erosion`) }),
  };
}

export function normalizeGeologyProfile(value: unknown): GeologyProfile {
  if (!isJsonObject(value)) throw new Error("geology profile must be an object");
  const number = profileNumber;
  const { characters } = value;
  const version = number(value.version, "version", 1, 65535);
  if (!Number.isInteger(version) || !isJsonObject(characters)) throw new Error("invalid geology profile version or characters");
  const cellSize = number(value.cellSize, "cellSize", 32, 512);
  const read = (key: keyof GeologyProfile["characters"]): GeologyCharacterProfile => {
    const entry = characters[key];
    if (!isJsonObject(entry)) throw new Error(`missing geology profile ${key}`);
    const factors = version >= 4 || entry.formations !== undefined
      ? formationFields(entry.formations, `${key}.formations`, GEOLOGY_FORMATION_KINDS) : undefined;
    return {
      density: number(entry.density, `${key}.density`, 0, 1),
      radius: number(entry.radius, `${key}.radius`, 4, cellSize / 4),
      aspect: number(entry.aspect, `${key}.aspect`, 0.35, 1),
      rock: number(entry.rock, `${key}.rock`, 0, 1),
      soil: number(entry.soil, `${key}.soil`, 0, 1),
      exclusion: number(entry.exclusion, `${key}.exclusion`, 0, 1),
      ...(entry.landforms === undefined ? {} : { landforms: normalizeLandformProfile(entry.landforms, key) }),
      ...(factors ? { formations: Object.fromEntries(GEOLOGY_FORMATION_KINDS.map((kind) =>
        [kind, number(factors[kind], `${key}.formations.${kind}`, 0, 2)])) as Record<GeologyFormationKind, number> } : {}),
      ...(version >= 5 || entry.coast !== undefined ? { coast: normalizeGeologyCoastProfile(entry.coast, `geology profile ${key}.coast`) } : {}),
    };
  };
  return { version, cellSize, characters: { rugged: read("rugged"), terraced: read("terraced") },
    ...(version >= 4 || value.formations !== undefined ? { formations: normalizeFormations(value.formations) } : {}) };
}
