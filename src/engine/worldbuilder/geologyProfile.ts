import { isJsonObject } from "../../core/index.ts";
import type { TerrainGeologySelection } from "../terrain/terrainGeology.ts";

export const GEOLOGY_PROFILES = {
  granite: "engine:content/packs/worldbuilder/profiles/granite-v1.geology.json",
  sandstone: "engine:content/packs/worldbuilder/profiles/layered-sandstone-v1.geology.json",
} as const;
export type GeologyProfileName = keyof typeof GEOLOGY_PROFILES;

export function worldGeologySelection(
  character: TerrainGeologySelection["character"], profile: GeologyProfileName, density?: number,
): TerrainGeologySelection {
  return { character, profile: GEOLOGY_PROFILES[profile], profileVersion: 1, generatorVersion: 1, ...(density === undefined ? {} : { density }) };
}

interface GeologyCharacterProfile {
  density: number;
  /** Maximum radial reach and fraction across the long axis, in world metres and a unit ratio. */
  radius: number;
  aspect: number;
  rock: number;
  soil: number;
  exclusion: number;
}

export interface GeologyProfile {
  version: number;
  cellSize: number;
  characters: Record<TerrainGeologySelection["character"], GeologyCharacterProfile>;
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
    };
  };
  return { version, cellSize, characters: { rugged: read("rugged"), terraced: read("terraced") } };
}
