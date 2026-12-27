// Ported from Forge WebGL tools/world/worldBriefBuild.ts (buildWorldFromBrief: terrain, paint, pads, stages, bake, placements) @ forge-webgl-final (04b5fb23); docs/PORT_LOG.md §2.
/**
 * Builds a world from a brief, in memory (docs/world-builder/WORLD_BRIEF.md in
 * Forge WebGL). The order and every number are Forge's, but for the geology:
 *
 * brief → recipe plan → valley ground and water beds (`briefTerrain.ts`) →
 * geology's benches, gullies and erosion (`geologyLandforms.ts`) → paint (a
 * ground cover, or the pilot's temporary paint) → level ground under the
 * landmarks → World Builder stages (roads, then the settlement chain: sites,
 * streets, parcels, land use, buildings) → road and street splines, then
 * building pads, baked into the terrain → erosion's paint, where none of them
 * moved the ground (`erosionPaint.ts`) → stages that follow the finished ground
 * (footpaths, street furniture, fences) → placements.
 * Geology v2 and later also author a visual transition on the cover's rock layer.
 *
 * Boundary (plan 2b, user decisions 2026-11-12): the stages run through
 * `stageRun.ts` (Forge's Stage Runner is not ported); the level and its files
 * are written by `worldLevel.ts` and `tools/world`, not by Forge's save
 * validators. The terrain carries water beds and splines, and `worldLevel.ts`
 * places Lake / River / Ocean actors. `deferred` lists cover plants without a foliage type
 * (5d step 8: the others become the terrain's `forge.landscapeFoliage` rules;
 * the pilot's plants name Forge assets and wait). The greybox light
 * and sky are written by `worldLevel.ts` (Forge's look, the user's to set). A
 * model row whose file is not an
 * asset of the project becomes a role-coloured placeholder (Forge refused the
 * build): placeholders first.
 *
 * Pure and deterministic.
 */
import { isId, type AssetId } from "../../../core/index.ts";
import { settlementLandform } from "../settlementLayout.ts";
import type { LayoutPlacement } from "../../forgeImport/placementSource.ts";
import { shapeAssetId } from "../../forgeImport/primitiveIds.ts";
import { normalizeWorldTerrain } from "../../terrain/terrainDefinition.ts";
import { applyTerrainUndoPatches, createTerrainEditWorld, quantizeTerrainWeights, type TerrainUndoPatch } from "../../terrain/terrainEdit.ts";
import { GEOLOGY_FORMATION_KINDS, formationBounds, type GeologyFormationKind } from "../../terrain/terrainGeology.ts";
import { encodeTerrainGlobalMap } from "../../terrain/terrainGlobalMapFile.ts";
import { terrainHeightAt } from "../../terrain/terrainHeightQuery.ts";
import type { RiverGround, RiverPaintLayers } from "../../terrain/riverGround.ts";
import { bakeRiverGround } from "./bakeRiverGround.ts";
import { paintRiverBed } from "./paintRiverBed.ts";
import { RIVER_GRAVEL_LAYER, riverPebbleRules } from "../riverPaint.ts";
import { createRoadGroundCapture, type RoadGround } from "../../terrain/roadGround.ts";
import { createTerrainPadPatches, padWeight, type TerrainPad } from "../../terrain/terrainPads.ts";
import { buildTerrainGlobalAttributes, worldTerrainRenderSource } from "../../terrain/terrainRenderSource.ts";
import { createTerrainSplinePatches } from "../../terrain/terrainSplines.ts";
import { encodeTerrainTile } from "../../terrain/terrainTileCodec.ts";
import {
  createFlatTerrainTile,
  terrainTileHeightRange,
  type TerrainTileData,
  type TerrainSpline,
  type WorldTerrainDef,
  type WorldTerrainSpline,
} from "../../terrain/terrainTypes.ts";
import { createFlatWorldTerrain, WORLD_TERRAIN_BUILD_MAX_VERTICES } from "../../terrain/worldTerrainCreate.ts";
import { createBriefTerrain, naturalLandscape, type BriefTerrain } from "../briefTerrain.ts";
import { createErosionPaint } from "../erosionPaint.ts";
import { FORMATION_FRONT, formationCorners, formationFootprint, formationPoint, planFormations, seatFormations } from "../geologyFormations.ts";
import { shelfSoilLine } from "../geologyFormationGeometry.ts";
import { buildBeach, type BeachInstances } from "./beach.ts";
import type { TerrainPass } from "../naturalCover.ts";
import { HILLS_MATERIALS, naturalTerrainPass } from "../naturalTerrain.ts";
import { smoothstep } from "../geologyLandformMath.ts";
import { createGeologyPaint, planTerrainGeology } from "../geologySurface.ts";
import { shapeBriefTerrain } from "../geologyLandforms.ts";
import type { GeologyProfile } from "../geologyProfile.ts";
import { createTerrainSurfaceQuery } from "../../terrain/terrainSurface.ts";
import { PAD_FALLOFF } from "../buildings.ts";
import {
  coverDensity,
  coverPaint,
  groundCoverForTerrain,
  coverPlantRules,
  coverRockCounts,
  coverSnowLine,
  openGroundSoilTransfer,
  type CoverDensities,
  type CoverPlantRule,
  type GroundCover,
  LAKE_ECOSYSTEM_SHORE_WIDTH,
  RIVER_ECOSYSTEM_BANK_WIDTH,
} from "../groundCover.ts";
import { stablePick, type GeneratedSources } from "../generatedModels.ts";
import { insidePolygon } from "../field.ts";
import { oceanLandDistance, worldOceanGridFits } from "../island.ts";
import type { WorldPoint } from "../normalize.ts";
import type { WorldRecipe } from "../recipe.ts";
import type { RegionProfile } from "../regionProfile.ts";
import { resolveGroundRoad } from "../roadClass.ts";
import { foliageObstacleQuery } from "../../foliage/foliageObstacles.ts";
import { roadStructureFootprints } from "../../terrain/roadStructureClearance.ts";
import { planRoadSlopes } from "../slopePaint.ts";
import { withRoadStructures } from "../roadStructures.ts";
import { withTrailSteps } from "../trailSteps.ts";
import { createGeologySampler } from "../../terrain/terrainGeology.ts";
import { withRoadDitches } from "../roadDitches.ts";
import { groundRoads } from "../groundRoads.ts";
import { withAccessRoads, withRoadConditions } from "../roadCare.ts";
import { deckWarnings, groundMargins, roadHold, worldRoadOrder } from "../roadSections.ts";
import { ROCK_TOPS } from "../rockFamilies.ts";
import type { StageLayout, StageTerrain, WorldStage } from "../stage.ts";
import { checkSettlements } from "../sceneCheck.ts";
import { buildingsStage } from "../stages/buildings.ts";
import { fencesStage } from "../stages/fences.ts";
import { footpathsStage } from "../stages/footpaths.ts";
import { furnitureColor, furnitureStage } from "../stages/furniture.ts";
import { landUseStage } from "../stages/landUse.ts";
import { parcelsStage } from "../stages/parcels.ts";
import { createStairCutPatches } from "../stairCuts.ts";
import { builtRoadNetwork, type BuiltRoadNetwork, type RoadMeasurements } from "../stages/builtRoadNetwork.ts";
import { fitDecks, roadsStage } from "../stages/roads.ts";
import { settlementSitesStage } from "../stages/settlementSites.ts";
import { streetsStage } from "../stages/streets.ts";
import { ROAD_CLASSES } from "../vocabulary.ts";
import {
  briefElevationToWorld,
  briefToWorld,
  briefWorldBounds,
  GROUND_VEGETATION_FACTORS,
  NATURAL_LANDMARK,
  worldBriefRecipe,
  type BriefModel,
  type WorldBrief,
  type WorldBuildStep,
} from "../worldBrief.ts";
import { HILLSIDE_FIELDS_ID, hillsideFields } from "./hillsideFields.ts";
import { clearLayer, lotClearingSources } from "./lotClearing.ts";
import { settlementTrees } from "./settlementTrees.ts";
import { formationObstacles } from "./formationObstacles.ts";
import { buildGeologyAnalysis } from "./geologyAnalysis.ts";
import { paintRiverFaces, paintRiverFalls, planRiverFallRocks, riverFallFace, riverFallRockTouches, riverFallSites } from "./riverFallRocks.ts";
import { applyStageRun, runStage, type StageRun } from "./stageRun.ts";
import { planTrackRocks } from "./trackRocks.ts";
import {
  briefClearings,
  paintWeights,
  PILOT_TUNING,
  rockBlocked,
  scatterOutcrops,
  scatterRocks,
  seatedRockHeight,
  waterSpline,
  yardFences,
  type ScatterPlacement,
} from "./temporarySteps.ts";

/**
 * World Builder stages the build applies before the ground is finished, in
 * order. Terrain and water are built before them (`briefTerrain.ts`); their
 * road and street splines and building pads are baked after them.
 */
export const WORLD_BRIEF_STAGES: readonly WorldStage[] = [
  roadsStage, settlementSitesStage, streetsStage, parcelsStage, landUseStage, buildingsStage,
];
/** Role of the parcels stage's ground plates (`stages/parcels.ts`). */
const PARCEL_MARKER_ROLE = "marker.parcel";

/** Stages that stand their objects on the finished ground, run after the bake; a footpath's paint follows its stage. */
export const WORLD_BRIEF_GROUND_STAGES: readonly WorldStage[] = [footpathsStage, furnitureStage, fencesStage];

/** The placeholder a model row without a project asset becomes. */
export const PLACEHOLDER_ASSET_ID = shapeAssetId("cube");

/** Rock under a formation. From geology 5 only on the coast: inland the turf goes on under it (user decision 2026-12-16). */
const FORMATION_PAINT: Record<GeologyFormationKind, { rear: number; side: number; front: number; fade: number }> = {
  cliff: { rear: 1.5, side: 0, front: 0.4, fade: 1 },
  outcrop: { rear: 1, side: 0.6, front: 0, fade: 0.8 },
  shelf: { rear: 0, side: 0, front: FORMATION_FRONT, fade: 0.8 },
  ledge: { rear: 0.9, side: 1, front: -0.4, fade: 0.6 },
};

/**
 * How far an inland piece (geology v5) leaves its planned seat: metres up or down, metres along its front, degrees of turn.
 * Pieces on one level share planes, which flicker where they overlap and read as a wall.
 */
const FORMATION_SCATTER: Record<GeologyFormationKind, { level: readonly [number, number]; front: readonly [number, number]; turn: number }> = {
  cliff: { level: [-1.1, 0.5], front: [-0.7, 0.6], turn: 9 },
  outcrop: { level: [-0.5, 0.4], front: [-0.4, 0.3], turn: 16 },
  shelf: { level: [-0.2, 0.15], front: [-0.3, 0.2], turn: 3 },
  ledge: { level: [-0.3, 0.2], front: [-0.3, 0.2], turn: 8 },
};

const TALUS: Record<GeologyFormationKind, readonly [first: number, second: number]> = {
  cliff: [0.45, 0.8], outcrop: [0.45, 1], shelf: [0.6, 0.8], ledge: [0.75, 1],
};

export interface WorldBuildInput {
  brief: WorldBrief;
  /** The brief's region profile, loaded; null when it names none. */
  profile: RegionProfile | null;
  /** Asset id of a model row's `file` (an asset id, or an asset index file label), or null when it is not an asset of the project. */
  assetIdForFile: (file: string) => string | null;
  /** A recipe's output, for `generated` model rows and cover plants; without it they have none. */
  generated?: GeneratedSources;
  /** The brief's ground cover, loaded; null (or absent) when it names none: the pilot's paint. */
  cover?: GroundCover | null;
  geologyProfile?: GeologyProfile | undefined;
  /** Foliage types of the loose stones on a version 2 river's gravel (`RIVER_PEBBLES`); none: painted gravel only. */
  riverPebbles?: readonly AssetId[] | undefined;
  /** In-memory comparison only. Never read from or saved in a world brief. */
  terrainExperiment?: TerrainPass | undefined;
  /** Optional comparison probe. Consume in bake order, before the patches are applied. */
  onRoadBake?: ((road: WorldTerrainSpline, patches: readonly TerrainUndoPatch[]) => void) | undefined;
  /** Told as each build step starts (`WORLD_BUILD_STEPS`); it only reports, the build does not wait. */
  onProgress?: ((step: WorldBuildStep) => void) | undefined;
}

/** One placement group: a model asset id, a `plant:<family>#<prototype>`, or a `shape:<type>` placeholder. */
export interface WorldPlacementGroup {
  assetId: string;
  placements: LayoutPlacement[];
}

export interface WorldBuild {
  /** The terrain definition, normalised as it is saved. */
  def: WorldTerrainDef;
  tiles: ReadonlyMap<string, TerrainTileData>;
  /** Encoded tiles by key, and the global map. */
  tileBytes: Map<string, Uint8Array>;
  globalBytes: Uint8Array;
  geologyAnalysisBytes?: Uint8Array;
  riverGround?: RiverGround;
  roadGround?: { readonly ground: RoadGround; readonly layer: string };
  /** Every placement of the level, by asset; placeholders under `shape:<type>`. */
  groups: WorldPlacementGroup[];
  /** Plant rules of the ground cover, on the terrain's paint layers. */
  foliage: CoverPlantRule[];
  beach?: BeachInstances;
  /** World position of the Player Start, or null. */
  playerStart: [number, number, number] | null;
  /** The recipe after the stages, `generatedBy` included (the level writer moves it onto the objects). */
  recipe: WorldRecipe;
  stages: StageRun[];
  roadNetwork: BuiltRoadNetwork;
  settlements: ReturnType<typeof checkSettlements>;
  /** Valley ground and water courses (`briefTerrain.ts`). */
  ground: BriefTerrain;
  ocean?: { readonly openEdges: readonly string[]; readonly offshoreDepth: number; readonly seed: number };
  /** Height of each landmark's level ground, by id. */
  padHeights: Record<string, number>;
  sampleHeight: (x: number, z: number) => number | null;
  warnings: string[];
  /** Brief fields read but not built yet. */
  deferred: string[];
  /** Generated families in this world the user has not approved: `Broadleaf (changed)`. */
  review: string[];
  /** The ecosystem every lake gets (PLE-08): the brief's or the cover's profile, the world seed; null for none. */
  lakeEcosystem?: { profile: AssetId; shoreWidth: number; seed: number } | null;
  /** What every river with bars and cut banks gets; null: none. */
  riverEcosystem?: { profile: AssetId; bankWidth: number; seed: number } | null;
}

/** Millimetres, as the editor saves positions. */
function savedCoordinate(value: number): number {
  return Number(value.toFixed(3));
}

function title(id: string): string {
  return id.charAt(0).toUpperCase() + id.slice(1);
}

/**
 * Model rows by role and variant; the first row of a role without a variant is
 * its default (generated ones share the placements: a settlement's trees are of several species). A row whose file is not an asset, or whose recipe has no usable
 * output, gives the placeholder; a generated row stands for its prototypes.
 */
function modelResolver(models: readonly BriefModel[], assetIdForFile: (file: string) => string | null, generated: GeneratedSources) {
  const missing: string[] = [], unbuilt: string[] = [], rejected: string[] = [];
  const label = (model: BriefModel, what: string): string => `${model.role}${model.variant ? ` (${model.variant})` : ""}: ${what}`;
  const ids = new Map<BriefModel, readonly string[]>(models.map((model) => {
    if (model.source !== "generated") {
      const assetId = assetIdForFile(model.file);
      if (!assetId) missing.push(label(model, model.file));
      return [model, [assetId ?? PLACEHOLDER_ASSET_ID]];
    }
    const source = generated(model.recipe);
    if (!source || source.state !== "built") (source?.state === "rejected" ? rejected : unbuilt).push(label(model, source?.name ?? model.recipe));
    return [model, source?.state === "built" ? source.placements : [PLACEHOLDER_ASSET_ID]];
  }));
  return {
    missing, unbuilt, rejected,
    /** Asset id for a role; `pick` 0..1 chooses among several models. Null when the role has no row. */
    assetId(role: string, variant: string | null, pick = 0): string | null {
      const rows = models.filter((model) => model.role === role && (variant === null || model.variant === variant));
      if (rows.length === 0) return null;
      const at = <T>(list: readonly T[], share: number): T => list[Math.min(list.length - 1, Math.floor(share * list.length))]!;
      if (variant !== null) return at(rows.flatMap((row) => ids.get(row)!), pick);
      const first = rows.find((row) => row.variant === undefined) ?? rows[0]!;
      const shared = first.source === "generated" ? rows.filter((row) => row.source === "generated" && row.variant === first.variant) : [first];
      // The row, then (from what is left of the pick) its prototype.
      return at(ids.get(at(shared, pick))!, (pick * shared.length) % 1);
    },
  };
}

/** The recipes a brief and its cover name. */
export function worldRecipes(brief: WorldBrief, cover: GroundCover | null, geologyProfile?: GeologyProfile): AssetId[] {
  const formations = (brief.geology?.generatorVersion ?? 0) >= 4 ? geologyProfile?.formations : undefined;
  return [...new Set([
    ...brief.models.flatMap((model) => (model.source === "generated" ? [model.recipe] : [])),
    ...(cover?.plants ?? []).flatMap((plant) => (plant.recipe ? [plant.recipe] : [])),
    ...Object.values(formations?.models ?? {}).flat(),
  ])];
}

/** Families the world was built with although the user has not approved them, when the project has a page. */
function reviewOf(recipes: AssetId[], generated: GeneratedSources): string[] {
  return recipes.flatMap((recipe) => {
    const source = generated(recipe);
    return source?.state === "built" && (source.approval === "pending" || source.approval === "changed") ? [`${source.name} (${source.approval})`] : [];
  });
}

function writeWeights(tile: TerrainTileData, index: number, weights: number[] | Uint8Array): void {
  const bytes = weights instanceof Uint8Array ? weights : quantizeTerrainWeights(weights);
  bytes.forEach((weight, layer) => {
    tile.weights[Math.floor(layer / 4) * tile.size * tile.size * 4 + index * 4 + layer % 4] = weight;
  });
}

/** Exchange grass and soil after road/pad painting so their blend and the plant masks stay coherent. */
function applyNaturalSoil(tile: TerrainTileData, transfers: Float32Array, surface: NonNullable<ReturnType<typeof openGroundSoilTransfer>>): void {
  const offset = (layer: number) => Math.floor(layer / 4) * tile.size * tile.size * 4 + layer % 4;
  const open = offset(surface.open), soil = offset(surface.soil);
  const grass = surface.grass.map(offset);
  for (const [index, transfer] of transfers.entries()) {
    if (transfer === 0) continue;
    const vertex = index * 4;
    const grassBytes = grass.reduce((sum, layer) => sum + tile.weights[layer + vertex]!, 0);
    const oldGrass = tile.weights[open + vertex]!, oldSoil = tile.weights[soil + vertex]!;
    const shift = Math.max(-oldSoil, Math.min(oldGrass, Math.round(grassBytes * transfer)));
    tile.weights[open + vertex] = oldGrass - shift;
    tile.weights[soil + vertex] = oldSoil + shift;
  }
}

function applyErosionPaint(
  def: WorldTerrainDef, tiles: ReadonlyMap<string, TerrainTileData>, ground: BriefTerrain, cover: GroundCover | null,
  slopeAt: (gi: number, gj: number) => number,
): void {
  const { erosion } = ground;
  if (!erosion) return;
  const paint = createErosionPaint(cover, def.geology!.erosion!.talus);
  if (!paint) return;
  const { origin, spacing, tileQuads } = def;
  const bytes = new Uint8Array(def.layers.length);
  for (const tile of tiles.values()) {
    const offsets = def.layers.map((_, layer) => Math.floor(layer / 4) * tile.size * tile.size * 4 + layer % 4);
    for (let j = 0; j < tile.size; j += 1) {
      const z = origin[2] + (tile.z * tileQuads + j) * spacing;
      for (let i = 0; i < tile.size; i += 1) {
        const x = origin[0] + (tile.x * tileQuads + i) * spacing;
        const change = erosion(x, z);
        if (change === 0) continue;
        const index = j * tile.size + i;
        const cutOrFill = Math.abs(tile.heights[index]! - Math.fround(ground.height(x, z)));
        const remaining = change * (1 - smoothstep(cutOrFill / 0.5));
        if (remaining === 0) continue;
        for (let layer = 0; layer < bytes.length; layer += 1) bytes[layer] = tile.weights[index * 4 + offsets[layer]!]!;
        paint(bytes, remaining, slopeAt(tile.x * tileQuads + i, tile.z * tileQuads + j));
        writeWeights(tile, index, bytes);
      }
    }
  }
}

/**
 * Paints the settlement ground under every pad with `PILOT_TUNING.padPaint`
 * (inside the pad, easing out beyond it), blended over the paint already there.
 * Plants grow from the paint, so none stands in a building or its yard.
 */
function paintPads(def: WorldTerrainDef, tiles: ReadonlyMap<string, TerrainTileData>, pads: readonly TerrainPad[], layerId: string, fade = PILOT_TUNING.padPaint.fade): void {
  const layer = def.layers.findIndex((entry) => entry.id === layerId);
  if (layer < 0) return;
  const quads = def.tileQuads;
  for (const pad of pads) {
    const shape: TerrainPad = { polygon: pad.polygon, height: pad.height, falloff: fade };
    const xs = pad.polygon.map(([x]) => x);
    const zs = pad.polygon.map(([, z]) => z);
    const [minI, maxI] = [Math.floor((Math.min(...xs) - fade - def.origin[0]) / def.spacing), Math.ceil((Math.max(...xs) + fade - def.origin[0]) / def.spacing)];
    const [minJ, maxJ] = [Math.floor((Math.min(...zs) - fade - def.origin[2]) / def.spacing), Math.ceil((Math.max(...zs) + fade - def.origin[2]) / def.spacing)];
    for (const tile of tiles.values()) {
      const [baseI, baseJ] = [tile.x * quads, tile.z * quads];
      for (let j = Math.max(minJ, baseJ); j <= Math.min(maxJ, baseJ + quads); j += 1) {
        for (let i = Math.max(minI, baseI); i <= Math.min(maxI, baseI + quads); i += 1) {
          const weight = padWeight(shape, def.origin[0] + i * def.spacing, def.origin[2] + j * def.spacing);
          if (weight <= 0) continue;
          const index = (j - baseJ) * tile.size + (i - baseI);
          const current = Array.from({ length: tile.layerCount }, (_, k) =>
            tile.weights[Math.floor(k / 4) * tile.size * tile.size * 4 + index * 4 + k % 4]! / 255);
          writeWeights(tile, index, current.map((value, k) => value * (1 - weight) + (k === layer ? weight : 0)));
        }
      }
    }
  }
}

export function buildWorldFromBrief(input: WorldBuildInput): WorldBuild {
  const { brief, profile } = input;
  const progress = input.onProgress ?? (() => undefined);
  progress("terrain");
  const warnings: string[] = [];
  const deferred: string[] = [];
  const generated = input.generated ?? (() => null);
  const models = modelResolver(brief.models, input.assetIdForFile, generated);
  const bounds = briefWorldBounds(brief);
  const landscape = naturalLandscape(brief);
  const base = createBriefTerrain(landscape);
  const geology = planTerrainGeology(landscape, base, input.geologyProfile);
  const shaped = shapeBriefTerrain(landscape, base, geology);
  const pass = naturalTerrainPass(brief, input.geologyProfile) ?? input.terrainExperiment;
  const ground = pass && geology ? pass.shape(landscape, shaped, geology) : shaped;
  const formationPlan = geology && geology.selection.generatorVersion >= 4
    ? planFormations(brief, ground, geology, input.geologyProfile!) : [];
  const riverPaint = ground.courses.some(({ shape }) => shape);
  const palette = input.cover && riverPaint ? { ...input.cover, layers: [...input.cover.layers, RIVER_GRAVEL_LAYER] } : input.cover;
  const cover = palette ? groundCoverForTerrain(palette, !!ground.ocean) : null;
  const riverEcosystem = briefRiverEcosystem(brief, cover);
  if (brief.cover && !cover) throw new Error(`the brief names ground cover ${brief.cover.file}; load it into the build input`);
  const densities: CoverDensities = {
    forest: coverDensity(brief.cover?.forest), rocks: coverDensity(brief.cover?.rocks), fields: coverDensity(brief.cover?.fields),
    groundVegetation: brief.cover?.groundVegetationFactor
      ?? (brief.cover?.groundVegetation ? GROUND_VEGETATION_FACTORS[brief.cover.groundVegetation] : undefined),
    meadowBase: brief.cover?.meadowBaseFactor,
  };
  const waterIds = new Set(ground.courses.map((course) => course.id));

  // Terrain: tiles cover the area, centred on it.
  const { terrain } = brief;
  const tileSpan = terrain.tileQuads * terrain.spacing;
  const tilesX = Math.ceil((bounds.max[0] - bounds.min[0]) / tileSpan - 1e-9);
  const tilesZ = Math.ceil((bounds.max[1] - bounds.min[1]) / tileSpan - 1e-9);
  if (brief.ocean && !worldOceanGridFits(tilesX * terrain.tileQuads, tilesZ * terrain.tileQuads, terrain.coast ? "coast" : "island")) {
    throw new Error("Ocean terrain exceeds the preparation grid limit");
  }
  const created = createFlatWorldTerrain({
    name: terrain.name, tilesX, tilesZ, tileQuads: terrain.tileQuads, spacing: terrain.spacing, baseHeight: 0, maxVertices: WORLD_TERRAIN_BUILD_MAX_VERTICES,
    heightMin: briefElevationToWorld(brief, terrain.heightRange[0]), heightMax: briefElevationToWorld(brief, terrain.heightRange[1]),
  });
  const def = created.def;
  if (geology) def.geology = geology;
  if (profile?.structures) def.roadStructures = profile.structures;
  def.origin = [
    def.origin[0] + (bounds.min[0] + bounds.max[0]) / 2,
    def.origin[1],
    def.origin[2] + (bounds.min[1] + bounds.max[1]) / 2,
  ];
  const edgeCover = (brief.geology?.generatorVersion ?? 1) >= 2 ? cover : null;
  const naturalSoil = edgeCover ? openGroundSoilTransfer(edgeCover, brief) : null;
  const soil = edgeCover && ((naturalSoil && edgeCover.layers[naturalSoil.soil]?.id)
    || edgeCover.layers.find((layer) => layer.id === edgeCover.roles.pad)?.id);
  // A new world's grass has a pattern, and its bare soil breaks through it instead of tinting it.
  const patterned = brief.riverBeds === 2 && !!cover?.layers.some(({ turf }) => turf);
  def.layers = cover?.layers.map(({ forestFloorPatches, turf, ...layer }) => {
    // Current covers supply their own surfaces. Keep the hills rock until its replacement is ready.
    const hillsMaterial = brief.naturalHills || (brief.terrainVersion === 3 && layer.id === "rock")
      ? HILLS_MATERIALS.get(layer.id) : undefined;
    return {
      ...layer,
      ...(hillsMaterial ? { material: hillsMaterial } : {}),
      ...(forestFloorPatches ? { forestFloorPatchSeed: brief.seed } : {}),
      ...(patterned && turf ? { turf: { seed: brief.seed, ...turf } } : {}),
      ...(patterned && layer.id === cover.roles.pad ? { transition: { amount: 0.8, scale: 1.4, edgeWidth: 0 } } : {}),
      ...(layer.id === edgeCover?.roles.rock ? { transition: {
        amount: 0.75, scale: 6, ...(soil && soil !== layer.id ? { edgeLayer: soil } : {}), edgeWidth: 0.6,
      } } : {}),
    };
  }) ?? structuredClone([...PILOT_TUNING.layers, ...(ground.ocean ? [PILOT_TUNING.beach] : []), ...(riverPaint ? [RIVER_GRAVEL_LAYER] : [])]);
  const size = terrain.tileQuads + 1;
  const tiles = def.tiles.map(({ key }) => {
    const { x, z } = created.tiles.get(key)!;
    const tile = createFlatTerrainTile(def, x, z);
    for (let j = 0; j < size; j += 1) {
      for (let i = 0; i < size; i += 1) {
        const worldX = def.origin[0] + (tile.x * terrain.tileQuads + i) * terrain.spacing;
        const worldZ = def.origin[2] + (tile.z * terrain.tileQuads + j) * terrain.spacing;
        tile.heights[j * size + i] = ground.height(worldX, worldZ);
      }
    }
    return tile;
  });
  // Paint once every height is known: the slope reads the neighbours, across tile edges too.
  progress("paint");
  const soilSurface = cover && !geology ? openGroundSoilTransfer(cover, brief) : null;
  const soilTransfers = new Map<string, Float32Array>();
  const weights = geology ? null : cover
    ? coverPaint(cover, brief, ground, densities, {
      deferNaturalSoil: true,
      clearings: briefClearings(brief).map(([x, z]) => [x, z, PILOT_TUNING.clearingRadius] as const),
      snowLine: coverSnowLine(cover, tiles.flatMap((tile) => Array.from(tile.heights.filter((_, k) => k % 7 === 0)))),
    })
    : paintWeights(brief, ground);
  const byKey: ReadonlyMap<string, TerrainTileData> = new Map(tiles.map((tile) => [`${tile.x}_${tile.z}`, tile]));
  const [lastI, lastJ] = [tilesX * terrain.tileQuads, tilesZ * terrain.tileQuads];
  const gridHeight = (gi: number, gj: number, from = byKey): number => {
    const [ci, cj] = [Math.min(lastI, Math.max(0, gi)), Math.min(lastJ, Math.max(0, gj))];
    const [tx, tz] = [Math.min(tilesX - 1, Math.floor(ci / terrain.tileQuads)), Math.min(tilesZ - 1, Math.floor(cj / terrain.tileQuads))];
    const tile = from.get(`${tx}_${tz}`)!;
    return tile.heights[(cj - tz * terrain.tileQuads) * size + (ci - tx * terrain.tileQuads)]!;
  };
  const gridSlope = (gi: number, gj: number, from = byKey): number =>
    Math.atan(Math.hypot(gridHeight(gi + 1, gj, from) - gridHeight(gi - 1, gj, from), gridHeight(gi, gj + 1, from) - gridHeight(gi, gj - 1, from))
      / (2 * terrain.spacing)) * 180 / Math.PI;
  const geologyPaint = geology ? createGeologyPaint(brief, ground, cover, geology, { readHeight: gridHeight, deferErosion: true }) : null;
  // With the pilot layers and no inland water or geology, a submerged island
  // vertex is pure beach. Reuse its bytes without another polygon query.
  const seabed = terrain.island?.reliefForm && !terrain.island.headland && !cover && !geology && !brief.water.length && ground.ocean?.surfaceLevel === 0
    ? quantizeTerrainWeights(def.layers.map(layer => layer.id === PILOT_TUNING.beach.id ? 1 : 0)) : null;
  for (const [key, tile] of byKey) {
    const transfers = soilSurface ? new Float32Array(size * size) : null;
    for (let j = 0; j < size; j += 1) {
      for (let i = 0; i < size; i += 1) {
        const [gi, gj] = [tile.x * terrain.tileQuads + i, tile.z * terrain.tileQuads + j];
        const vertex = j * size + i;
        if (seabed && tile.heights[vertex]! < 0) {
          writeWeights(tile, vertex, seabed);
          continue;
        }
        if (geologyPaint) {
          writeWeights(tile, vertex, geologyPaint.atVertex(gi, gj));
          continue;
        }
        const slope = gridSlope(gi, gj);
        const x = def.origin[0] + gi * terrain.spacing, z = def.origin[2] + gj * terrain.spacing;
        const paint = weights!(x, z, slope, tile.heights[vertex]!);
        if (soilSurface && transfers) {
          // Road and pad painting attenuate the open ground. Store the transfer
          // relative to its grass so it fades out along those painted edges.
          const grass = soilSurface.grass.reduce((sum, layer) => sum + paint[layer]!, 0);
          if (grass > 0) transfers[vertex] = soilSurface.at(x, z, slope, paint) / grass;
        }
        writeWeights(tile, vertex, paint);
      }
    }
    if (transfers) soilTransfers.set(key, transfers);
  }
  const world = createTerrainEditWorld(def, tiles);
  const landform = settlementLandform(brief);
  const sampleHeight = (x: number, z: number): number | null => terrainHeightAt(def, world, x, z);

  // Level ground first, so a road ends on what it will meet.
  const padHeights: Record<string, number> = {};
  const pads: TerrainPad[] = [];
  for (const landmark of brief.landmarks) {
    if (!landmark.pad) continue;
    const [cx, cz] = briefToWorld(brief, landmark.at);
    const height = Number(ground.height(cx, cz).toFixed(2));
    const [halfX, halfZ] = [landmark.pad.size[0] / 2, landmark.pad.size[1] / 2];
    padHeights[landmark.id] = height;
    pads.push({
      polygon: [[cx - halfX, cz - halfZ], [cx + halfX, cz - halfZ], [cx + halfX, cz + halfZ], [cx - halfX, cz + halfZ]],
      height,
      falloff: landmark.pad.falloff,
    });
  }
  // Bakes over a large world can be more than one editor transaction allows: `split` prepares them in pieces, with the same result.
  if (pads.length) applyTerrainUndoPatches(world, createTerrainPadPatches(world, pads, { split: true }));

  // Stages: each sees the recipe, the placements and the splines the previous one left.
  def.splines = ground.courses.map(waterSpline);
  let recipe = worldBriefRecipe(brief);
  const reserves = (modules: typeof formationPlan) => modules.map((module) =>
    ({ id: module.id, kind: `geology.${module.kind}`, ...formationBounds(formationFootprint(module), 2) }));
  pass?.orient?.(formationPlan, sampleHeight);
  recipe.protectedRegions.push(...reserves(formationPlan));
  const layoutForStages: StageLayout = { instances: [] };
  const stages: StageRun[] = [];
  let roadNetwork!: BuiltRoadNetwork;
  const roadLayer = cover?.roles.road ?? PILOT_TUNING.roadLayer;
  const measurements: RoadMeasurements = { profiles: new Map(), omitted: new Map() };
  const stageTerrainNow = (): StageTerrain => ({
    id: terrain.id,
    min: [def.origin[0], def.origin[2]],
    max: [def.origin[0] + tilesX * tileSpan, def.origin[2] + tilesZ * tileSpan],
    spacing: terrain.spacing,
    layers: def.layers.map(({ id, name }) => ({ id, name })),
    roadLayer,
    splines: def.splines ?? [],
    locked: false,
  });
  // From terrain version 3 on, roads are read by their cross-section and share their ground where they meet.
  const roadSections = brief.terrainVersion === 3;
  const runStages = (list: readonly WorldStage[]): void => {
    for (const stage of list) {
      const stageTerrain = stageTerrainNow();
      const stageInput = { recipe, landform, preparedCores: !!brief.terrain.relief, roadSections, layout: layoutForStages, profile, sampleHeight,
        terrains: [stageTerrain], ...(ground.ocean ? { ocean: ground.ocean } : {}),
        ...(stage === roadsStage ? { lakes: ground.lakes, measurements } : {}) };
      const run = runStage(stage, stageInput);
      if (run.errors.length > 0) throw new Error(`stage ${stage.id}: ${run.errors.join("; ")}`);
      if (stage === roadsStage) {
        roadNetwork = builtRoadNetwork(stageInput, run, measurements);
        run.warnings.push(...roadNetwork.issues);
      }
      // The build bakes the pads itself, before the stages that follow the ground.
      warnings.push(...run.warnings.filter((warning) => !warning.includes("run this stage after Apply Pads")).map((warning) => `${stage.id}: ${warning}`));
      if (run.blocked.length) warnings.push(`${stage.id}: already in the level, not written: ${run.blocked.join(", ")}`);
      applyStageRun(layoutForStages, run);
      for (const { landscapeId, spline } of run.changedSplines) if (landscapeId === terrain.id) def.splines = (def.splines ?? []).map((road) => (road.id === spline.id ? structuredClone(spline) : road));
      for (const { landscapeId, spline } of run.splines) if (landscapeId === terrain.id) def.splines = [...def.splines ?? [], structuredClone(spline)];
      recipe = run.recipeAfter;
      stages.push(run);
      if (stage === roadsStage && roadSections) {
        def.splines = withAccessRoads({ recipe, profile }, def.splines ?? []);
        const changed = new Map(groundRoads({
          recipe, profile, sampleHeight, terrain: stageTerrainNow(),
          water: [...ground.courses.map(({ points, surface }) => ({ points, surface: (i: number) => surface[i]! })),
            ...ground.lakes.map(({ polygon, surface }) => ({ points: polygon, surface: () => surface }))],
        }).map((road) => [road.id, road]));
        def.splines = def.splines!.map((road) => changed.get(road.id) ?? road);
        fitDecks(layoutForStages, def.splines);
      }
    }
  };
  progress("settlements");
  runStages(WORLD_BRIEF_STAGES);
  // Measured on the natural ground, clear of every road and pad baked below.
  const hillside = cover ? hillsideFields({ recipe, profile, terrains: [stageTerrainNow()], roadSections }, cover, densities.fields, ground, sampleHeight,
    stages.flatMap(run => run.streetPatterns?.filter(s => s.linear).map(s => s.settlement) ?? [])) : null;
  const strips = hillside?.fields.flatMap((field) => field.strips) ?? [];
  progress("roads");
  // Roads and streets, then the building pads over them (a road ends at its pad's edge).
  let hold: ((x: number, z: number) => number) | undefined;
  const roadCapture = brief.regionalRoads === 1 ? createRoadGroundCapture(def) : undefined;
  const bakeRoads = (splines: readonly TerrainSpline[]): void => {
    const roads = splines.filter((spline): spline is WorldTerrainSpline => !waterIds.has(spline.id) && spline.coordinateSpace === "world");
    const bake = (road: WorldTerrainSpline, options: Parameters<typeof createTerrainSplinePatches>[3] = {}, effect: "deform" | "both" = "both"): void => {
      const patches = createTerrainSplinePatches(world, road, effect, { split: true, ...options });
      roadCapture?.add(road.id, patches);
      input.onRoadBake?.(road, patches);
      applyTerrainUndoPatches(world, patches);
    };
    if (!roadSections) return roads.forEach((road) => bake(road));
    const order = worldRoadOrder(recipe, roads);
    for (const road of order) bake(road, { part: "ends", ...(hold ? { hold } : {}) }, "deform");
    for (const road of order) bake(road, { part: "body", ...(hold ? { hold } : {}) });
  };
  const rockAt = createGeologySampler(geology);
  const rocky = (x: number, z: number) => rockAt(x, z).rock >= 0.5 || (ground.coastRockMask?.(x, z) ?? 0) >= 0.5;
  if (roadSections) def.splines = withRoadConditions({ recipe, profile }, def.splines);
  let paintSlopes = (): void => {};
  if (roadSections) {
    const input = { recipe, profile, terrains: [stageTerrainNow()], roadSections, natural: sampleHeight, ...(ground.ocean ? { ocean: ground.ocean } : {}) };
    const structures = withRoadStructures(input, def.splines);
    warnings.push(...structures.warnings);
    const steps = withTrailSteps({ ...input, landform, rocky }, withRoadDitches(input, structures.splines));
    warnings.push(...steps.warnings);
    def.splines = steps.splines;
    paintSlopes = planRoadSlopes(def, world.tiles, input, def.splines, cover, rocky, brief.seed);
    paintSlopes();
  }
  warnings.push(...deckWarnings(def.splines, groundMargins(profile)));
  bakeRoads(def.splines);
  // What follows (pads, terraced fields, footpaths) meets the roads at their edge and leaves them level.
  if (roadSections) hold = roadHold(def.splines.filter((spline) => !waterIds.has(spline.id)), groundMargins(profile), terrain.spacing);
  const buildingPads: TerrainPad[] = recipe.generated.pads.map((pad) => ({
    polygon: pad.polygon, height: pad.height, falloff: pad.falloff ?? PAD_FALLOFF,
  }));
  if (buildingPads.length) {
    applyTerrainUndoPatches(world, createTerrainPadPatches(world, buildingPads, { split: true, ...(hold ? { hold } : {}) }));
    paintPads(def, world.tiles, buildingPads, cover ? cover.roles.pad : PILOT_TUNING.padPaint.layerId);
  }
  if (roadSections) applyTerrainUndoPatches(world, createStairCutPatches(world, recipe.generated.pads.flatMap(({ stairs }) => stairs ?? []), hold ? { hold } : {}));
  if (hillside) warnings.push(...hillside.warnings);
  if (hillside?.ribbons.length) {
    const crops = cover!.roles.fields!;
    crops.forEach((layer, kind) => paintPads(def, world.tiles,
      hillside.ribbons.filter(({ id }) => Math.floor(stablePick(id + "/" + brief.seed) * crops.length) === kind)
        .map(({ polygon }) => ({ polygon, height: 0, falloff: 0 })), layer, 1));
  }
  if (hillside && strips.length && cover) {
    applyTerrainUndoPatches(world, createTerrainPadPatches(world, strips.map(({ polygon, level, falloff }) => ({ polygon, height: level, falloff })), { split: true, ...(hold ? { hold } : {}) }));
    // The whole field is cleared to open ground first, so no tree stands on a riser.
    paintPads(def, world.tiles, hillside.fields.map(({ outline }) => ({ polygon: outline, height: 0, falloff: 0 })), cover.roles.open, 4);
    const crops = cover.roles.fields!;
    crops.forEach((layer, kind) => paintPads(def, world.tiles,
      strips.filter(({ id }) => Math.floor(stablePick(`${id}/${brief.seed}`) * crops.length) === kind).map(({ polygon, level }) => ({ polygon, height: level, falloff: 0 })), layer, 1));
    for (const { placement } of hillside.walls) recipe.generatedBy.placements[placement.id] = { stage: HILLSIDE_FIELDS_ID };
  }
  if (soilSurface) {
    for (const [key, transfers] of soilTransfers) applyNaturalSoil(world.tiles.get(key)!, transfers, soilSurface);
  }
  applyErosionPaint(def, world.tiles, ground, cover, (gi, gj) => gridSlope(gi, gj, world.tiles));
  progress("ground");
  for (const stage of WORLD_BRIEF_GROUND_STAGES) {
    const before = def.splines.length;
    runStages([stage]);
    if (roadSections && stage === footpathsStage && def.splines.length > before) {
      const steps = withTrailSteps({ recipe, profile, terrains: [stageTerrainNow()], roadSections, landform, rocky,
        ...(ground.ocean ? { ocean: ground.ocean } : {}) }, def.splines.slice(before));
      warnings.push(...steps.warnings);
      def.splines.splice(before, steps.splines.length, ...steps.splines);
    }
    bakeRoads(def.splines.slice(before));
  }
  const falls = brief.terrainVersion === 3 ? riverFallSites(ground.courses, sampleHeight, terrain.spacing) : [];
  const trees = settlementTrees(brief, ground, recipe, (def.splines ?? []).filter((spline) => !waterIds.has(spline.id)));

  const plannedTiles = { tile: (x: number, z: number) => byKey.get(`${x}_${z}`) };
  const analysis = (geology?.selection.generatorVersion ?? 0) >= 5;
  const buildObstacles = (banks = true) => formationObstacles((def.splines ?? []).filter((spline) => !waterIds.has(spline.id))
    .map((spline) => (banks ? spline : { ...spline, points: spline.points.map((point) => ({ ...point, falloff: 0 })) })),
    [...pads, ...buildingPads, ...strips.map(({ polygon, level, falloff }) => ({ polygon, height: level, falloff }))]);
  const obstacles = formationPlan.length || analysis ? buildObstacles() : null;
  // Walls, barriers, culverts and steps reach past a road's own bank.
  const structureAt = foliageObstacleQuery(roadStructureFootprints((def.splines ?? []).filter((spline): spline is WorldTerrainSpline => spline.coordinateSpace === "world")));
  const onStructure = ([x, z]: WorldPoint): boolean => structureAt(x, z, 0);
  const seated = obstacles ? seatFormations(formationPlan, sampleHeight,
    (x, z) => terrainHeightAt(def, plannedTiles, x, z), obstacles.moduleBlocked, input.geologyProfile?.formations?.ledge.pieces[0]) : [];
  if (geology && geology.selection.generatorVersion >= 4) {
    const plannedIds = new Set(formationPlan.map(({ id }) => id));
    // Keep the reservations paired with the emitted IDs when a group loses pieces.
    const seatedIds = new Map<string, string>();
    let previous = "", order = 0;
    for (const module of seated) {
      if (module.formation !== previous) { previous = module.formation; order = 0; }
      const id = module.coastal || module.kind === "shelf" || module.kind === "ledge" ? `geo-${module.formation}-${++order}` : module.id;
      seatedIds.set(module.id, id);
      module.id = id;
    }
    recipe.protectedRegions = recipe.protectedRegions.flatMap((region) => {
      const id = seatedIds.get(region.id);
      return id ? [{ ...region, id }] : plannedIds.has(region.id) ? [] : [region];
    });
    const [ox, oz] = geology.offset ?? [0, 0];
    const footprints = seated.map((module) => {
      const rear = module.kind === "shelf" ? shelfSoilLine(module, sampleHeight) : -module.depth;
      return { module, rear, box: formationFootprint(module, rear) };
    });
    geology.formations = footprints.map(({ box }) => ({ ...box, center: [box.center[0] - ox, box.center[1] - oz] }));
    for (const kind of GEOLOGY_FORMATION_KINDS) {
      const { rear: rearInset, side: inset, front, fade } = FORMATION_PAINT[kind];
      const paint = footprints.filter(({ module }) => (module.coastal || geology.selection.generatorVersion < 5) && module.kind === kind).map(({ module, rear }) => {
        const back = rear + rearInset;
        const side = module.length / 2 - inset;
        return { polygon: [formationPoint(module, -side, back), formationPoint(module, side, back),
          formationPoint(module, side, front), formationPoint(module, -side, front)], height: module.y, falloff: fade };
      });
      paintPads(def, world.tiles, paint, cover?.roles.rock ?? "rock", fade);
    }
  }

  pass?.paint?.(def, world.tiles, writeWeights);
  // Last, since the pass above blends the forest over its neighbourhood.
  if (cover) clearLayer(def, world.tiles, lotClearingSources(recipe, def.splines, trees.placements.map(({ at }) => at)), cover.roles.forest, cover.roles.open);
  // Inland formations stand in turf: the steep step they sit on is rock by the slope and erosion paint too.
  if (cover && geology && geology.selection.generatorVersion >= 5) {
    const inland = seated.filter(({ coastal }) => !coastal).map((module) => ({ kind: "polygon" as const, polygon: formationCorners(module) }));
    clearLayer(def, world.tiles, inland, cover.roles.rock, cover.roles.open);
  }
  paintSlopes();
  const riverLayers: RiverPaintLayers = [RIVER_GRAVEL_LAYER.id, cover?.roles.bed ?? "riverbed", cover?.roles.pad ?? PILOT_TUNING.padPaint.layerId, roadLayer];
  const fallFace = riverPaint ? riverFallFace(falls) : undefined;
  if (riverPaint) paintRiverBed(def, world.tiles, ground, brief.seed, riverLayers, fallFace);
  paintRiverFalls(def, world.tiles, falls, riverPaint ? RIVER_GRAVEL_LAYER.id : cover?.roles.bed ?? "riverbed", cover?.roles.rock ?? "rock");
  if (fallFace) paintRiverFaces(def, world.tiles, fallFace, cover?.roles.rock ?? "rock", roadLayer);
  const beach = brief.naturalShore === 2 || (brief.terrainVersion === 3 && ground.ocean)
    ? buildBeach(brief, ground, def, world.tiles, obstacles!.pointBlocked, densities.groundVegetation ?? 1, warnings)
    : undefined;
  const tileBytes = new Map<string, Uint8Array>();
  for (const summary of def.tiles) {
    const tile = world.tiles.get(summary.key)!;
    const range = terrainTileHeightRange(tile);
    summary.minHeight = range.min;
    summary.maxHeight = range.max;
    tileBytes.set(summary.key, encodeTerrainTile(tile, { ...def, heightFormat: "f32" }));
  }
  const globalBytes = encodeTerrainGlobalMap(def, buildTerrainGlobalAttributes(worldTerrainRenderSource(def, world.tiles)));

  // Placements: landmarks and props by their model rows, then the temporary scatter.
  progress("placements");
  const groups = new Map<string, LayoutPlacement[]>();
  // Older worlds keep their bytes.
  const seatRocks = (brief.geology?.generatorVersion ?? 1) >= 2;
  const place = (assetId: string, entry: { id: string; role: string; name: string; at: WorldPoint; rotationYDeg: number; scale: number; collision: boolean; y?: number }): void => {
    const ground = entry.y ?? sampleHeight(entry.at[0], entry.at[1]);
    if (ground === null) throw new Error(`placement ${entry.id} is off the terrain`);
    const height = seatRocks && entry.role === "prop.rock" ? seatedRockHeight(sampleHeight, entry.at, ground, entry.scale) : ground;
    const placement = {
      id: entry.id, role: entry.role, name: entry.name, rotationYDeg: entry.rotationYDeg, scale: entry.scale,
      position: [savedCoordinate(entry.at[0]), savedCoordinate(height), savedCoordinate(entry.at[1])],
      // The editor's save drops the default `true`.
      ...(entry.collision ? {} : { collision: false }),
      // A placeholder shows its role's colour.
      ...(assetId === PLACEHOLDER_ASSET_ID ? { color: furnitureColor(entry.role) } : {}),
    } as LayoutPlacement;
    groups.set(assetId, [...(groups.get(assetId) ?? []), placement]);
  };
  for (const landmark of brief.landmarks) {
    if (landmark.role.startsWith(NATURAL_LANDMARK)) continue;
    const assetId = models.assetId(landmark.role, null, stablePick(landmark.id));
    if (!assetId) {
      warnings.push(`landmark ${landmark.id}: no model row for ${landmark.role}; nothing placed`);
      continue;
    }
    place(assetId, { id: landmark.id, role: landmark.role, name: title(landmark.id), at: briefToWorld(brief, landmark.at), rotationYDeg: 0, scale: 1, collision: true });
  }
  for (const prop of brief.props) {
    const assetId = models.assetId(prop.role, null, stablePick(prop.id));
    if (!assetId) throw new Error(`prop ${prop.id}: no model row for ${prop.role}`);
    place(assetId, {
      id: prop.id, role: prop.role, name: title(prop.id), at: briefToWorld(brief, prop.at),
      rotationYDeg: prop.rotationDeg, scale: prop.scale, collision: prop.collision,
    });
  }
  // Stage placements carry their own height (pads, walls and steps are not on the bare ground).
  // Parcel plates are an editor aid drawn on the unlevelled ground; a built scene leaves them out.
  for (const group of layoutForStages.instances) {
    const kept = group.placements.filter((placement) => placement.role !== PARCEL_MARKER_ROLE);
    if (kept.length) groups.set(group.assetId, [...(groups.get(group.assetId) ?? []), ...structuredClone(kept)]);
  }
  for (const { assetId, placement } of hillside?.walls ?? []) groups.set(assetId, [...(groups.get(assetId) ?? []), structuredClone(placement)]);
  const missingFormations = new Map<AssetId, number>();
  let previousVariant = -1, previousFormation = "";
  for (const module of seated) {
    const variants = [input.geologyProfile!.formations!.models[module.model]].flat().flatMap((id) => {
      const source = generated(id);
      if (source?.state === "built") return source.placements;
      missingFormations.set(id, (missingFormations.get(id) ?? 0) + 1);
      return [];
    });
    let variant = Math.floor(stablePick(`${geology!.seed}/${module.id}`) * variants.length);
    if (module.model === "cliff" && module.formation === previousFormation && variants.length > 1 && variant === previousVariant) {
      variant = (variant + 1) % variants.length;
    }
    previousVariant = module.model === "cliff" ? variant : -1;
    previousFormation = module.formation;
    const [kind, number] = module.formation.split("-") as [string, string];
    let at = module.center, y = module.y, turn = 0;
    if (!module.coastal && geology!.selection.generatorVersion >= 5) {
      const { level, front, turn: most } = FORMATION_SCATTER[module.kind];
      // Golden-ratio steps along the run: neighbours never draw close values.
      const step = (channel: string): number => (stablePick(`${geology!.seed}/${module.formation}/${channel}`) + Number(module.id.split("-").at(-1)) * 0.618034) % 1;
      const between = ([from, to]: readonly [number, number], t: number): number => from + (to - from) * t;
      y += between(level, step("level"));
      at = formationPoint(module, 0, between(front, step("front")));
      turn = between([-most, most], stablePick(`${geology!.seed}/${module.id}/turn`));
    }
    recipe.generatedBy.placements[module.id] = { stage: module.formation };
    place(variants[variant] ?? PLACEHOLDER_ASSET_ID, {
      id: module.id, role: `geology.${kind}`, name: `${title(kind)} ${number} - ${module.id.split("-").at(-1)}`, at,
      y, rotationYDeg: module.yaw * 180 / Math.PI + turn, scale: 1, collision: true,
    });
    if (module.coastal) continue;
    const chance = stablePick(`${module.id}/talus-count/${brief.seed}`);
    const [firstStone, secondStone] = TALUS[module.kind];
    const talus = chance < firstStone ? 0 : chance < secondStone ? 1 : 2;
    for (let i = 0; i < talus; i += 1) {
      const id = `${module.id}-talus-${i + 1}`;
      const pick = (channel: string): number => stablePick(`${id}/${channel}/${brief.seed}`);
      // The default brief's high-ground rocks use the angular recipe.
      const asset = models.assetId("prop.rock", "high", pick("model")) ?? models.assetId("prop.rock", null, pick("model"));
      if (!asset) break;
      const side = ((i + pick("side")) / talus - 0.5) * (module.length - 1);
      const at = formationPoint(module, side, FORMATION_FRONT + 0.9 + 2.3 * pick("front"));
      const height = sampleHeight(...at);
      if (height === null || obstacles?.pointBlocked(at) || onStructure(at)) continue;
      const river = ground.water(...at), lake = ground.lake(...at);
      if ((river && river.distance <= river.halfWidth) || (lake && lake.inside >= 0)
        || (ground.ocean && (height <= ground.ocean.surfaceLevel || oceanLandDistance(ground.ocean, ...at) <= 0))) continue;
      const scale = 0.35 + 0.55 * pick("scale") ** 2;
      recipe.generatedBy.placements[id] = { stage: module.formation };
      place(asset, { id, role: "geology.talus", name: `${title(kind)} ${number} - talus`, at,
        y: seatedRockHeight(sampleHeight, at, height, scale), rotationYDeg: pick("yaw") * 360, scale, collision: false });
    }
  }
  if (missingFormations.size) {
    const counts = [...missingFormations].map(([id, count]) => `${id} (${count})`).join(", ");
    warnings.push(`geology formations missing generated models: ${counts}`);
    deferred.push(`geology formations placed as placeholders: ${counts}`);
  }
  const rockCounts = cover ? coverRockCounts(cover, densities) : null;
  warnings.push(...trees.warnings);
  const scatter: ScatterPlacement[] = [
    ...trees.placements,
    // A river with an ecosystem gets its boulders from it, in groups; the rocks strewn along the others are single.
    ...scatterRocks(brief, ground, bounds, rockCounts ?? undefined).filter(({ variant }) => variant !== "river" || !riverEcosystem),
    ...(cover && rockCounts && rockCounts.outcrops > 0 ? scatterOutcrops(brief, ground, bounds, rockCounts.outcrops, cover.rock.slope[0]) : []),
  ];
  const surfaceAt = geology ? createTerrainSurfaceQuery(terrain.id, def, world) : null;
  const placeScatter = (entry: ScatterPlacement): void => {
    const assetId = models.assetId(entry.role, entry.variant, entry.pick);
    if (!assetId) throw new Error(`temporary scatter: no model row for ${entry.role}${entry.variant ? ` (${entry.variant})` : ""}`);
    place(assetId, entry);
  };
  for (const fence of yardFences(brief)) {
    const surface = geology?.coast && surfaceAt?.(terrain.id, ...fence.at);
    if (surface?.status === "ready" && (surface.coast?.rocky || surface.formation)) continue;
    placeScatter(fence);
  }
  for (const entry of scatter) {
    const surface = surfaceAt?.(terrain.id, ...entry.at);
    if (surface?.status === "ready" && surface.excludesPlacement) continue;
    // No rock on or beside a road, footpath or pad; older worlds keep theirs.
    if (brief.terrainVersion === 3 && entry.role === "prop.rock" && obstacles && rockBlocked(entry, (at) => obstacles.pointBlocked(at) || onStructure(at))) continue;
    if (hillside?.fields.some(({ outline }) => insidePolygon(...entry.at, outline))) continue;
    placeScatter(entry);
  }
  const placeTrackRocks = roadSections && profile?.groundRoads;
  if (falls.length || placeTrackRocks) {
    const { pointBlocked } = obstacles ?? buildObstacles();
    const excluded = ([x, z]: WorldPoint): boolean => {
      const surface = surfaceAt?.(terrain.id, x, z);
      return (surface?.status === "ready" && surface.excludesPlacement)
        || recipe.protectedRegions.some(({ min, max }) => x >= min[0] && x <= max[0] && z >= min[1] && z <= max[1])
        || !!hillside?.fields.some(({ outline }) => insidePolygon(x, z, outline))
        || recipe.generated.parcels.some(({ polygon }) => insidePolygon(x, z, polygon))
        || (ground.lake(x, z)?.inside ?? -Infinity) >= 0
        || (!!ground.ocean && oceanLandDistance(ground.ocean, x, z) <= 0);
    };
    const skips = (blocked: (at: WorldPoint) => boolean) => (rock: { at: WorldPoint; scale: number }): boolean =>
      rockBlocked(rock, blocked) || rockBlocked(rock, onStructure) || riverFallRockTouches(rock, excluded);
    for (const rock of planRiverFallRocks(falls, { seed: brief.seed, sampleHeight, skip: skips(pointBlocked) })) {
      const assetId = models.assetId("prop.rock", rock.variant, rock.pick) ?? models.assetId("prop.rock", null, rock.pick);
      if (assetId) place(assetId, { ...rock, role: "prop.rock.fall" });
    }
    if (placeTrackRocks) {
      const rocky = new Map(ROAD_CLASSES.flatMap((roadClass) => {
        const spec = resolveGroundRoad(profile, roadClass, "rocky");
        return spec?.meshAsset ? [[spec.meshAsset, { corridor: spec.width, ground: spec.groundWidth }] as const] : [];
      }));
      // Evenly spaced picks cover the family rows and their generated prototypes.
      const picks = Array.from({ length: 16 }, (_, i) => models.assetId("prop.rock", "high", (i + 0.5) / 16));
      const boulders = [...new Set(picks.filter((id): id is AssetId => isId(id, "asset")))];
      const roads = def.splines.filter((spline): spline is WorldTerrainSpline => spline.coordinateSpace === "world" && !waterIds.has(spline.id));
      // A boulder beside a track stands on its bank.
      const skip = skips(buildObstacles(false).pointBlocked);
      for (const rock of planTrackRocks(roads, { seed: brief.seed, rocky, models: boulders, tops: ROCK_TOPS, sampleHeight, skip })) {
        place(rock.assetId, { ...rock, role: "prop.rock.track" });
      }
    }
  }

  const start = brief.playerStart ? briefToWorld(brief, brief.playerStart) : null;
  const startHeight = start ? sampleHeight(start[0], start[1]) : null;
  if (start && startHeight === null) throw new Error("playerStart is off the terrain");

  if (models.missing.length) warnings.push(`model rows with no project asset, placed as placeholders: ${models.missing.join("; ")}`);
  if (models.unbuilt.length) deferred.push(`generated models with no output, placed as placeholders: ${models.unbuilt.join("; ")}`);
  if (models.rejected.length) deferred.push(`generated models rejected on a family sheet, placed as placeholders: ${models.rejected.join("; ")}`);
  const plants = cover ? coverPlantRules(cover, densities, generated) : { rules: [], missing: [], rejected: [] };
  // Older worlds keep their plants.
  if (brief.terrainVersion !== 3) for (const rule of plants.rules) delete rule.avoidPaint;
  pass?.mix?.(plants.rules);
  if (riverPaint && input.riverPebbles?.length) plants.rules.push(...riverPebbleRules(input.riverPebbles, brief.seed));
  if (!cover) deferred.push("foliage: the pilot's plants have no foliage type here; name a ground cover");
  else if (plants.missing.length) deferred.push(`foliage: no foliage type yet for ${plants.missing.join(", ")}`);
  if (plants.rejected.length) deferred.push(`foliage: rejected on a family sheet: ${plants.rejected.join(", ")}`);
  if (brief.environment) deferred.push("environment: season/weather/hour are read, not written to the level yet (WES link, plan §12)");
  if (brief.regions.length) deferred.push("regions: in the recipe plan only");
  deferred.push(...ground.deferred);
  for (const valley of brief.valleys) if (valley.ridgeElevation) deferred.push(`valleys.${valley.id}.ridgeElevation: not used by the terrain step yet`);

  const savedDef = normalizeWorldTerrain(structuredClone(def));
  const riverGround = brief.riverBeds ? bakeRiverGround(savedDef, ground, byKey, world.tiles, brief.seed, riverPaint ? riverLayers : undefined, fallFace) : undefined;
  if (riverGround) savedDef.regionalRivers = 1;
  const roadGround = savedDef.layers.some(layer => layer.id === roadLayer) ? roadCapture?.finish(savedDef, world.tiles) : undefined;
  if (roadGround?.order.length) {
    savedDef.regionalRoads = 1;
    // Compacted path ground keeps its dry response and takes the existing mud
    // profile when soaked. Paved modules continue to own their contact material.
    const layer = savedDef.layers.find(layer => layer.id === roadLayer)!;
    layer.weather = { wetPhysicalMaterial: "mud", ...layer.weather };
  }
  return {
    def: savedDef,
    tiles: world.tiles,
    tileBytes,
    globalBytes,
    ...(riverGround ? { riverGround } : {}),
    ...(roadGround?.order.length ? { roadGround: { ground: roadGround, layer: roadLayer } } : {}),
    ...(analysis && obstacles ? { geologyAnalysisBytes: buildGeologyAnalysis(brief, ground, def, obstacles.pointBlocked) } : {}),
    groups: [...groups].map(([assetId, placements]) => ({ assetId, placements })),
    foliage: plants.rules,
    ...(beach?.size ? { beach } : {}),
    playerStart: start ? [start[0], savedCoordinate(startHeight! + 2), start[1]] : null,
    recipe,
    stages,
    roadNetwork,
    settlements: checkSettlements(brief, recipe, profile, sampleHeight, (x, z) => terrainHeightAt(def, plannedTiles, x, z),
      stages.flatMap(run => run.streetPatterns ?? []), stages.flatMap(run => run.sceneIssues ?? []), input.geologyProfile),
    ground,
    ...(brief.ocean ? { ocean: {
      openEdges: brief.terrain.coast ? [brief.terrain.coast.seaSide] : ["west", "east", "north", "south"],
      offshoreDepth: brief.ocean.offshoreDepth, seed: brief.seed >>> 0,
    } } : {}),
    padHeights,
    sampleHeight,
    warnings,
    deferred,
    review: reviewOf(worldRecipes(brief, cover, input.geologyProfile), generated),
    lakeEcosystem: briefLakeEcosystem(brief, cover),
    riverEcosystem,
  };
}

/** The brief's profile over the cover's; `"none"` turns it off. */
function briefLakeEcosystem(brief: WorldBrief, cover: GroundCover | null): NonNullable<WorldBuild["lakeEcosystem"]> | null {
  const chosen = brief.cover?.lakeEcosystem;
  if (chosen === "none") return null;
  const profile = chosen ?? cover?.lakeEcosystem?.profile;
  if (!profile) return null;
  return { profile, shoreWidth: cover?.lakeEcosystem?.shoreWidth ?? LAKE_ECOSYSTEM_SHORE_WIDTH, seed: brief.seed >>> 0 };
}

/** Only for `riverBeds: 2`: the banks of an older brief stay as they were. */
function briefRiverEcosystem(brief: WorldBrief, cover: GroundCover | null): NonNullable<WorldBuild["riverEcosystem"]> | null {
  const chosen = brief.cover?.riverEcosystem;
  if (brief.riverBeds !== 2 || chosen === "none") return null;
  const profile = chosen ?? cover?.riverEcosystem?.profile;
  if (!profile) return null;
  return { profile, bankWidth: cover?.riverEcosystem?.bankWidth ?? RIVER_ECOSYSTEM_BANK_WIDTH, seed: brief.seed >>> 0 };
}
