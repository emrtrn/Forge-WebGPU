// Ported from Forge WebGL engine/worldbuilder/stage.ts (the stage contract) @ forge-webgl-final (04b5fb23); docs/PORT_LOG.md §2.
/**
 * World Builder stage contract (World Builder plan v0.4 §2.1).
 *
 * A stage is a pure, deterministic function from the recipe (+ level, region
 * profile, World Terrains) to the objects it wants to exist: placements and
 * World Terrain splines. Dependency-free; no three.js.
 *
 * Option B (user decision 2026-11-12): Forge's Stage Runner (`planStage`: the
 * dry run, ownership, hand-edit and deletion keeping, protected / locked
 * guards, output hashes, generator versions) is not ported. Writing a stage's
 * output into a level, and recording `recipe.generatedBy`, is the stage
 * runner's job (tools/world); the ported Forge checks run stages through a
 * historical reference runner in tests/reference/forge-webgl.
 */
import type { Yard } from "./yards.ts";
import type { BuildingModels } from "./buildingModels.ts";
import type { GardenModels } from "./gardenModels.ts";
import type { LayoutModelInstances, LayoutPlacement } from "../forgeImport/placementSource.ts";
import type { TerrainSpline, WorldTerrainSpline } from "../terrain/terrainTypes.ts";
import type { OceanContext } from "./island.ts";
import type { WorldPoint } from "./normalize.ts";
import type { ProgramExtension } from "./program.ts";
import type { WorldRecipe } from "./recipe.ts";
import type { RegionProfile } from "./regionProfile.ts";
import type { SceneIssue, SceneOverlap } from "./sceneCheck.ts";
import type { Landform } from "./randomWorld.ts";
import type { LocalSettlementLayout, SettlementLayout } from "./settlementLayout.ts";
import type { SettlementCapacity } from "./settlementCapacity.ts";

/** A World Terrain of the level, as stages see it. */
export interface StageTerrain {
  /** The Landscape actor id. */
  readonly id: string;
  /** XZ box the tile grid covers, world metres. */
  readonly min: WorldPoint;
  readonly max: WorldPoint;
  /** Grid spacing, metres: how sharply a pad can meet the ground around it. Absent: 1. */
  readonly spacing?: number;
  readonly layers: ReadonlyArray<{ readonly id: string; readonly name: string }>;
  /** The paint layer every road and street paints: the ground cover's `roles.road` (PRI-K1). Absent: roads carry no paint. */
  readonly roadLayer?: string;
  /** The definition's splines as they are now. */
  readonly splines: readonly TerrainSpline[];
  /** A locked terrain's splines are never written. */
  readonly locked: boolean;
}

/**
 * The part of the level stages read: its placement groups (earlier stages'
 * output among them). Forge passed the whole `RoomLayout`; stages only read
 * `instances` (boundary adaptation, plan 2b).
 */
export interface StageLayout {
  instances: LayoutModelInstances[];
}

export interface StageInput {
  readonly preparedCores?: boolean;
  /**
   * Roads are read by their recipe's cross-section (roads plan PRI.7): its corridor is the road's edge, roads that
   * meet share their ground, and a settlement's streets follow its type. Absent: a road's edge is its spline's width,
   * as worlds before `terrainVersion` 3 were built.
   */
  readonly roadSections?: boolean;
  readonly landform?: Landform;
  /** Shared coastline of a generated island, with its actual sea level. */
  readonly ocean?: OceanContext;
  readonly recipe: WorldRecipe;
  readonly layout: StageLayout;
  /** The recipe's region profile, when it has one and it loaded. */
  readonly profile: RegionProfile | null;
  /** Terrain height at world XZ, or null where there is no terrain. */
  readonly sampleHeight: (x: number, z: number) => number | null;
  /** The level's loaded World Terrains, in level order. */
  readonly terrains: readonly StageTerrain[];
  /** The game module's settlement program rows (L1 "game rows"), if it supplies any. */
  readonly programExtensions?: readonly ProgramExtension[];
  /** Models of the building roles that have any (PB0a). Absent, or for a role it does not list: placeholder boxes. */
  readonly buildingModels?: BuildingModels;
  /** The garden things of the yards stage. */
  readonly gardenModels?: GardenModels;
  /** The region profile's fence styles by asset id. Absent, or for one it does not list: a plain fence. */
  readonly fenceStyles?: ReadonlyMap<string, FenceMeasures>;
}

/** What a stage reads of a `forge.fenceStyle`, metres. */
export interface FenceMeasures { readonly height: number; readonly depth: number; readonly bay: number }

/** One placement a stage wants; `placement.id` is its stable identity. */
export interface GeneratedPlacement {
  assetId: string;
  placement: LayoutPlacement & { id: string };
}

/** One spline a stage wants on a World Terrain; `spline.id` is its stable identity. */
export interface GeneratedSpline {
  /** The `StageTerrain.id` that holds it. */
  landscapeId: string;
  spline: WorldTerrainSpline;
  /** The road edge it realises, recorded in its `recipe.generatedBy` entry. */
  edge?: string;
}

/** Actual street choices, before the spline bake drops the pattern. */
export interface StreetPatterns {
  settlement: string;
  grid?: number;
  radial?: number;
  climb?: number;
  organic: number;
  contourFollow: number;
  linear: boolean;
  layout?: {
    requested: SettlementLayout;
    landform: Landform;
    center: LocalSettlementLayout;
    samples: Record<LocalSettlementLayout, number>;
    restrictions: string[];
    slopeDeg: { mean: number; max: number };
    reliefM: number;
    roughnessM: number;
    downhillAtCenter: WorldPoint | null;
    parcelSlopeLimitDeg: number;
    roadSlopeLimitDeg: number;
    contourSlopeLimitDeg: number;
  };
  capacity?: SettlementCapacity & {
    streetLengthM: number;
    avenueLengthM: number;
    connectionLengthM?: number;
    estimatedFrontageM: number;
    targetFrontageM: number;
  };
}

/** Painted ground of the yards stage; the build names the layer of each surface. */
export interface YardSurface { readonly id: string; readonly surface: "soil" | "path"; readonly polygon: readonly WorldPoint[]; readonly fade: number }
export interface YardOutput {
  readonly ground: readonly YardSurface[];
  /** Kept grass: no tall plant grows in it. */
  readonly lawns: readonly (readonly WorldPoint[])[];
  readonly gardens: readonly Yard[];
}

export interface StageOutput {
  yards?: YardOutput;
  streetPatterns?: StreetPatterns[];
  sceneIssues?: Array<SceneIssue | SceneOverlap>;
  placements: GeneratedPlacement[];
  splines?: GeneratedSpline[];
  /** Roads of an earlier stage whose section this one changes; they stay that stage's. */
  changedSplines?: GeneratedSpline[];
  /** Replaces the named `recipe.generated` sections. */
  generated?: Partial<WorldRecipe["generated"]>;
  warnings: string[];
}

export interface WorldStage {
  /** Token; also the `recipe.generatedBy` stage of what it produces. */
  readonly id: string;
  readonly label: string;
  // Forge's `version` (recorded in `recipe.generators` to mark stale output) is cut with the re-run surface.
  run(input: StageInput): StageOutput;
}
