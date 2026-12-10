import { isJsonObject } from "../../core/index.ts";

export const TERRAIN_CHARACTERS = ["legacy", "rugged", "terraced"] as const;
export type TerrainCharacter = (typeof TERRAIN_CHARACTERS)[number];

export interface TerrainGeologySelection {
  character: Exclude<TerrainCharacter, "legacy">;
  profile: string;
  profileVersion: number;
  generatorVersion: 1;
  density?: number;
}

export interface GeologyCandidate {
  /** Affected ellipse in generation-frame metres. Its influence tapers to zero at the boundary. */
  center: [number, number];
  radii: [number, number];
  angle: number;
  rock: number;
  soil: number;
  exclusion: number;
}

export interface TerrainGeology {
  selection: TerrainGeologySelection;
  seed: number;
  cellSize: number;
  candidates: GeologyCandidate[];
  /** Terrain movement since generation in world X/Z metres. Candidates stay in the generation frame: world = candidate + offset. */
  offset?: [number, number];
}

export interface GeologyInfluence {
  rock: number;
  soil: number;
  exclusion: number;
}

export const NEUTRAL_GEOLOGY: Readonly<GeologyInfluence> = Object.freeze({ rock: 0, soil: 0, exclusion: 0 });
export const GEOLOGY_EXCLUSION_THRESHOLD = 0.5;

const cellKey = (x: number, z: number, size: number): string => `${Math.floor(x / size)}_${Math.floor(z / size)}`;
const inRange = (value: unknown, min: number, max: number): value is number =>
  typeof value === "number" && Number.isFinite(value) && value >= min && value <= max;

export function normalizeTerrainGeologySelection(value: unknown): TerrainGeologySelection {
  if (!isJsonObject(value) || Object.keys(value).some((key) =>
    !["character", "profile", "profileVersion", "generatorVersion", "density"].includes(key))) throw new Error("invalid geology selection fields");
  const { character, profile, profileVersion, generatorVersion, density } = value;
  if (character !== "rugged" && character !== "terraced") throw new Error("geology.character must be rugged or terraced");
  if (typeof profile !== "string" || !/^(?:engine:)?[\w .-]+(?:\/[\w .-]+)*\.geology\.json$/.test(profile)
    || profile.split("/").some((part) => part === "." || part === "..")) throw new Error("invalid geology.profile path");
  if (!inRange(profileVersion, 1, 65535) || !Number.isInteger(profileVersion)) throw new Error("invalid geology.profileVersion");
  if (generatorVersion !== 1) throw new Error("unsupported geology.generatorVersion");
  if (density !== undefined && !inRange(density, 0, 1)) throw new Error("geology.density must be within 0..1");
  return { character, profile, profileVersion, generatorVersion, ...(density === undefined ? {} : { density }) };
}

export function normalizeTerrainGeology(value: unknown): TerrainGeology {
  if (!isJsonObject(value)) throw new Error("invalid terrain geology");
  const { cellSize, candidates, seed, offset } = value;
  if (!inRange(cellSize, 16, 100_000) || !inRange(seed, 0, 0xffffffff) || !Number.isInteger(seed)
    || !Array.isArray(candidates) || candidates.length > 4096) throw new Error("invalid terrain geology grid");
  let movement: TerrainGeology["offset"];
  if (offset !== undefined) {
    if (!Array.isArray(offset) || offset.length !== 2 || !inRange(offset[0], -1e8, 1e8) || !inRange(offset[1], -1e8, 1e8)) {
      throw new Error("invalid terrain geology offset");
    }
    if (offset[0] !== 0 || offset[1] !== 0) movement = [offset[0], offset[1]];
  }
  const used = new Set<string>();
  const entries = candidates.map((entry): GeologyCandidate => {
    if (!isJsonObject(entry)) throw new Error("invalid terrain geology candidate");
    const { center, radii, angle, rock, soil, exclusion } = entry;
    if (!Array.isArray(center) || center.length !== 2 || !Array.isArray(radii) || radii.length !== 2
      || !inRange(center[0], -1e8, 1e8) || !inRange(center[1], -1e8, 1e8)
      || !inRange(radii[0], 1, cellSize / 4) || !inRange(radii[1], 1, cellSize / 4)
      || !inRange(angle, 0, 2 * Math.PI) || !inRange(rock, 0, 1) || !inRange(soil, 0, 1) || !inRange(exclusion, 0, 1)) {
      throw new Error("invalid terrain geology candidate bounds");
    }
    const [x, z] = [center[0], center[1]];
    const radius = Math.max(radii[0], radii[1]);
    const key = cellKey(x, z, cellSize);
    if (key !== cellKey(x - radius, z - radius, cellSize) || key !== cellKey(x + radius, z + radius, cellSize) || used.has(key)) {
      throw new Error("terrain geology candidate crosses its cell or overlaps another candidate");
    }
    used.add(key);
    return { center: [x, z], radii: [radii[0], radii[1]], angle, rock, soil, exclusion };
  });
  return { selection: normalizeTerrainGeologySelection(value.selection), seed, cellSize, candidates: entries,
    ...(movement ? { offset: movement } : {}) };
}

export function createGeologySampler(geology: TerrainGeology | undefined): (x: number, z: number) => Readonly<GeologyInfluence> {
  if (!geology?.candidates.length) return () => NEUTRAL_GEOLOGY;
  const { cellSize } = geology;
  const [offsetX, offsetZ] = geology.offset ?? [0, 0];
  const indexed = new Map(geology.candidates.map((candidate) => [
    cellKey(...candidate.center, cellSize), { candidate, c: Math.cos(candidate.angle), s: Math.sin(candidate.angle) },
  ]));
  return (worldX, worldZ) => {
    const x = worldX - offsetX, z = worldZ - offsetZ;
    const hit = indexed.get(cellKey(x, z, cellSize));
    if (!hit) return NEUTRAL_GEOLOGY;
    const { candidate, c, s } = hit;
    const dx = x - candidate.center[0], dz = z - candidate.center[1];
    const t = Math.max(0, 1 - Math.hypot((c * dx + s * dz) / candidate.radii[0], (c * dz - s * dx) / candidate.radii[1]));
    const fade = t * t * (3 - 2 * t);
    return { rock: candidate.rock * fade, soil: candidate.soil * fade, exclusion: candidate.exclusion * fade };
  };
}
