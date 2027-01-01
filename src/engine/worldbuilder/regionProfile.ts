// Ported from Forge WebGL engine/worldbuilder/regionProfile.ts @ forge-webgl-final (04b5fb23); docs/PORT_LOG.md §2.
/**
 * Region profile: a region's settlement culture as data (World Builder plan
 * v0.4 §13.3 L0, §13.4). Road sizes, traffic side, street pattern mix, parcel
 * sizes, zoning style, the facility program derived from population, the
 * building roles with their footprints, and street furniture. The generators
 * read only this; nothing cultural lives in the engine, so the same algorithm
 * builds a Japanese or an American village from a different profile.
 *
 * Profiles are fork data (`public/…/<id>.regionprofile.json`). Forge itself
 * ships only a neutral test profile. `normalizeRegionProfile` is the single
 * source of field shape; it is tolerant (bad entries are dropped with a path in
 * `issues`) because there is no editor save surface yet: profiles are written
 * outside the editor and only read. Dependency-free; no three.js.
 */
import { normalizeRoadStructureSet, roadStructureAssetIds, type RoadStructureSet } from "../terrain/roadStructureSet.ts";
import { LANDFORMS, type Landform } from "./landform.ts";
import { isPlacementId, isSemanticRole } from "./placementIdentity.ts";
import {
  arrayOf,
  type Ctx,
  isOneOf,
  isRecord,
  issue,
  keyedEntries,
  reject,
  requireNumber,
  requireRange,
} from "./normalize.ts";
import {
  LAND_USES,
  type LandUse,
  PROGRAM_SITINGS,
  type ProgramSiting,
  ROAD_CLASSES,
  type RoadClass,
} from "./vocabulary.ts";

export const REGION_PROFILE_SCHEMA_VERSION = 1;
export const REGION_PROFILE_SUFFIX = ".regionprofile.json";

export const TRAFFIC_SIDES = ["left", "right"] as const;
export type TrafficSide = (typeof TRAFFIC_SIDES)[number];


export const ZONING_MODES = ["separated", "mixed"] as const;
export type ZoningMode = (typeof ZONING_MODES)[number];

export const ENTRANCE_RULES = ["street", "any"] as const;
export type EntranceRule = (typeof ENTRANCE_RULES)[number];

export const FURNITURE_PLACEMENTS = ["gate", "junction", "interval", "square"] as const;
export type FurniturePlacement = (typeof FURNITURE_PLACEMENTS)[number];

/**
 * Cross-section and drivability limits of one road class, metres/degrees. With a `recipe` (PRI-K5) the profile
 * writes only the limits: the widths and the mesh come from the recipe's section (`resolveRegionProfileRoads`).
 */
export interface RoadSpec {
  /** Carriageway width; with a recipe, its corridor once resolved (0 before). */
  width: number;
  shoulder: number;
  sidewalk?: number;
  maxSlopeDeg: number;
  minTurnRadius: number;
  /** Asset id of the road surface mesh a road spline sweeps (with collision); with a recipe, its module. */
  meshAsset?: string;
  /** `forge.roadRecipe` GUID: the class's cross-section, surface and mesh. */
  recipe?: string;
  /** With a resolved recipe: the spline's width, that of the levelled ground, metres. */
  groundWidth?: number;
  /** With a resolved recipe: how wide its mesh is, when that is not its corridor, metres. A bridge's deck is this wide. */
  meshWidth?: number;
  /** With a resolved recipe: its paint, when narrower than the levelled ground, metres. */
  paint?: { readonly width: number; readonly falloff: number };
  paintStrength?: number;
  clear?: readonly (readonly [number, number])[];
  /** With a resolved recipe: the ditch beside its levelled ground, dug on the uphill side, metres. */
  ditch?: { readonly width: number; readonly depth: number };
  /** With a resolved recipe: its sidewalk's inner and outer edge from the centre and its height, metres. */
  walk?: { readonly from: number; readonly to?: number; readonly height: number };
  /** With a resolved recipe: it has another surface when worn, so a road of it has a condition (roadCare.ts). */
  wears?: true;
}

/** What a road class reads from its recipe (engine/procgen/road/roadRecipe.ts). */
export interface RoadRecipeSummary {
  readonly corridorWidth: number;
  readonly groundWidth: number;
  readonly meshWidth?: number;
  readonly paint?: { readonly width: number; readonly falloff: number };
  readonly meshAsset: string;
  readonly paintStrength?: number;
  readonly clear?: readonly (readonly [number, number])[];
  readonly ditch?: { readonly width: number; readonly depth: number };
  readonly walk?: { readonly from: number; readonly to?: number; readonly height: number };
  readonly wears?: true;
}

/** Ground a road of a class may have its own section on (groundRoads.ts). */
export const ROAD_GROUNDS = ["hillside", "soft", "rocky"] as const;
export type RoadGround = (typeof ROAD_GROUNDS)[number];
const isRoadGround = (key: string): key is RoadGround => (ROAD_GROUNDS as readonly string[]).includes(key);

export interface StreetPatternSpec {
  /** Block edge length range, metres. */
  blockSize: [number, number];
}

export interface ParcelSpec {
  frontage: [number, number];
  depth: [number, number];
  /** Building setback from the street edge, metres. */
  setback: number;
  /** Footprint / parcel area, 0..1. */
  coverage: number;
}

export interface ZoningSpec {
  mode: ZoningMode;
  /** -1 forbidden … 1 preferred neighbours; read through `landUseCompatibility`. */
  compatibility: Partial<Record<LandUse, Partial<Record<LandUse, number>>>>;
}

/** One facility the program derives from population: `perResidents` or a fixed `count`. */
export interface ProgramRule {
  role: string;
  /** One per this many residents (rounded up). */
  perResidents?: number;
  /** A fixed number regardless of size. */
  count?: number;
  /** Below this population the rule yields nothing, and from `belowPopulation` on neither. */
  minPopulation?: number;
  belowPopulation?: number;
  siting: ProgramSiting;
}

/** A structure that stands on a parcel. */
export interface BuildingRoleSpec {
  /** Number of households housed by one residential building. Defaults to one. */
  households?: number;
  landUse: LandUse;
  footprint: { width: [number, number]; depth: [number, number] };
  /** Its buildings stand wall to wall along the lot (`shopRow.ts`); `footprint.width` is then the length of the row. */
  attached?: true;
  /** Integer range; `[0, 0]` is an open space with no structure (square, field). */
  storeys: [number, number];
  storeyHeight: number;
  entrance: EntranceRule;
  /** Allowed pad offsets from the finished street, in metres. Absent uses the land use's band. */
  doorLevel?: { below: number; above: number };
  /** Asset ids that show this role, models or building recipes (their prototypes); none means a placeholder. */
  assetIds?: string[];
  /** `#rrggbb` each: a model takes one as its placement's colour, not the one next door has. */
  colors?: string[];
  wear?: WearSpec;
  /** `#rrggbb`; absent uses the land-use colour. */
  placeholderColor?: string;
  /** A fence round the role's lot (the `fences` stage). */
  fence?: FenceSpec;
}

/** How many of a role's pieces stand worn (`share`, 0 to 1) and how much (`wear` of the component); absent: all clean. */
export interface WearSpec { share: number; amount: [number, number] }

/** A fence along a lot's boundary: one of its `assetIds` (`forge.fenceStyle`) with that style's measures, or a plain one of these. */
export interface FenceSpec {
  /** Role of the fence pieces, e.g. `prop.fence.picket`. */
  role: string;
  height: number;
  /** Default `DEFAULT_FENCE_THICKNESS`. */
  thickness?: number;
  /** Fence the street front too, open at the entrance. Default true. */
  front?: boolean;
  /** Opening in the front fence at the entrance, metres. Default `DEFAULT_FENCE_GAP`. */
  gap?: number;
  assetIds?: string[];
  wear?: WearSpec;
  placeholderColor?: string;
}

export const DEFAULT_FENCE_THICKNESS = 0.1;
export const DEFAULT_FENCE_GAP = 3;

/** Road rules use roadClasses. Square rules require count (1..12) and default to no road classes. */
export type StreetFurnitureRule = (
  | { placement: "square"; count: number; roadClasses?: RoadClass[] }
  | { placement: Exclude<FurniturePlacement, "square">; roadClasses: RoadClass[]; count?: never }
) & {
  role: string;
  /** Metres between props; required for `interval`. */
  spacing?: number;
  /** Placeholder box `[width, height, depth]`, metres. */
  size: [number, number, number];
  /** Models, or recipes standing for their prototypes. */
  assetIds?: string[];
  wear?: WearSpec;
  placeholderColor?: string;
};

/** What grows and stands in a settlement's gardens (`gardenModels.ts`), and behind its rows of shops: a shade tree, a bench, crates and the fence's style. */
export const GARDEN_KINDS = ["trees", "beds", "arbours", "vines", "shades", "benches", "crates", "fences"] as const;
export type GardenKind = (typeof GARDEN_KINDS)[number];

export interface RegionProfile {
  schemaVersion: typeof REGION_PROFILE_SCHEMA_VERSION;
  id: string;
  label: string;
  traffic: { side: TrafficSide };
  roads: Partial<Record<RoadClass, RoadSpec>>;
  /** Inner streets of settlements; absent uses roads.local. */
  streets?: RoadSpec;
  /** Roads and streets inside a settlement of a type ("hamlet", "town"), where they differ from the ones above. */
  settlementRoads?: Record<string, SettlementRoads>;
  /** Roads that lead to a settlement of a type ("hamlet", "village"), where they differ from the class's own. */
  accessRoads?: AccessRoads;
  /** Road classes with another section by the ground: the whole road in the hills, stretches on soft and on rocky ground. */
  groundRoads?: GroundRoads;
  /** Every variant that names the world's ground cover and landform, in order, replaces the specs it lists. */
  roadVariants?: RoadVariant[];
  /** What bridges, walls, barriers, culverts and steps are made of; absent: greybox decks and nothing else drawn. */
  structures?: RoadStructureSet;
  /** Material assets of paved ground beside a sidewalk (forecourt.ts); absent: the structures' stone. `path`: flat stones of a garden path; without it every one is soil. */
  paving?: { surface: string; kerb: string; square?: string; soil?: string; path?: string };
  /** Recipes (or models) of the garden things, every one taking its turn; a kind without any keeps its place empty. A vine covers the arbour it stands with. */
  gardens?: Partial<Record<GardenKind, string[]>>;
  streetPattern: StreetPatternSpec;
  parcels: Partial<Record<LandUse, ParcelSpec>>;
  zoning: ZoningSpec;
  household: { personsPerDwelling: number };
  /** Kinds of home by settlement type, from the centre outwards; a type not listed has one kind (housing.ts). */
  housing?: Record<string, HousingShare[]>;
  program: ProgramRule[];
  roles: Record<string, BuildingRoleSpec>;
  streetFurniture: StreetFurnitureRule[];
}

/** A residential role and its part of the settlement's residential buildings, against the shares beside it. */
export interface HousingShare {
  role: string;
  share: number;
}

export interface SettlementRoads {
  /** Road classes whose own section changes while they run through the settlement. */
  roads?: Partial<Record<RoadClass, RoadSpec>>;
  streets?: RoadSpec;
  quarter?: QuarterSpec;
}

/** An old quarter in the ground the settlement's roads enclose (quarter.ts); absent: that ground stays open. */
export interface QuarterSpec {
  /** The streets through it, and the narrow ones off them; without a lane it is one street. */
  street: RoadSpec;
  lane?: RoadSpec;
  parcel: ParcelSpec;
  /** Share of the enclosed ground left as grove. */
  green: [number, number];
}

/** The old quarter the profile gives a settlement type; undefined: none. */
export const quarterOf = (profile: RegionProfile | null, settlementType: string | undefined): QuarterSpec | undefined =>
  (settlementType === undefined ? undefined : profile?.settlementRoads?.[settlementType]?.quarter);

/** Sizes and setback of a lot: its land use's, or those of the old quarter it lies in. */
export const lotSpec = (profile: RegionProfile | null, landUse: LandUse, settlementType: string | undefined, inQuarter: boolean): ParcelSpec | undefined =>
  (inQuarter ? quarterOf(profile, settlementType)?.parcel : undefined) ?? profile?.parcels[landUse];

export type AccessRoads = Record<string, Partial<Record<RoadClass, RoadSpec>>>;
export type GroundRoads = Partial<Record<RoadClass, Partial<Record<RoadGround, RoadSpec>>>>;

export interface RoadVariant {
  /** Ground cover ids; absent: under any. */
  covers?: string[];
  /** Absent: on any. */
  landforms?: Landform[];
  /** Per road class, in place of the profile's: a desert's hill road stays sand. */
  groundRoads?: GroundRoads;
  /** Per settlement type, in place of the profile's. */
  accessRoads?: AccessRoads;
  roads?: Partial<Record<RoadClass, RoadSpec>>;
  streets?: RoadSpec;
}

/**
 * Every manifest asset id the profile names, with where: road surface meshes,
 * building role models and street furniture models. A level built from the
 * profile references them, and the runtime refuses to start on a missing one.
 */
export function regionProfileAssetIds(profile: RegionProfile): Array<{ id: string; where: string }> {
  const ids: Array<{ id: string; where: string }> = [];
  const addRoadAssets = ([path, road]: [string, RoadSpec]): void => {
    if (road.recipe) ids.push({ id: road.recipe, where: `${path}.recipe` });
    if (road.meshAsset) ids.push({ id: road.meshAsset, where: road.recipe ? `${path}.recipe (module)` : `${path}.meshAsset` });
  };
  profileRoadSpecs(profile).forEach(addRoadAssets);
  profile.roadVariants?.forEach((variant, index) => roadSpecs(variant, `roadVariants[${index}].`).forEach(addRoadAssets));
  if (profile.structures) ids.push(...roadStructureAssetIds(profile.structures).map(({ id, where }) => ({ id, where: `structures.${where}` })));
  if (profile.paving) for (const key of ["surface", "kerb", "square", "soil", "path"] as const) {
    const id = profile.paving[key];
    if (id) ids.push({ id, where: `paving.${key}` });
  }
  for (const kind of GARDEN_KINDS) for (const id of profile.gardens?.[kind] ?? []) ids.push({ id, where: `gardens.${kind}` });
  for (const [role, spec] of Object.entries(profile.roles)) {
    for (const id of spec.assetIds ?? []) ids.push({ id, where: `roles.${role}.assetIds` });
    for (const id of spec.fence?.assetIds ?? []) ids.push({ id, where: `roles.${role}.fence.assetIds` });
  }
  profile.streetFurniture.forEach((rule, index) => {
    for (const id of rule.assetIds ?? []) ids.push({ id, where: `streetFurniture[${index}].assetIds` });
  });
  return ids;
}

export interface RegionProfileNormalization {
  /** null when the document is not a profile at all (wrong schema, no id/label). */
  profile: RegionProfile | null;
  issues: string[];
}

function normalizeStructures(ctx: Ctx, value: unknown): Pick<RegionProfile, "structures"> {
  if (value === undefined) return {};
  try {
    return { structures: normalizeRoadStructureSet(value, "structures") };
  } catch (error) {
    issue(ctx, "structures", (error as Error).message);
    return {};
  }
}

function normalizeGardens(ctx: Ctx, value: unknown): Pick<RegionProfile, "gardens"> {
  if (value === undefined) return {};
  if (!isRecord(value)) {
    issue(ctx, "gardens", "must be an object");
    return {};
  }
  const gardens: NonNullable<RegionProfile["gardens"]> = {};
  for (const [kind, ids] of Object.entries(value)) {
    if (!isOneOf(GARDEN_KINDS, kind)) { issue(ctx, `gardens.${kind}`, `must be one of ${GARDEN_KINDS.join(", ")}`); continue; }
    const look: { assetIds?: string[] } = {};
    applyLook(ctx, `gardens.${kind}`, { assetIds: ids }, look);
    if (look.assetIds) gardens[kind] = look.assetIds;
  }
  return { gardens };
}

function normalizePaving(ctx: Ctx, value: unknown): Pick<RegionProfile, "paving"> {
  if (value === undefined) return {};
  const asset = (id: unknown): id is string => typeof id === "string" && id.length > 0 && id.length <= ASSET_ID_MAX_LENGTH;
  if (isRecord(value) && asset(value.surface) && asset(value.kerb)) {
    const paving: NonNullable<RegionProfile["paving"]> = { surface: value.surface, kerb: value.kerb };
    for (const key of ["square", "soil", "path"] as const) {
      const id = value[key];
      if (asset(id)) paving[key] = id;
      else if (id !== undefined) issue(ctx, `paving.${key}`, "must name a material");
    }
    return { paving };
  }
  issue(ctx, "paving", "must name a surface and a kerb material");
  return {};
}

/**
 * A profile document over the one its `base` names: objects merge key by key, lists and values replace. So a style
 * pack writes only its roles and keeps the neutral roads and parcels (buildings plan PB2).
 */
export function extendRegionProfile(base: Readonly<Record<string, unknown>>, own: Readonly<Record<string, unknown>>): Record<string, unknown> {
  const merge = (under: unknown, over: unknown): unknown => (isRecord(under) && isRecord(over)
    ? Object.fromEntries([...new Set([...Object.keys(under), ...Object.keys(over)])].map((key) => [key, key in over ? merge(under[key], over[key]) : under[key]]))
    : over);
  const { base: _, ...rest } = own;
  return merge(base, rest) as Record<string, unknown>;
}

const LABEL_MAX_LENGTH = 120;
const ASSET_ID_MAX_LENGTH = 256;
const HEX_COLOR = /^#[0-9a-f]{6}$/i;

export function normalizeRegionProfile(value: unknown): RegionProfileNormalization {
  if (!isRecord(value)) return { profile: null, issues: ["region profile must be an object"] };
  if (value.schemaVersion !== REGION_PROFILE_SCHEMA_VERSION) {
    return { profile: null, issues: [`schemaVersion must be ${REGION_PROFILE_SCHEMA_VERSION}`] };
  }
  if (!isPlacementId(value.id)) return { profile: null, issues: ["id must be an id"] };
  if (typeof value.label !== "string" || !value.label.trim() || value.label.length > LABEL_MAX_LENGTH) {
    return { profile: null, issues: [`label must be a non-empty string of at most ${LABEL_MAX_LENGTH} characters`] };
  }

  const ctx: Ctx = { issues: [] };
  const roads = normalizeRoads(ctx, "roads", value.roads);
  if (Object.keys(roads).length === 0) issue(ctx, "roads", "must define at least one road class");
  const streets = value.streets === undefined ? null : normalizeRoadSpec(ctx, "streets", value.streets);
  const roadVariants = arrayOf(ctx, "roadVariants", value.roadVariants, normalizeRoadVariant);
  const settlementRoads = keyedEntries(ctx, "settlementRoads", value.settlementRoads, isPlacementId, "a settlement type", normalizeSettlementRoads);
  const accessRoads = normalizeAccessRoads(ctx, "accessRoads", value.accessRoads);
  const groundRoads = normalizeGroundRoads(ctx, "groundRoads", value.groundRoads);
  const parcels = keyedEntries(ctx, "parcels", value.parcels, isLandUse, "a land use", normalizeParcel);
  const roles = normalizeRoles(ctx, value.roles, parcels);
  const housing = keyedEntries(ctx, "housing", value.housing, isPlacementId, "a settlement type", (c, p, entry) => {
    const kinds = arrayOf(c, p, entry, (cc, pp, kind) => normalizeHousingShare(cc, pp, kind, roles));
    return kinds.length > 0 ? kinds : null;
  });
  const profile: RegionProfile = {
    schemaVersion: REGION_PROFILE_SCHEMA_VERSION,
    id: value.id,
    label: value.label.trim(),
    traffic: { side: normalizeTraffic(ctx, value.traffic) },
    roads,
    ...(streets ? { streets } : {}),
    ...(Object.keys(settlementRoads).length ? { settlementRoads: settlementRoads as Record<string, SettlementRoads> } : {}),
    ...(Object.keys(accessRoads).length ? { accessRoads } : {}),
    ...(Object.keys(groundRoads).length ? { groundRoads } : {}),
    ...(roadVariants.length ? { roadVariants } : {}),
    ...normalizeStructures(ctx, value.structures),
    ...normalizePaving(ctx, value.paving),
    ...normalizeGardens(ctx, value.gardens),
    streetPattern: normalizeStreetPattern(ctx, value.streetPattern),
    parcels,
    zoning: normalizeZoning(ctx, value.zoning),
    household: normalizeHousehold(ctx, value.household),
    ...(Object.keys(housing).length ? { housing: housing as Record<string, HousingShare[]> } : {}),
    program: normalizeProgram(ctx, value.program, roles),
    roles,
    streetFurniture: normalizeFurniture(ctx, value.streetFurniture, roads),
  };
  return { profile, issues: ctx.issues };
}

/**
 * How well two land uses sit next to each other, -1..1. Reads `[a][b]`, then
 * `[b][a]`; an unlisted pair of equal uses is 1, of different uses 0.
 */
export function landUseCompatibility(profile: RegionProfile, a: LandUse, b: LandUse): number {
  const table = profile.zoning.compatibility;
  return table[a]?.[b] ?? table[b]?.[a] ?? (a === b ? 1 : 0);
}

// ─── Sections ───────────────────────────────────────────────────────────────

function normalizeTraffic(ctx: Ctx, value: unknown): TrafficSide {
  if (isRecord(value) && isOneOf(TRAFFIC_SIDES, value.side)) return value.side;
  issue(ctx, "traffic.side", `must be one of ${TRAFFIC_SIDES.join(", ")}`);
  return "right";
}

function normalizeRoads(ctx: Ctx, path: string, value: unknown): Partial<Record<RoadClass, RoadSpec>> {
  return keyedEntries(ctx, path, value, isRoadClass, "a road class", normalizeRoadSpec);
}

function normalizeRoadSpec(ctx: Ctx, path: string, spec: unknown): RoadSpec | null {
  if (!isRecord(spec)) return reject(ctx, path, "must be an object");
  if (spec.surfaceLayer !== undefined) {
    issue(ctx, `${path}.surfaceLayer`, "was removed (PRI-K1): every road paints its ground cover's road layer (roles.road); the field is ignored");
  }
  if (spec.recipe !== undefined) return normalizeRecipeRoad(ctx, path, spec);
  const width = requireNumber(ctx, `${path}.width`, spec.width, 0.5, 100);
  const shoulder = requireNumber(ctx, `${path}.shoulder`, spec.shoulder, 0, 50);
  const maxSlopeDeg = requireNumber(ctx, `${path}.maxSlopeDeg`, spec.maxSlopeDeg, 1, 60);
  const minTurnRadius = requireNumber(ctx, `${path}.minTurnRadius`, spec.minTurnRadius, 0.5, 10_000);
  if (width === null || shoulder === null || maxSlopeDeg === null || minTurnRadius === null) return null;
  const road: RoadSpec = { width, shoulder, maxSlopeDeg, minTurnRadius };
  if (spec.sidewalk !== undefined) {
    const sidewalk = requireNumber(ctx, `${path}.sidewalk`, spec.sidewalk, 0, 20);
    if (sidewalk !== null) road.sidewalk = sidewalk;
  }
  if (spec.meshAsset !== undefined) {
    if (typeof spec.meshAsset === "string" && spec.meshAsset.trim()) road.meshAsset = spec.meshAsset;
    else issue(ctx, `${path}.meshAsset`, "must be a non-empty asset id");
  }
  return road;
}

function normalizeSettlementRoads(ctx: Ctx, path: string, value: unknown): SettlementRoads | null {
  if (!isRecord(value)) return reject(ctx, path, "must be an object");
  const roads = normalizeRoads(ctx, `${path}.roads`, value.roads);
  const streets = value.streets === undefined ? null : normalizeRoadSpec(ctx, `${path}.streets`, value.streets);
  const hasRoads = Object.keys(roads).length > 0;
  if (!hasRoads && !streets) return reject(ctx, path, "must define at least one road class or streets");
  const quarter = value.quarter === undefined ? null : normalizeQuarter(ctx, `${path}.quarter`, value.quarter);
  return { ...(hasRoads ? { roads } : {}), ...(streets ? { streets } : {}), ...(quarter ? { quarter } : {}) };
}

function normalizeQuarter(ctx: Ctx, path: string, value: unknown): QuarterSpec | null {
  if (!isRecord(value)) return reject(ctx, path, "must be an object");
  const street = normalizeRoadSpec(ctx, `${path}.street`, value.street);
  const lane = value.lane === undefined ? null : normalizeRoadSpec(ctx, `${path}.lane`, value.lane);
  const parcel = normalizeParcel(ctx, `${path}.parcel`, value.parcel);
  const green = requireRange(ctx, `${path}.green`, value.green, 0, 0.5);
  if (!street || !parcel || !green) return null;
  return { street, ...(lane ? { lane } : {}), parcel, green };
}

function normalizeAccessRoads(ctx: Ctx, path: string, value: unknown): AccessRoads {
  return keyedEntries(ctx, path, value, isPlacementId, "a settlement type", normalizeRoads) as AccessRoads;
}

function normalizeGroundRoads(ctx: Ctx, path: string, value: unknown): GroundRoads {
  return keyedEntries(ctx, path, value, isRoadClass, "a road class", (c, p, entry) =>
    keyedEntries(c, p, entry, isRoadGround, `one of ${ROAD_GROUNDS.join(", ")}`, normalizeRoadSpec));
}

function normalizeRoadVariant(ctx: Ctx, path: string, value: unknown): RoadVariant | null {
  if (!isRecord(value)) return reject(ctx, path, "must be an object");
  const covers = arrayOf(ctx, `${path}.covers`, value.covers, (c, p, id) =>
    isPlacementId(id) ? id : reject(c, p, "must be a ground cover id"));
  const landforms = arrayOf(ctx, `${path}.landforms`, value.landforms, (c, p, id) =>
    LANDFORMS.find((landform) => landform === id) ?? reject(c, p, `must be one of ${LANDFORMS.join(", ")}`));
  const roads = normalizeRoads(ctx, `${path}.roads`, value.roads);
  const streets = value.streets === undefined ? null : normalizeRoadSpec(ctx, `${path}.streets`, value.streets);
  const groundRoads = normalizeGroundRoads(ctx, `${path}.groundRoads`, value.groundRoads);
  const accessRoads = normalizeAccessRoads(ctx, `${path}.accessRoads`, value.accessRoads);
  const hasRoads = Object.keys(roads).length > 0, hasGround = Object.keys(groundRoads).length > 0, hasAccess = Object.keys(accessRoads).length > 0;
  const empty = !hasRoads && !streets && !hasGround && !hasAccess;
  // One that names landforms only holds under any cover.
  const named = covers.length > 0 || (landforms.length > 0 && value.covers === undefined);
  if (!named) issue(ctx, `${path}.covers`, "must list at least one ground cover id or landform");
  if (empty) issue(ctx, path, "must define at least one road class or streets");
  if (!named || empty || (value.landforms !== undefined && !landforms.length)) return null;
  return { ...(covers.length ? { covers } : {}), ...(landforms.length ? { landforms } : {}), ...(hasRoads ? { roads } : {}), ...(streets ? { streets } : {}), ...(hasGround ? { groundRoads } : {}), ...(hasAccess ? { accessRoads } : {}) };
}

/** A class that takes its section from a recipe: only the limits are written here (PRI-K5). */
function normalizeRecipeRoad(ctx: Ctx, path: string, spec: Record<string, unknown>): RoadSpec | null {
  const maxSlopeDeg = requireNumber(ctx, `${path}.maxSlopeDeg`, spec.maxSlopeDeg, 1, 60);
  const minTurnRadius = requireNumber(ctx, `${path}.minTurnRadius`, spec.minTurnRadius, 0.5, 10_000);
  if (typeof spec.recipe !== "string" || !spec.recipe.trim() || spec.recipe.length > ASSET_ID_MAX_LENGTH) {
    return reject(ctx, `${path}.recipe`, "must be a road recipe asset id");
  }
  for (const derived of ["width", "shoulder", "sidewalk", "meshAsset"]) {
    if (spec[derived] !== undefined) issue(ctx, `${path}.${derived}`, `is derived from ${path}.recipe (PRI-K5); write the recipe or the width, not both`);
  }
  if (maxSlopeDeg === null || minTurnRadius === null) return null;
  return { width: 0, shoulder: 0, maxSlopeDeg, minTurnRadius, recipe: spec.recipe };
}

/** Applies the variants of a world's cover and landform before road recipes are resolved. */
export function applyRoadVariant(profile: RegionProfile, cover: string | null, landform: Landform | null = null): void {
  for (const variant of profile.roadVariants ?? []) {
    if (variant.covers && (cover === null || !variant.covers.includes(cover))) continue;
    if (variant.landforms && (landform === null || !variant.landforms.includes(landform))) continue;
    if (variant.roads) profile.roads = { ...profile.roads, ...variant.roads };
    if (variant.streets) profile.streets = variant.streets;
    if (variant.groundRoads) profile.groundRoads = { ...profile.groundRoads, ...variant.groundRoads };
    if (variant.accessRoads) profile.accessRoads = { ...profile.accessRoads, ...variant.accessRoads };
  }
  delete profile.roadVariants;
}

/** Every road and street spec of a profile with its path, those inside settlements too. */
export function profileRoadSpecs(profile: RegionProfile): Array<[string, RoadSpec]> {
  return [
    ...roadSpecs(profile),
    ...Object.entries(profile.settlementRoads ?? {}).flatMap(([type, { quarter, ...specs }]) => [
      ...roadSpecs(specs, `settlementRoads.${type}.`),
      ...(quarter ? roadSpecs({ streets: quarter.street }, `settlementRoads.${type}.quarter.`) : []),
      ...(quarter?.lane ? roadSpecs({ streets: quarter.lane }, `settlementRoads.${type}.quarter.lane.`) : []),
    ]),
  ];
}

function roadSpecs(specs: Pick<RoadVariant, "roads" | "streets" | "groundRoads" | "accessRoads">, prefix = ""): Array<[string, RoadSpec]> {
  const entries: Array<[string, RoadSpec]> = [];
  for (const [roadClass, road] of Object.entries(specs.roads ?? {})) {
    if (road) entries.push([`${prefix}roads.${roadClass}`, road]);
  }
  if (specs.streets) entries.push([`${prefix}streets`, specs.streets]);
  for (const [type, roads] of Object.entries(specs.accessRoads ?? {})) {
    for (const [roadClass, road] of Object.entries(roads)) entries.push([`${prefix}accessRoads.${type}.${roadClass}`, road]);
  }
  for (const [roadClass, grounds] of Object.entries(specs.groundRoads ?? {})) {
    for (const [ground, road] of Object.entries(grounds)) entries.push([`${prefix}groundRoads.${roadClass}.${ground}`, road]);
  }
  return entries;
}

/**
 * Fills the road and street specs from their recipes; returns a problem per recipe it cannot read.
 * A profile is resolved once, by the code that has the asset index (tools/world/worldBriefRun.ts).
 */
export function resolveRegionProfileRoads(profile: RegionProfile, summary: (recipe: string) => RoadRecipeSummary | null): string[] {
  const problems: string[] = [];
  for (const [path, road] of profileRoadSpecs(profile)) {
    if (!road.recipe) continue;
    const resolved = summary(road.recipe);
    if (!resolved) {
      problems.push(`${path}.recipe: ${road.recipe} is not a readable road recipe`);
      continue;
    }
    road.width = resolved.corridorWidth;
    road.shoulder = 0;
    road.groundWidth = resolved.groundWidth;
    road.meshAsset = resolved.meshAsset;
    if (resolved.meshWidth === undefined) delete road.meshWidth;
    else road.meshWidth = resolved.meshWidth;
    if (resolved.paint === undefined) delete road.paint;
    else road.paint = resolved.paint;
    if (resolved.paintStrength === undefined) delete road.paintStrength;
    else road.paintStrength = resolved.paintStrength;
    if (resolved.wears === undefined) delete road.wears;
    else road.wears = resolved.wears;
    if (resolved.clear === undefined) delete road.clear;
    else road.clear = resolved.clear;
    if (resolved.ditch === undefined) delete road.ditch;
    else road.ditch = resolved.ditch;
    if (resolved.walk === undefined) delete road.walk;
    else road.walk = resolved.walk;
  }
  return problems;
}

function normalizeStreetPattern(ctx: Ctx, value: unknown): StreetPatternSpec {
  const fallback: StreetPatternSpec = { blockSize: [40, 120] };
  if (!isRecord(value)) {
    issue(ctx, "streetPattern", "must be an object");
    return fallback;
  }
  // Older profiles can keep their weight fields. Layout now follows the terrain.
  const blockSize = requireRange(ctx, "streetPattern.blockSize", value.blockSize, 1, 5_000);
  return blockSize ? { blockSize } : fallback;
}

function normalizeParcel(ctx: Ctx, path: string, value: unknown): ParcelSpec | null {
  if (!isRecord(value)) return reject(ctx, path, "must be an object");
  const frontage = requireRange(ctx, `${path}.frontage`, value.frontage, 1, 1_000);
  const depth = requireRange(ctx, `${path}.depth`, value.depth, 1, 1_000);
  const setback = requireNumber(ctx, `${path}.setback`, value.setback, 0, 100);
  const coverage = requireNumber(ctx, `${path}.coverage`, value.coverage, 0.01, 1);
  if (frontage === null || depth === null || setback === null || coverage === null) return null;
  return { frontage, depth, setback, coverage };
}

function normalizeZoning(ctx: Ctx, value: unknown): ZoningSpec {
  const zoning: ZoningSpec = { mode: "separated", compatibility: {} };
  if (!isRecord(value)) {
    issue(ctx, "zoning", "must be an object");
    return zoning;
  }
  if (isOneOf(ZONING_MODES, value.mode)) zoning.mode = value.mode;
  else issue(ctx, "zoning.mode", `must be one of ${ZONING_MODES.join(", ")}`);
  zoning.compatibility = keyedEntries(ctx, "zoning.compatibility", value.compatibility, isLandUse, "a land use",
    (c, p, row) => {
      const entries = keyedEntries(c, p, row, isLandUse, "a land use", (cc, pp, score) =>
        requireNumber(cc, pp, score, -1, 1));
      return Object.keys(entries).length > 0 ? entries : null;
    });
  for (const a of LAND_USES) {
    for (const b of LAND_USES) {
      const forward = zoning.compatibility[a]?.[b];
      const backward = zoning.compatibility[b]?.[a];
      if (a < b && forward !== undefined && backward !== undefined && forward !== backward) {
        issue(ctx, `zoning.compatibility.${a}.${b}`, `disagrees with ${b}.${a}; ${a}.${b} wins`);
      }
    }
  }
  return zoning;
}

function normalizeHousehold(ctx: Ctx, value: unknown): RegionProfile["household"] {
  const persons = isRecord(value)
    ? requireNumber(ctx, "household.personsPerDwelling", value.personsPerDwelling, 0.1, 100)
    : reject(ctx, "household", "must be an object");
  return { personsPerDwelling: persons ?? 3 };
}

function normalizeHousingShare(ctx: Ctx, path: string, value: unknown, roles: Record<string, BuildingRoleSpec>): HousingShare | null {
  if (!isRecord(value)) return reject(ctx, path, "must be an object");
  if (typeof value.role !== "string" || roles[value.role]?.landUse !== "residential") return reject(ctx, `${path}.role`, "must name a residential profile role");
  const share = requireNumber(ctx, `${path}.share`, value.share, 0.01, 1);
  return share === null ? null : { role: value.role, share };
}

function normalizeRoles(
  ctx: Ctx, value: unknown, parcels: Partial<Record<LandUse, ParcelSpec>>,
): Record<string, BuildingRoleSpec> {
  const roles = keyedEntries(ctx, "roles", value, isRoleKey, "a semantic role", (c, p, spec) => {
    if (!isRecord(spec)) return reject(c, p, "must be an object");
    if (!isOneOf(LAND_USES, spec.landUse)) return reject(c, `${p}.landUse`, `must be one of ${LAND_USES.join(", ")}`);
    if (!parcels[spec.landUse]) return reject(c, `${p}.landUse`, `has no parcels.${spec.landUse} spec`);
    const footprint = isRecord(spec.footprint) ? spec.footprint : {};
    const width = requireRange(c, `${p}.footprint.width`, footprint.width, 0.5, 1_000);
    const depth = requireRange(c, `${p}.footprint.depth`, footprint.depth, 0.5, 1_000);
    const storeys = requireRange(c, `${p}.storeys`, spec.storeys, 0, 200, true);
    const storeyHeight = requireNumber(c, `${p}.storeyHeight`, spec.storeyHeight, 1, 20);
    if (!isOneOf(ENTRANCE_RULES, spec.entrance)) {
      return reject(c, `${p}.entrance`, `must be one of ${ENTRANCE_RULES.join(", ")}`);
    }
    if (width === null || depth === null || storeys === null || storeyHeight === null) return null;
    const role: BuildingRoleSpec = {
      landUse: spec.landUse, footprint: { width, depth }, storeys, storeyHeight, entrance: spec.entrance,
    };
    if (spec.attached === true) role.attached = true;
    else if (spec.attached !== undefined) issue(c, `${p}.attached`, "must be true or absent");
    if (spec.doorLevel !== undefined) {
      const band = spec.doorLevel;
      if (!isRecord(band)) issue(c, p + ".doorLevel", "must be an object");
      else {
        const below = requireNumber(c, p + ".doorLevel.below", band.below, 0, Infinity);
        const above = requireNumber(c, p + ".doorLevel.above", band.above, 0, Infinity);
        if (below !== null && above !== null) role.doorLevel = { below, above };
      }
    }
    if (spec.households !== undefined) {
      if (role.landUse !== "residential" || storeys[0] < 1 || typeof spec.households !== "number"
        || !Number.isSafeInteger(spec.households) || spec.households < 1) {
        issue(c, p + ".households", "requires a positive integer and a residential building");
      } else role.households = spec.households;
    }
    applyLook(c, p, spec, role);
    const colors = arrayOf(c, `${p}.colors`, spec.colors, (ctx2, path, color) =>
      typeof color === "string" && HEX_COLOR.test(color) ? color.toLowerCase() : reject(ctx2, path, "must be #rrggbb"));
    if (colors.length > 0) role.colors = [...new Set(colors)];
    applyWear(c, p, spec, role);
    if (spec.fence !== undefined) {
      const fence = normalizeFence(c, `${p}.fence`, spec.fence);
      if (fence) role.fence = fence;
    }
    return role;
  });
  return roles as Record<string, BuildingRoleSpec>;
}

function applyWear(ctx: Ctx, path: string, { wear }: Record<string, unknown>, target: { wear?: WearSpec }): void {
  if (wear === undefined) return;
  const share = isRecord(wear) ? requireNumber(ctx, `${path}.wear.share`, wear.share, 0, 1) : reject(ctx, `${path}.wear`, "must be an object");
  const amount = isRecord(wear) ? requireRange(ctx, `${path}.wear.amount`, wear.amount, 0, 1) : null;
  if (share !== null && amount !== null) target.wear = { share, amount };
}

/** A bad fence is dropped with an issue; its role stays. */
function normalizeFence(ctx: Ctx, path: string, value: unknown): FenceSpec | null {
  if (!isRecord(value)) return reject(ctx, path, "must be an object");
  if (!isSemanticRole(value.role)) return reject(ctx, `${path}.role`, "must be a semantic role");
  const height = requireNumber(ctx, `${path}.height`, value.height, 0.1, 10);
  if (height === null) return null;
  const fence: FenceSpec = { role: value.role, height };
  if (value.thickness !== undefined) {
    const thickness = requireNumber(ctx, `${path}.thickness`, value.thickness, 0.01, 2);
    if (thickness === null) return null;
    fence.thickness = thickness;
  }
  if (value.front !== undefined) {
    if (typeof value.front !== "boolean") return reject(ctx, `${path}.front`, "must be true or false");
    fence.front = value.front;
  }
  if (value.gap !== undefined) {
    const gap = requireNumber(ctx, `${path}.gap`, value.gap, 0.5, 50);
    if (gap === null) return null;
    fence.gap = gap;
  }
  applyLook(ctx, path, value, fence);
  applyWear(ctx, path, value, fence);
  return fence;
}

function normalizeProgram(ctx: Ctx, value: unknown, roles: Record<string, BuildingRoleSpec>): ProgramRule[] {
  return arrayOf(ctx, "program", value, (c, p, rule) => {
    if (!isRecord(rule)) return reject(c, p, "must be an object");
    if (typeof rule.role !== "string" || !roles[rule.role]) return reject(c, `${p}.role`, "must name a profile role");
    if ((rule.perResidents === undefined) === (rule.count === undefined)) {
      return reject(c, p, "needs exactly one of perResidents or count");
    }
    const result: ProgramRule = { role: rule.role, siting: "any" };
    if (rule.perResidents !== undefined) {
      if (!Number.isInteger(rule.perResidents) || (rule.perResidents as number) < 1 || (rule.perResidents as number) > 1_000_000) {
        return reject(c, `${p}.perResidents`, "must be an integer 1..1000000");
      }
      result.perResidents = rule.perResidents as number;
    } else {
      if (!Number.isInteger(rule.count) || (rule.count as number) < 1 || (rule.count as number) > 1_000) {
        return reject(c, `${p}.count`, "must be an integer 1..1000");
      }
      result.count = rule.count as number;
    }
    for (const key of ["minPopulation", "belowPopulation"] as const) {
      const limit = rule[key];
      if (typeof limit === "number" && Number.isInteger(limit) && limit >= 0) result[key] = limit;
      else if (limit !== undefined) issue(c, `${p}.${key}`, "must be a non-negative integer");
    }
    if (rule.siting !== undefined) {
      if (isOneOf(PROGRAM_SITINGS, rule.siting)) result.siting = rule.siting;
      else issue(c, `${p}.siting`, `must be one of ${PROGRAM_SITINGS.join(", ")}`);
    }
    return result;
  });
}

function normalizeFurniture(
  ctx: Ctx, value: unknown, roads: Partial<Record<RoadClass, RoadSpec>>,
): StreetFurnitureRule[] {
  return arrayOf(ctx, "streetFurniture", value, (c, p, rule) => {
    if (!isRecord(rule)) return reject(c, p, "must be an object");
    if (!isSemanticRole(rule.role)) return reject(c, `${p}.role`, "must be a semantic role");
    if (!isOneOf(FURNITURE_PLACEMENTS, rule.placement)) {
      return reject(c, `${p}.placement`, `must be one of ${FURNITURE_PLACEMENTS.join(", ")}`);
    }
    const square = rule.placement === "square";
    if (square && !(typeof rule.count === "number" && Number.isInteger(rule.count) && rule.count >= 1 && rule.count <= 12))
      return reject(c, `${p}.count`, "must be an integer 1..12");
    if (!square && rule.count !== undefined) return reject(c, `${p}.count`, "only allowed for square");
    const roadClasses = square && rule.roadClasses === undefined ? [] : arrayOf(c, `${p}.roadClasses`, rule.roadClasses, (cc, pp, roadClass) => {
      if (!isOneOf(ROAD_CLASSES, roadClass)) return reject(cc, pp, `must be one of ${ROAD_CLASSES.join(", ")}`);
      if (!roads[roadClass]) return reject(cc, pp, `has no roads.${roadClass} spec`);
      return roadClass;
    });
    if (!square && roadClasses.length === 0) return reject(c, `${p}.roadClasses`, "must list at least one defined road class");
    const size = Array.isArray(rule.size) && rule.size.length === 3
      ? rule.size.map((axis, index) => requireNumber(c, `${p}.size[${index}]`, axis, 0.01, 100))
      : [reject(c, `${p}.size`, "must be [width, height, depth]")];
    if (size.some((axis) => axis === null)) return null;
    const result: StreetFurnitureRule = {
      role: rule.role, roadClasses: [...new Set(roadClasses)],
      ...(rule.placement === "square" ? { placement: rule.placement, count: rule.count as number } : { placement: rule.placement }),
      size: size as [number, number, number],
    };
    if (rule.placement === "interval" || rule.spacing !== undefined) {
      const spacing = requireNumber(c, `${p}.spacing`, rule.spacing, 1, 10_000);
      if (spacing === null) return null;
      result.spacing = spacing;
    }
    applyLook(c, p, rule, result);
    applyWear(c, p, rule, result);
    return result;
  });
}

/** `assetIds` and `placeholderColor`, shared by building roles, fences and furniture. */
function applyLook(
  ctx: Ctx,
  path: string,
  spec: Record<string, unknown>,
  target: { assetIds?: string[]; placeholderColor?: string },
): void {
  if (spec.assetIds !== undefined) {
    const ids = arrayOf(ctx, `${path}.assetIds`, spec.assetIds, (c, p, id) =>
      typeof id === "string" && id.length > 0 && id.length <= ASSET_ID_MAX_LENGTH
        ? id
        : reject(c, p, "must be a non-empty asset id"));
    if (ids.length > 0) target.assetIds = [...new Set(ids)];
  }
  if (spec.placeholderColor !== undefined) {
    if (typeof spec.placeholderColor === "string" && HEX_COLOR.test(spec.placeholderColor)) {
      target.placeholderColor = spec.placeholderColor.toLowerCase();
    } else {
      issue(ctx, `${path}.placeholderColor`, "must be #rrggbb");
    }
  }
}

function isLandUse(key: string): key is LandUse {
  return isOneOf(LAND_USES, key);
}

function isRoadClass(key: string): key is RoadClass {
  return isOneOf(ROAD_CLASSES, key);
}

function isRoleKey(key: string): key is string {
  return isSemanticRole(key);
}
