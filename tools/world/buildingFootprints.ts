// The footprints of building models (buildings plan §7.2, BK9): the collision
// boxes of the model's meta, else the bounding box read from the file. Only the
// files of models without a collision box are opened.

import { join } from "node:path";
import type { AssetId } from "../../src/core/index.ts";
import { modelFootprint, type ModelCollisionShapes, type ModelEntrances, type ModelFootprint } from "../../src/engine/worldbuilder/buildingModels.ts";
import { readModelBounds } from "../assets/modelBounds.ts";
import type { WorldProject } from "./worldProject.ts";

/** By asset id; an asset that is not a model, or whose file cannot be measured, is left out. */
export async function buildingFootprints(project: WorldProject, assetIds: readonly string[]): Promise<ReadonlyMap<string, ModelFootprint>> {
  const { index, roots } = project;
  const found = new Map<string, ModelFootprint>();
  for (const id of new Set(assetIds)) {
    const entry = index.entries.get(id as AssetId);
    if (entry?.type !== "forge.model") continue;
    const name = entry.path.slice(entry.path.lastIndexOf("/") + 1).replace(/\.[^.]+$/, "");
    const settings = index.metas.get(entry.id)?.import;
    const collision = settings?.collision as ModelCollisionShapes | undefined, entrances = settings?.entrances as ModelEntrances | undefined;
    const dir = roots.find(({ label }) => label === entry.root)?.dir;
    const footprint = modelFootprint(name, collision, null, entrances)
      ?? modelFootprint(name, undefined, dir === undefined ? null : await readModelBounds(join(dir, entry.path)), entrances);
    if (footprint) found.set(id, footprint);
  }
  return found;
}
