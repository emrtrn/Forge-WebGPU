// Ported from Forge WebGL engine/worldbuilder/groundCover.ts @ forge-webgl-final (04b5fb23); docs/PORT_LOG.md §2.
/**
 * Ground cover (RANDOM_WORLD_PLAN step 4): what grows on a world and how its
 * ground is painted — forest, meadow, farmland, steppe, desert, alpine — as a
 * data file (`*.cover.json`). A fork swaps the plants it collected into these
 * files; no code changes.
 *
 * A cover lists up to `TERRAIN_MAX_LAYERS` paint layers and names the role of
 * each (open ground, forest floor, rock, water bed, building pads, roads, and
 * optionally snow, waterside and fields). Paint at a ground point, in order:
 *
 * - water bed under rivers and lakes and on their shores;
 * - snow above the snow line (a height quantile of the world, never less than
 *   `minAbove` over its lowest ground), then rock on slopes past `rock.slope`;
 * - the rest is ground: fields round the settlements (a patchwork of plots on
 *   gentle ground, `fields`), else forest (patchy when `share` < 1, below the
 *   tree line; a broken fringe round a protected settlement, while the build
 *   opens it on a generated one's lots, build/lotClearing.ts), else
 *   the waterside band (`waterside`), else open ground.
 *
 * Plants grow from the paint (foliage rules per layer); rocks are scattered
 * by count. Densities (`low|medium|high`) scale the forest's share, the rock
 * counts and the fields' reach.
 *
 * The `forest` cover builds on the pilot's forest, clearing and rock layout.
 * Plants name their foliage type by asset id (plan 5d step 8; Forge WebGL: a
 * file path), or a tree, shrub or grass recipe whose generated prototypes share
 * the rule (vegetation plan PG5); a missing one fails the asset gate like any
 * other reference. Plants of one `stand` share a grid (PG5b, foliageStand.ts):
 * their densities add up, each takes its part of the slots in the cover's
 * order, so a species listed beside its young trees grows with them.
 * Pure and deterministic.
 */
import { isId, type AssetId } from "../../core/index.ts";
import { normalizeTerrainLayerWeather } from "../terrain/terrainDefinition.ts";
import type { TerrainLayerWeather } from "../terrain/terrainTypes.ts";
import type { BriefTerrain } from "./briefTerrain.ts";
import type { GeneratedSources } from "./generatedModels.ts";
import { oceanBeachWeight } from "./island.ts";
import { rimForest } from "./edgeRim.ts";
import { fbm, gradientNoise } from "./noise.ts";
import {
  type Ctx,
  arrayOf,
  isOneOf,
  isRecord,
  issue,
  reject,
  requireId,
  requireNumber,
  requireRange,
} from "./normalize.ts";
import { briefToWorld, COVER_DENSITY_LEVELS, type WorldBrief } from "./worldBrief.ts";

export const GROUND_COVER_SCHEMA = 1;
export const GROUND_COVER_SUFFIX = ".cover.json";
/** Paint layers a World Terrain holds (`TERRAIN_MAX_LAYERS`). */
export const COVER_MAX_LAYERS = 8;
export const COVER_DENSITIES = COVER_DENSITY_LEVELS;
export type CoverDensity = (typeof COVER_DENSITIES)[number];
/** What a density does to the forest's share and the fields' reach. */
export const COVER_DENSITY_FACTOR: Readonly<Record<CoverDensity, number>> = { low: 0.5, medium: 1, high: 1.6 };
/** What a density does to the rock counts. */
export const ROCK_DENSITY_FACTOR: Readonly<Record<CoverDensity, number>> = { low: 0.4, medium: 1, high: 2.2 };

/** Reach of a settlement without a radius, metres (as the terrain step). */
const SETTLEMENT_REACH = 150;
/** Maximum shift of the forest fringe, metres. */
const FOREST_FRINGE_WARP = 105;

export interface CoverLayer {
  id: string;
  name: string;
  color: string;
  material?: string;
  physicalMaterial?: string;
  /** The terrain layer's `weather`: what the ground turns into when soaked, and how it takes water and snow. */
  weather?: TerrainLayerWeather;
  /** Draw humus, leaf litter and exposed soil using the world brief's seed. */
  forestFloorPatches?: boolean;
  /** Dry patches and clumps over a grass tile, from the brief's seed; worlds with `riverBeds: 2`. */
  turf?: { dry: number; contrast: number };
}

export interface CoverRoles {
  open: string;
  forest: string;
  rock: string;
  /** Under rivers and lakes and on their shores. */
  bed: string;
  /** Under building pads, so no plant grows there. */
  pad: string;
  /** The region profile's road surface layer. */
  road: string;
  snow?: string;
  waterside?: string;
  /** Ocean floor and exposed beach, from the resolved coastal palette. */
  seabed?: string;
  /** Plot kinds, chosen per plot; a plot can also lie fallow (open ground). */
  fields?: string[];
}

export interface CoverPlant {
  id: string;
  /** Layer id the plant grows on. */
  layer: string;
  /** `forge.foliageType` asset id; null while no asset grows here (the rule is kept, reported and not written) or a recipe is named. */
  foliageType: AssetId | null;
  /** Instead of a type: a tree, shrub or grass recipe whose prototypes share the rule's density (`generatedModels.ts`). */
  recipe?: AssetId;
  /** With a recipe: its mature prototypes (the default) or its young ones. */
  age?: "mature" | "young";
  /** At most this many of the recipe's prototypes (each is a batch of its own); all of them by default. */
  prototypes?: number;
  /** Instances per m² at full paint. */
  density: number;
  /** Low vegetation controlled by the World Builder ground density. */
  groundVegetation?: true | "base";
  minWeight: number;
  /** The paint weight's ramps (`FoliageRuleParams`): full density this far over `minWeight`, thinning past `maxWeight`. */
  fadeIn?: number;
  maxWeight?: number;
  fadeOut?: number;
  /** Plants shrink to this toward the edge of the paint. */
  edgeScale?: number;
  /** Model-space trunk-base radius (metres), for seating upright trunks on slopes. */
  groundRadius?: number;
  /** The stand it belongs to; its seed is the stand's. */
  stand?: string;
  seed: number;
  /** Instead of the stand's. */
  reach?: number;
  far?: number;
  /** Grows in clusters (`foliageCluster.ts`); a stand's plants take the stand's instead. */
  cluster?: CoverCluster;
  /** Thin this plant inside a clustered stand's footprints. */
  avoidCluster?: string;
  noise?: { amount: number; scale: number };
}

/** Cluster centres `spacing` apart, `radius` across on average, metres. */
export interface CoverCluster {
  spacing: number;
  radius: number;
  /** A stand's: each cluster grows one of the stand's species (PG8.5f). */
  oneSpecies?: boolean;
}

/** Plants that share one grid, and how far they are drawn. */
export interface CoverStand {
  id: string;
  seed: number;
  /** Species patches, metres (0: none). */
  patch: number;
  /** Models to here, then billboards to `far`, metres (0: the foliage types' own distances, no billboards). */
  reach: number;
  far: number;
  /** Far ground tint, 0..1. */
  tint: number;
  /** LOD distances are multiplied by it. */
  detail: number;
  /** Its plants grow in shared clusters. */
  cluster?: CoverCluster;
  /** Trees, shrubs and fallen wood: none on or beside the road paint, so their crowns stay out of roads and footpaths (PRI.4f). */
  avoidRoad?: boolean;
}

export interface GroundCover {
  schema: typeof GROUND_COVER_SCHEMA;
  type: "groundCover";
  id: string;
  name: string;
  layers: CoverLayer[];
  /** Surface used on ocean worlds, from the dry beach into the sea. */
  beach?: CoverLayer;
  roles: CoverRoles;
  /** Rock from the first slope to full at the second, degrees. */
  rock: { slope: [number, number] };
  forest: {
    /** Forest from this distance beyond a landmark's clearing or a protected settlement's reach to full at the second, metres. */
    from: [number, number];
    /** 0..1: how much of the ground past `from` is forest; below 1 it comes in patches. */
    share: number;
    /** Patch size, metres. */
    patch: number;
  };
  /** A band beside rivers and lakes painted `roles.waterside`, with trees in it when `trees` > 0. */
  waterside?: { width: number; trees: number };
  /** Seeded plant masks for a meadow's islands and dry pockets. */
  meadowPatches?: { island: string; dry?: string };
  /** Paint exposed soil in open ground, independently of plant masks. */
  soilPattern?: "natural";
  /** Plots (`size`: width, length in metres) round each settlement, from inside its reach out to `reach` past it, on ground below `maxSlopeDeg`. */
  fields?: { reach: number; maxSlopeDeg: number; size: [number, number] };
  /** Snow above the `quantile` of the world's heights, at least `minAbove` over its lowest ground; `treeGap` below it the forest thins out. */
  snow?: { quantile: number; minAbove: number; fade: number; treeGap: number };
  stands: CoverStand[];
  plants: CoverPlant[];
  /** Rock counts: on high ground and slopes of a valley, by water, and on any steep ground. */
  rocks: { high: number; slopes: number; water: number; outcrops: number };
  /**
   * The lakes' ecosystem (PLE-08): the `forge.lakeEcosystemProfile` World Builder gives every lake it makes, and
   * the wet shore band. A brief may name another profile or none (`cover.lakeEcosystem`).
   */
  lakeEcosystem?: { profile: AssetId; shoreWidth: number };
  /**
   * The rivers' ecosystem (Yuzey.8.4c): the `forge.riverEcosystemProfile` of the rivers with bars and cut banks
   * (`riverBeds: 2`), and the damp bank band. A brief may name another profile or none (`cover.riverEcosystem`).
   */
  riverEcosystem?: { profile: AssetId; bankWidth: number };
}

/** `forge.lakeEcosystem`'s default wet shore band, metres. */
export const LAKE_ECOSYSTEM_SHORE_WIDTH = 8;
/** `forge.riverEcosystem`'s default damp bank band, metres. */
export const RIVER_ECOSYSTEM_BANK_WIDTH = 5;

export interface CoverDensities {
  forest: CoverDensity;
  rocks: CoverDensity;
  fields: CoverDensity;
  groundVegetation?: number | undefined;
  meadowBase?: number | undefined;
}

export const DEFAULT_COVER_DENSITIES: Readonly<CoverDensities> = { forest: "medium", rocks: "medium", fields: "medium" };

const COVER_KEYS = ["schema", "type", "id", "name", "layers", "beach", "roles", "rock", "forest", "waterside", "meadowPatches", "soilPattern", "fields", "snow", "stands", "plants", "rocks", "lakeEcosystem", "riverEcosystem"];

function known(ctx: Ctx, value: Record<string, unknown>, path: string, keys: readonly string[]): void {
  for (const key of Object.keys(value)) if (!keys.includes(key)) issue(ctx, `${path}${path ? "." : ""}${key}`, "is not a ground cover field");
}

function record(ctx: Ctx, path: string, value: unknown): Record<string, unknown> | null {
  return isRecord(value) ? value : reject(ctx, path, "must be an object");
}

function text(ctx: Ctx, path: string, value: unknown): string | null {
  return typeof value === "string" && value.trim() && value.length <= 128 ? value : reject(ctx, path, "must be a non-empty string");
}

export function normalizeGroundCover(value: unknown): { cover: GroundCover | null; issues: string[] } {
  const ctx: Ctx = { issues: [] };
  if (!isRecord(value)) return { cover: null, issues: ["ground cover must be an object"] };
  if (value.schema !== GROUND_COVER_SCHEMA || value.type !== "groundCover") {
    return { cover: null, issues: [`ground cover needs schema ${GROUND_COVER_SCHEMA} and type "groundCover"`] };
  }
  known(ctx, value, "", COVER_KEYS);
  const id = requireId(ctx, "id", value.id);
  const name = text(ctx, "name", value.name);

  const readLayer = (c: Ctx, p: string, entry: unknown): CoverLayer | null => {
    const raw = record(c, p, entry);
    if (!raw) return null;
    known(c, raw, p, ["id", "name", "color", "material", "physicalMaterial", "weather", "forestFloorPatches", "turf"]);
    const layerId = requireId(c, `${p}.id`, raw.id);
    const layerName = text(c, `${p}.name`, raw.name);
    const color = typeof raw.color === "string" && /^#[0-9a-f]{6}$/i.test(raw.color) ? raw.color.toLowerCase() : reject(c, `${p}.color`, "must be #rrggbb");
    const material = raw.material === undefined ? undefined : text(c, `${p}.material`, raw.material) ?? undefined;
    const physicalMaterial = raw.physicalMaterial === undefined ? undefined : text(c, `${p}.physicalMaterial`, raw.physicalMaterial) ?? undefined;
    let weather: TerrainLayerWeather | undefined;
    if (raw.weather !== undefined) {
      const fields = record(c, `${p}.weather`, raw.weather);
      if (fields) known(c, fields, `${p}.weather`, ["wetting", "porosity", "snowAccept", "wetPhysicalMaterial"]);
      try {
        if (fields) weather = normalizeTerrainLayerWeather(fields);
      } catch (error) {
        issue(c, `${p}.weather`, error instanceof Error ? error.message : String(error));
      }
    }
    if (raw.forestFloorPatches !== undefined && typeof raw.forestFloorPatches !== "boolean") {
      issue(c, `${p}.forestFloorPatches`, "must be a boolean");
    }
    const turf = raw.turf === undefined ? null : record(c, `${p}.turf`, raw.turf);
    if (turf) known(c, turf, `${p}.turf`, ["dry", "contrast"]);
    const share = (key: string): number => {
      const v = turf?.[key];
      if (typeof v === "number" && v >= 0 && v <= 1) return v;
      if (turf) issue(c, `${p}.turf.${key}`, "must be within 0..1");
      return 0;
    };
    const pattern = turf ? { dry: share("dry"), contrast: share("contrast") } : null;
    if (layerId === null || layerName === null || color === null) return null;
    return {
      id: layerId, name: layerName, color, ...(material ? { material } : {}), ...(physicalMaterial ? { physicalMaterial } : {}), ...(weather ? { weather } : {}),
      ...(raw.forestFloorPatches === true ? { forestFloorPatches: true } : {}),
      ...(pattern ? { turf: pattern } : {}),
    };
  };
  const layers = arrayOf(ctx, "layers", value.layers, readLayer);
  const beach = value.beach === undefined ? null : readLayer(ctx, "beach", value.beach);
  if (beach && layers.some(layer => layer.id === beach.id)) issue(ctx, "beach.id", "must be distinct from the base layers");
  if (layers.length === 0 || layers.length > COVER_MAX_LAYERS) issue(ctx, "layers", `must list 1..${COVER_MAX_LAYERS} layers`);
  const layerIds = new Set(layers.map((layer) => layer.id));
  if (layerIds.size !== layers.length) issue(ctx, "layers", "repeats a layer id");
  const layerRef = (path: string, ref: unknown): string | null =>
    typeof ref === "string" && layerIds.has(ref) ? ref : reject(ctx, path, "must name one of the cover's layers");

  const rolesRaw = record(ctx, "roles", value.roles) ?? {};
  known(ctx, rolesRaw, "roles", ["open", "forest", "rock", "bed", "pad", "road", "snow", "waterside", "fields"]);
  const role = (key: string): string | null => layerRef(`roles.${key}`, rolesRaw[key]);
  const [open, forestLayer, rockLayer, bed, pad, road] = ["open", "forest", "rock", "bed", "pad", "road"].map(role);
  const snowLayer = rolesRaw.snow === undefined ? undefined : role("snow") ?? undefined;
  const watersideLayer = rolesRaw.waterside === undefined ? undefined : role("waterside") ?? undefined;
  const fieldLayers = rolesRaw.fields === undefined ? undefined
    : arrayOf(ctx, "roles.fields", rolesRaw.fields, (_c, p, entry) => layerRef(p, entry));

  let meadowPatches: GroundCover["meadowPatches"];
  const soilPattern = value.soilPattern;
  if (soilPattern !== undefined && soilPattern !== "natural") issue(ctx, "soilPattern", 'must be "natural"');
  if (soilPattern === "natural" && [pad, forestLayer, rockLayer, bed, road, snowLayer, watersideLayer, ...(fieldLayers ?? [])].includes(open)) {
    issue(ctx, "roles.open", "natural soil needs a dedicated open ground layer");
  }
  if (value.meadowPatches !== undefined) {
    const raw = record(ctx, "meadowPatches", value.meadowPatches) ?? {};
    known(ctx, raw, "meadowPatches", ["island", "dry"]);
    const island = layerRef("meadowPatches.island", raw.island);
    // `dry` is optional: a palette short of paint channels leaves the dry pockets as open ground.
    const dry = raw.dry === undefined ? undefined : layerRef("meadowPatches.dry", raw.dry);
    const used = [open, forestLayer, rockLayer, bed, pad, road, snowLayer, watersideLayer, ...(fieldLayers ?? [])];
    if (island && (raw.dry === undefined || dry)) {
      if (island === dry || used.includes(island) || (dry && used.includes(dry))) {
        issue(ctx, "meadowPatches", "island and dry must be distinct layers outside roles");
      } else {
        meadowPatches = dry ? { island, dry } : { island };
      }
    }
  }

  const rockRaw = record(ctx, "rock", value.rock) ?? {};
  known(ctx, rockRaw, "rock", ["slope"]);
  const rockSlope = requireRange(ctx, "rock.slope", rockRaw.slope, 0, 90);

  const forestRaw = record(ctx, "forest", value.forest) ?? {};
  known(ctx, forestRaw, "forest", ["from", "share", "patch"]);
  const forestFrom = requireRange(ctx, "forest.from", forestRaw.from, -1000, 5000);
  const share = requireNumber(ctx, "forest.share", forestRaw.share, 0, 1);
  const patch = requireNumber(ctx, "forest.patch", forestRaw.patch, 10, 5000);

  let waterside: GroundCover["waterside"];
  if (value.waterside !== undefined) {
    const raw = record(ctx, "waterside", value.waterside) ?? {};
    known(ctx, raw, "waterside", ["width", "trees"]);
    const width = requireNumber(ctx, "waterside.width", raw.width, 1, 1000);
    const trees = requireNumber(ctx, "waterside.trees", raw.trees, 0, 1);
    if (width !== null && trees !== null) waterside = { width, trees };
    if (!watersideLayer) issue(ctx, "roles.waterside", "is needed with waterside");
  }
  let lakeEcosystem: GroundCover["lakeEcosystem"];
  if (value.lakeEcosystem !== undefined) {
    const raw = record(ctx, "lakeEcosystem", value.lakeEcosystem) ?? {};
    known(ctx, raw, "lakeEcosystem", ["profile", "shoreWidth"]);
    const profile = isId(raw.profile, "asset") ? raw.profile : reject(ctx, "lakeEcosystem.profile", "must be a lake ecosystem profile asset id");
    const shoreWidth = raw.shoreWidth === undefined ? LAKE_ECOSYSTEM_SHORE_WIDTH : requireNumber(ctx, "lakeEcosystem.shoreWidth", raw.shoreWidth, 0, 60);
    if (profile && shoreWidth !== null) lakeEcosystem = { profile, shoreWidth };
  }
  let riverEcosystem: GroundCover["riverEcosystem"];
  if (value.riverEcosystem !== undefined) {
    const raw = record(ctx, "riverEcosystem", value.riverEcosystem) ?? {};
    known(ctx, raw, "riverEcosystem", ["profile", "bankWidth"]);
    const profile = isId(raw.profile, "asset") ? raw.profile : reject(ctx, "riverEcosystem.profile", "must be a river ecosystem profile asset id");
    const bankWidth = raw.bankWidth === undefined ? RIVER_ECOSYSTEM_BANK_WIDTH : requireNumber(ctx, "riverEcosystem.bankWidth", raw.bankWidth, 0, 12);
    if (profile && bankWidth !== null) riverEcosystem = { profile, bankWidth };
  }
  let fields: GroundCover["fields"];
  if (value.fields !== undefined) {
    const raw = record(ctx, "fields", value.fields) ?? {};
    known(ctx, raw, "fields", ["reach", "maxSlopeDeg", "size"]);
    const reach = requireNumber(ctx, "fields.reach", raw.reach, 0, 5000);
    const maxSlopeDeg = requireNumber(ctx, "fields.maxSlopeDeg", raw.maxSlopeDeg, 0, 60);
    const size = requireRange(ctx, "fields.size", raw.size, 5, 1000);
    if (reach !== null && maxSlopeDeg !== null && size) fields = { reach, maxSlopeDeg, size };
    if (!fieldLayers?.length) issue(ctx, "roles.fields", "must list at least one layer with fields");
  }
  let snow: GroundCover["snow"];
  if (value.snow !== undefined) {
    const raw = record(ctx, "snow", value.snow) ?? {};
    known(ctx, raw, "snow", ["quantile", "minAbove", "fade", "treeGap"]);
    const quantile = requireNumber(ctx, "snow.quantile", raw.quantile, 0, 1);
    const minAbove = requireNumber(ctx, "snow.minAbove", raw.minAbove, 0, 10000);
    const fade = requireNumber(ctx, "snow.fade", raw.fade, 0.1, 1000);
    const treeGap = requireNumber(ctx, "snow.treeGap", raw.treeGap, 0, 2000);
    if (quantile !== null && minAbove !== null && fade !== null && treeGap !== null) snow = { quantile, minAbove, fade, treeGap };
    if (!snowLayer) issue(ctx, "roles.snow", "is needed with snow");
  }

  const optionalNumber = (c: Ctx, p: string, raw: Record<string, unknown>, key: string, min: number, max: number): number | undefined =>
    raw[key] === undefined ? undefined : requireNumber(c, `${p}.${key}`, raw[key], min, max) ?? undefined;
  const wholeNumber = (c: Ctx, p: string, raw: unknown): number | null =>
    Number.isInteger(raw) && (raw as number) >= 0 ? raw as number : reject(c, p, "must be a whole number");
  const clusterOf = (c: Ctx, p: string, raw: Record<string, unknown>, ofStand = false): CoverCluster | undefined => {
    if (raw.cluster === undefined) return undefined;
    const entry = record(c, `${p}.cluster`, raw.cluster);
    if (!entry) return undefined;
    known(c, entry, `${p}.cluster`, ofStand ? ["spacing", "radius", "oneSpecies"] : ["spacing", "radius"]);
    if (entry.oneSpecies !== undefined && typeof entry.oneSpecies !== "boolean") issue(c, `${p}.cluster.oneSpecies`, "must be a boolean");
    const spacing = requireNumber(c, `${p}.cluster.spacing`, entry.spacing, 0.5, 500), radius = requireNumber(c, `${p}.cluster.radius`, entry.radius, 0.1, 250);
    if (spacing === null || radius === null) return undefined;
    if (radius > spacing / 2) issue(c, `${p}.cluster.radius`, "must be at most half the spacing");
    return { spacing, radius, ...(entry.oneSpecies === true ? { oneSpecies: true } : {}) };
  };
  const stands = value.stands === undefined ? [] : arrayOf(ctx, "stands", value.stands, (c, p, entry): CoverStand | null => {
    const raw = record(c, p, entry);
    if (!raw) return null;
    known(c, raw, p, ["id", "seed", "patch", "reach", "far", "tint", "detail", "cluster", "avoidRoad"]);
    if (raw.avoidRoad !== undefined && typeof raw.avoidRoad !== "boolean") issue(c, `${p}.avoidRoad`, "must be a boolean");
    const cluster = clusterOf(c, p, raw, true);
    const standId = requireId(c, `${p}.id`, raw.id), seed = wholeNumber(c, `${p}.seed`, raw.seed);
    if (standId === null || seed === null) return null;
    return {
      id: standId, seed, patch: optionalNumber(c, p, raw, "patch", 0, 1000) ?? 0, reach: optionalNumber(c, p, raw, "reach", 0, 5000) ?? 0,
      far: optionalNumber(c, p, raw, "far", 0, 20000) ?? 0, tint: optionalNumber(c, p, raw, "tint", 0, 1) ?? 0,
      detail: optionalNumber(c, p, raw, "detail", 0.1, 4) ?? 1, ...(cluster ? { cluster } : {}),
      ...(raw.avoidRoad === true ? { avoidRoad: true } : {}),
    };
  });
  const standIds = new Set(stands.map((stand) => stand.id));
  if (standIds.size !== stands.length) issue(ctx, "stands", "repeats a stand id");

  const plantIds = new Set<string>();
  const plants = arrayOf(ctx, "plants", value.plants, (c, p, entry): CoverPlant | null => {
    const raw = record(c, p, entry);
    if (!raw) return null;
    known(c, raw, p, ["id", "layer", "foliageType", "recipe", "age", "prototypes", "density", "groundVegetation", "minWeight", "fadeIn", "maxWeight", "fadeOut", "edgeScale", "groundRadius", "stand", "seed", "reach", "far", "cluster", "avoidCluster", "noise"]);
    if (raw.groundVegetation !== undefined && raw.groundVegetation !== true && raw.groundVegetation !== "base") {
      issue(c, `${p}.groundVegetation`, 'must be true or "base"');
    }
    const plantId = requireId(c, `${p}.id`, raw.id);
    const layer = layerRef(`${p}.layer`, raw.layer);
    const foliageType = raw.foliageType === undefined || raw.foliageType === null ? null
      : isId(raw.foliageType, "asset") ? raw.foliageType : reject(c, `${p}.foliageType`, "must be a foliage type asset id");
    const recipe = raw.recipe === undefined ? undefined : isId(raw.recipe, "asset") ? raw.recipe : reject(c, `${p}.recipe`, "must be a recipe asset id");
    if (recipe && foliageType) issue(c, p, "names a foliage type or a recipe, not both");
    // Instances per m² are small numbers: kept as written, not rounded to millimetres.
    const density = typeof raw.density === "number" && Number.isFinite(raw.density) && raw.density >= 0 && raw.density <= 10
      ? raw.density : reject(c, `${p}.density`, "must be a number 0..10");
    const minWeight = requireNumber(c, `${p}.minWeight`, raw.minWeight, 0, 1);
    const age = raw.age === undefined ? undefined : raw.age === "young" || raw.age === "mature" ? raw.age : reject(c, `${p}.age`, 'must be "mature" or "young"') ?? undefined;
    if (age === "young" && !recipe) issue(c, p, "young plants need a recipe");
    const stand = raw.stand === undefined ? undefined : stands.find((candidate) => candidate.id === raw.stand);
    if (raw.stand !== undefined && !stand) issue(c, `${p}.stand`, "must name one of the cover's stands");
    const cluster = clusterOf(c, p, raw);
    if (cluster && raw.stand !== undefined) issue(c, `${p}.cluster`, "a stand's plants share the stand's clusters");
    const avoided = stands.find((candidate) => candidate.id === raw.avoidCluster && candidate.cluster);
    if (raw.avoidCluster !== undefined && !avoided) issue(c, `${p}.avoidCluster`, "must name a clustered stand");
    if (avoided && (cluster || stand?.cluster)) issue(c, `${p}.avoidCluster`, "cannot be combined with another cluster");
    const noiseRaw = raw.noise === undefined ? null : record(c, `${p}.noise`, raw.noise);
    let noise: CoverPlant["noise"];
    if (noiseRaw) {
      known(c, noiseRaw, `${p}.noise`, ["amount", "scale"]);
      const amount = requireNumber(c, `${p}.noise.amount`, noiseRaw.amount, 0, 1);
      const scale = requireNumber(c, `${p}.noise.scale`, noiseRaw.scale, 1, 500);
      if (amount !== null && scale !== null) noise = { amount, scale };
    }
    const seed = stand && raw.seed === undefined ? stand.seed : wholeNumber(c, `${p}.seed`, raw.seed);
    const [fadeIn, maxWeight, fadeOut, edgeScale] = ["fadeIn", "maxWeight", "fadeOut", "edgeScale"].map((key) => optionalNumber(c, p, raw, key, 0, 1));
    const groundRadius = optionalNumber(c, p, raw, "groundRadius", 0, 5);
    const prototypes = optionalNumber(c, p, raw, "prototypes", 1, 16), reach = optionalNumber(c, p, raw, "reach", 0, 5000), far = optionalNumber(c, p, raw, "far", 0, 20000);
    if (plantId !== null && plantIds.has(plantId)) return reject(c, p, `repeats id "${plantId}"`);
    if (plantId === null || layer === null || recipe === null || (foliageType === null && raw.foliageType) || density === null || minWeight === null || seed === null) return null;
    plantIds.add(plantId);
    return {
      id: plantId, layer, foliageType, ...(recipe ? { recipe } : {}), ...(age ? { age } : {}), ...(prototypes !== undefined ? { prototypes: Math.floor(prototypes) } : {}), density, minWeight, seed,
      ...(raw.groundVegetation === true || raw.groundVegetation === "base" ? { groundVegetation: raw.groundVegetation } : {}),
      ...(fadeIn !== undefined ? { fadeIn } : {}), ...(maxWeight !== undefined ? { maxWeight } : {}), ...(fadeOut !== undefined ? { fadeOut } : {}),
      ...(edgeScale !== undefined ? { edgeScale } : {}), ...(groundRadius ? { groundRadius } : {}), ...(stand ? { stand: stand.id } : {}),
      ...(reach !== undefined ? { reach } : {}), ...(far !== undefined ? { far } : {}), ...(cluster ? { cluster } : {}),
      ...(avoided ? { avoidCluster: avoided.id } : {}), ...(noise ? { noise } : {}),
    };
  });

  const rocksRaw = record(ctx, "rocks", value.rocks) ?? {};
  known(ctx, rocksRaw, "rocks", ["high", "slopes", "water", "outcrops"]);
  const count = (key: string): number | null => {
    const raw = rocksRaw[key] ?? 0;
    return Number.isInteger(raw) && (raw as number) >= 0 && (raw as number) <= 5000 ? raw as number : reject(ctx, `rocks.${key}`, "must be a whole number 0..5000");
  };
  const [high, slopes, water, outcrops] = ["high", "slopes", "water", "outcrops"].map(count);

  if (ctx.issues.length || id === null || name === null || !open || !forestLayer || !rockLayer || !bed || !pad || !road
    || !rockSlope || !forestFrom || share === null || patch === null || high === null || slopes === null || water === null || outcrops === null) {
    return { cover: null, issues: ctx.issues.length ? ctx.issues : ["ground cover is incomplete"] };
  }
  return {
    cover: {
      schema: GROUND_COVER_SCHEMA, type: "groundCover", id, name, layers, ...(beach ? { beach } : {}),
      roles: {
        open, forest: forestLayer, rock: rockLayer, bed, pad, road,
        ...(snowLayer ? { snow: snowLayer } : {}), ...(watersideLayer ? { waterside: watersideLayer } : {}),
        ...(fieldLayers?.length ? { fields: fieldLayers } : {}),
      },
      rock: { slope: rockSlope },
      forest: { from: forestFrom, share, patch },
      ...(waterside ? { waterside } : {}),
      ...(meadowPatches ? { meadowPatches } : {}),
      ...(soilPattern === "natural" ? { soilPattern } : {}),
      ...(fields ? { fields } : {}),
      ...(snow ? { snow } : {}),
      stands,
      plants,
      rocks: { high: high!, slopes: slopes!, water: water!, outcrops: outcrops! },
      ...(lakeEcosystem ? { lakeEcosystem } : {}),
      ...(riverEcosystem ? { riverEcosystem } : {}),
    },
    issues: [],
  };
}

/** Resolve the palette once before painting or previewing. A full eight-channel terrain
 * shares its water-bed channel on ocean worlds, keeping every vegetation and road mask. */
export function groundCoverForTerrain(cover: GroundCover, ocean: boolean): GroundCover {
  if (!ocean || !cover.beach) return cover;
  const beach = cover.beach;
  const shared = cover.layers.length >= COVER_MAX_LAYERS;
  const seabed = shared ? cover.roles.bed : beach.id;
  const layers = shared
    ? cover.layers.map(layer => layer.id === seabed ? { ...beach, id: seabed } : layer)
    : [...cover.layers, beach];
  return { ...cover, layers, roles: { ...cover.roles, seabed } };
}

function smoothstep(value: number): number {
  const t = Math.min(1, Math.max(0, value));
  return t * t * (3 - 2 * t);
}

/** 32-bit hash of integers, 0..1. */
function hash(...values: number[]): number {
  let state = 0x9e3779b9;
  for (const value of values) {
    state = Math.imul(state ^ (value | 0), 0x85ebca6b);
    state ^= state >>> 13;
    state = Math.imul(state, 0xc2b2ae35);
    state ^= state >>> 16;
  }
  return (state >>> 0) / 4294967296;
}

function meadowWeights(seed: number, spacing: number) {
  // Give the islands enough paint samples to survive interpolation at the world's spacing.
  const pitch = Math.max(4.6, spacing * 3.15);
  const scale = pitch / 4.6;
  return (x: number, z: number): readonly [island: number, dry: number, soil: number] => {
    const ix = Math.floor(x / pitch), iz = Math.floor(z / pitch);
    let nearest = Infinity;
    for (let dz = -1; dz <= 1; dz++) {
      for (let dx = -1; dx <= 1; dx++) {
        const i = ix + dx, j = iz + dz;
        const rx = (x - (i + 0.5) * pitch) / scale, rz = (z - (j + 0.5) * pitch) / scale;
        // Beyond the largest island's fade plus its centre jitter, only gap contributes.
        if (Math.abs(rx) > 4 || Math.abs(rz) > 4) continue;
        const u = rx - 1.4 * (hash(seed, i, j, 103) - 0.5);
        const v = rz - 1.4 * (hash(seed, i, j, 151) - 0.5);
        const angle = hash(seed, i, j, 197) * 2 * Math.PI;
        const c = Math.cos(angle), s = Math.sin(angle), breadth = hash(seed, i, j, 223);
        nearest = Math.min(nearest, ((u * c + v * s) / (1.16 + 0.48 * breadth)) ** 2
          + ((v * c - u * s) / (0.96 + 0.40 * breadth)) ** 2);
      }
    }
    const broad = fbm(x / (24 * scale), z / (19 * scale), 3, seed + 981);
    const pocket = fbm(x / (7 * scale), z / (5.7 * scale), 2, seed + 1021);
    const distance = Math.sqrt(nearest) + pocket * 0.55;
    const core = (1 - smoothstep((distance - 0.38) / 1.13)) * (0.58 + 0.42 * smoothstep((broad + pocket + 0.17) / 0.37));
    const island = 0.75 * Math.max(core, 0.32 * smoothstep((broad + 0.25 * pocket) / 0.22));
    const gap = smoothstep((distance - 0.76) / 0.94);
    const dryness = -0.78 * broad + 1.06 * pocket;
    const soil = (1 - island) * gap * 0.49 * smoothstep((dryness - 0.075) / 0.18);
    const dry = (1 - island - soil) * gap * 0.66 * smoothstep((dryness + 0.15) / 0.32);
    return [island, dry, soil];
  };
}

/** Exposed soil across connected, irregular meadow patches in world space. */
function naturalSoil(seed: number, spacing: number, x: number, z: number, slopeDeg: number): number {
  const u = x * 0.85 + z * 0.5268, v = z * 0.85 - x * 0.5268;
  const a = u + 26 * fbm(u / 57, v / 45, 2, seed + 1309);
  const b = v + 24 * fbm(u / 47, v / 61, 2, seed + 1451);
  const detail = Math.max(12, spacing * 6);
  const exposed = fbm(a / 43, b / 32, 3, seed + 1597)
    + 0.52 * fbm(a / detail, b / (detail * 0.81), 2, seed + 1741);
  const dry = smoothstep((exposed + 0.11) / 0.31);
  const bare = smoothstep((exposed - 0.035) / 0.15);
  // Gentle soil pockets connect into stonier shoulders without replacing steep rock.
  const shoulder = smoothstep((slopeDeg - 9) / 23);
  return dry * (0.17 + 0.10 * shoulder) + bare * 0.36;
}

/** How much paint moves from grass to soil. Negative values return old exposed soil to grass. */
export function openGroundSoilTransfer(cover: GroundCover, { seed, terrain }: WorldBrief) {
  if (cover.soilPattern !== "natural") return null;
  const at = (id: string) => cover.layers.findIndex((layer) => layer.id === id);
  const open = at(cover.roles.open), soil = at(cover.roles.pad);
  const patches = cover.meadowPatches;
  const grass = patches ? [open, at(patches.island), ...(patches.dry ? [at(patches.dry)] : [])] : [open];
  // A meadow's old natural soil can return to grass. A fallow field can share
  // the Dirt layer and must keep its own paint.
  const replacesSoil = !!patches && !cover.roles.fields?.includes(cover.roles.pad);
  return {
    open, soil, grass,
    at(x: number, z: number, slope: number, weights: readonly number[]): number {
      const grassWeight = grass.reduce((sum, layer) => sum + weights[layer]!, 0);
      if (grassWeight <= 0) return 0;
      const oldSoil = replacesSoil ? weights[soil]! : 0;
      const openGround = grassWeight + oldSoil;
      const desired = Math.min(weights[open]! + oldSoil, openGround * smoothstep(openGround) * naturalSoil(seed, terrain.spacing, x, z, slope));
      return desired - oldSoil;
    },
  };
}

/** Snow line in world height: the cover's quantile of `heights`, at least `minAbove` over the lowest. */
export function coverSnowLine(cover: GroundCover, heights: ArrayLike<number>): number | null {
  if (!cover.snow || heights.length === 0) return null;
  const sorted = Float64Array.from(heights).sort();
  const at = sorted[Math.min(sorted.length - 1, Math.floor(cover.snow.quantile * (sorted.length - 1)))]!;
  return Math.max(at, sorted[0]! + cover.snow.minAbove);
}

export interface CoverPaintContext {
  geologyAt?: (x: number, z: number) => { readonly rock: number; readonly soil: number };
  /** The world bake preserves the original weights through road and pad painting, then transfers soil. */
  deferNaturalSoil?: boolean;
  /** Points the ground stays open round (landmarks with level ground) and their radius. */
  clearings: ReadonlyArray<readonly [number, number, number]>;
  /** World height of the snow line (`coverSnowLine`), or null. */
  snowLine: number | null;
}

/**
 * Paint weights in `cover.layers` order at world XZ, with the ground's slope
 * (degrees) and height there.
 */
export function coverPaint(
  cover: GroundCover,
  brief: WorldBrief,
  terrain: BriefTerrain,
  densities: CoverDensities,
  context: CoverPaintContext,
): (x: number, z: number, slopeDeg: number, height: number) => number[] {
  const index = new Map(cover.layers.map((layer, i) => [layer.id, i]));
  const at = (id: string): number => index.get(id)!;
  const { roles } = cover;
  const beachLayer = at(roles.seabed ?? roles.bed);
  const meadow = cover.meadowPatches && {
    island: at(cover.meadowPatches.island), dry: cover.meadowPatches.dry ? at(cover.meadowPatches.dry) : -1,
    sample: meadowWeights(brief.seed, brief.terrain.spacing),
  };
  const surface = context.deferNaturalSoil ? null : openGroundSoilTransfer(cover, brief);
  const settlements = brief.settlements.map((settlement, i) => {
    const [x, z] = briefToWorld(brief, settlement.center);
    // Each settlement's plots lie on a grid of their own.
    const angle = hash(brief.seed, i, 1) * Math.PI;
    // Plot width and length vary a little from village to village.
    const vary = 0.8 + 0.4 * hash(brief.seed, i, 2);
    const span: [number, number] = cover.fields ? [cover.fields.size[0] * vary, cover.fields.size[1] * vary] : [40, 40];
    return { x, z, radius: settlement.radius ?? SETTLEMENT_REACH, cos: Math.cos(angle), sin: Math.sin(angle), index: i, span, kept: settlement.protected === true };
  });
  // The stages lay out the others; their lots are cleared once they are known.
  const keptOpen = settlements.filter(({ kept }) => kept);
  const forestFactor = COVER_DENSITY_FACTOR[densities.forest];
  const share = Math.min(1, cover.forest.share * forestFactor);
  const woods = share > 0 && rimForest(brief, terrain.ocean);
  const [forestStart, forestEnd] = cover.forest.from;
  const fringeStart = forestStart - 0.6 * (forestEnd - forestStart);
  const fringeWidth = Math.max(1, forestEnd - fringeStart);
  const [clearingStart, clearingEnd] = densities.forest === "high"
    ? [cover.forest.from[0] * 0.6, cover.forest.from[1] * 0.6]
    : cover.forest.from;
  const fieldReach = cover.fields ? cover.fields.reach * COVER_DENSITY_FACTOR[densities.fields] : 0;
  const [rock0, rock1] = cover.rock.slope;

  /** 0..1 how much this point is a field, and which plot kind (index into roles.fields, -1 fallow). */
  const field = (x: number, z: number, slopeDeg: number): { weight: number; kind: number } => {
    if (!cover.fields || !roles.fields) return { weight: 0, kind: -1 };
    let best: (typeof settlements)[number] | null = null;
    let gap = Infinity;
    for (const settlement of settlements) {
      const d = Math.hypot(x - settlement.x, z - settlement.z) - settlement.radius;
      if (d < gap) [gap, best] = [d, settlement];
    }
    if (!best) return { weight: 0, kind: -1 };
    // From well inside the reach (the village's own lots take the core) out past it.
    const zone = smoothstep((gap + 0.35 * best.radius) / 20) * (1 - smoothstep((gap - fieldReach) / 25));
    const flat = 1 - smoothstep((slopeDeg - cover.fields.maxSlopeDeg) / 3);
    const weight = zone * flat;
    if (weight <= 0) return { weight: 0, kind: -1 };
    const [dx, dz] = [x - best.x, z - best.z];
    const u = dx * best.cos + dz * best.sin;
    const v = -dx * best.sin + dz * best.cos;
    const [w, h] = [best.span[0], best.span[1]];
    const [i, j] = [Math.floor(u / w), Math.floor(v / h)];
    // A strip between plots stays grass.
    const edge = Math.min(u - i * w, (i + 1) * w - u, v - j * h, (j + 1) * h - v);
    if (edge < 1.2) return { weight: 0, kind: -1 };
    const roll = hash(brief.seed, best.index, i, j);
    const kinds = roles.fields.length;
    const kind = roll < 0.15 ? -1 : Math.floor(((roll - 0.15) / 0.85) * kinds);
    return { weight, kind: Math.min(kinds - 1, kind) };
  };

  return (x, z, slopeDeg, height) => {
    const weights = new Array<number>(cover.layers.length).fill(0);
    const hit = terrain.water(x, z);
    // A version 2 bed brings its own paint once the roads are down (`paintRiverBed`).
    const river = hit && !hit.course.shape ? 1 - smoothstep((hit.distance - hit.halfBed) / 3) : 0;
    const lake = terrain.lake(x, z);
    const shore = lake ? 1 - smoothstep((-lake.inside - 3) / 4) : 0;
    const coast = terrain.ocean ? oceanBeachWeight(terrain.ocean, x, z) : 0;
    const bed = Math.max(river, shore, coast);
    const snow = cover.snow && context.snowLine !== null && roles.snow
      ? smoothstep((height - context.snowLine + 12 * fbm(x / 70, z / 70, 3, brief.seed + 41)) / cover.snow.fade)
      : 0;
    const geology = context.geologyAt?.(x, z);
    const slopeRock = smoothstep((slopeDeg - rock0) / (rock1 - rock0));
    const rock = geology ? slopeRock + (1 - slopeRock) * geology.rock : slopeRock;
    weights[beachLayer]! += coast;
    weights[at(roles.bed)]! += bed - coast;
    if (roles.snow) weights[at(roles.snow)]! += (1 - bed) * snow;
    weights[at(roles.rock)]! += rock * (1 - bed) * (1 - snow);
    const ground = (1 - rock) * (1 - bed) * (1 - snow);
    if (ground <= 0) return weights;

    const clearingGap = context.clearings.reduce((nearest, [cx, cz, radius]) =>
      Math.min(nearest, Math.hypot(x - cx, z - cz) - radius), Infinity);
    let forest = clearingGap === Infinity ? 1
      : smoothstep((clearingGap + 40 * fbm(x / 90, z / 90, 3, brief.seed + 29) - clearingStart) / Math.max(1, clearingEnd - clearingStart));
    let fringeGap = Infinity;
    let coreGap = Infinity;
    let watersideGap = clearingGap;
    for (const { x: cx, z: cz, radius } of keptOpen) {
      const distance = Math.hypot(x - cx, z - cz);
      fringeGap = Math.min(fringeGap, distance - radius * 0.7);
      coreGap = Math.min(coreGap, distance - radius * 0.55);
      watersideGap = Math.min(watersideGap, distance - radius);
    }
    // Broad lobes bring the wood toward town in places. Smaller pockets break
    // up that edge, while the inner fade leaves room around the settlement.
    const coreFade = smoothstep(coreGap / 32);
    let fringe = 1;
    if (coreFade > 0 && fringeGap < forestEnd + FOREST_FRINGE_WARP) {
      const broad = 150 * gradientNoise(x / 145, z / 145, brief.seed + 29);
      const pockets = 52 * gradientNoise(x / 38, z / 38, brief.seed + 37);
      const shift = Math.max(-FOREST_FRINGE_WARP, Math.min(FOREST_FRINGE_WARP, broad + pockets));
      fringe = smoothstep((fringeGap + shift - fringeStart) / fringeWidth);
    }
    forest = Math.min(forest, coreFade * fringe);
    if (share < 1) {
      const patch = smoothstep((fbm(x / cover.forest.patch, z / cover.forest.patch, 3, brief.seed + 31) * 1.25 + 0.5 - (1 - share)) / 0.08);
      forest *= woods ? Math.max(patch, woods(x, z)) : patch;
    }
    if (cover.snow && context.snowLine !== null) forest *= 1 - smoothstep((height - (context.snowLine - cover.snow.treeGap)) / cover.snow.fade);
    // The waterside band: its own paint, and its trees.
    let side = 0;
    if (cover.waterside && roles.waterside) {
      const near = Math.min(hit ? hit.distance - hit.halfWidth : Infinity, lake ? -lake.inside : Infinity);
      side = 1 - smoothstep((near - cover.waterside.width) / 15);
      forest = Math.max(forest, side * cover.waterside.trees * smoothstep((watersideGap - 10) / 20));
    }
    const plot = field(x, z, slopeDeg);
    forest *= 1 - plot.weight;
    const fieldShare = plot.kind >= 0 ? plot.weight : 0;
    const rest = 1 - fieldShare;
    if (fieldShare > 0) weights[at(roles.fields![plot.kind]!)]! += ground * fieldShare;
    weights[at(roles.forest)]! += ground * rest * forest;
    const openGround = ground * rest * (1 - forest);
    if (side > 0) weights[at(roles.waterside!)]! += openGround * side;
    const open = openGround * (1 - side);
    if (meadow && open > 0) {
      const [island, dry, legacySoil] = meadow.sample(x, z);
      const fade = smoothstep(open);
      weights[meadow.island]! += open * fade * island;
      // Without a dry layer the dry pockets stay open ground.
      const dryPaint = meadow.dry >= 0 ? dry : 0;
      if (meadow.dry >= 0) weights[meadow.dry]! += open * fade * dry;
      weights[at(roles.pad)]! += open * fade * legacySoil;
      weights[at(roles.open)]! += open * (1 - fade * (island + dryPaint + legacySoil));
    } else {
      weights[at(roles.open)]! += open;
    }
    if (surface && open > 0) {
      const transfer = surface.at(x, z, slopeDeg, weights);
      weights[surface.open] = Math.max(0, weights[surface.open]! - transfer);
      weights[surface.soil]! += transfer;
    }
    if (geology && geology.soil > 0 && roles.open !== roles.pad) {
      const openLayer = at(roles.open);
      const soil = weights[openLayer]! * geology.soil;
      weights[openLayer]! -= soil;
      weights[at(roles.pad)]! += soil;
    }
    return weights;
  };
}

/** One foliage rule of a built world: Forge's `LandscapeFoliageRule` fields on the cover's layer, and a stand's. */
export interface CoverPlantRule {
  id: string;
  layerId: string;
  foliageTypeId: AssetId;
  density: number;
  minWeight: number;
  seed: number;
  edgeScale?: number;
  groundRadius?: number;
  noiseAmount?: number;
  noiseScale?: number;
  edge?: { fadeIn: number; maxWeight: number; fadeOut: number };
  stand?: { from: number; to: number; patch: number; reach: number; far: number; tint: number; detail: number; speciesFrom?: number; speciesTo?: number };
  cluster?: CoverCluster & { invert?: boolean; maskSeed?: number };
  /** Layers it keeps off: the road's, for a stand with `avoidRoad`. */
  avoidPaint?: string[];
}

/** Rule seeds of a recipe's prototypes: far apart, so their cells do not repeat each other's rolls. */
const PROTOTYPE_SEED_STEP = 1009;

const precise = (value: number): number => Number(value.toPrecision(6));

/**
 * Foliage rules on the cover's layers, and the plants that grow none: without a type or with a recipe that has
 * no output (`missing`), or a recipe the user rejected (`rejected`). A recipe's published prototypes share its
 * density, one rule each; a stand's density is its plants' together, shared out in order.
 */
export function coverPlantRules(cover: GroundCover, densities: CoverDensities, generated: GeneratedSources = () => null): { rules: CoverPlantRule[]; missing: string[]; rejected: string[] } {
  const forestFactor = Math.sqrt(COVER_DENSITY_FACTOR[densities.forest]);
  const missing: string[] = [], rejected: string[] = [];
  const grown = cover.plants.flatMap((plant) => {
    const source = plant.recipe === undefined ? null : generated(plant.recipe);
    const types = source ? (plant.age === "young" ? source.youngFoliageTypes : source.foliageTypes).slice(0, plant.prototypes) : plant.foliageType === null ? [] : [plant.foliageType];
    if (types.length === 0) {
      (source?.state === "rejected" ? rejected : missing).push(plant.id);
      return [];
    }
    // Briefs without a ground setting keep the original forest rule.
    const factor = (plant.groundVegetation === "base" ? densities.meadowBase ?? densities.groundVegetation
      : plant.groundVegetation ? densities.groundVegetation : undefined)
      ?? (plant.layer === cover.roles.forest ? forestFactor : 1);
    const density = plant.density * factor;
    if (density === 0 && plant.stand) return [];
    return [{ plant, types, density }];
  });
  const totals = new Map<string, number>(), placed = new Map<string, number>();
  for (const { plant, density } of grown) if (plant.stand) totals.set(plant.stand, (totals.get(plant.stand) ?? 0) + density);
  // A stand with young plants picks a recipe per cluster, then shares that recipe's slots across ages and seeds.
  const mixedAge = new Set(grown.flatMap(({ plant }) => plant.age === "young" && plant.stand
    && cover.stands.find(({ id }) => id === plant.stand)?.cluster?.oneSpecies ? [plant.stand] : []));
  const speciesOf = (plant: CoverPlant) => `${plant.stand}/${plant.recipe ?? plant.foliageType}`;
  const species = new Map<string, { density: number; placed: number; range?: { from: number; to: number } }>();
  for (const { plant, density } of grown) {
    if (!plant.stand || !mixedAge.has(plant.stand)) continue;
    const key = speciesOf(plant), entry = species.get(key);
    if (entry) entry.density += density;
    else species.set(key, { density, placed: 0 });
  }
  /** The next `density` of the stand's slots, as a share of the whole. */
  const shareOf = (stand: string, density: number): { from: number; to: number } => {
    const total = totals.get(stand)!, before = placed.get(stand) ?? 0, after = before + density;
    placed.set(stand, after);
    return { from: precise(before / total), to: after > total * (1 - 1e-9) ? 1 : precise(after / total) };
  };
  const standSlot = (stand: string, plant: CoverPlant, density: number) => {
    const entry = species.get(speciesOf(plant));
    if (!entry) return shareOf(stand, density);
    const range = entry.range ??= shareOf(stand, entry.density);
    const slotAt = (offset: number) => precise(range.from + (range.to - range.from) * offset / entry.density);
    const from = slotAt(entry.placed);
    entry.placed += density;
    return { from, to: slotAt(entry.placed), speciesFrom: range.from, speciesTo: range.to };
  };
  const rules = grown.flatMap(({ plant, types, density }) => types.map((foliageTypeId, index): CoverPlantRule => {
    const { fadeIn = 0, maxWeight = 1, fadeOut = 0, edgeScale = 1 } = plant, stand = cover.stands.find((entry) => entry.id === plant.stand);
    const avoided = cover.stands.find((entry) => entry.id === plant.avoidCluster && totals.has(entry.id));
    const cluster = avoided?.cluster ? { spacing: avoided.cluster.spacing, radius: avoided.cluster.radius, invert: true, maskSeed: avoided.seed } : stand ? stand.cluster : plant.cluster;
    // The tint stands in for billboards: a plant without them leaves the ground as it is.
    const far = plant.far ?? stand?.far ?? 0;
    return {
      id: index === 0 ? plant.id : `${plant.id}-${index + 1}`, layerId: plant.layer, foliageTypeId,
      density: precise(stand ? totals.get(stand.id)! : density / types.length), minWeight: plant.minWeight,
      seed: stand ? stand.seed : (plant.seed + index * PROTOTYPE_SEED_STEP) >>> 0,
      ...(edgeScale < 1 ? { edgeScale } : {}),
      ...(plant.groundRadius ? { groundRadius: plant.groundRadius } : {}),
      ...(plant.noise ? { noiseAmount: plant.noise.amount, noiseScale: plant.noise.scale } : {}),
      ...(cluster ? { cluster: { ...cluster } } : {}),
      ...(stand?.avoidRoad ? { avoidPaint: [cover.roles.road] } : {}),
      ...(fadeIn > 0 || maxWeight < 1 ? { edge: { fadeIn, maxWeight, fadeOut } } : {}),
      ...(stand ? { stand: { ...standSlot(stand.id, plant, density / types.length), patch: stand.patch, reach: plant.reach ?? stand.reach, far, tint: far > 0 ? stand.tint : 0, detail: stand.detail } } : {}),
    };
  }));
  return { rules, missing, rejected };
}

/** Rock counts after the density. */
export function coverRockCounts(cover: GroundCover, densities: CoverDensities): GroundCover["rocks"] {
  const factor = ROCK_DENSITY_FACTOR[densities.rocks];
  const scale = (value: number): number => Math.round(value * factor);
  return { high: scale(cover.rocks.high), slopes: scale(cover.rocks.slopes), water: scale(cover.rocks.water), outcrops: scale(cover.rocks.outcrops) };
}

/** A density level from the brief, or medium. */
export function coverDensity(value: unknown): CoverDensity {
  return isOneOf(COVER_DENSITIES, value) ? value : "medium";
}

