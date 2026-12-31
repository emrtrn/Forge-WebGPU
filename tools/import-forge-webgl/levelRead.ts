// Reads a Forge WebGL level with everything beside it (plan 2b importer): the
// level file, the cell files it lists, the terrain definitions its landscapes
// name, and its sidecars (World Builder brief, recipe, region profile and
// reference image; foliage, with its cell files when the level is partitioned;
// mesh paint, which is reported).
//
// Forge's naming: `<dir>/<Stem>.level.json`, cells under
// `<dir>/<Stem>.cells/main/<key>.cell.json`, sidecars `<dir>/<Stem>.<kind>`; a
// brief names its own profile and reference image. Painted foliage of a
// partitioned level sits in `<dir>/<Stem>.cells/foliage/<key>.foliage.json`,
// the keys listed in the sidecar's `foliageCells`.

import { isJsonObject, type JsonObject } from "../../src/core/index.ts";
import type { ForgeLevelInput } from "../../src/engine/forgeImport/forgeLevel.ts";
import { PUDDLE_WIND_NORMAL } from "../../src/engine/terrain/puddleWater.ts";
import type { ForgeSource } from "./forgeSource.ts";

const LEVEL_SUFFIX = ".level.json";

export interface ForgeSidecar {
  /** Public-relative path. */
  readonly path: string;
  /** Parsed content; absent for an image. */
  readonly json?: JsonObject;
}

export interface ForgeLevelFiles {
  readonly path: string;
  /** File name without `.level.json`: the level folder's name. */
  readonly stem: string;
  readonly input: ForgeLevelInput;
  readonly brief: ForgeSidecar | null;
  readonly recipe: ForgeSidecar | null;
  readonly profile: ForgeSidecar | null;
  readonly reference: ForgeSidecar | null;
  /** Sidecars not converted now, with their phase. */
  readonly deferred: ReadonlyArray<{ readonly path: string; readonly phase: string }>;
  /** Forge asset ids the level uses: placed models and its terrain layers' materials. */
  readonly seeds: readonly string[];
  /** Terrain parts to copy, by Forge path: tiles and global maps. */
  readonly terrainParts: readonly string[];
}

/** Sidecars converted later. */
const DEFERRED_SIDECARS: Readonly<Record<string, string>> = { ".meshpaint.json": "5d" };

function text(value: unknown): string | null {
  return typeof value === "string" && value !== "" ? value : null;
}

async function readSidecar(source: ForgeSource, path: string | null, json = true): Promise<ForgeSidecar | null> {
  if (path === null || !(await source.exists(path))) return null;
  if (!json) return { path };
  const value = await source.readJson(path);
  if (!isJsonObject(value)) throw new Error(`${path}: not a JSON object`);
  return { path, json: value };
}

function modelIds(doc: JsonObject): string[] {
  const ids: string[] = [];
  for (const group of Array.isArray(doc.instances) ? doc.instances : []) {
    if (!isJsonObject(group) || typeof group.assetId !== "string" || group.assetId.includes(":")) continue;
    if (Array.isArray(group.placements) && group.placements.length > 0) ids.push(group.assetId);
  }
  return ids;
}

function planarMaterialIds(doc: JsonObject): string[] {
  return (Array.isArray(doc.reflectiveSurfaces) ? doc.reflectiveSurfaces : []).flatMap((surface) =>
    isJsonObject(surface) && typeof surface.material === "string" && surface.material ? [surface.material] : []);
}

/**
 * Asset ids a region profile names, with where (World Builder's
 * `regionProfileAssetIds`, read on the raw profile): the importer turns them
 * into GUIDs, which the new profile carries.
 */
export function profileAssetIds(profile: JsonObject): Array<{ readonly id: string; readonly set: (guid: string) => void }> {
  const found: Array<{ id: string; set: (guid: string) => void }> = [];
  const idList = (holder: JsonObject): void => {
    const list = holder.assetIds;
    if (!Array.isArray(list)) return;
    list.forEach((id, index) => {
      if (typeof id === "string") found.push({ id, set: (guid) => { list[index] = guid; } });
    });
  };
  const paving = profile.paving;
  if (isJsonObject(paving)) for (const key of ["surface", "kerb", "square", "soil"]) {
    const id = paving[key];
    if (typeof id === "string") found.push({ id, set: (guid) => { paving[key] = guid; } });
  }
  for (const road of Object.values(isJsonObject(profile.roads) ? profile.roads : {})) {
    if (isJsonObject(road) && typeof road.meshAsset === "string") {
      found.push({ id: road.meshAsset, set: (guid) => { road.meshAsset = guid; } });
    }
  }
  for (const role of Object.values(isJsonObject(profile.roles) ? profile.roles : {})) if (isJsonObject(role)) idList(role);
  for (const rule of Array.isArray(profile.streetFurniture) ? profile.streetFurniture : []) if (isJsonObject(rule)) idList(rule);
  return found;
}

/** Foliage type ids a foliage sidecar or cell names: its groups' and its landscape rules'. */
function foliageTypeIds(doc: unknown): string[] {
  if (!isJsonObject(doc)) return [];
  return [...(Array.isArray(doc.groups) ? doc.groups : []), ...(Array.isArray(doc.landscapeRules) ? doc.landscapeRules : [])]
    .flatMap((entry) => (isJsonObject(entry) && typeof entry.foliageTypeId === "string" && entry.foliageTypeId !== "" ? [entry.foliageTypeId] : []));
}

export async function readForgeLevel(source: ForgeSource, path: string): Promise<ForgeLevelFiles> {
  if (!path.endsWith(LEVEL_SUFFIX)) throw new Error(`not a Forge level file: ${path}`);
  const layout = await source.readJson(path);
  if (!isJsonObject(layout)) throw new Error(`${path}: not a JSON object`);
  const base = path.slice(0, -LEVEL_SUFFIX.length);
  const stem = base.slice(base.lastIndexOf("/") + 1);
  const seeds: string[] = [...modelIds(layout), ...planarMaterialIds(layout)];
  // Forge's puddles all read its water normal (the component's Wind Normal).
  if (Array.isArray(layout.puddleWaters) && layout.puddleWaters.length > 0) seeds.push(PUDDLE_WIND_NORMAL);

  const cells: Array<{ key: string; doc: unknown }> = [];
  for (const key of Array.isArray(layout.worldCells) ? layout.worldCells : []) {
    if (typeof key !== "string") continue;
    const doc = await source.readJson(`${base}.cells/main/${key}.cell.json`);
    cells.push({ key, doc });
    if (isJsonObject(doc)) seeds.push(...modelIds(doc), ...planarMaterialIds(doc));
  }

  const terrains = new Map<string, unknown>();
  const terrainParts: string[] = [];
  for (const landscape of Array.isArray(layout.landscapes) ? layout.landscapes : []) {
    if (!isJsonObject(landscape) || typeof landscape.dataRef !== "string" || terrains.has(landscape.dataRef)) continue;
    const def = await source.readJson(landscape.dataRef);
    terrains.set(landscape.dataRef, def);
    if (typeof landscape.material === "string") seeds.push(landscape.material);
    if (!isJsonObject(def)) continue;
    const terrainBase = landscape.dataRef.replace(/\.terrain\.json$/, "");
    for (const tile of Array.isArray(def.tiles) ? def.tiles : []) {
      if (isJsonObject(tile) && typeof tile.key === "string") terrainParts.push(`${terrainBase}.tiles/${tile.key}.tile.bin`);
    }
    terrainParts.push(`${terrainBase}.global.bin`);
    for (const layer of Array.isArray(def.layers) ? def.layers : []) {
      if (isJsonObject(layer) && typeof layer.material === "string") seeds.push(layer.material);
    }
    for (const spline of Array.isArray(def.splines) ? def.splines : []) {
      for (const segment of isJsonObject(spline) && Array.isArray(spline.segments) ? spline.segments : []) {
        const mesh = isJsonObject(segment) ? segment.mesh : null;
        if (isJsonObject(mesh) && typeof mesh.assetId === "string" && mesh.assetId !== "") seeds.push(mesh.assetId);
      }
    }
  }

  const foliageDoc = await readSidecar(source, `${base}.foliage.json`);
  const foliageCells: Array<{ key: string; doc: unknown }> = [];
  for (const key of Array.isArray(foliageDoc?.json?.foliageCells) ? foliageDoc.json.foliageCells : []) {
    if (typeof key !== "string") continue;
    const cellPath = `${base}.cells/foliage/${key}.foliage.json`;
    if (await source.exists(cellPath)) foliageCells.push({ key, doc: await source.readJson(cellPath) });
  }
  if (foliageDoc?.json) seeds.push(...foliageTypeIds(foliageDoc.json));

  const brief = await readSidecar(source, `${base}.worldbrief.json`);
  const recipe = await readSidecar(source, `${base}.worldrecipe.json`);
  // The brief's model rows name models by path: World Builder rebuilds from them.
  for (const model of Array.isArray(brief?.json?.models) ? brief.json.models : []) {
    const id = isJsonObject(model) ? source.byPath.get(text(model.file) ?? "")?.id : undefined;
    if (id !== undefined) seeds.push(id);
  }
  const briefReference = brief?.json && isJsonObject(brief.json.reference) ? text(brief.json.reference.image) : null;
  const profile = await readSidecar(source, text(brief?.json?.regionProfile) ?? `${base}.regionprofile.json`);
  const reference = await readSidecar(source, briefReference ?? `${base}.reference.png`, false);
  if (profile?.json) seeds.push(...profileAssetIds(profile.json).map(({ id }) => id));
  const deferred: Array<{ path: string; phase: string }> = [];
  for (const [suffix, phase] of Object.entries(DEFERRED_SIDECARS)) {
    if (await source.exists(`${base}${suffix}`)) deferred.push({ path: `${base}${suffix}`, phase });
  }

  return {
    path,
    stem,
    input: { path, layout, cells, terrains, ...(foliageDoc?.json ? { foliage: { doc: foliageDoc.json, cells: foliageCells } } : {}) },
    brief,
    recipe,
    profile,
    reference,
    deferred,
    seeds: [...new Set(seeds)],
    terrainParts,
  };
}
