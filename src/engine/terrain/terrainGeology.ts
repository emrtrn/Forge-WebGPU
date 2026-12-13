import { isJsonObject } from "../../core/index.ts";
import { normalizeGeologyCoast, type TerrainGeologyCoast } from "./terrainGeologyCoast.ts";

/** `auto` mixes the other two by the ground's shape (World Builder's choice). */
export const TERRAIN_CHARACTERS = ["auto", "rugged", "terraced"] as const;
export type TerrainCharacter = (typeof TERRAIN_CHARACTERS)[number];

export interface TerrainGeologySelection {
  character: TerrainCharacter;
  profile: string;
  profileVersion: number;
  generatorVersion: 1 | 2 | 3 | 4 | 5;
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

export interface GeologyBench {
  kind: "bench";
  priority: number;
  center: [number, number];
  /** Half lengths along the contour and down the slope. */
  radii: [number, number];
  /** Downhill from +X towards +Z, in radians. */
  downhill: number;
  /** Width of the fade inside the ellipse. */
  transition: number;
  step: number;
  phase: number;
  /** Bed rise per metre along X and Z. */
  dip: [number, number];
  /** Share of a step occupied by the riser. */
  riser: number;
  /** Bed height variation in metres. */
  warp: number;
  /** Standard deviation of the local height filter, in metres. */
  smooth: number;
  /** Slope window in degrees, measured on the filtered ground. */
  slope: [number, number];
}

export interface GeologyGully {
  kind: "gully";
  priority: number;
  /** Downstream. No effect past halfWidth from the line. */
  points: Array<{ at: [number, number]; halfWidth: number; depth: number }>;
}

export type GeologyLandform = GeologyBench | GeologyGully;
export const MAX_GEOLOGY_LANDFORMS = 4096;
export const MAX_GULLY_POINTS = 256;
export const MAX_GEOLOGY_FORMATIONS = 4096;

export const GEOLOGY_FORMATION_KINDS = ["cliff", "outcrop", "shelf", "ledge"] as const;
export type GeologyFormationKind = typeof GEOLOGY_FORMATION_KINDS[number];

export interface GeologyFormation {
  kind: GeologyFormationKind;
  center: [number, number];
  halfExtents: [number, number];
  /** Engine Y rotation in radians. */
  yaw: number;
}

export interface GeologyErosion {
  iterations: number;
  talus: number;
  strength: number;
}

export interface TerrainGeology {
  selection: TerrainGeologySelection;
  seed: number;
  cellSize: number;
  candidates: GeologyCandidate[];
  landforms?: GeologyLandform[];
  erosion?: GeologyErosion;
  formations?: GeologyFormation[];
  coast?: TerrainGeologyCoast;
  /** Candidates, landforms, formations and coast use world = generation point + offset. */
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
  if (character !== "auto" && character !== "rugged" && character !== "terraced") throw new Error("geology.character must be auto, rugged or terraced");
  if (typeof profile !== "string" || !/^(?:engine:)?[\w .-]+(?:\/[\w .-]+)*\.geology\.json$/.test(profile)
    || profile.split("/").some((part) => part === "." || part === "..")) throw new Error("invalid geology.profile path");
  if (!inRange(profileVersion, 1, 65535) || !Number.isInteger(profileVersion)) throw new Error("invalid geology.profileVersion");
  if (generatorVersion !== 1 && generatorVersion !== 2 && generatorVersion !== 3 && generatorVersion !== 4 && generatorVersion !== 5) {
    throw new Error("unsupported geology.generatorVersion");
  }
  if (density !== undefined && !inRange(density, 0, 1)) throw new Error("geology.density must be within 0..1");
  return { character, profile, profileVersion, generatorVersion, ...(density === undefined ? {} : { density }) };
}

export function normalizeGeologyErosion(value: unknown, path: string): GeologyErosion {
  if (!isJsonObject(value) || Object.keys(value).some((key) => !["iterations", "talus", "strength"].includes(key))) {
    throw new Error(`invalid ${path} fields`);
  }
  const { iterations, talus, strength } = value;
  if (!inRange(iterations, 1, 64) || !Number.isInteger(iterations) || !inRange(talus, 5, 60) || !inRange(strength, 0, 1)) {
    throw new Error(`invalid ${path} bounds`);
  }
  return { iterations, talus, strength };
}

function geologyPair(value: unknown, min: number, max: number): value is [number, number] {
  return Array.isArray(value) && value.length === 2 && inRange(value[0], min, max) && inRange(value[1], min, max);
}

function normalizeLandform(value: unknown): GeologyLandform {
  if (!isJsonObject(value) || !inRange(value.priority, 0, 65535) || !Number.isInteger(value.priority)) {
    throw new Error("invalid geology landform priority");
  }
  const { kind, priority } = value;
  if (kind === "bench") {
    const { center, radii, downhill, transition, step, phase, dip, riser, warp, smooth, slope } = value;
    if (Object.keys(value).some((key) => !["kind", "priority", "transition", "center", "radii", "downhill", "step", "phase", "dip", "riser", "warp", "smooth", "slope"].includes(key))
      || !geologyPair(center, -1e8, 1e8) || !geologyPair(radii, 1, 1024) || !inRange(downhill, -2 * Math.PI, 2 * Math.PI)
      || !inRange(transition, 0.01, 1024) || !inRange(step, 0.01, 256) || !inRange(phase, -1024, 1024)
      || !geologyPair(dip, -1, 1) || !inRange(riser, 0.01, 0.99) || !inRange(warp, 0, 64)
      || !inRange(smooth, 6, 36) || !geologyPair(slope, 1, 62) || slope[0] > slope[1]) {
      throw new Error("invalid geology bench bounds or fields");
    }
    return { kind, priority, center: [...center], radii: [...radii], downhill, transition, step, phase, dip: [...dip], riser, warp, smooth, slope: [...slope] };
  }
  if (kind !== "gully") throw new Error("unknown geology landform kind");
  const { points } = value;
  if (Object.keys(value).some((key) => !["kind", "priority", "points"].includes(key))
    || !Array.isArray(points) || points.length < 2 || points.length > MAX_GULLY_POINTS) throw new Error("invalid geology gully points or fields");
  const normalized: GeologyGully["points"] = [];
  for (const point of points) {
    if (!isJsonObject(point) || Object.keys(point).some((key) => !["at", "halfWidth", "depth"].includes(key))
      || !geologyPair(point.at, -1e8, 1e8) || !inRange(point.halfWidth, 1, 256) || !inRange(point.depth, 0, 256)) {
      throw new Error("invalid geology gully point bounds or fields");
    }
    const previous = normalized.at(-1);
    if (previous && previous.at[0] === point.at[0] && previous.at[1] === point.at[1]) throw new Error("duplicate geology gully point");
    normalized.push({ at: [...point.at], halfWidth: point.halfWidth, depth: point.depth });
  }
  return { kind, priority, points: normalized };
}

function normalizeFormation(value: unknown): GeologyFormation {
  if (!isJsonObject(value) || Object.keys(value).some((key) => !["kind", "center", "halfExtents", "yaw"].includes(key))) {
    throw new Error("invalid geology formation fields");
  }
  const { center, halfExtents, yaw } = value;
  const kind = GEOLOGY_FORMATION_KINDS.find((candidate) => candidate === value.kind);
  if (!kind || !geologyPair(center, -1e8, 1e8)
    || !geologyPair(halfExtents, 0.5, 32) || !inRange(yaw, -Math.PI, Math.PI)) throw new Error("invalid geology formation bounds");
  return { kind, center: [...center], halfExtents: [...halfExtents], yaw };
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
  const selection = normalizeTerrainGeologySelection(value.selection);
  const { landforms, erosion, formations, coast } = value;
  if (landforms !== undefined && (selection.generatorVersion < 2
    || !Array.isArray(landforms) || landforms.length > MAX_GEOLOGY_LANDFORMS)) throw new Error("invalid terrain geology landforms");
  if (erosion !== undefined && selection.generatorVersion < 3) throw new Error("geology erosion requires generator 3 or later");
  if (formations !== undefined && (selection.generatorVersion < 4
    || !Array.isArray(formations) || formations.length > MAX_GEOLOGY_FORMATIONS)) throw new Error("invalid terrain geology formations");
  if (coast !== undefined && selection.generatorVersion < 5) throw new Error("geology coast requires generator 5 or later");
  return { selection, seed, cellSize, candidates: entries,
    ...(erosion === undefined ? {} : { erosion: normalizeGeologyErosion(erosion, "geology.erosion") }),
    ...(landforms === undefined ? {} : { landforms: Array.from(landforms, normalizeLandform) }),
    ...(formations === undefined ? {} : { formations: Array.from(formations, normalizeFormation) }),
    ...(coast === undefined ? {} : { coast: normalizeGeologyCoast(coast) }),
    ...(movement ? { offset: movement } : {}) };
}

/** In generation-frame metres, aligned to world X and Z. */
export function formationBounds({ center: [x, z], halfExtents: [hx, hz], yaw }: GeologyFormation, margin = 0) {
  const c = Math.abs(Math.cos(yaw)), s = Math.abs(Math.sin(yaw));
  const dx = c * hx + s * hz + margin, dz = s * hx + c * hz + margin;
  return { min: [x - dx, z - dz] as [number, number], max: [x + dx, z + dz] as [number, number] };
}

export function createFormationSampler(geology: Pick<TerrainGeology, "formations" | "offset"> | undefined):
  (x: number, z: number) => GeologyFormation["kind"] | undefined {
  if (!geology?.formations?.length) return () => undefined;
  const [ox, oz] = geology.offset ?? [0, 0];
  const size = 16;
  const buckets = new Map<string, Array<{ box: GeologyFormation; c: number; s: number }>>();
  for (const box of geology.formations) {
    const entry = { box, c: Math.cos(box.yaw), s: Math.sin(box.yaw) };
    const { min, max } = formationBounds(box);
    for (let j = Math.floor(min[1] / size); j <= Math.floor(max[1] / size); j += 1) {
      for (let i = Math.floor(min[0] / size); i <= Math.floor(max[0] / size); i += 1) {
        const key = cellKey(i * size, j * size, size);
        const bucket = buckets.get(key);
        if (bucket) bucket.push(entry);
        else buckets.set(key, [entry]);
      }
    }
  }
  return (worldX, worldZ) => {
    const x = worldX - ox, z = worldZ - oz;
    for (const { box, c, s } of buckets.get(cellKey(x, z, size)) ?? []) {
      const dx = x - box.center[0], dz = z - box.center[1];
      if (Math.abs(c * dx - s * dz) <= box.halfExtents[0] && Math.abs(s * dx + c * dz) <= box.halfExtents[1]) return box.kind;
    }
    return undefined;
  };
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
