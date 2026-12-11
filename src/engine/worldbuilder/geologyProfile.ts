import { isJsonObject } from "../../core/index.ts";
import { normalizeGeologyErosion, type GeologyErosion, type TerrainGeologySelection } from "../terrain/terrainGeology.ts";

export const GEOLOGY_PROFILES = {
  granite: "engine:content/packs/worldbuilder/profiles/granite-v3.geology.json",
  sandstone: "engine:content/packs/worldbuilder/profiles/layered-sandstone-v3.geology.json",
} as const;
export type GeologyProfileName = keyof typeof GEOLOGY_PROFILES;

export function worldGeologySelection(
  character: TerrainGeologySelection["character"], profile: GeologyProfileName, density?: number,
): TerrainGeologySelection {
  return { character, profile: GEOLOGY_PROFILES[profile], profileVersion: 3, generatorVersion: 3, ...(density === undefined ? {} : { density }) };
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

interface GeologyCharacterProfile {
  density: number;
  /** Maximum radial reach and fraction across the long axis, in world metres and a unit ratio. */
  radius: number;
  aspect: number;
  rock: number;
  soil: number;
  exclusion: number;
  landforms?: { bench: BenchProfile; gully: GullyProfile; erosion?: GeologyErosion };
}

export interface GeologyProfile {
  version: number;
  cellSize: number;
  characters: Record<TerrainGeologySelection["character"], GeologyCharacterProfile>;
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
  const number = (n: unknown, path: string, min: number, max: number): number => {
    if (typeof n !== "number" || !Number.isFinite(n) || n < min || n > max) throw new Error(`invalid geology profile ${path}`);
    return n;
  };
  const { characters } = value;
  const version = number(value.version, "version", 1, 65535);
  if (!Number.isInteger(version) || !isJsonObject(characters)) throw new Error("invalid geology profile version or characters");
  const cellSize = number(value.cellSize, "cellSize", 32, 512);
  const read = (key: TerrainGeologySelection["character"]): GeologyCharacterProfile => {
    const entry = characters[key];
    if (!isJsonObject(entry)) throw new Error(`missing geology profile ${key}`);
    return {
      density: number(entry.density, `${key}.density`, 0, 1),
      radius: number(entry.radius, `${key}.radius`, 4, cellSize / 4),
      aspect: number(entry.aspect, `${key}.aspect`, 0.35, 1),
      rock: number(entry.rock, `${key}.rock`, 0, 1),
      soil: number(entry.soil, `${key}.soil`, 0, 1),
      exclusion: number(entry.exclusion, `${key}.exclusion`, 0, 1),
      ...(entry.landforms === undefined ? {} : { landforms: normalizeLandformProfile(entry.landforms, key) }),
    };
  };
  return { version, cellSize, characters: { rugged: read("rugged"), terraced: read("terraced") } };
}
