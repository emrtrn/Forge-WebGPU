// `npm run world:brief` (plan 2b `tools/world`; Forge WebGL
// tools/world/worldBriefRun.ts, rewritten for the new level format): builds
// the level of a `*.worldbrief.json` in the brief's folder.
//
// Reads the brief, its region profile and its ground cover through the
// project's asset index (labels), builds in memory
// (`src/engine/worldbuilder/build`), converts to a level and writes it through
// the save service. The level is a folder: `level.json`, `cells.json`,
// `cells/`, `terrain/<id>.terrain.json` with its tiles, and
// `<folder>.worldrecipe.json`. An existing level is replaced only with `force`
// (it may hold editor changes) and keeps its level id, its settings and its
// scene settings actors (user decision 2026-11-25). A recipe of the project
// the brief or cover names is generated first when it has no output.

import { readdir, readFile } from "node:fs/promises";
import { join, posix } from "node:path";
import {
  CELLS_DIR,
  createId,
  dataDocument,
  fileLabel,
  GeologyProfileAssetType,
  GroundCoverAssetType,
  isId,
  isJsonObject,
  LEVEL_FILE,
  normalizeLevel,
  normalizeLevelCell,
  RegionProfileAssetType,
  stringifyDocument,
  WorldBriefAssetType,
  type AssetId,
  type JsonObject,
  type LevelId,
} from "../../src/core/index.ts";
import { readSheetEntries } from "../../src/engine/plant/familySheet.ts";
import { recipeGenerator } from "../../src/engine/procgen/recipeOutputs.ts";
import { buildWorldFromBrief, worldRecipes, type WorldBuild, type WorldBuildInput } from "../../src/engine/worldbuilder/build/worldBuild.ts";
import { hasLook, sceneSettingsActors } from "../../src/engine/worldbuilder/build/sceneSettings.ts";
import { buildingModelIds } from "../../src/engine/worldbuilder/build/modelResolver.ts";
import { worldLevel, type WorldLevel, type WorldLevelOptions } from "../../src/engine/worldbuilder/build/worldLevel.ts";
import { generatedSources } from "../../src/engine/worldbuilder/generatedModels.ts";
import { normalizeGroundCover, type GroundCover } from "../../src/engine/worldbuilder/groundCover.ts";
import type { TerrainGeologySelection } from "../../src/engine/terrain/terrainGeology.ts";
import { normalizeGeologyProfile, type GeologyProfile } from "../../src/engine/worldbuilder/geologyProfile.ts";
import { RIVER_PEBBLES, rockFamilyModels, withFamilyFormations, withFamilyRocks } from "../../src/engine/worldbuilder/rockFamilies.ts";
import { applyRoadVariant, extendRegionProfile, normalizeRegionProfile, profileRoadSpecs, regionProfileAssetIds, resolveRegionProfileRoads, type RegionProfile } from "../../src/engine/worldbuilder/regionProfile.ts";
import type { FenceMeasures } from "../../src/engine/worldbuilder/stage.ts";
import { settlementLandform } from "../../src/engine/worldbuilder/settlementLayout.ts";
import { roadModuleId, roadRecipeSummary, type RoadRecipeDocument } from "../../src/engine/procgen/road/roadRecipe.ts";
import { normalizeWorldBrief, type WorldBuildStep } from "../../src/engine/worldbuilder/worldBrief.ts";
import { LIBRARY_DIR } from "../assets/engineContent.ts";
import { buildingFootprints } from "./buildingFootprints.ts";
import { openWorldProject, type WorldProject } from "./worldProject.ts";
import { writeWorld } from "./worldWrite.ts";

export interface WorldBriefRunOptions {
  /** Only supplied by the isolated terrain comparison runner. */
  readonly terrainExperiment?: WorldBuildInput["terrainExperiment"];
  readonly onRoadBake?: WorldBuildInput["onRoadBake"];
  readonly engineRoot: string;
  readonly projectRoot: string;
  /** Project-relative `*.worldbrief.json`; its folder is the level's. */
  readonly brief: string;
  /** Build in a fresh level folder and save a copy of the source brief there. */
  readonly out?: string | undefined;
  /** A random-world request saves its brief in the same transaction as its level. */
  readonly sourceBrief?: { readonly data: JsonObject; readonly id: AssetId; readonly base: string | null };
  /** Replace an existing level. */
  readonly force?: boolean | undefined;
  /** The open project, when the caller has read from it already. */
  readonly project?: WorldProject | undefined;
  /** Told as each build step starts. */
  readonly onProgress?: ((step: WorldBuildStep) => void) | undefined;
}

export interface WorldBriefRunResult {
  /** Project-relative level folder. */
  readonly folder: string;
  readonly levelId: LevelId;
  readonly build: WorldBuild;
  readonly level: WorldLevel;
  readonly written: string[];
  readonly removed: string[];
}

/** A project path with plain segments: no `..`, no drive, no empty part. */
export function projectRelative(path: string, label: string): string {
  const normalized = path.replace(/\\/g, "/").replace(/\/+$/, "");
  if (!normalized || /^[a-z][a-z\d+.-]*:/i.test(normalized) || normalized.startsWith("/")
    || normalized.split("/").some((part) => part === "" || part === "." || part === "..")) {
    throw new Error(`${label} must be a path inside the project: ${path}`);
  }
  return normalized;
}

interface ExistingLevel {
  /** Null when the document names no usable id. */
  readonly id: LevelId | null;
  /** Its settings and scene settings actors, for the level built over it. */
  readonly keep: WorldLevelOptions["keep"];
}

/** The level in `folder`, or undefined when there is none. */
async function existingLevel(project: WorldProject, folder: string): Promise<ExistingLevel | undefined> {
  const readJson = async (path: string): Promise<unknown> => {
    const text = await readFile(join(project.root, folder, path), "utf8");
    try {
      return JSON.parse(text) as unknown;
    } catch (error) {
      throw new Error(`existing level ${folder}/${path} is not JSON: ${(error as Error).message}`);
    }
  };
  const missing = (error: NodeJS.ErrnoException): undefined => {
    if (error.code === "ENOENT") return undefined;
    throw error;
  };
  const json = await readJson(LEVEL_FILE).catch(missing);
  if (json === undefined) return undefined;
  const options = { strict: false, registry: project.registry, resolveClass: project.index.resolveClass };
  const persistent = normalizeLevel(json, options).value;
  if (!persistent) return { id: isJsonObject(json) && isId(json.id, "level") ? json.id : null, keep: undefined };
  // A scene settings actor can stand in a cell (a directional light left spatially loaded).
  const actors = [...persistent.actors];
  const cells = (await readdir(join(project.root, folder, CELLS_DIR)).catch(missing)) ?? [];
  for (const name of cells.filter((one) => one.endsWith(".json")).sort()) {
    actors.push(...(normalizeLevelCell(await readJson(`${CELLS_DIR}/${name}`), options).value?.actors ?? []));
  }
  const kept = sceneSettingsActors(actors, options);
  return { id: persistent.id, keep: { settings: persistent.settings, actors: kept, look: hasLook(kept, options) } };
}

/**
 * Generates the straight module of each road recipe the profile names that is the project's own and has none
 * yet (PRI-K6). A pack's recipe ships its module; a missing one is reported by the asset check.
 */
async function generateRoadModules(project: WorldProject, options: WorldBriefRunOptions, profile: RegionProfile): Promise<WorldProject> {
  const labels = [...new Set(profileRoadSpecs(profile).flatMap(([, road]) => (road.recipe ? [road.recipe] : [])))].flatMap((recipe) => {
    const entry = project.index.entries.get(recipe);
    if (entry?.type !== "forge.roadRecipe" || !project.manifest.contentRoots.includes(entry.root) || project.index.entries.has(roadModuleId(recipe))) return [];
    return [fileLabel(entry.root, entry.path)];
  });
  if (labels.length === 0) return project;
  const { generateFromRecipe } = await import("../procgen/generate.ts");
  for (const recipe of labels) await generateFromRecipe({ engineRoot: options.engineRoot, projectRoot: options.projectRoot, recipe });
  return openWorldProject(options.engineRoot, options.projectRoot);
}

/** The entries of every family sheet of the project (its packs' too). */
const sheetsOf = (project: WorldProject) =>
  [...project.index.entries.values()].filter((entry) => entry.type === "forge.familySheet").map((entry) => readSheetEntries(project.index.jsonAssets.get(entry.id)));

/**
 * Generates the project's own recipes that have no output yet (vegetation plan §7.2; user decision 2026-11-25:
 * existing output is never touched, a pack is read-only and a rejected recipe stays as it is).
 */
async function generateMissing(project: WorldProject, options: WorldBriefRunOptions, recipes: readonly AssetId[]): Promise<WorldProject> {
  const sources = generatedSources(project.index, sheetsOf(project));
  const visited = new Set<AssetId>();
  const ordered: AssetId[] = [];
  const visit = (id: AssetId): void => {
    const entry = project.index.entries.get(id);
    if (visited.has(id) || !entry || !project.manifest.contentRoots.includes(entry.root) || sources(id)?.state !== "missing") return;
    visited.add(id);
    const doc = project.index.jsonAssets.get(id) as JsonObject | undefined;
    if ((entry.type === "forge.deadwoodRecipe" || entry.type === "forge.litterRecipe") && isId(doc?.linked, "asset")) {
      const linkedType = project.index.entries.get(doc.linked)?.type;
      if (linkedType === "forge.treeRecipe" || (entry.type === "forge.litterRecipe" && linkedType === "forge.rockRecipe")) visit(doc.linked);
    }
    ordered.push(id);
  };
  for (const recipe of recipes) visit(recipe);
  const labels = ordered.map((recipe) => {
    const entry = project.index.entries.get(recipe)!;
    return fileLabel(entry.root, entry.path);
  });
  if (labels.length === 0) return project;
  const { generateFromRecipe } = await import("../procgen/generate.ts");
  for (const recipe of labels) await generateFromRecipe({ engineRoot: options.engineRoot, projectRoot: options.projectRoot, recipe });
  return openWorldProject(options.engineRoot, options.projectRoot);
}

/** A region profile's content, over the profile its `base` names. */
function readRegionProfile(project: WorldProject, label: string): Readonly<Record<string, unknown>> {
  const own = project.readData(label, RegionProfileAssetType, "region profile");
  if (own.base === undefined) return own;
  if (typeof own.base !== "string") throw new Error(`region profile ${label}: base must be a *.regionprofile.json file`);
  const base = project.readData(own.base, RegionProfileAssetType, "base region profile");
  if (base.base !== undefined) throw new Error(`region profile ${label}: its base ${own.base} has a base of its own; only one level is read`);
  return extendRegionProfile(base, own);
}

/** The profile a geology selection names. */
function readGeologyProfile(project: WorldProject, selection: TerrainGeologySelection | undefined): GeologyProfile | undefined {
  return selection && normalizeGeologyProfile(project.readData(selection.profile, GeologyProfileAssetType, "geology profile"));
}

export async function runWorldBrief(options: WorldBriefRunOptions): Promise<WorldBriefRunResult> {
  const briefPath = projectRelative(options.brief, "brief");
  if (!briefPath.endsWith(".worldbrief.json")) throw new Error(`brief must be a *.worldbrief.json file: ${briefPath}`);
  const sourceFolder = posix.dirname(briefPath);
  if (sourceFolder === ".") throw new Error(`a brief sits in its level's folder, not at the project root: ${briefPath}`);
  const folder = options.out === undefined ? sourceFolder : projectRelative(options.out, "out");
  const targetLower = folder.toLowerCase(), sourceLower = sourceFolder.toLowerCase();
  if (options.out !== undefined && (targetLower === sourceLower || targetLower.startsWith(`${sourceLower}/`) || options.force)) {
    throw new Error("--out requires a fresh level folder distinct from the source; omit --force");
  }
  let project = options.project ?? await openWorldProject(options.engineRoot, options.projectRoot);

  const source = options.sourceBrief?.data ?? project.readData(briefPath, WorldBriefAssetType, "world brief");
  const { brief: sourceWorld, issues } = normalizeWorldBrief(source);
  if (!sourceWorld) throw new Error(`invalid world brief ${briefPath}:\n  ${issues.join("\n  ")}`);
  if (issues.length) throw new Error(`invalid world brief ${briefPath}:\n  ${issues.join("\n  ")}`);

  // The family's models are this machine's own: without all of them the world stands on the generated rocks.
  const family = sourceWorld.rockFamily;
  const missingRocks = family ? rockFamilyModels(family).filter((id) => project.index.entries.get(id)?.type !== "forge.model") : [];
  const rocks = family && missingRocks.length === 0 ? family : null;
  const brief = rocks ? withFamilyRocks(sourceWorld, rocks) : sourceWorld;
  const pebbles = rocks ? RIVER_PEBBLES[rocks] : [];
  const missingPebbles = pebbles.filter((id) => project.index.entries.get(id)?.type !== "forge.foliageType");

  const previous = await existingLevel(project, folder);
  if (previous !== undefined && !options.force) {
    throw new Error(`${folder}/${LEVEL_FILE} exists; it may hold editor changes. Use --out <new folder> to keep it, or --force to replace its terrain and placements.`);
  }
  const levelId = previous?.id ?? createId("level");

  let profile: RegionProfile | null = null;
  if (brief.regionProfile) {
    const normalized = normalizeRegionProfile(readRegionProfile(project, brief.regionProfile));
    if (!normalized.profile || normalized.issues.length) {
      throw new Error(`region profile ${brief.regionProfile}: ${normalized.issues.join("; ")}`);
    }
    profile = normalized.profile;
  }
  let cover: GroundCover | null = null;
  if (brief.cover) {
    const normalized = normalizeGroundCover(project.readData(brief.cover.file, GroundCoverAssetType, "ground cover"));
    if (!normalized.cover) throw new Error(`ground cover ${brief.cover.file}: ${normalized.issues.join("; ")}`);
    cover = normalized.cover;
    const missing = cover.plants.filter((plant) => plant.foliageType !== null && !project.index.entries.has(plant.foliageType));
    if (missing.length) throw new Error(`ground cover ${brief.cover.file} names foliage type(s) not in the project: ${missing.map((plant) => `${plant.foliageType} (${plant.id})`).join(", ")}`);
  }
  if (profile) {
    applyRoadVariant(profile, cover?.id ?? null, settlementLandform(brief));
    project = await generateRoadModules(project, options, profile);
    const roadProblems = resolveRegionProfileRoads(profile, (recipe) => {
      const doc = project.index.jsonAssets.get(recipe);
      return project.index.entries.get(recipe)?.type === "forge.roadRecipe" && doc ? roadRecipeSummary(recipe, doc as unknown as RoadRecipeDocument) : null;
    });
    if (roadProblems.length) throw new Error(`region profile ${brief.regionProfile}: ${roadProblems.join("; ")}`);
    // A level naming an asset the project lacks does not start: refuse to build one.
    const missing = regionProfileAssetIds(profile).filter(({ id }) => !project.index.entries.has(id));
    if (missing.length) {
      throw new Error(`region profile ${brief.regionProfile} names asset(s) not in the project: ${missing.map(({ id, where }) => `${id} (${where})`).join(", ")}`);
    }
  }
  const lakeProfile = brief.cover?.lakeEcosystem ?? cover?.lakeEcosystem?.profile;
  if (lakeProfile && lakeProfile !== "none" && brief.water.some(({ kind }) => kind === "lake")
    && project.index.entries.get(lakeProfile)?.type !== "forge.lakeEcosystemProfile") {
    throw new Error(`Lake ecosystem profile ${lakeProfile} is not available in the project.`);
  }
  const riverProfile = brief.cover?.riverEcosystem ?? cover?.riverEcosystem?.profile;
  if (riverProfile && riverProfile !== "none" && brief.riverBeds === 2 && brief.water.some(({ kind }) => kind === "river")
    && project.index.entries.get(riverProfile)?.type !== "forge.riverEcosystemProfile") {
    throw new Error(`River ecosystem profile ${riverProfile} is not available in the project.`);
  }

  const readProfile = readGeologyProfile(project, brief.geology);
  const geologyProfile = readProfile && rocks ? withFamilyFormations(readProfile, rocks) : readProfile;
  const profileModels = [...[...Object.values(profile?.roles ?? {}), ...(profile?.streetFurniture ?? [])].flatMap(({ assetIds }) => assetIds ?? []), ...(brief.yards ? Object.values(profile?.gardens ?? {}).flat() : [])];
  const recipes = [...new Set([...worldRecipes(brief, cover, geologyProfile), ...profileModels
    .filter((id): id is AssetId => ["forge.buildingRecipe", "forge.propRecipe", "forge.treeRecipe", "forge.grassRecipe"].includes(project.index.entries.get(id as AssetId)?.type ?? ""))])];
  const typeOf = (id: AssetId): string => project.index.entries.get(id)?.type ?? "";
  // Only a geology profile's formations may name a ready model.
  const formationModels = new Set(Object.values(geologyProfile?.formations?.models ?? {}).flat().filter((id) => typeOf(id) === "forge.model"));
  const unknown = recipes.filter((recipe) => recipeGenerator(typeOf(recipe)) === null && !formationModels.has(recipe));
  if (unknown.length) throw new Error(`${briefPath}: no model recipe in the project: ${unknown.join(", ")}`);
  if ((brief.geology?.generatorVersion ?? 0) >= 4) {
    const nonRock = Object.values(geologyProfile?.formations?.models ?? {}).flat().filter((id) => typeOf(id) !== "forge.rockRecipe" && !formationModels.has(id));
    if (nonRock.length) throw new Error(`geology profile ${brief.geology!.profile} names formations that are neither rock recipes nor models: ${nonRock.join(", ")}`);
  }
  const grown = (cover?.plants ?? []).flatMap((plant) => (plant.recipe ? [plant.recipe] : [])).filter((recipe) => project.index.entries.get(recipe)!.type === "forge.rockRecipe");
  if (grown.length) throw new Error(`ground cover ${brief.cover!.file} grows rock recipe(s): ${grown.join(", ")}`);
  project = await generateMissing(project, options, recipes);
  const generated = generatedSources(project.index, sheetsOf(project));

  const assetIdForFile = (file: string): string | null => (isId(file, "asset") ? (project.index.entries.has(file) ? file : null) : project.assetIdOf(file));
  const footprints = await buildingFootprints(project, [...buildingModelIds({ brief, profile, assetIdForFile, generated }).values()].flat());

  const fenceStyles = new Map([...Object.values(profile?.roles ?? {}).flatMap(({ fence }) => fence?.assetIds ?? []), ...(brief.yards ? profile?.gardens?.fences ?? [] : [])].flatMap((id): [string, FenceMeasures][] => {
    const { height, depth, bay } = (project.index.entries.get(id as AssetId)?.type === "forge.fenceStyle" ? project.index.jsonAssets.get(id as AssetId) : undefined) as unknown as Partial<FenceMeasures> | undefined ?? {};
    if (height === undefined || depth === undefined || bay === undefined) throw new Error(`region profile ${brief.regionProfile} names ${id} as a fence style; it is not a readable forge.fenceStyle`);
    return [[id, { height, depth, bay }]];
  }));

  const build = buildWorldFromBrief({
    terrainExperiment: options.terrainExperiment,
    onRoadBake: options.onRoadBake,
    brief, profile, cover, geologyProfile, generated, riverPebbles: missingPebbles.length ? [] : pebbles, assetIdForFile, modelFootprint: (id) => footprints.get(id) ?? null, fenceStyles, onProgress: options.onProgress,
  });
  options.onProgress?.("files");
  const level = worldLevel(build, { levelId, terrainId: brief.terrain.id, keep: previous?.keep });
  const name = posix.basename(folder);
  const { written, removed } = await writeWorld(project, {
    folder,
    level,
    tileBytes: build.tileBytes,
    globalBytes: build.globalBytes,
    ...(build.riverGround ? { riverGround: build.riverGround } : {}),
    ...(build.roadGround ? { roadGround: build.roadGround } : {}),
    ...(build.geologyAnalysisBytes ? { geologyAnalysisBytes: build.geologyAnalysisBytes } : {}),
    freshFolder: options.out !== undefined,
    freshLevel: !options.force,
    texts: [
      { path: `${name}.worldrecipe.json`, text: stringifyDocument(level.recipe) },
      ...(options.sourceBrief ? [{
        path: posix.basename(briefPath),
        base: options.sourceBrief.base,
        text: stringifyDocument(dataDocument(WorldBriefAssetType, options.sourceBrief.id, source)),
      }] : options.out === undefined ? [] : [{
        path: `${name}.worldbrief.json`, text: stringifyDocument(dataDocument(WorldBriefAssetType, createId("asset"), source)),
      }]),
    ],
  });
  const warnings = [...build.warnings, ...(level.waterWarnings ?? []),
    ...(missingRocks.length ? [`${family} rock models are not in the local library (${LIBRARY_DIR}/rocks, ${missingRocks.length} missing); generated rocks stand in`] : []),
    ...(missingPebbles.length && build.ground.courses.some(({ shape }) => shape) ? [`${rocks} river pebbles are not in the local library (${LIBRARY_DIR}/rocks, ${missingPebbles.length} missing); the bed keeps its painted gravel only`] : [])];
  return { folder, levelId, build: { ...build, warnings }, level, written, removed };
}
