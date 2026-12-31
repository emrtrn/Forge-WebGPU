import type { AssetId } from "../../../core/index.ts";
import type { LayoutPlacement } from "../../forgeImport/placementSource.ts";
import { type TerrainUndoPatch } from "../../terrain/terrainEdit.ts";
import type { RiverGround } from "../../terrain/riverGround.ts";
import { type RoadGround } from "../../terrain/roadGround.ts";
import { type TerrainTileData, type WorldTerrainDef, type WorldTerrainSpline } from "../../terrain/terrainTypes.ts";
import { type BriefTerrain } from "../briefTerrain.ts";
import { type BeachInstances } from "./beach.ts";
import type { TerrainPass } from "../naturalCover.ts";
import type { GeologyProfile } from "../geologyProfile.ts";
import { type CoverPlantRule, type GroundCover, LAKE_ECOSYSTEM_SHORE_WIDTH, RIVER_ECOSYSTEM_BANK_WIDTH } from "../groundCover.ts";
import { type GeneratedSources } from "../generatedModels.ts";
import type { ModelFootprint } from "../buildingModels.ts";
import type { WorldRecipe } from "../recipe.ts";
import type { RegionProfile } from "../regionProfile.ts";
import type { FenceMeasures } from "../stage.ts";
import type { checkSettlements } from "../sceneCheck.ts";
import { type BuiltRoadNetwork } from "../stages/builtRoadNetwork.ts";
import { type WorldBrief, type WorldBuildStep } from "../worldBrief.ts";
import { type StageRun } from "./stageRun.ts";

export interface WorldBuildInput {
  brief: WorldBrief;
  /** The brief's region profile, loaded; null when it names none. */
  profile: RegionProfile | null;
  /** Asset id of a model row's `file` (an asset id, or an asset index file label), or null when it is not an asset of the project. */
  assetIdForFile: (file: string) => string | null;
  /** A recipe's output, for `generated` model rows and cover plants; without it they have none. */
  generated?: GeneratedSources;
  /** The footprint of a building role's model, or null when it cannot be read; without it every building is a box. */
  modelFootprint?: ((assetId: string) => ModelFootprint | null) | undefined;
  /** The profile's fence styles by asset id; without them its fences are plain. */
  fenceStyles?: ReadonlyMap<string, FenceMeasures> | undefined;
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
export function reviewOf(recipes: AssetId[], generated: GeneratedSources): string[] {
  return recipes.flatMap((recipe) => {
    const source = generated(recipe);
    return source?.state === "built" && (source.approval === "pending" || source.approval === "changed") ? [`${source.name} (${source.approval})`] : [];
  });
}

/** The brief's profile over the cover's; `"none"` turns it off. */
export function briefLakeEcosystem(brief: WorldBrief, cover: GroundCover | null): NonNullable<WorldBuild["lakeEcosystem"]> | null {
  const chosen = brief.cover?.lakeEcosystem;
  if (chosen === "none") return null;
  const profile = chosen ?? cover?.lakeEcosystem?.profile;
  if (!profile) return null;
  return { profile, shoreWidth: cover?.lakeEcosystem?.shoreWidth ?? LAKE_ECOSYSTEM_SHORE_WIDTH, seed: brief.seed >>> 0 };
}

/** Only for `riverBeds: 2`: the banks of an older brief stay as they were. */
export function briefRiverEcosystem(brief: WorldBrief, cover: GroundCover | null): NonNullable<WorldBuild["riverEcosystem"]> | null {
  const chosen = brief.cover?.riverEcosystem;
  if (brief.riverBeds !== 2 || chosen === "none") return null;
  const profile = chosen ?? cover?.riverEcosystem?.profile;
  if (!profile) return null;
  return { profile, bankWidth: cover?.riverEcosystem?.bankWidth ?? RIVER_ECOSYSTEM_BANK_WIDTH, seed: brief.seed >>> 0 };
}
