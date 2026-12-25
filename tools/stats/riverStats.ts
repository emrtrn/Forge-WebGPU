import { createServices, effectiveComponents, isId, isJsonObject, parseComponentTypeTag, type ActorId, type LevelDoc, type WorldActor } from "../../src/core/index.ts";
import { foliageTypeParamsOf } from "../../src/engine/foliage/foliageAsset.ts";
import { foliageGeneratorTerrain } from "../../src/engine/foliage/foliageCellGenerator.ts";
import { foliageRuleBounds, foliageRuleCellSize, waterRuleArea, waterRuleIsFull } from "../../src/engine/foliage/foliageRuleCells.ts";
import { FoliageTerrainStore } from "../../src/engine/foliage/proceduralFoliage.ts";
import { generatedRegions, type GeneratedGround } from "../../src/engine/terrain/generatedGround.ts";
import { puddleBedHeight } from "../../src/engine/terrain/puddleBed.ts";
import { decodeRiverSurfaceFile } from "../../src/engine/terrain/riverSurfaceFile.ts";
import { decodeRoadSurfaceFile, roadDeckPlacement } from "../../src/engine/terrain/roadSurfaceFile.ts";
import { normalizeWorldTerrain } from "../../src/engine/terrain/terrainDefinition.ts";
import { validateTerrainGlobalMap } from "../../src/engine/terrain/terrainGlobalMapFile.ts";
import { validateTerrainTile } from "../../src/engine/terrain/terrainLoader.ts";
import {
  TERRAIN_DEF_SUFFIX, TERRAIN_RIVERS_SUFFIX, TERRAIN_ROADS_SUFFIX, terrainGlobalMapPath,
  terrainTilePath, terrainTileWorldSize, terrainWorldBounds, tileKey, type TerrainTileData, type WorldTerrainDef,
} from "../../src/engine/terrain/terrainTypes.ts";
import { RIVER_HABITAT_REACH } from "../../src/engine/water/ecosystem/riverHabitat.ts";
import { riverHabitatSetSteps, riverSetBounds } from "../../src/engine/water/ecosystem/riverHabitatSet.ts";
import { riverReportSteps, type RiverReport, type RiverReportInput } from "../../src/engine/water/ecosystem/riverReport.ts";
import { compareRiverReports, type RiverChanges } from "../../src/engine/water/ecosystem/riverReportDiff.ts";
import { prepareRiverShape, riverTiles, sourceSplines } from "../../src/engine/water/riverShapeBuild.ts";
import { finishWork } from "../../src/engine/work/cooperativeWork.ts";
import { actorMatrix, componentMatrix } from "../../src/engine/world/worldMatrices.ts";
import type { ZoneBox } from "../../src/engine/world/zones.ts";
import type { FoliageTypeData } from "../../src/features/foliage/schema.ts";
import { compileWaterRules, componentNamed, loadWaterProfile, lockTypes, waterEcosystemKinds, type WaterEcosystemProfile } from "../../src/features/foliage/waterEcosystems.ts";
import { createWaterObstacles } from "../../src/features/foliage/waterObstacles.ts";
import type { PlantFamilyData } from "../../src/features/plant/schema.ts";
import type { OceanData, RiverData, RiverEcosystemData } from "../../src/features/water/schema.ts";
import { parseGlb } from "../assets/assetPerfReport.ts";
import { gltfModelBounds } from "../assets/modelBounds.ts";
import { fileRevision } from "../assets/revision.ts";
import { contentPath, type HlodInput } from "../world/hlodInput.ts";

interface RiverInfo {
  actor: ActorId;
  name: string;
  profile: string | null;
  reaches: { id: string; name: string }[];
  notes: string[];
}

type RiverIssue = RiverInfo & { issue: string };
export type FullRiverStats = RiverIssue | (RiverInfo & RiverReport);
export type RiverStats = RiverIssue | (RiverInfo & Omit<RiverReport, "cells" | "layers" | "reachBanks" | "rows"> & {
  rows: Omit<RiverReport["rows"][number], "digest">[];
});
export type RiverStatsChange = { name: string; river: string } & (
  | { comparable: false; reason: string }
  | (Omit<RiverChanges, "cells"> & { cells?: RiverChanges["cells"]; omittedCells?: number })
);

export function summarizeRiver(row: FullRiverStats): RiverStats {
  if ("issue" in row) return row;
  const { cells: _cells, layers: _layers, reachBanks: _banks, rows, ...summary } = row;
  return { ...summary, rows: rows.map(({ digest: _digest, ...counts }) => counts) };
}

export function riverChanges(before: FullRiverStats[], after: FullRiverStats[]): RiverStatsChange[] {
  const old = new Map(before.map(report => [report.actor, report]));
  const current = new Map(after.map(report => [report.actor, report]));
  return [...new Set([...old.keys(), ...current.keys()])].map(river => {
    const a = old.get(river), b = current.get(river);
    const name = (b ?? a)!.name;
    if (!a || !b) return { name, river, comparable: false, reason: a ? "removed" : "added" };
    if ("issue" in a) return { name, river, comparable: false, reason: `before: ${a.issue}` };
    if ("issue" in b) return { name, river, comparable: false, reason: `after: ${b.issue}` };
    const diff = compareRiverReports(a, b);
    if (!diff.comparable || diff.cells.length <= 200) return { name, ...diff };
    const { cells, ...summary } = diff;
    return { name, ...summary, omittedCells: cells.length };
  });
}

type Actors = ReadonlyMap<ActorId, WorldActor>;

async function levelObstacles(actors: Actors, input: HlodInput) {
  const models = new Set<string>();
  for (const actor of actors.values()) for (const component of Object.values(actor.components)) {
    if (parseComponentTypeTag(component.type)?.name === "forge.staticMesh" && isId(component.mesh, "asset")) models.add(component.mesh);
  }
  const bounds = new Map<string, ZoneBox>();
  for (const id of models) {
    const entry = input.index.entries.get(id);
    if (entry?.type !== "forge.model") continue;
    try {
      const bytes = await input.io.read(contentPath(entry));
      if (!bytes) continue;
      const json = /\.gltf$/i.test(entry.path) ? JSON.parse(new TextDecoder().decode(bytes)) : parseGlb(bytes)?.json;
      const box = json && gltfModelBounds(json);
      if (box) bounds.set(id, box);
    } catch {
      // As in the model index, unreadable metadata contributes no obstacle.
    }
  }
  const obstacles = createWaterObstacles({
    modelBounds: id => bounds.get(id) ?? null,
    worldMatrix: (actor, key) => componentMatrix(actor, key, actorMatrix(actor, id => actors.get(id))),
  });
  obstacles.add([...actors.values()]);
  return obstacles;
}

function terrainFor(river: RiverData, actors: Actors, input: HlodInput, files: ReadonlyMap<string, unknown>) {
  if (!river.spline) throw new Error("River has no spline");
  for (const actor of actors.values()) {
    if (river.terrain && river.terrain !== actor.id) continue;
    for (const component of Object.values(actor.components)) {
      if (parseComponentTypeTag(component.type)?.name !== "forge.terrain" || !isId(component.data, "asset")) continue;
      const entry = input.index.entries.get(component.data);
      if (entry?.type !== "forge.terrain") continue;
      const path = contentPath(entry);
      try {
        const doc = files.get(path);
        if (!isJsonObject(doc) || doc.schema !== "forge.terrain/1") throw new Error(`Missing terrain: ${path}`);
        const def = normalizeWorldTerrain(doc.data);
        if (!def.splines?.some(spline => spline.id === river.spline)) continue;
        return { id: actor.id, path, def, spline: sourceSplines(def).find(spline => spline.id === river.spline)! };
      } catch (error) {
        if (river.terrain) throw error;
      }
    }
  }
  throw new Error(`River terrain or spline ${river.spline} is unavailable`);
}

async function readPart(input: HlodInput, path: string) {
  const bytes = await input.io.read(path);
  if (!bytes) throw new Error(`Missing ${path}`);
  return bytes;
}

/**
 * As the runtime's terrain source: an unreadable surface part is lost alone, and a stale global map or tile drops
 * both, since the parts were made from the same map and tiles.
 */
async function generatedSurface(input: HlodInput, actors: Actors, path: string, def: WorldTerrainDef, notes: string[]) {
  const stem = path.slice(0, -TERRAIN_DEF_SUFFIX.length);
  const part = async <T>(enabled: boolean, suffix: string, decode: (bytes: Uint8Array, def: WorldTerrainDef) => T) => {
    if (!enabled) return null;
    try {
      return decode(await readPart(input, stem + suffix), def);
    } catch (error) {
      notes.push(`Using saved tiles without ${suffix}: ${message(error)}`);
      return null;
    }
  };
  const road = await part(def.regionalRoads === 1, TERRAIN_ROADS_SUFFIX, decodeRoadSurfaceFile);
  const river = await part(def.regionalRivers === 1, TERRAIN_RIVERS_SUFFIX, decodeRiverSurfaceFile);
  const parts = [road, river].filter(part => part !== null);
  if (!parts.length) return;
  try {
    const global = await readPart(input, terrainGlobalMapPath(path));
    validateTerrainGlobalMap(def, global);
    const revision = fileRevision(global);
    if (parts.some(part => part.globalRevision !== revision)) throw new Error("global map revision mismatch");
  } catch (error) {
    notes.push(`Using saved tiles without generated river or road detail: ${message(error)}`);
    return;
  }
  // A moved deck no longer owns its saved footprint (terrain binding's plantedDecks).
  const bridgeDecks = road?.bridges.flatMap(bridge => {
    const actor = actors.get(bridge.actor);
    return !actor || roadDeckPlacement(actor)?.revision === bridge.revision ? [bridge.deck] : [];
  });
  const ground: GeneratedGround = {
    ...(river ? { river: river.ground } : {}),
    ...(road ? { road: { ...road.ground, bridgeDecks: bridgeDecks! } } : {}),
  };
  return { ground, matches(key: string, bytes: Uint8Array) {
    const actual = fileRevision(bytes);
    return parts.every(part => part.tileRevisions[key] === actual);
  } };
}

function message(error: unknown) {
  return error instanceof Error ? error.message : String(error);
}

/** The ring mirrors whole cells and two extra vertices for normals. Don't check revisions of unrelated tiles. */
function plantingTiles(def: WorldTerrainDef, { water, rules, typeOf }: Pick<RiverReportInput, "water" | "rules" | "typeOf">) {
  const keys = new Set<string>(), body = riverSetBounds(water);
  if (!body) return keys;
  const bounds = terrainWorldBounds(def), halo = 2 * def.spacing, span = terrainTileWorldSize(def);
  const saved = new Set(def.tiles.map(tile => tile.key));
  for (const { rule, foliageType } of rules) {
    const type = typeOf(foliageType);
    if (!type) continue;
    const box = foliageRuleBounds(bounds, waterRuleArea(rule, body));
    if (box.minX >= box.maxX || box.minZ >= box.maxZ) continue;
    const size = foliageRuleCellSize(rule, type.cullEnd, waterRuleIsFull(rule, type.collision));
    const from = (min: number, origin: number) => Math.max(0, Math.floor((Math.floor(min / size) * size - halo - origin) / span));
    const to = (max: number, origin: number, count: number) =>
      Math.min(count - 1, Math.floor((Math.ceil(max / size) * size + halo - origin) / span));
    const x1 = to(box.maxX, def.origin[0], def.tilesX), z1 = to(box.maxZ, def.origin[2], def.tilesZ);
    for (let z = from(box.minZ, def.origin[2]); z <= z1; z++) {
      for (let x = from(box.minX, def.origin[0]); x <= x1; x++) {
        const key = tileKey(x, z);
        if (saved.has(key)) keys.add(key);
      }
    }
  }
  return keys;
}

interface RiverSource {
  actors: Actors;
  input: HlodInput;
  river: RiverData;
  mouth: boolean;
  eco: RiverEcosystemData;
  profile: WaterEcosystemProfile | null;
  typeOf: RiverReportInput["typeOf"];
}

async function riverWater({ actor: body, notes }: RiverInfo, terrain: ReturnType<typeof terrainFor>, source: RiverSource) {
  const { actors, input, river, mouth, eco, profile, typeOf } = source;
  const { id, path, def, spline } = terrain;
  const build = prepareRiverShape(def, spline, river);
  const ribbonKeys = riverTiles(def, spline, river.widthScale);
  const habitatKeys = riverTiles(def, spline, river.widthScale, RIVER_HABITAT_REACH);
  const tiles = new Map<string, TerrainTileData>();
  let surface = await generatedSurface(input, actors, path, def, notes);
  const load = async (keys: Iterable<string>) => {
    for (const key of keys) {
      if (tiles.has(key)) continue;
      const bytes = await readPart(input, terrainTilePath(path, key));
      if (surface && !surface.matches(key, bytes)) {
        notes.push(`Using saved tiles without generated river or road detail: tile ${key} revision mismatch`);
        surface = undefined;
      }
      tiles.set(key, validateTerrainTile(def, key, bytes));
    }
  };
  await load(habitatKeys);
  // A cell outside the bed can invalidate both surfaces. Rebuild once on saved tiles if that happens.
  for (;;) {
    const ground = surface?.ground, regions = generatedRegions(def, ground);
    const bed = (keys: string[]) => puddleBedHeight(def, new Map(keys.map(key => [key, tiles.get(key)!])), regions);
    const shape = build(mouth, bed(ribbonKeys));
    if (!shape) throw new Error("River is dry or has no surface");
    const warnings: string[] = [];
    const water = finishWork(riverHabitatSetSteps({
      body, terrain: id, version: 1, ribbon: shape.ribbon, origin: shape.origin, groundAt: bed(habitatKeys),
    }, warning => warnings.push(warning)));
    const compiled = compileWaterRules(body, eco, profile, water, typeOf);
    const keys = plantingTiles(def, { water, rules: compiled.rules, typeOf });
    await load(keys);
    if (ground && !surface) continue;
    notes.push(...warnings);
    const terrainId = `${id}#${body}`, store = new FoliageTerrainStore();
    store.setTerrain(terrainId, foliageGeneratorTerrain(ground ? { ...def, generatedGround: { def, ground } } : def));
    for (const key of keys) store.setTile(terrainId, tiles.get(key)!);
    store.setWater(body, water);
    return { terrainId, store, water, compiled };
  }
}

function foliageType(input: HlodInput, id: string) {
  if (input.index.entries.get(id)?.type !== "forge.foliageType") return null;
  const data = input.index.jsonAssets.get(id) as FoliageTypeData | undefined;
  if (!data) return null;
  if (!data.mesh) {
    const family = data.family && input.index.jsonAssets.get(data.family) as PlantFamilyData | undefined;
    if (!family?.prototypes?.[Math.max(0, Math.floor(data.prototype))]?.lods.some(lod => lod.mesh)) return null;
  }
  return { ...foliageTypeParamsOf(data), cullEnd: data.cullEnd, collision: data.collision };
}

/** Keep the cell digests for comparisons. Only the scene report drops them. */
export async function riverStats(level: LevelDoc, input: HlodInput): Promise<FullRiverStats[]> {
  const actors = new Map<ActorId, WorldActor>();
  for (const actor of level.actors) {
    const components = effectiveComponents(actor, actor.class ? input.index.resolveClass(actor.class) : undefined);
    actors.set(actor.id, { ...actor, origin: "level", components });
  }
  const rivers = [...actors.values()].flatMap(actor => {
    const river = componentNamed<RiverData>(actor, "forge.river");
    const eco = componentNamed<RiverEcosystemData>(actor, "forge.riverEcosystem");
    return river?.enabled && eco?.enabled ? [{ actor, river, eco }] : [];
  });
  if (!rivers.length) return [];

  const files = new Map(input.files.map(file => [contentPath(file), file.json]));
  const inlets = new Set<string>();
  for (const actor of actors.values()) for (const component of Object.values(actor.components)) {
    if (parseComponentTypeTag(component.type)?.name !== "forge.ocean") continue;
    const ocean = component as unknown as OceanData;
    if (ocean.enabled) for (const spline of ocean.inlets) inlets.add(spline);
  }
  const obstacles = await levelObstacles(actors, input);
  const kind = waterEcosystemKinds(createServices()).find(kind => kind.label === "river ecosystem")!;
  const results: FullRiverStats[] = [];
  for (const { actor: { id, name }, river, eco } of rivers) {
    const notes: string[] = [];
    const info = { actor: id, name, profile: eco.profile, notes, reaches: eco.reaches.map(({ id, name }) => ({ id, name })) };
    try {
      const terrain = terrainFor(river, actors, input, files);
      const profile = await loadWaterProfile(kind, eco, async guid => input.index.jsonAssets.get(guid), warning => notes.push(warning));
      const types = new Map([...new Set([...(profile?.foliageTypes ?? []), ...lockTypes(eco)])].map(guid => [guid, foliageType(input, guid)]));
      const typeOf = (guid: string) => types.get(guid) ?? null;
      const { terrainId, store, water, compiled } = await riverWater(info, terrain, {
        actors, input, river, mouth: inlets.has(terrain.spline.id), eco, profile, typeOf,
      });
      const area = riverSetBounds(water);
      if (area) store.setObstacles(id, obstacles.update(id, area)?.obstacles ?? null);
      const { rules, skipped } = compiled;
      if (!profile) skipped.push({ layer: "profile", reason: eco.profile ? "missing profile" : "no profile selected" });
      for (const { layer, foliageType } of rules) {
        if (!typeOf(foliageType)) skipped.push({ layer, reason: `missing foliage type or model ${foliageType}` });
      }
      const report = finishWork(riverReportSteps({
        river: id, seed: eco.seed, rules, spans: rules[0]?.rule.water?.reach?.spans ?? [], blend: eco.reachBlend,
        water, store, terrainId, bounds: terrainWorldBounds(terrain.def), geology: terrain.def.geology, typeOf,
        skipped, reachProblems: compiled.problems ?? [], lockProblems: compiled.lockProblems ?? [],
      }));
      const counted = new Set(report.rows.map(row => row.layer));
      for (const { layer, foliageType } of rules) {
        if (!counted.has(layer) && typeOf(foliageType)) {
          notes.push(`${layer}: no candidates in the river habitat`);
          counted.add(layer);
        }
      }
      results.push({ ...info, ...report });
    } catch (error) {
      results.push({ ...info, issue: message(error) });
    }
  }
  return results;
}
