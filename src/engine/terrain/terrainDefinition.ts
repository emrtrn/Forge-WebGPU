// Ported from Forge WebGL engine/terrain/terrainDefinition.ts @ forge-webgl-final (04b5fb23); docs/PORT_LOG.md §2.
import { normalizeTerrainPhysicalOverrides, TERRAIN_PHYSICS_FIELDS } from "./terrainPhysicalMaterial.ts";
import { PHYSICAL_MATERIALS, PHYSICAL_MATERIAL_IDS } from "../physics/collision.ts";
import { normalizeRoadStructureSet } from "./roadStructureSet.ts";
import { normalizeTerrainSplines } from "./terrainSplineData.ts";
import { normalizeTerrainGeology } from "./terrainGeology.ts";
import {
  isValidTileQuads, parseTileKey, tileKey, TERRAIN_MAX_LAYERS, TERRAIN_MAX_TILES_PER_AXIS,
  type TerrainLayerSeason, type TerrainLayerTransition, type TerrainLayerTurf, type TerrainLayerWeather, type WorldTerrainDef, type WorldTerrainLayerDef,
} from "./terrainTypes.ts";

function record(value: unknown, label: string): Record<string, unknown> {
  if (!value || typeof value !== "object" || Array.isArray(value)) throw new Error(`${label} must be an object`);
  return value as Record<string, unknown>;
}

function finite(value: unknown, label: string): number {
  if (typeof value !== "number" || !Number.isFinite(value)) throw new Error(`${label} must be finite`);
  return value;
}

function text(value: unknown, label: string): string {
  if (typeof value !== "string" || !value.trim() || value.length > 512) throw new Error(`invalid ${label}`);
  return value;
}

/**
 * A layer's weather response (plan phase W5): numbers 0..1, a known physical
 * material to turn toward when wet; only written fields are kept, an empty
 * group is dropped.
 */
export function normalizeTerrainLayerWeather(value: unknown): TerrainLayerWeather | undefined {
  const input = record(value, "terrain layer weather");
  const out: TerrainLayerWeather = {};
  for (const key of ["wetting", "porosity", "snowAccept"] as const) {
    if (input[key] === undefined) continue;
    const n = finite(input[key], `terrain layer weather.${key}`);
    if (n < 0 || n > 1) throw new Error(`terrain layer weather.${key} must be within 0..1`);
    out[key] = n;
  }
  const wet = input.wetPhysicalMaterial;
  if (wet !== undefined && wet !== null && wet !== "") {
    if (typeof wet !== "string" || !PHYSICAL_MATERIAL_IDS.includes(wet)) throw new Error("invalid terrain layer weather.wetPhysicalMaterial");
    out.wetPhysicalMaterial = wet;
  }
  return Object.keys(out).length > 0 ? out : undefined;
}

export const TURF_SEASON: TerrainLayerSeason = {
  dryColor: "#a8935f",
  dry: { spring: 0.12, summer: 0, autumn: 0.45, winter: 0.8 },
};

/** Resolve only for drawing. Keep missing and explicitly disabled profiles distinct on disk. */
export function terrainLayerSeason(layer: Pick<WorldTerrainLayerDef, "season" | "turf">): TerrainLayerSeason | undefined {
  const profile = layer.season ?? (layer.turf ? TURF_SEASON : undefined);
  return profile && Object.values(profile.dry).some(value => value > 0) ? profile : undefined;
}

export function normalizeTerrainLayerSeason(value: unknown): TerrainLayerSeason {
  const input = record(value, "terrain layer season");
  const dryColor = text(input.dryColor, "terrain layer season.dryColor");
  if (!/^#[\da-f]{6}$/i.test(dryColor)) throw new Error("invalid terrain layer season.dryColor");
  const dry = record(input.dry, "terrain layer season.dry");
  const share = (key: keyof TerrainLayerSeason["dry"]) => {
    const label = `terrain layer season.dry.${key}`;
    const n = finite(dry[key], label);
    if (n < 0 || n > 1) throw new Error(`${label} must be within 0..1`);
    return n;
  };
  return { dryColor, dry: { spring: share("spring"), summer: share("summer"), autumn: share("autumn"), winter: share("winter") } };
}

export function normalizeTerrainLayerTurf(value: unknown): TerrainLayerTurf {
  const input = record(value, "terrain layer turf");
  const seed = finite(input.seed, "terrain layer turf.seed");
  if (!Number.isInteger(seed) || seed < 0 || seed > 0xffffffff) throw new Error("invalid terrain layer turf.seed");
  const share = (key: "dry" | "contrast"): number => {
    const n = finite(input[key], `terrain layer turf.${key}`);
    if (n < 0 || n > 1) throw new Error(`terrain layer turf.${key} must be within 0..1`);
    return n;
  };
  return { seed, dry: share("dry"), contrast: share("contrast") };
}

/** Validates the written edge; the terrain resolves the optional layer reference once all ids are known. */
export function normalizeTerrainLayerTransition(value: unknown, layerId: string): TerrainLayerTransition {
  const input = record(value, "terrain layer transition");
  const ranged = (key: string, min: number, max: number): number => {
    const label = `terrain layer transition.${key}`;
    const n = finite(input[key], label);
    if (n < min || n > max) throw new Error(`${label} must be within ${min}..${max}`);
    return n;
  };
  const amount = ranged("amount", 0, 1);
  const scale = ranged("scale", 0.5, 50);
  const edgeWidth = ranged("edgeWidth", 0, 1);
  const edgeLayer = input.edgeLayer === undefined ? undefined : text(input.edgeLayer, "terrain layer transition.edgeLayer");
  if (edgeLayer === layerId) throw new Error("terrain layer transition.edgeLayer must name another layer");
  return { amount, scale, ...(edgeLayer === undefined ? {} : { edgeLayer }), edgeWidth };
}

/** Strict shared runtime/save allowlist. Invalid authored data never becomes a flat terrain. */
export function normalizeWorldTerrain(value: unknown): WorldTerrainDef {
  const input = record(value, "terrain");
  if (input.schema !== 1 || input.type !== "worldTerrain") throw new Error("unsupported terrain schema/type");
  const tileQuads = finite(input.tileQuads, "terrain.tileQuads");
  if (!isValidTileQuads(tileQuads)) throw new Error("invalid terrain.tileQuads");
  const spacing = finite(input.spacing, "terrain.spacing");
  if (spacing < 0.01 || spacing > 100) throw new Error("invalid terrain.spacing");
  const axes = [input.tilesX, input.tilesZ].map((v) => {
    const n = finite(v, "terrain grid size");
    if (!Number.isInteger(n) || n < 1 || n > TERRAIN_MAX_TILES_PER_AXIS) throw new Error("invalid terrain grid size");
    return n;
  });
  const [tilesX, tilesZ] = axes as [number, number];
  if (!Array.isArray(input.origin) || input.origin.length !== 3) throw new Error("invalid terrain.origin");
  const origin = input.origin.map((v) => finite(v, "terrain.origin")) as [number, number, number];
  const heightMin = finite(input.heightMin, "terrain.heightMin");
  const heightMax = finite(input.heightMax, "terrain.heightMax");
  if (!(Math.fround(heightMax) > Math.fround(heightMin)) || !Number.isFinite(Math.fround(heightMax) - Math.fround(heightMin))) {
    throw new Error("invalid terrain height range");
  }
  if (!Array.isArray(input.layers) || input.layers.length > TERRAIN_MAX_LAYERS) throw new Error("invalid terrain.layers");
  const ids = new Set<string>();
  const layers = input.layers.map((v) => {
    const layer = record(v, "terrain layer");
    const id = text(layer.id, "layer id");
    if (ids.has(id)) throw new Error("duplicate terrain layer id");
    ids.add(id);
    const color = text(layer.color, "layer color");
    if (!/^#[\da-f]{6}$/i.test(color)) throw new Error("invalid terrain layer color");
    const physicalMaterial = layer.physicalMaterial;
    if (physicalMaterial !== undefined && physicalMaterial !== null
      && (typeof physicalMaterial !== "string" || !PHYSICAL_MATERIAL_IDS.includes(physicalMaterial))) {
      throw new Error("invalid terrain layer physicalMaterial");
    }
    const overrides = layer.physicalMaterialOverrides === undefined ? undefined : normalizeTerrainPhysicalOverrides(layer.physicalMaterialOverrides);
    if (overrides && Object.keys(overrides).length) {
      const preset = typeof physicalMaterial === "string" ? PHYSICAL_MATERIALS[physicalMaterial] : undefined;
      for (const field of TERRAIN_PHYSICS_FIELDS) {
        if (overrides[field.key] !== undefined && !preset?.[field.group]) throw new Error("terrain physical parameter requires a supported material block");
      }
    }
    const weather = layer.weather === undefined ? undefined : normalizeTerrainLayerWeather(layer.weather);
    const patchSeed = layer.forestFloorPatchSeed === undefined ? undefined : finite(layer.forestFloorPatchSeed, "layer forestFloorPatchSeed");
    if (patchSeed !== undefined && (!Number.isInteger(patchSeed) || patchSeed < 0 || patchSeed > 0xffffffff)) {
      throw new Error("invalid terrain layer forestFloorPatchSeed");
    }
    const transition = layer.transition === undefined ? undefined : normalizeTerrainLayerTransition(layer.transition, id);
    return { ...(overrides && Object.keys(overrides).length ? { physicalMaterialOverrides: overrides } : {}), id, name: text(layer.name, "layer name"), color,
      ...(layer.material === null ? { material: null } : layer.material === undefined ? {} : { material: text(layer.material, "layer material") }),
      ...(physicalMaterial === undefined ? {} : { physicalMaterial }),
      ...(weather ? { weather } : {}),
      ...(patchSeed === undefined ? {} : { forestFloorPatchSeed: patchSeed }),
      ...(layer.turf === undefined ? {} : { turf: normalizeTerrainLayerTurf(layer.turf) }),
      ...(layer.season === undefined ? {} : { season: normalizeTerrainLayerSeason(layer.season) }),
      ...(transition === undefined ? {} : { transition }) };
  });
  for (const { transition } of layers) {
    if (transition?.edgeLayer !== undefined && !ids.has(transition.edgeLayer)) delete transition.edgeLayer;
  }
  if (!Array.isArray(input.tiles) || input.tiles.length > tilesX * tilesZ) throw new Error("invalid terrain.tiles");
  const keys = new Set<string>();
  const tiles = input.tiles.map((v) => {
    const entry = record(v, "terrain tile summary");
    const key = text(entry.key, "tile key");
    const coord = parseTileKey(key);
    if (!coord || key !== tileKey(coord.x, coord.z) || coord.x < 0 || coord.z < 0 || coord.x >= tilesX || coord.z >= tilesZ || keys.has(key)) {
      throw new Error("invalid or duplicate terrain tile key");
    }
    keys.add(key);
    const minHeight = finite(entry.minHeight, "tile minHeight");
    const maxHeight = finite(entry.maxHeight, "tile maxHeight");
    if (maxHeight < minHeight || minHeight < heightMin || maxHeight > heightMax) throw new Error("invalid tile height bounds");
    return { key, minHeight, maxHeight };
  });
  if (typeof input.collision !== "boolean") throw new Error("terrain.collision must be boolean");
  return {
    schema: 1, type: "worldTerrain", name: text(input.name, "terrain.name"), tileQuads, spacing,
    tilesX, tilesZ, origin, heightMin, heightMax, layers, tiles, collision: input.collision,
    ...(input.splines === undefined ? {} : { splines: normalizeTerrainSplines(input.splines) }),
    ...(input.geology === undefined ? {} : { geology: normalizeTerrainGeology(input.geology) }),
    ...(input.regionalRoads === 1 ? { regionalRoads: 1 } : {}),
    ...(input.regionalRivers === 1 ? { regionalRivers: 1 } : {}),
    ...(input.roadStructures === undefined ? {} : { roadStructures: normalizeRoadStructureSet(input.roadStructures, "terrain.roadStructures") }),
  };
}
