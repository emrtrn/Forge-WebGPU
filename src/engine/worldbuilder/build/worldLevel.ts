/**
 * A built world as a level of the new format (architecture §4.4, A1, A11; plan
 * 2b `tools/world`, user decisions 2026-11-12). Pure: `tools/world` normalises,
 * splits into cells and writes what this returns.
 *
 * - Placements become actors through the converter World Builder shares with
 *   the Forge WebGL importer (`src/engine/forgeImport/placements.ts`):
 *   `forge.shape` / `forge.staticMesh` / `forge.structure` (walls and steps,
 *   in the terrain's road structure materials) + `forge.worldRole`, whose stage
 *   replaces `recipe.generatedBy` on disk: the written recipe's ledger is empty.
 * - The terrain is an actor with `forge.terrain` in the persistent layer; its
 *   definition is a `forge.terrain` data document with the tiles and global
 *   map as parts.
 * - The ground cover's plants are `forge.landscapeFoliage` rules on it (5d step 8).
 * - The Player Start uses the same persistent actor as the importer.
 * - Every placement is in an Outliner folder by its role (`World/Fences`; user
 *   decision 2026-11-25): a label only, so cells stay spatial.
 * - Built into a level that exists (`keep`), its settings and scene settings
 *   actors stay (`sceneSettings.ts`); that look is then added only
 *   to a level without a sky, Sky Light or sun.
 * - The look of a new level (`environment/newLevelLook.ts`: sky, Sky Light, fog,
 *   clouds, World Environment, Post Process, sun), the same actors the editor's
 *   New Level writes; the user sets light and colour in the editor, never
 *   tuned here.
 * - Ids are derived from the level id: an actor's from its placement id, the
 *   terrain's and the recipe's asset ids from their names. A rebuild of the
 *   same level gives the same GUIDs.
 */
import type { ActorDoc, ActorId, AssetId, DataDocument, LevelDoc, LevelId, LevelSettings } from "../../../core/index.ts";
import { LEVEL_SCHEMA, LevelSettingsFields, TerrainAssetType, WorldRecipeAssetType, dataDocument } from "../../../core/index.ts";
import { NEW_LEVEL_LOOK, NEW_LEVEL_VIEW_DISTANCE } from "../../environment/newLevelLook.ts";
import { eulerDegreesToQuaternion } from "../../math/euler.ts";
import { exponentialFogDensityFor } from "../../world/viewDistance.ts";
import { convertLandscapeFoliageRule, LANDSCAPE_FOLIAGE_TAG } from "../../forgeImport/foliage.ts";
import { stableHex } from "../../forgeImport/ids.ts";
import { placementGroupActors, playerStartActor, terrainActor } from "../../forgeImport/placements.ts";
import { lakeBedDistance } from "../../terrain/lakeBed.ts";
import { LAKE_LIMITS } from "../../water/lakePlacement.ts";
import { waterActor } from "../../water/waterActor.ts";
import type { WorldRecipe } from "../recipe.ts";
import { FoliagePaintSession, type FoliageSaveCapture } from "../../foliage/foliagePaintSession.ts";
import type { WorldBuild } from "./worldBuild.ts";

export { stableHex } from "../../forgeImport/ids.ts";
export {
  eulerXyzQuaternion,
  placementTransform,
  SHAPE_TAG,
  STATIC_MESH_TAG,
  TERRAIN_TAG,
  WORLD_ROLE_TAG,
} from "../../forgeImport/placements.ts";

/** World Builder's default View Distance (m); the fog is fitted to it, as the editor's Fit to View Distance does. */
export const WORLD_VIEW_DISTANCE = NEW_LEVEL_VIEW_DISTANCE;

/** Fit to View Distance (`features/height-fog/editor.ts`): exponential, 98 % opaque at the view distance. */
function fitFog(viewDistance: number): Record<string, unknown> {
  if (!(viewDistance > 0)) return {};
  return { mode: "exp", density: Number(exponentialFogDensityFor(viewDistance).toFixed(6)), heightFalloff: 0, startDistance: 0, maxOpacity: 1 };
}

/** The look of a new level (`NEW_LEVEL_LOOK`), as persistent actors: sky, Sky Light, fog, clouds, World Environment, Post Process, sun. */
function lookActors(actorId: (key: string) => ActorId, kept: readonly ActorDoc[], viewDistance: number): ActorDoc[] {
  // A one-per-level actor the level already has (a fog, say, in a level without a sky) is not doubled.
  const has = (type: string): boolean => kept.some((actor) => actor.class === null && Object.values(actor.components).some((component) => String(component.type).split("@")[0] === type.split("@")[0]));
  return NEW_LEVEL_LOOK.filter((look) => look.component === "light" || !has(look.type)).map((look) => ({
    id: actorId(`look/${look.component}`),
    name: look.name,
    class: null,
    parent: null,
    spatiallyLoaded: false,
    transform: { p: [...(look.position ?? [0, 0, 0])], r: eulerDegreesToQuaternion(look.rotation ?? [0, 0, 0]), s: [1, 1, 1] },
    components: { [look.component]: { type: look.type, ...structuredClone(look.fields ?? {}), ...(look.component === "fog" ? fitFog(viewDistance) : {}) } },
  } as ActorDoc));
}

/** The Outliner folder of everything World Builder places. */
export const WORLD_FOLDER = "World";

/** A placement's Outliner folder, from its role (and its stage, for the props a stage owns). */
export function worldFolder(role: string, stage: string): string {
  const family = role.split(".")[0];
  const formation = /^(cliff|outcrop|shelf|ledge)-(\d+)$/.exec(stage);
  if (family === "geology" && formation) {
    const kind = formation[1]!;
    const label = kind.charAt(0).toUpperCase() + kind.slice(1);
    return `${WORLD_FOLDER}/Geology/${label} ${formation[2]!.padStart(2, "0")}`;
  }
  const name = family === "building" || family === "open" ? "Buildings"
    : family === "structure" ? "Structures"
    : family === "vegetation" ? "Vegetation"
    : family === "marker" ? "Markers"
    : role.startsWith("prop.rock") ? "Rocks"
    : stage === "fences" || role.startsWith("prop.fence") ? "Fences"
    : family === "prop" ? "Furniture"
    : "Other";
  return `${WORLD_FOLDER}/${name}`;
}

/** Default level grid (A11). */
export const WORLD_LEVEL_CELL_SIZE = 128;

export interface WorldLevelOptions {
  levelId: LevelId;
  /** The terrain's id in the brief (`terrain.id`): its file stem and the key of its ids. */
  terrainId: string;
  cellSize?: number;
  /** What stays of the level built into (`sceneSettingsActors`); `look`: it has a sky or a sun of its own. */
  keep?: { readonly settings: LevelSettings; readonly actors: readonly ActorDoc[]; readonly look: boolean } | undefined;
}

export interface WorldLevel {
  /** Every actor; `tools/world` splits it into the persistent layer and cells. */
  level: LevelDoc;
  painted?: Pick<FoliageSaveCapture, "index" | "cells">;
  terrain: DataDocument;
  /** File of the terrain definition, relative to the level folder; its parts sit beside it. */
  terrainFile: string;
  /** The recipe without its `generatedBy` ledger. */
  recipe: DataDocument;
  waterWarnings?: string[];
  counts: { placements: number; placeholders: number; meshes: number };
}

/** `forge.lakeEcosystem` (features/water/schema.ts; the engine does not import features). */
const LAKE_ECOSYSTEM_TAG = "forge.lakeEcosystem@1";
const RIVER_ECOSYSTEM_TAG = "forge.riverEcosystem@1";
/** Generated lakes, rivers and oceans reflect planar at the medium tier (the quality profile still caps it). */
const PLANAR_WATER = { reflectionMode: "planar", reflectionQuality: "medium", reflectionRealtime: false, reflectionInterval: 50 } as const;
/** Least water over the point a lake fills from, metres. */
const LAKE_SEED_DEPTH = 0.3;

/** Each body of water its own stable seed. */
const ecosystemSeed = (seed: number, body: string): number => parseInt(stableHex(`${seed}/${body}`).slice(0, 8), 16) >>> 0;

export function worldLevel(build: WorldBuild, options: WorldLevelOptions): WorldLevel {
  const { levelId, terrainId, keep } = options;
  const actorId = (key: string): ActorId => `act_${stableHex(`${levelId}/actor/${key}`)}`;
  const assetId = (key: string): AssetId => `ast_${stableHex(`${levelId}/asset/${key}`)}`;
  const terrainAsset = assetId(`terrain/${terrainId}`);
  const recipeAsset = assetId("recipe");
  const stageOf = build.recipe.generatedBy.placements;
  const terrain = terrainActor(actorId(`terrain/${terrainId}`), build.def.name, build.def, terrainAsset);
  if (terrain.class === null && build.foliage.length) {
    const rules = build.foliage.map(({ edge, stand, groundRadius, cluster, avoidPaint, ...rule }) => ({
      ...convertLandscapeFoliageRule({ ...rule }, rule.foliageTypeId),
      ...(groundRadius ? { groundRadius } : {}),
      ...(edge ? { edge } : {}), ...(stand ? { stand: { enabled: true, ...stand } } : {}),
      ...(cluster ? { cluster: { enabled: true, ...cluster } } : {}),
      ...(avoidPaint ? { avoidPaint } : {}),
    }));
    terrain.components = { ...terrain.components, foliage: { type: LANDSCAPE_FOLIAGE_TAG, rules } };
  }
  const actors: ActorDoc[] = [terrain];
  const waterWarnings: string[] = [];
  const owner = { id: terrain.id, position: terrain.transform.p };
  for (const course of build.ground.courses) {
    const first = course.points[0]!;
    const actor = waterActor("river", actorId(`water/river/${course.id}`), `River ${course.id}`, [first[0], course.surface[0]!, first[1]], owner, { spline: course.id, ...(course.sections ? { localFlow: true } : {}) });
    if (build.riverEcosystem && "components" in actor) {
      const { profile, bankWidth } = build.riverEcosystem;
      const seed = ecosystemSeed(build.riverEcosystem.seed, `river/${course.id}`);
      actor.components = { ...actor.components, ecosystem: { type: RIVER_ECOSYSTEM_TAG, profile, seed, bankWidth } as (typeof actor.components)[string] };
    }
    actors.push(actor);
  }
  for (const lake of build.ground.lakes.slice(0, LAKE_LIMITS.bodies)) {
    const [minX, minZ] = lake.min, [maxX, maxZ] = lake.max;
    let seed: [number, number] | null = null;
    // The working area is a square round the seed: the wet point nearest the middle keeps it small.
    let nearest = Infinity;
    for (let z = 1; z < 16; z++) for (let x = 1; x < 16; x++) {
      const away = Math.hypot((maxX - minX) * (x / 16 - 0.5), (maxZ - minZ) * (z / 16 - 0.5));
      const wx = minX + (maxX - minX) * x / 16, wz = minZ + (maxZ - minZ) * z / 16;
      if (away >= nearest || lakeBedDistance(lake.polygon, wx, wz) <= 0) continue;
      const bed = build.sampleHeight(wx, wz);
      if (bed !== null && bed < lake.surface - LAKE_SEED_DEPTH) { nearest = away; seed = [wx, wz]; }
    }
    if (!seed) {
      waterWarnings.push(`Lake ${lake.id}: there is no terrain below the generated water level.`);
      continue;
    }
    const radius = Math.max(seed[0] - minX, maxX - seed[0], seed[1] - minZ, maxZ - seed[1]);
    // The working area reaches past the shore over the bank ring: a lake ecosystem's wet shore grows there.
    const size = Math.min(LAKE_LIMITS.size, Math.max(1, 2 * (radius + Math.max(build.def.spacing * 4, lake.transition))));
    const actor = waterActor("lake", actorId(`water/lake/${lake.id}`), `Lake ${lake.id}`, [seed[0], lake.surface, seed[1]], owner, { size, ...PLANAR_WATER });
    // PLE-08: the cover's (or the brief's) lake ecosystem, a seed of its own per lake.
    if (build.lakeEcosystem && "components" in actor) {
      const { profile, shoreWidth } = build.lakeEcosystem;
      const lakeSeed = ecosystemSeed(build.lakeEcosystem.seed, `lake/${lake.id}`);
      actor.components = { ...actor.components, ecosystem: { type: LAKE_ECOSYSTEM_TAG, profile, seed: lakeSeed, shoreWidth } as (typeof actor.components)[string] };
    }
    actors.push(actor);
  }
  if (build.ocean && build.ground.ocean) {
    const { openEdges, offshoreDepth, seed } = build.ocean;
    const inlets = build.ground.courses.filter((course) => course.water.outlet === "ocean").map((course) => course.id).slice(0, 3);
    const [x, , z] = owner.position;
    actors.push(waterActor("ocean", actorId("water/ocean"), "Ocean", [x, build.ground.ocean.surfaceLevel, z], owner, {
      openEdges, offshoreDepth, offshorePolicy: openEdges.length === 4 ? "all" : "connectedBoundary", inlets,
      waves: { seed, windSpeed: 3, fetchKm: 12, swellStrength: 0.12, choppiness: 0.35 },
      shallowColor: "#32c7b6", deepColor: "#075268", absorptionDistance: 7,
      foamStrength: 0.22, reflectionStrength: 0.32, ...PLANAR_WATER,
    }));
  }
  if (build.playerStart) {
    actors.push(playerStartActor(actorId("playerStart"), { p: [...build.playerStart], r: [0, 0, 0, 1], s: [1, 1, 1] }));
  }
  const placed = placementGroupActors(build.groups, {
    actorId, stageOf: (id) => stageOf[id]?.stage,
    ...(build.def.roadStructures?.materials ? { structureMaterials: build.def.roadStructures.materials } : {}),
  });
  for (const actor of placed.actors) {
    const role = actor.class === null ? actor.components.role : undefined;
    actors.push({ ...actor, folder: worldFolder(String(role?.role ?? ""), String(role?.stage ?? "")) });
  }
  const built = new Set(actors.map((actor) => actor.id));
  actors.push(...(keep?.actors ?? []).filter((actor) => !built.has(actor.id)));
  if (!keep?.look) actors.push(...lookActors(actorId, keep?.actors ?? [], keep ? keep.settings.viewDistance : WORLD_VIEW_DISTANCE));
  const { placements, placeholders, meshes } = placed.counts;

  const cellSize = keep?.settings.cellSize ?? options.cellSize ?? WORLD_LEVEL_CELL_SIZE;
  let painted;
  if (build.beach?.size) {
    const session = new FoliagePaintSession({ level: levelId, cellSize, index: null });
    for (const [type, items] of build.beach) session.apply(session.adding(type, items), "after");
    const capture = session.capture();
    if (capture?.index) painted = { index: capture.index, cells: capture.cells };
  }
  const recipe: WorldRecipe = { ...structuredClone(build.recipe), generatedBy: { placements: {}, splines: {} } };
  return {
    ...(painted ? { painted } : {}),
    ...(waterWarnings.length ? { waterWarnings } : {}),
    level: {
      schema: LEVEL_SCHEMA,
      id: levelId,
      settings: keep ? structuredClone(keep.settings) : {
        gravity: [...LevelSettingsFields.gravity.default],
        killZ: LevelSettingsFields.killZ.default,
        cellSize,
        wind: { directionDeg: 45, strength: .3, gust: .3 },
        viewDistance: WORLD_VIEW_DISTANCE,
        loadRange: LevelSettingsFields.loadRange.default,
        landmarkDistance: LevelSettingsFields.landmarkDistance.default,
      },
      actors,
    },
    terrain: dataDocument(TerrainAssetType, terrainAsset, structuredClone(build.def) as unknown as Record<string, unknown>),
    terrainFile: `terrain/${terrainId}.terrain.json`,
    recipe: dataDocument(WorldRecipeAssetType, recipeAsset, recipe as unknown as Record<string, unknown>),
    counts: { placements, placeholders, meshes },
  };
}
