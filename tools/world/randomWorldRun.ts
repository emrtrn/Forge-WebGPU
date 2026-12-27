// `npm run world:random` (plan 2b `tools/world`; Forge WebGL
// tools/world/randomWorldRun.ts, rewritten for the new level format): a few
// choices become a world brief (`src/engine/worldbuilder/randomWorld.ts`),
// written into the level folder as `<folder>.worldbrief.json`, and the brief
// run saves the brief and level together.

import { readFile } from "node:fs/promises";
import { join, posix } from "node:path";
import {
  createId,
  fileLabel,
  isId,
  isJsonObject,
  type AssetId,
  type JsonObject,
} from "../../src/core/index.ts";
import { randomWorldBrief, type RandomWorldOptions } from "../../src/engine/worldbuilder/randomWorld.ts";
import { WORLD_BUILDER_PACK } from "../../src/engine/worldbuilder/randomWorldChoices.ts";
import type { WorldBuildStep } from "../../src/engine/worldbuilder/worldBrief.ts";
import { ENGINE_LABEL_PREFIX } from "../assets/engineContent.ts";
import { projectRelative, readGeologyProfile, runWorldBrief, type WorldBriefRunResult } from "./worldBriefRun.ts";
import { openWorldProject, type WorldProject } from "./worldProject.ts";
import { projectFileRevision } from "./worldWrite.ts";

export interface RandomWorldRunOptions {
  readonly engineRoot: string;
  readonly projectRoot: string;
  /** Project-relative level folder, e.g. `content/levels/my-world`. */
  readonly out: string;
  readonly world: Omit<RandomWorldOptions, "id" | "name"> & { name?: string };
  readonly force?: boolean | undefined;
  readonly onProgress?: ((step: WorldBuildStep) => void) | undefined;
}

export interface RandomWorldRunResult extends WorldBriefRunResult {
  /** Project-relative brief. */
  readonly brief: string;
  readonly notes: string[];
}

/**
 * The region profile of the project's style pack: a selected pack other than World Builder's own that ships one
 * builds the settlements in its style; the last in `contentPacks` wins. Null: the neutral profile.
 */
export function packRegionProfile({ manifest, index }: Pick<WorldProject, "manifest" | "index">): string | null {
  for (const pack of [...manifest.contentPacks].reverse()) {
    if (pack === WORLD_BUILDER_PACK) continue;
    const labels = [...index.entries.values()].filter(({ type }) => type === "forge.regionProfile").map(({ root, path }) => fileLabel(root, path))
      .filter((label) => label.startsWith(`${ENGINE_LABEL_PREFIX}content/packs/${pack}/`)).sort();
    if (labels.length > 0) return labels[0]!;
  }
  return null;
}

export async function runRandomWorld(options: RandomWorldRunOptions): Promise<RandomWorldRunResult> {
  const folder = projectRelative(options.out, "out");
  const base = posix.basename(folder);
  const id = base.replace(/[^A-Za-z0-9_-]/g, "_") || "random_world";
  const briefPath = `${folder}/${base}.worldbrief.json`;
  const previousRevision = await projectFileRevision(options.projectRoot, briefPath);
  const previous = previousRevision === null ? null : await readFile(join(options.projectRoot, briefPath), "utf8");
  if (previous !== null && !options.force) throw new Error(`${briefPath} exists; rerun with --force to replace it and its level.`);
  const project = await openWorldProject(options.engineRoot, options.projectRoot);
  const styled = packRegionProfile(project);
  const { brief, notes } = randomWorldBrief({ ...(styled ? { regionProfile: styled } : {}), ...options.world, id, name: options.world.name ?? base }, readGeologyProfile(project, options.world.geology));
  // A replaced brief keeps its asset id.
  let briefId: AssetId = createId("asset");
  try {
    const json = previous === null ? null : JSON.parse(previous) as unknown;
    if (isJsonObject(json) && isId(json.id, "asset")) briefId = json.id;
  } catch {
    // An unreadable brief is replaced with a new id.
  }
  const result = await runWorldBrief({
    engineRoot: options.engineRoot, projectRoot: options.projectRoot, brief: briefPath, force: options.force, project, onProgress: options.onProgress,
    sourceBrief: { data: brief as JsonObject, id: briefId, base: previousRevision },
  });
  return { ...result, brief: briefPath, notes };
}
