// Acceptance count of an import (plan 2b "importer acceptance"): per level,
// what the Forge source holds and what the written level holds, counted
// independently (raw source files on one side, the level folder on disk on
// the other), with the reason of every difference the importer knows of.
// Visual equivalence waits for the Faz 3 gate.

import { readdir, readFile } from "node:fs/promises";
import { join } from "node:path";
import { isJsonObject, type JsonObject } from "../../src/core/index.ts";
import type { ForgeLevelReport } from "../../src/engine/forgeImport/forgeLevel.ts";
import type { ImportRunResult } from "./importRun.ts";
import type { ForgeSource } from "./forgeSource.ts";
import { readForgeLevel } from "./levelRead.ts";
import { compareEnvironment } from "./compareEnvironment.ts";

export interface CountRow {
  readonly what: string;
  readonly source: number;
  readonly target: number;
  /** Why they differ; empty when they match. */
  readonly note: string;
}

const waterAndPlanar = {
  oceanWaters: "forge.ocean",
  waterBodies: "forge.lake",
  riverWaters: "forge.river",
  reflectionPlanes: "forge.mirrorPlane",
  reflectiveSurfaces: "forge.reflectiveSurface",
} as const;

type WaterOrPlanar = keyof typeof waterAndPlanar;

function waterAndPlanarCounts(): Record<WaterOrPlanar, number> {
  return { oceanWaters: 0, waterBodies: 0, riverWaters: 0, reflectionPlanes: 0, reflectiveSurfaces: 0 };
}

interface SourceCounts {
  shapes: number;
  models: number;
  playerStarts: number;
  otherMarkers: number;
  landscapes: number;
  heightFog: number;
  /** Directional, point and spot lights of the level and its cells (other types are not Forge's). */
  lights: number;
  skyAtmosphere: number;
  /** A sky, a `reflection` actor or a background / ambient world setting: Forge lit the level with them. */
  skyLight: number;
  cloudLayer: number;
  worldEnvironment: number;
  postProcess: number;
  /** `puddleWaters` bodies. */
  puddles: number;
  waterAndPlanar: ReturnType<typeof waterAndPlanarCounts>;
  cells: number;
  cellKeys: string[];
  foliageInstances: number;
  foliageRules: number;
  /** Model placements with a colour (a shape's colour is its own row). */
  tintedModels: number;
  /** Placements that cast no shadow: their own `castShadow: false`, else the level's switch off. */
  shadowless: number;
  /** Model placements with a material override. */
  materialOverrides: number;
  /** Landscapes with a material. */
  landscapeMaterials: number;
}

function sourceLights(doc: unknown): number {
  if (!isJsonObject(doc) || !Array.isArray(doc.lights)) return 0;
  return doc.lights.filter((light) => isJsonObject(light) && ["directional", "point", "spot"].includes(String(light.type))).length;
}

/** `missing`: groups whose placements were left out (no model in the target): their colour, shadow and material are not counted. */
function sourcePlacements(doc: JsonObject, counts: SourceCounts, staticCastShadow: boolean, missing: ReadonlySet<string>): void {
  for (const group of Array.isArray(doc.instances) ? doc.instances : []) {
    if (!isJsonObject(group) || typeof group.assetId !== "string" || !Array.isArray(group.placements)) continue;
    const n = group.placements.length;
    const placements = group.placements.filter(isJsonObject);
    const shape = group.assetId.startsWith("shape:");
    const marker = group.assetId.startsWith("marker:");
    if (shape) counts.shapes += n;
    else if (group.assetId === "marker:playerStart") counts.playerStarts += n;
    else if (marker) counts.otherMarkers += n;
    else counts.models += n;
    if (marker || missing.has(group.assetId)) continue;
    counts.shadowless += placements.filter((placement) => (typeof placement.castShadow === "boolean" ? placement.castShadow : staticCastShadow) === false).length;
    if (shape) continue;
    counts.tintedModels += placements.filter((placement) => typeof placement.color === "string").length;
    counts.materialOverrides += placements.filter((placement) => typeof placement.materialSlot === "string" && placement.materialSlot !== "").length;
  }
}

async function sourceCounts(source: ForgeSource, path: string, missing: ReadonlySet<string>): Promise<SourceCounts> {
  const level = await readForgeLevel(source, path);
  const layout = level.input.layout as JsonObject;
  const counts: SourceCounts = {
    shapes: 0, models: 0, playerStarts: 0, otherMarkers: 0,
    landscapes: Array.isArray(layout.landscapes) ? layout.landscapes.length : 0,
    heightFog: isJsonObject(layout.heightFog) ? 1 : 0,
    lights: sourceLights(layout) + level.input.cells.reduce((sum, cell) => sum + sourceLights(cell.doc), 0),
    skyAtmosphere: isJsonObject(layout.skyAtmosphere) ? 1 : 0,
    skyLight: isJsonObject(layout.skyAtmosphere) || isJsonObject(layout.reflection)
      || (isJsonObject(layout.worldSettings) && ["backgroundColor", "ambientColor", "ambientIntensity"].some((key) => (layout.worldSettings as JsonObject)[key] !== undefined))
      ? 1 : 0,
    cloudLayer: isJsonObject(layout.cloudLayer) ? 1 : 0,
    worldEnvironment: isJsonObject(layout.worldEnvironment) ? 1 : 0,
    postProcess: isJsonObject(layout.postProcess) ? 1 : 0,
    puddles: Array.isArray(layout.puddleWaters) ? layout.puddleWaters.length : 0,
    waterAndPlanar: waterAndPlanarCounts(),
    cells: level.input.cells.length,
    cellKeys: level.input.cells.map((cell) => cell.key),
    foliageInstances: 0,
    foliageRules: 0,
    tintedModels: 0,
    shadowless: 0,
    materialOverrides: 0,
    landscapeMaterials: (Array.isArray(layout.landscapes) ? layout.landscapes : [])
      .filter((landscape) => isJsonObject(landscape) && typeof landscape.material === "string" && landscape.material !== "").length,
  };
  for (const field of Object.keys(waterAndPlanar) as WaterOrPlanar[]) {
    const items = layout[field];
    if (Array.isArray(items)) counts.waterAndPlanar[field] = items.length;
  }
  // Forge's static shadow switch, off when a level does not say (SceneRuntimeCore).
  const settings = isJsonObject(layout.worldSettings) ? layout.worldSettings : {};
  const staticCastShadow = settings.staticObjectsCastShadow === true;
  sourcePlacements(layout, counts, staticCastShadow, missing);
  for (const cell of level.input.cells) if (isJsonObject(cell.doc)) sourcePlacements(cell.doc, counts, staticCastShadow, missing);
  // Painted instances of the sidecar and of its cell files (a partitioned level), raw.
  const base = path.replace(/\.level\.json$/, "");
  if (await source.exists(`${base}.foliage.json`)) {
    const doc = await source.readJson(`${base}.foliage.json`);
    const instancesOf = (value: unknown): number => (isJsonObject(value) && Array.isArray(value.groups) ? value.groups : [])
      .reduce((sum: number, group) => sum + (isJsonObject(group) && Array.isArray(group.instances) ? group.instances.length : 0), 0);
    if (isJsonObject(doc)) {
      counts.foliageInstances += instancesOf(doc);
      counts.foliageRules = Array.isArray(doc.landscapeRules) ? doc.landscapeRules.length : 0;
      for (const key of Array.isArray(doc.foliageCells) ? doc.foliageCells : []) {
        const cell = `${base}.cells/foliage/${String(key)}.foliage.json`;
        if (await source.exists(cell)) counts.foliageInstances += instancesOf(await source.readJson(cell));
      }
    }
  }
  return counts;
}

interface TargetCounts {
  actors: number;
  shapes: number;
  meshes: number;
  roles: number;
  terrains: number;
  heightFog: number;
  lights: number;
  skyAtmosphere: number;
  skyLight: number;
  cloudLayer: number;
  worldEnvironment: number;
  postProcess: number;
  puddles: number;
  waterAndPlanar: ReturnType<typeof waterAndPlanarCounts>;
  playerStarts: number;
  cells: number;
  persistent: number;
  tintedMeshes: number;
  shadowless: number;
  materialOverrides: number;
  terrainMaterials: number;
  /** `forge.landscapeFoliage` rules on the terrains. */
  foliageRules: number;
  /** Instances `foliage.json` lists. */
  foliageInstances: number;
  /** Actor names per cell key. */
  cellActors: Map<string, string[]>;
}

async function targetCounts(projectRoot: string, folder: string): Promise<TargetCounts> {
  const counts: TargetCounts = {
    actors: 0, shapes: 0, meshes: 0, roles: 0, terrains: 0, heightFog: 0, lights: 0, playerStarts: 0,
    skyAtmosphere: 0, skyLight: 0, cloudLayer: 0, worldEnvironment: 0, postProcess: 0, puddles: 0, cells: 0, persistent: 0, cellActors: new Map(),
    waterAndPlanar: waterAndPlanarCounts(),
    tintedMeshes: 0, shadowless: 0, materialOverrides: 0, terrainMaterials: 0, foliageRules: 0, foliageInstances: 0,
  };
  const count = (doc: unknown, persistent: boolean): void => {
    const key = isJsonObject(doc) && typeof doc.cell === "string" ? doc.cell : null;
    for (const actor of isJsonObject(doc) && Array.isArray(doc.actors) ? doc.actors : []) {
      if (!isJsonObject(actor)) continue;
      counts.actors += 1;
      if (key !== null) counts.cellActors.set(key, [...(counts.cellActors.get(key) ?? []), String(actor.name)]);
      if (persistent) counts.persistent += 1;
      const components = isJsonObject(actor.components) ? Object.values(actor.components) : [];
      if (components.some((component) => isJsonObject(component) && String(component.type).startsWith("forge.playerStart@")) ||
          (components.length === 0 && actor.name === "Player Start")) counts.playerStarts += 1;
      for (const component of components) {
        const type = isJsonObject(component) && typeof component.type === "string" ? component.type.split("@")[0] : "";
        const data = isJsonObject(component) ? component : {};
        if ((type === "forge.shape" || type === "forge.staticMesh") && data.castShadow === false) counts.shadowless += 1;
        if (type === "forge.shape") counts.shapes += 1;
        else if (type === "forge.staticMesh") {
          counts.meshes += 1;
          if (typeof data.color === "string") counts.tintedMeshes += 1;
          if (Array.isArray(data.materials) && data.materials.length > 0) counts.materialOverrides += 1;
        } else if (type === "forge.worldRole") counts.roles += 1;
        else if (type === "forge.terrain") {
          counts.terrains += 1;
          if (typeof data.material === "string") counts.terrainMaterials += 1;
        }
        else if (type === "forge.landscapeFoliage") counts.foliageRules += Array.isArray(data.rules) ? data.rules.length : 0;
        else if (type === "forge.heightFog") counts.heightFog += 1;
        else if (type === "forge.directionalLight" || type === "forge.pointLight" || type === "forge.spotLight") counts.lights += 1;
        else if (type === "forge.skyAtmosphere") counts.skyAtmosphere += 1;
        else if (type === "forge.skyLight") counts.skyLight += 1;
        else if (type === "forge.cloudLayer") counts.cloudLayer += 1;
        else if (type === "forge.worldEnvironment") counts.worldEnvironment += 1;
        else if (type === "forge.postProcess") counts.postProcess += 1;
        else if (type === "forge.puddle") counts.puddles += 1;
        else {
          const field = (Object.keys(waterAndPlanar) as WaterOrPlanar[]).find((key) => waterAndPlanar[key] === type);
          if (field) counts.waterAndPlanar[field] += 1;
        }
      }
    }
  };
  const dir = join(projectRoot, folder);
  count(JSON.parse(await readFile(join(dir, "level.json"), "utf8")), true);
  let cellFiles: string[] = [];
  try {
    cellFiles = (await readdir(join(dir, "cells"))).filter((name) => name.endsWith(".json"));
  } catch {
    cellFiles = [];
  }
  counts.cells = cellFiles.length;
  for (const name of cellFiles) count(JSON.parse(await readFile(join(dir, "cells", name), "utf8")), false);
  try {
    const foliage = JSON.parse(await readFile(join(dir, "foliage.json"), "utf8")) as { cells?: Array<{ counts?: number[] }> };
    for (const cell of foliage.cells ?? []) counts.foliageInstances += (cell.counts ?? []).reduce((sum, n) => sum + n, 0);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
  }
  return counts;
}

/**
 * Why a partitioned level has other cells now. Forge kept the level file's own
 * placements (its Player Start) in the persistent level; an actor now goes to
 * the cell it stands in (A11).
 */
function cellDifference(source: readonly string[], target: ReadonlyMap<string, readonly string[]>): string {
  const onlyTarget = [...target.keys()].filter((key) => !source.includes(key)).sort();
  const onlySource = source.filter((key) => !target.has(key)).sort();
  const describe = (key: string): string => `${key} (${target.get(key)!.join(", ")})`;
  const known = onlySource.length === 0 && onlyTarget.every((key) => target.get(key)!.every((name) => name === "Player Start"));
  return `${known ? "" : "? "}only in the target: ${onlyTarget.map(describe).join("; ") || "-"}; only in the source: ${onlySource.join(", ") || "-"}`
    + (known ? ". Forge kept the level file's placements in the persistent level; an actor now goes to the cell it stands in (A11)" : "");
}

/** Rows per level of an import that was written. */
export async function compareImport(projectRoot: string, source: ForgeSource, result: ImportRunResult): Promise<Map<string, CountRow[]>> {
  const tables = new Map<string, CountRow[]>();
  for (const { folder, report } of result.levels) {
    const s = await sourceCounts(source, report.source, new Set(report.missingAssets.map((entry) => entry.assetId)));
    const t = await targetCounts(projectRoot, folder);
    const missing = report.missingAssets.reduce((sum, entry) => sum + entry.placements, 0);
    const row = (what: string, sourceCount: number, targetCount: number, note: string): CountRow =>
      ({ what, source: sourceCount, target: targetCount, note: sourceCount === targetCount ? "" : note });
    const environment = s.skyAtmosphere + s.skyLight + s.cloudLayer + s.worldEnvironment + s.postProcess;
    const missingNote = report.missingAssets.map((entry) => `${entry.assetId} ${entry.placements}`).join(", ");
    const waterRows = (Object.keys(waterAndPlanar) as WaterOrPlanar[]).map((field) => {
      const skipped = report.notConverted.filter((entry) => entry.field.startsWith(`${field}[`) && entry.field.endsWith("]"))
        .reduce((total, entry) => total + entry.count, 0);
      return row(`${field} → ${waterAndPlanar[field]}`, s.waterAndPlanar[field], t.waterAndPlanar[field],
        s.waterAndPlanar[field] - t.waterAndPlanar[field] === skipped ? `${skipped} actors skipped (see import report)` : "?");
    });
    const sourceActors = s.shapes + s.models + s.playerStarts + s.landscapes + s.heightFog + s.lights + environment + s.puddles
      + waterRows.reduce((total, entry) => total + entry.source, 0);
    const waterSkipped = waterRows.reduce((total, entry) => total + entry.source - entry.target, 0);
    const knownActorDifference = waterRows.every((entry) => entry.note !== "?") && t.actors === sourceActors - missing - waterSkipped;
    const actorDifference = [missing ? `placements without a model: ${missing}` : "", waterSkipped ? `water and planar actors skipped: ${waterSkipped}` : ""]
      .filter(Boolean).join(", ");
    tables.set(`${report.source} → ${folder}`, [
      ...await compareEnvironment(source, report.source, projectRoot, folder),
      row("shape placements → forge.shape", s.shapes, t.shapes, "?"),
      row("model placements → forge.staticMesh", s.models, t.meshes,
        missing === s.models - t.meshes ? `no model in the target: ${missingNote}` : "?"),
      row("Player Start markers → Player Start actors", s.playerStarts, t.playerStarts, "?"),
      row("other markers", s.otherMarkers, 0, "no converter yet (reported, phase 6)"),
      row("landscapes → forge.terrain", s.landscapes, t.terrains, "?"),
      row("heightFog → forge.heightFog", s.heightFog, t.heightFog, "?"),
      row("lights → light actors", s.lights, t.lights, "?"),
      row("skyAtmosphere → forge.skyAtmosphere", s.skyAtmosphere, t.skyAtmosphere, "?"),
      row("sky / reflection / background and ambient → forge.skyLight", s.skyLight, t.skyLight, "?"),
      row("cloudLayer → forge.cloudLayer", s.cloudLayer, t.cloudLayer, "?"),
      row("worldEnvironment → forge.worldEnvironment", s.worldEnvironment, t.worldEnvironment, "?"),
      row("postProcess → forge.postProcess", s.postProcess, t.postProcess, "?"),
      row("puddleWaters → forge.puddle", s.puddles, t.puddles, "?"),
      ...waterRows,
      row("model placement colours → forge.staticMesh color", s.tintedModels, t.tintedMeshes, "?"),
      row("placements casting no shadow → castShadow false", s.shadowless, t.shadowless, "?"),
      row("model materialSlot → forge.staticMesh materials", s.materialOverrides, t.materialOverrides,
        report.notConverted.some((entry) => entry.field.startsWith("instances[].materialSlot=")) ? "material or model slots not in the target (report)" : "?"),
      row("landscape materials → forge.terrain material", s.landscapeMaterials, t.terrainMaterials,
        report.notConverted.some((entry) => entry.field.startsWith("landscapes[].material=")) ? "material not in the target (report)" : "?"),
      row("actors (placements + terrain + fog + lights + environment + water + planar)", sourceActors, t.actors, knownActorDifference ? actorDifference : "?"),
      row("cells", s.cells, t.cells, s.cells === 0
        ? "the source level is not partitioned; every level has a grid now and actors are assigned by position (A11)"
        : cellDifference(s.cellKeys, t.cellActors)),
      foliageInstancesRow(s.foliageInstances, t.foliageInstances, report.foliage),
      foliageRulesRow(s.foliageRules, t.foliageRules, report.foliage),
    ]);
  }
  return tables;
}

/** Painted instances: a difference is explained by the instances Forge dropped and the types the target lacks. */
function foliageInstancesRow(source: number, target: number, report: ForgeLevelReport["foliage"]): CountRow {
  const what = "painted foliage instances → foliage.json";
  if (source === target) return { what, source, target, note: "" };
  const missing = report?.missingTypes.reduce((sum, entry) => sum + entry.instances, 0) ?? 0;
  const invalid = report?.invalidInstances ?? 0;
  const known = report !== null && source - target === missing + invalid;
  const parts = [
    ...(missing ? [`no foliage type in the target: ${report!.missingTypes.map((entry) => `${entry.typeId} ${entry.instances}`).join(", ")}`] : []),
    ...(invalid ? [`without a position (Forge drops them): ${invalid}`] : []),
  ];
  return { what, source, target, note: `${known ? "" : "? "}${parts.join("; ") || "unexplained"}` };
}

/** Landscape rules: a difference is explained by the rules Forge dropped and those without a landscape or type. */
function foliageRulesRow(source: number, target: number, report: ForgeLevelReport["foliage"]): CountRow {
  const what = "foliage landscape rules → forge.landscapeFoliage";
  if (source === target) return { what, source, target, note: "" };
  const skipped = report?.skippedRules ?? [];
  const invalid = report?.invalidRules ?? 0;
  const known = report !== null && source - target === skipped.length + invalid;
  const parts = [
    ...skipped.map((entry) => `${entry.id}: ${entry.reason}`),
    ...(invalid ? [`without a landscape, layer or type id (Forge drops them): ${invalid}`] : []),
  ];
  return { what, source, target, note: `${known ? "" : "? "}${parts.join("; ") || "unexplained"}` };
}

export function formatComparison(tables: ReadonlyMap<string, readonly CountRow[]>): string {
  const lines = ["# Import acceptance count", ""];
  for (const [level, rows] of tables) {
    lines.push(`## ${level}`, "", "| Kind | Source | Target | Difference |", "|---|---|---|---|");
    for (const row of rows) lines.push(`| ${row.what} | ${row.source} | ${row.target} | ${row.note || "="} |`);
    lines.push("");
  }
  return lines.join("\n");
}

/** Rows whose difference has no known reason. */
export function unexplained(tables: ReadonlyMap<string, readonly CountRow[]>): string[] {
  return [...tables].flatMap(([level, rows]) => rows.filter((row) => row.note.startsWith("?")).map((row) => `${level}: ${row.what}`));
}
