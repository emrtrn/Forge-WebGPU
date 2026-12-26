import { CITY, CITY_MOUNTAIN_ERROR, cityAllowed, type SettlementLayout } from "./settlementLayout.ts";
// Ported from Forge WebGL engine/worldbuilder/randomWorld.ts @ forge-webgl-final (04b5fb23); docs/PORT_LOG.md §2.
/**
 * Random world (docs/world-builder/RANDOM_WORLD_PLAN.md, step 2): a few choices
 * — size, landform, mountain height, settlements, seed — become a
 * whole world brief, which the `world:brief` builder turns into a finished
 * greybox scene. Same choices and seed, same brief.
 *
 * Game-independent: no player start, no game mode; the level opens with a free
 * camera. The brief it writes is an ordinary `*.worldbrief.json`, so a random
 * world can be kept, read and edited like a planned one.
 *
 * The order is ground, water, road network, settlements (PRI-K16): the network
 * (`roadNetwork.ts`) is laid out on the natural ground whether or not there are
 * settlements, and the settlements take their places on it (`settlementNetwork.ts`).
 * Last come the places worth a walk (`landmarkSites.ts`) and the footpaths to
 * them (`pathNetwork.ts`).
 *
 * Pure and deterministic; dependency-free. Placement on the ground is the
 * builder's: this module only lays out where things go.
 */
import type { AssetId } from "../../core/index.ts";
import { COVER_DENSITY_KEYS, DEFAULT_RELIEF_CLEAR, NATURAL_LANDMARK, normalizeWorldBrief, briefWorldBounds, type BriefModel, type BriefRelief, type CoverDensityLevel } from "./worldBrief.ts";
import { DEFAULT_OCEAN_SHORE_PROFILE, islandOcean, worldOceanGridFits, type SeaSide } from "./island.ts";
import type { GeologyProfile } from "./geologyProfile.ts";
import { resolveRoadClass } from "./roadClass.ts";
import type { RockFamilyName } from "./rockFamilies.ts";
import { planLandmarks } from "./landmarkSites.ts";
import { planPathNetwork, type PathGraph } from "./pathNetwork.ts";
import { planRoadNetwork, roadEdgeBand, type NetworkRoadClass } from "./roadNetwork.ts";
import { joinSettlement, networkSites, NODE_REACH, roadDistance, type RoadGraph } from "./settlementNetwork.ts";
import { LAKE_ROAD_CLEARANCE } from "./route.ts";
import { ISLAND_SAND } from "./naturalCoast.ts";
import { sourceDistance } from "./field.ts";
import { planningCore } from "./macroRelief.ts";
import { scoreSettlementSite, settlementCandidates, siteLandscape, type SiteRequest } from "./settlementSite.ts";
import { randomWater, SETTLEMENT_WATER_GAP } from "./randomWater.ts";
import { DEFAULT_ISLAND_FORM, generateShelteredBay, type IslandForm } from "./islandShape.ts";
import { generateIslandFamily } from "./islandFamilies.ts";
import { islandBearing } from "./islandRelief.ts";

/**
 * World sizes by edge length in km, every one 2 m between vertices: tiles per side and quads per tile.
 * 1 and 2 km narrow the tile (64, 128 quads), 4 km is 8 × 8 tiles of 256, and 8 and 16 km add tiles
 * (16 × 16, 32 × 32: the schema's whole grid). One build holds every tile (`WORLD_TERRAIN_BUILD_MAX_VERTICES`).
 */
export const WORLD_SIZES = {
  "1km": { tiles: 8, quads: 64 },
  "2km": { tiles: 8, quads: 128 },
  "4km": { tiles: 8, quads: 256 },
  "8km": { tiles: 16, quads: 256 },
  "16km": { tiles: 32, quads: 256 },
} as const;
export type WorldSize = keyof typeof WORLD_SIZES;
export const WORLD_SPACING = 2;

export const LANDFORMS = ["plain", "hills", "mountains", "valley", "island", "coast"] as const;
export type Landform = (typeof LANDFORMS)[number];

export const MOUNTAIN_HEIGHTS = ["low", "medium", "high"] as const;
export type MountainHeight = (typeof MOUNTAIN_HEIGHTS)[number];

/** Default population and reach of each settlement type. */
export const SETTLEMENT_TYPES = {
  hamlet: { population: 24, radius: 90 },
  village: { population: 75, radius: 200 },
  town: { population: 180, radius: 320 },
  city: CITY,
} as const;
export type SettlementType = keyof typeof SETTLEMENT_TYPES;

/** Sections of a valley world's winding floor, north to south. */
const VALLEY_SECTIONS = 9;
/** The least class of the roads that serve a settlement type, and how many reach one beside the network. */
const SETTLEMENT_ROADS = {
  hamlet: { roadClass: "track", links: 1 },
  village: { roadClass: "local", links: 2 },
  town: { roadClass: "local", links: 2 },
  city: { roadClass: "collector", links: 2 },
} as const;
/** How much a site gains by standing on a road of each class, in `scoreSettlementSite` points. */
const SITE_ON_ROAD: Record<keyof typeof SETTLEMENT_ROADS, Record<NetworkRoadClass, number>> = {
  hamlet: { collector: 0.2, local: 0.5, track: 0.4 },
  village: { collector: 0.5, local: 0.4, track: 0 },
  town: { collector: 0.8, local: 0.3, track: -0.4 },
  city: { collector: 1, local: 0.2, track: -1 },
};
/** A site off the network loses `base`, or `beside` with a road through its core but not its centre, and this more per metre. */
const SITE_OFF_ROAD = { base: 1, beside: 6, perMetre: 1 / 150 };
/** A road keeps this far off a lake's graded bank, metres. */
const LAKE_BANK_GAP = 4;
/** Side slope of a valley world below its mountains, degrees. */
const VALLEY_SIDE_DEG = 12;

/**
 * Ground covers the engine ships (`groundCover.ts`), by name: asset index labels of the
 * `worldbuilder` content pack (Forge WebGL: `assets/world-builder/covers/`; plan 2b).
 */
export const COVERS = {
  forest: "engine:content/packs/worldbuilder/covers/forest.cover.json",
  meadow: "engine:content/packs/worldbuilder/covers/meadow.cover.json",
  farmland: "engine:content/packs/worldbuilder/covers/farmland.cover.json",
  steppe: "engine:content/packs/worldbuilder/covers/steppe.cover.json",
  desert: "engine:content/packs/worldbuilder/covers/desert.cover.json",
  alpine: "engine:content/packs/worldbuilder/covers/alpine.cover.json",
} as const;
export type CoverName = keyof typeof COVERS;

/**
 * A random lake's shallow shore shelf by ground cover (docs/planned/PLE_PROCEDURAL_LAKE_ECOSYSTEM_PLAN.md,
 * user 2026-12-01): `width` metres in from the shore to `depth` metres, where reeds and water lilies grow.
 * Lowland lakes get a wide littoral, an alpine lake a narrow rocky margin. Written into the brief, so a
 * lake's own entry can change it.
 */
export const LAKE_SHELVES: Readonly<Record<CoverName, { readonly width: number; readonly depth: number }>> = {
  forest: { width: 12, depth: 1 },
  meadow: { width: 16, depth: 0.9 },
  farmland: { width: 14, depth: 1 },
  steppe: { width: 10, depth: 0.8 },
  desert: { width: 6, depth: 0.7 },
  alpine: { width: 4, depth: 0.8 },
};

/**
 * Region profile a random world uses unless told otherwise: the neutral profile
 * of the `worldbuilder` content pack (Forge WebGL used its pilot game's profile;
 * a profile is game data, plan 2b).
 */
export const DEFAULT_REGION_PROFILE = "engine:content/packs/worldbuilder/profiles/neutral.regionprofile.json";

/**
 * The starter pack's recipes, by asset id (vegetation plan PG5; Forge WebGL named its own starter models by
 * file): angular rocks on the heights and slopes, rounded ones on the slopes and the water banks, and the trees
 * that stand near a settlement's centre (they share the settlements).
 */
const ROCK_ANGULAR = "ast_49952fa42490dda70383d99c0f04f762" as AssetId, ROCK_ROUNDED = "ast_2b01db89c1e2f45f79ae6ce5294aa4bc" as AssetId;
const SETTLEMENT_TREES = {
  Broadleaf: "ast_1cc830feab66656728f8bf965079b68a", Oak: "ast_93f1a5bbde4c4435a2080582620faf3d", Maple: "ast_5322d2eb85d37fe9fdcff8321a57b180", Birch: "ast_a839e8dd91327f16890b5cff658bfeed",
} as const satisfies Record<string, AssetId>;
export const DEFAULT_NATURE_MODELS: readonly BriefModel[] = [
  { role: "prop.rock", source: "generated", recipe: ROCK_ANGULAR, variant: "high" },
  { role: "prop.rock", source: "generated", recipe: ROCK_ANGULAR, variant: "slope" },
  { role: "prop.rock", source: "generated", recipe: ROCK_ROUNDED, variant: "slope" },
  { role: "prop.rock", source: "generated", recipe: ROCK_ROUNDED, variant: "river" },
  ...Object.values(SETTLEMENT_TREES).map((recipe): BriefModel => ({ role: "vegetation.tree", source: "generated", recipe })),
];

export interface RandomSettlement {
  type: SettlementType;
  layout?: SettlementLayout;
  population?: number;
  radius?: number;
}

export interface RandomWorldOptions {
  /** Brief and recipe id; letters, digits, `_`, `-`. */
  id: string;
  name: string;
  /** uint32. */
  seed: number;
  size: WorldSize;
  landform: Landform;
  mountainHeight: MountainHeight;
  settlements: RandomSettlement[];
  /** Ground cover; without one the brief names none and the pilot's paint is used (the same look as `forest`). */
  cover?: CoverName;
  geology?: import("../terrain/terrainGeology.ts").TerrainGeologySelection;
  terrainVersion?: 3;
  rockFamily?: RockFamilyName;
  naturalHills?: 1 | 2;
  naturalShore?: 1 | 2;
  /** Closes the map's edge with a wooded ridge (PRI-K14). Follows `terrainVersion`: older worlds keep their ground. */
  rim?: boolean;
  /** False leaves out the road network, and the footpaths and landmarks that hang on it; settlements need roads. */
  roads?: boolean;
  /** Natural landmarks and the footpaths to them (PRI.4). Follows `terrainVersion`, like the rim. */
  paths?: boolean;
  /** Density presets of the cover; medium by default. */
  densities?: Partial<Record<(typeof COVER_DENSITY_KEYS)[number], CoverDensityLevel>>;
  groundVegetationFactor?: number;
  meadowBaseFactor?: number;
  /** False disables the ecosystem; an asset ID overrides the cover default. */
  lakeEcosystem?: boolean | AssetId;
  /** The same for the rivers (`riverBeds: 2`). */
  riverEcosystem?: boolean | AssetId;
  /** Rivers and lakes, 0–3 each (`randomWater.ts`); none by default. */
  rivers?: number;
  lakes?: number;
  /** Shoreline family for an Island world. Defaults to a broad body. */
  islandForm?: IslandForm;
  /** Which side of a Coast world faces the open sea. */
  seaSide?: SeaSide;
  regionProfile?: string;
  models?: readonly BriefModel[];
}

export interface RandomWorld {
  /** A `*.worldbrief.json` document, before normalization. */
  brief: Record<string, unknown>;
  /** What could not be done as asked (a settlement with no room), in plain words. */
  notes: string[];
}

type Point = [number, number];

/** Small deterministic generator (mulberry32). */
function random(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let mixed = Math.imul(state ^ (state >>> 15), state | 1);
    mixed ^= mixed + Math.imul(mixed ^ (mixed >>> 7), mixed | 61);
    return ((mixed ^ (mixed >>> 14)) >>> 0) / 4294967296;
  };
}

const round = (value: number): number => Math.round(value * 10) / 10;
const distance = (a: Point, b: Point): number => Math.hypot(a[0] - b[0], a[1] - b[1]);

/** World extent of a size, metres. */
export function worldExtent(size: WorldSize): number {
  return WORLD_SIZES[size].tiles * WORLD_SIZES[size].quads * WORLD_SPACING;
}

/** The UI, request boundary and generator share the native Ocean cell cap. */
export function oceanWorldSizeSupported(size: unknown, form: "island" | "coast"): size is WorldSize {
  if (typeof size !== "string" || !Object.hasOwn(WORLD_SIZES, size)) return false;
  const axis = WORLD_SIZES[size as WorldSize].tiles * WORLD_SIZES[size as WorldSize].quads;
  return worldOceanGridFits(axis, axis, form);
}

export const ROADLESS_SETTLEMENTS_ERROR = "Settlements need roads; choose no settlements or turn roads on";
export const OCEAN_SIZE_ERROR = "Island supports 1, 2 and 4 km, Coast supports 1 and 2 km (Ocean terrain budget)";

/** `geologyProfile` is the one `options.geology` names: without it a coast's roads and sites are planned on its plain shoreline. */
export function randomWorldBrief(options: RandomWorldOptions, geologyProfile?: GeologyProfile): RandomWorld {
  if ((options.landform === "island" || options.landform === "coast") && !oceanWorldSizeSupported(options.size, options.landform)) throw new Error(OCEAN_SIZE_ERROR);
  if (options.landform === "island" && (options.rivers ?? 0) > 0) throw new Error("Island rivers require the river-mouth integration; choose 0 rivers");
  if (!cityAllowed(options.landform) && options.settlements.some(s => s.type === "city")) throw new Error(CITY_MOUNTAIN_ERROR);
  if (options.roads === false && options.settlements.length) throw new Error(ROADLESS_SETTLEMENTS_ERROR);
  const notes: string[] = [];
  const next = random(options.seed);
  const extent = worldExtent(options.size);
  const half = extent / 2;
  const form = options.islandForm ?? DEFAULT_ISLAND_FORM;
  const island = options.landform !== "island" ? undefined : form === "shelteredBay"
    ? generateShelteredBay(extent, options.seed) : generateIslandFamily(form, extent, options.seed);
  const bay = form === "shelteredBay" ? island : undefined;
  // Natural Shore v1 has its own reviewed terrain and cape profile.
  let bayRidge: number | undefined;
  if (bay?.headland && (!options.naturalShore || (options.naturalShore === 2 && options.geology?.character === "auto"))) {
    bay.reliefForm = "shelteredBay";
    bay.headland.height = round(bay.headland.height * { low: .3, medium: .48, high: .68 }[options.mountainHeight]);
    // The ridge runs across the mainland, perpendicular to the cape.
    const [east, north] = bay.headland.center;
    bayRidge = Math.atan2(east - bay.center[0], north - bay.center[1]) - Math.PI / 2;
  }
  const coastal = options.landform === "coast" ? { center: [0, 0] as Point, seaSide: options.seaSide ?? "west", shoreWidth: 60, landHeight: 12, beachWidth: 62.5 } : undefined;
  const ocean = island || coastal ? { id: "ocean", surfaceElevation: 0, offshoreDepth: 40, shoreProfile: { ...DEFAULT_OCEAN_SHORE_PROFILE } } : undefined;
  if (coastal) {
    const reference = islandOcean({ terrain: { coast: coastal }, ocean: ocean!, frame: { east: 0, north: 0, elevation: 0 }, seed: options.seed })!;
    const axis = coastal.seaSide === "west" ? [1, 0] : coastal.seaSide === "east" ? [-1, 0] : coastal.seaSide === "north" ? [0, 1] : [0, -1];
    // Preserve every bay/cape; compensate the seed's mean oscillation within the map.
    // The 50% beach boundary, not the waterline, leaves 70% interior land.
    let mean = 0;
    for (let i = 0; i < 1024; i++) {
      const along = -half + (i + .5) * extent / 1024;
      mean += reference.distance(-axis[1]! * along, axis[0]! * along) / 1024;
    }
    const shift = -.2 * extent - coastal.beachWidth + mean;
    coastal.center = [round(axis[0]! * shift), round(-axis[1]! * shift)];
  }
  // Smaller worlds get lower, tighter mountains so their slopes stay walkable.
  const scale = extent / 4096;
  const heightScale = 0.45 + 0.55 * scale;
  const mountainHeight = { low: 150, medium: 300, high: 500 }[options.mountainHeight] * heightScale;
  const hillHeight = { low: 18, medium: 32, high: 50 }[options.mountainHeight];

  // Valley: a floor winding north to south across the whole map, falling to the south.
  const valley = options.landform === "valley";
  const valleyHalf = round(0.09 * extent);
  const valleyFall = round(0.06 * mountainHeight + 6);
  const valleySections = valley
    ? Array.from({ length: VALLEY_SECTIONS }, (_, index) => {
      const north = round(half - (index * extent) / (VALLEY_SECTIONS - 1));
      const centre = round((next() * 2 - 1) * 0.06 * extent);
      const width = round(valleyHalf * (0.8 + 0.4 * next()));
      const rock = round(width + 0.12 * extent);
      return { north, floor: [centre - width, centre + width] as Point, rock: [centre - rock, centre + rock] as Point };
    })
    : [];
  /** The valley floor's east edges at `north`, linear between sections. */
  const floorAt = (north: number): Point => {
    const index = Math.min(VALLEY_SECTIONS - 2, Math.max(0, Math.floor((half - north) / (extent / (VALLEY_SECTIONS - 1)))));
    const [a, b] = [valleySections[index]!, valleySections[index + 1]!];
    const t = (a.north - north) / (a.north - b.north);
    return [a.floor[0] + (b.floor[0] - a.floor[0]) * t, a.floor[1] + (b.floor[1] - a.floor[1]) * t];
  };

  const smallIsland = options.size === "1km" && !!island?.reliefForm;
  const compactShore = smallIsland || (options.size === "1km" && !!coastal);
  // Relief: the landform's hills and mountains; the valley keeps its floor.
  const relief: Partial<BriefRelief> = {
    clear: {
      ...structuredClone(DEFAULT_RELIEF_CLEAR),
      pads: { inner: 40, falloff: round(200 + 200 * scale) },
    },
  };
  const mountains = {
    height: round(mountainHeight),
    lift: round(mountainHeight * 0.15),
    wavelength: round(500 + 700 * scale),
    spurStretch: 0.7,
    directionDeg: Math.round(next() * 180),
  };
  if (options.landform === "plain") relief.hills = { height: 3, wavelength: 260 };
  if (options.landform === "hills") relief.hills = { height: hillHeight, wavelength: 320 };
  if (island || coastal) {
    relief.hills = { height: hillHeight * (bay ? .3 : .5), wavelength: 260 };
    const massif = bay && !bay.reliefForm ? .28 : .55;
    relief.mountains = { ...mountains, height: round(mountains.height * massif), lift: round(mountains.lift * massif) };
    if (island?.reliefForm && island.outline) {
      // Keep part of the height as a continuous backbone under the individual crests.
      const family = island.reliefForm;
      // A 1 km island has much less space between its beach and the crest.
      const total = (relief.mountains.height + relief.mountains.lift) * Math.min(1, Math.sqrt(extent / 2048));
      relief.mountains.directionDeg = family === "shelteredBay" ? round(bayRidge! * 180 / Math.PI) : islandBearing(island.outline, family);
      relief.mountains.spurStretch = family === "longRidge" ? .32 : family === "twoRegions" ? .68 : .5;
      relief.mountains.wavelength = round(220 + extent * .18);
      relief.mountains.lift = round(total * (family === "longRidge" ? .48 : .34));
      relief.mountains.height = round(total - relief.mountains.lift);
    }
  }
  if (options.landform === "mountains") {
    relief.hills = { height: 8, wavelength: 300 };
    relief.mountains = mountains;
  }
  if (valley) {
    relief.hills = { height: 6, wavelength: 260 };
    // The ridges run along the valley; its sides rise over a long stretch, not as a wall.
    relief.mountains = { ...mountains, height: round(mountains.height * 0.75), lift: round(mountains.lift * 0.75), directionDeg: 0 };
    relief.clear!.valleyFloors = { inner: 10, falloff: round(0.22 * extent) };
  }
  if (!island && !options.naturalHills && !options.naturalShore && (options.rim ?? options.terrainVersion === 3)) {
    const width = roadEdgeBand({ min: [-half, -half], max: [half, half] });
    const rise = relief.mountains ? .32 : options.landform === "hills" ? .28 : .2;
    relief.rim = { height: round(width * rise), width };
  }
  const peak = (relief.mountains ? relief.mountains.height + relief.mountains.lift : 0) + 2.5 * (relief.hills?.height ?? 0)
    + 1.2 * (relief.rim?.height ?? 0)
    + (valley ? valleyFall + half * Math.tan(VALLEY_SIDE_DEG * Math.PI / 180) : 0);

  const brief: Record<string, unknown> = {
    schema: 1,
    type: "worldBrief",
    id: options.id,
    name: options.name,
    seed: options.seed >>> 0,
    frame: { east: 0, north: 0, elevation: 0 },
    area: { west: -half, east: half, south: -half, north: half },
    terrain: {
      id: "terrain",
      name: options.name,
      tileQuads: WORLD_SIZES[options.size].quads,
      spacing: WORLD_SPACING,
      heightRange: [-60, Math.ceil(peak + 60 + (bay?.headland?.height ?? 0))],
      relief,
      ...(island ? { island } : {}),
      ...(coastal ? { coast: coastal } : {}),
    },
    regionProfile: options.regionProfile ?? DEFAULT_REGION_PROFILE,
    ...(options.geology ? { geology: { ...options.geology } } : {}),
    ...(options.terrainVersion ? { terrainVersion: options.terrainVersion } : {}),
    ...(options.terrainVersion === 3 ? { regionalRoads: 1 as const, riverBeds: 2 as const, lakeShores: 1 as const } : {}),
    ...(options.rockFamily ? { rockFamily: options.rockFamily } : {}),
    ...(options.naturalHills ? { naturalHills: options.naturalHills } : {}),
    ...(options.naturalShore ? { naturalShore: options.naturalShore } : {}),
    ...(options.cover ? {
      cover: {
        file: COVERS[options.cover],
        ...Object.fromEntries(Object.entries(options.densities ?? {}).filter(([key, level]) => level && (key === "groundVegetation" || level !== "medium"))),
        ...(options.groundVegetationFactor !== undefined ? { groundVegetationFactor: options.groundVegetationFactor } : {}),
        ...(options.meadowBaseFactor !== undefined ? { meadowBaseFactor: options.meadowBaseFactor } : {}),
        ...(options.lakeEcosystem === false ? { lakeEcosystem: "none" as const }
          : typeof options.lakeEcosystem === "string" ? { lakeEcosystem: options.lakeEcosystem } : {}),
        ...(options.riverEcosystem === false ? { riverEcosystem: "none" as const }
          : typeof options.riverEcosystem === "string" ? { riverEcosystem: options.riverEcosystem } : {}),
      },
    } : {}),
    valleys: options.landform === "valley" ? [{
      id: "valley",
      axis: "northSouth",
      sections: valleySections,
      floorProfile: [{ north: half, elevation: valleyFall }, { north: -half, elevation: 0 }],
      sideSlopeDeg: VALLEY_SIDE_DEG,
    }] : [],
    regions: [],
    water: [],
    ...(ocean ? { ocean } : {}),
    roads: { nodes: [], edges: [] },
    landmarks: [],
    settlements: [],
    props: [],
    models: structuredClone(options.models ?? DEFAULT_NATURE_MODELS),
  };
  const waterOptions = {
    rivers: options.rivers ?? 0, lakes: options.lakes ?? 0, seed: options.seed, size: options.size,
    shelf: LAKE_SHELVES[options.cover ?? "forest"],
  };
  // Settle around existing water. Never reroute a river to accommodate a town.
  brief.water = randomWater(brief, waterOptions, notes);
  if (options.roads === false) return { brief, notes };
  // The frozen ground studies replay the reviewed scenery, which has no roads.
  if ((options.naturalHills || options.naturalShore) && !options.settlements.length) return { brief, notes };
  const normalized = normalizeWorldBrief(brief);
  if (!normalized.brief) throw new Error(normalized.issues.join("; "));
  const land = siteLandscape(normalized.brief, geologyProfile);
  const limits = { collector: resolveRoadClass(null, "collector"), local: resolveRoadClass(null, "local"), track: resolveRoadClass(null, "track") };
  const bounds = briefWorldBounds(normalized.brief), { min, max } = bounds, { terrain } = land;
  // The sandy shore is laid when the world is built; the roads leave it room here.
  const sand = island && options.terrainVersion === 3 ? ISLAND_SAND.landClearance - (terrain.ocean!.landClearance ?? 0) : 0;
  const shore = land.shore && ((x: number, z: number): number => land.shore!(x, z) - sand);
  // Roads keep off the built shore and the whole graded bank round it, which widens under a slope.
  const lake = (x: number, z: number): number => terrain.lakes.reduce((least, { polygon, transition }) =>
    Math.min(least, sourceDistance(x, z, { kind: "polygon", polygon }) - Math.max(0, transition + LAKE_BANK_GAP - LAKE_ROAD_CLEARANCE)), Infinity);
  // Water is laid before the roads: they see the finished ground, river valleys and lake beds carved, and the rivers where they run.
  const height = (x: number, z: number): number => terrain.height(Math.max(min[0], Math.min(max[0], x)), Math.max(min[1], Math.min(max[1], z)));
  const rivers = terrain.courses.map(({ points, width }) => ({ points, halfWidth: width / 2 }));
  const network = planRoadNetwork({
    bounds, landform: options.landform, seed: options.seed, limits,
    land: { ...land, height, lake, ...(shore ? { shore } : {}) },
    rivers,
    ...(options.cover ? { cover: options.cover } : {}),
  });
  notes.push(...network.notes);
  let graph: RoadGraph = network;
  /** No lake or sea between two points; a river may be bridged. */
  const open = (a: Point, b: Point): boolean => {
    const steps = Math.ceil(distance(a, b) / 10);
    for (let i = 0; i <= steps; i++) {
      const x = a[0] + (b[0] - a[0]) * i / steps, z = a[1] + (b[1] - a[1]) * i / steps;
      if (lake(x, z) < LAKE_ROAD_CLEARANCE || (shore?.(x, z) ?? Infinity) < LAKE_ROAD_CLEARANCE + limits.collector.width / 2) return false;
    }
    return true;
  };
  // PSL.3's gentler limits hold on a road that ends at a settlement: keep that road short.
  const hillside = options.landform === "mountains" || options.landform === "hills" || valley;
  /** World XZ to the brief's east and north, and back. */
  const metric = ([x, z]: Point): Point => [round(x), round(-z)];
  const placed: Array<{ id: string; at: Point; type: SettlementType; population: number; radius: number; layout?: SettlementLayout }> = [];
  {
    const neighbours: SiteRequest["neighbours"][number][] = [];
    options.settlements.forEach((settlement, index) => {
      const spec = SETTLEMENT_TYPES[settlement.type];
      const population = settlement.population ?? spec.population;
      const radius = settlement.radius ?? spec.radius;
      const core = planningCore({ radius, population });
      const shoreMargin = smallIsland ? Math.max(90, core * .75) : Math.max(90, radius * .6 + 30);
      // Leave extra runout to the edge for high mountain passes.
      const runout = options.landform === "mountains" ? Math.min(.21 * extent, core + 240) : 0;
      const margin = Math.max(radius * .6 + 40, .1 * extent, core + 10, runout);
      // On a compact island allow searches to overlap. Keep the actual
      // cores apart without reducing either search radius or population.
      const spacingRadius = smallIsland ? core / .9 : radius;
      const request = { radius: spacingRadius, core, shoreMargin, neighbours };
      const sites: NonNullable<ReturnType<typeof scoreSettlementSite>>[] = [];
      const phase: Point = [next(), next()];
      const gap = radius * SETTLEMENT_WATER_GAP.share;
      const riverGap = gap + (options.landform === "mountains" || coastal || valley ? SETTLEMENT_WATER_GAP.mountainRiver : SETTLEMENT_WATER_GAP.river);
      // A river can occupy the whole valley floor. Try the adjoining foot
      // slopes before reporting a shortfall, without consuming another seed.
      const candidates = function* () {
        yield* settlementCandidates(half, margin, phase, compactShore || options.landform === "mountains", valley ? floorAt : undefined);
        if (!sites.length && valley && (waterOptions.rivers || waterOptions.lakes)) {
          yield* settlementCandidates(half, margin, phase, true, north => {
            const [west, east] = floorAt(north);
            return [west - core, east + core];
          });
        }
      };
      const consider = (center: Point, bonus: number): void => {
        if (land.river(...center) < riverGap || land.floods(...center) ||
            land.lake(...center) < gap + SETTLEMENT_WATER_GAP.lake) return;
        const site = scoreSettlementSite(land, center, request);
        if (!site) return;
        // Reserve contiguous, street-accessible land before committing a City node to the network.
        if (settlement.type === "city" && (site.suitableShare < .7 || site.widthM < core
          || (valley && site.flatShare < .5) || Math.max(Math.abs(center[0]), Math.abs(center[1])) + core > half)) return;
        // On an island a broad summit can look more accessible than the
        // lower shore. Keep the low-ground preference at the scale of the
        // local access score: six points over 12 m on a 1 km island.
        if (island?.reliefForm) site.score -= land.height(...center) / 2 * worldExtent("1km") / extent;
        site.score += bonus;
        sites.push(site);
      };
      // On a road first; its centre stays out of the edge band and its core on the map.
      const reach = half - Math.max(core + 10, network.band);
      for (const { at: [x, z], roadClass } of networkSites(graph)) {
        if (Math.abs(x) <= reach && Math.abs(z) <= reach) consider([round(x), round(z)], SITE_ON_ROAD[settlement.type][roadClass]);
      }
      const toRoad = roadDistance(graph);
      for (const center of candidates()) {
        const off = toRoad(center);
        // Closer than this it would move onto the road, which is tried above.
        if (off <= NODE_REACH) continue;
        consider(center, -(off < core ? SITE_OFF_ROAD.beside : SITE_OFF_ROAD.base) - off * SITE_OFF_ROAD.perMetre);
      }
      if (!sites.length) {
        const reason = settlement.type === "city"
          ? "not enough connected buildable land clear of water and map edges" + (valley ? " on a broad valley floor" : "")
          : "no room left on this map";
        notes.push(`settlement ${index + 1} (${settlement.type}): ${reason}; left out`);
        return;
      }
      const id = `settlement-${index + 1}`;
      // The best site a road can reach; water can cut off the very best one.
      sites.sort((a, b) => b.score - a.score);
      let joined: ReturnType<typeof joinSettlement> = null;
      for (let i = 0; i < sites.length && !joined; i++) {
        joined = joinSettlement(graph, { id, at: sites[i]!.center, ...SETTLEMENT_ROADS[settlement.type], ...(hillside ? { approach: core + 60 } : {}) }, open);
        if (settlement.type === "city" && joined && joined.graph.edges.filter(e => e.from === id || e.to === id).length < 2) joined = null;
      }
      if (!joined && settlement.type === "city") {
        notes.push(`settlement ${index + 1} (city): two road approaches required; left out`);
        return;
      }
      if (joined) graph = joined.graph;
      else notes.push(`settlement ${index + 1} (${settlement.type}): no road can reach it`);
      const center = joined?.at ?? sites[0]!.center;
      neighbours.push({ center, radius: spacingRadius });
      placed.push({ id, at: metric(center), type: settlement.type, population, radius, ...(settlement.layout ? { layout: settlement.layout } : {}) });
    });
  }

  let ways: PathGraph = graph;
  if (options.paths ?? options.terrainVersion === 3) {
    // A walker goes down to the water itself, without the roads' setback.
    const { shore: _, ...dry } = land;
    const request = {
      bounds, band: network.band, graph, rivers, lakes: terrain.lakes, landform: options.landform, seed: options.seed,
      land: { ...dry, height, ...(terrain.ocean ? { shore: terrain.ocean.distance } : {}) },
      settlements: placed.map(entry => ({ at: metric(entry.at), core: planningCore(entry) })),
      ...(options.cover ? { cover: options.cover } : {}),
    };
    const landmarks = planLandmarks(request);
    const planned = planPathNetwork({ ...request, landmarks, limits: resolveRoadClass(null, "path") });
    ways = planned.graph;
    notes.push(...planned.notes);
    brief.landmarks = landmarks.map(({ id, kind, at }) => ({ id, role: NATURAL_LANDMARK + kind, at: metric(at) }));
  }

  brief.settlements = placed.map((entry) => ({ id: entry.id, type: entry.type, center: entry.at, radius: entry.radius, population: entry.population, ...(entry.layout ? { layout: entry.layout } : {}) }));
  const degree = (id: string): number => ways.edges.filter(edge => edge.from === id || edge.to === id).length;
  brief.roads = {
    nodes: ways.nodes.map(({ id, at }) => ({ id, at: metric(at), kind: degree(id) > 1 ? "junction" : "end" })),
    edges: ways.edges.map(({ id, from, to, roadClass, guide }) => ({ id, from, to, roadClass, ...(guide.length ? { corridor: guide.map(metric) } : {}) })),
  };
  return { brief, notes };
}
