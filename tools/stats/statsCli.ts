// `npm run forge -- stats --project <path> --level <level folder> [--json] [--top <n>] [--compare-rivers <file>] [--save-rivers <file>]`
// (plan 5c R5): the level's scene cost report (sceneStats.ts), including full-density
// lake and river ecosystems. Only --save-rivers writes a file, the requested report, after comparison.
// Read-only projects, engine and pack levels work too.

import { open, readFile, writeFile } from "node:fs/promises";
import { relative, resolve } from "node:path";
import { CELL_INDEX_FILE, buildAssetIndex, isId, isJsonObject } from "../../src/core/index.ts";
import { HLOD_INDEX_FILE } from "../../src/engine/world/hlod.ts";
import { projectIndexRoots } from "../assets/engineContent.ts";
import { loadEngineRegistry } from "../assets/engineRegistry.ts";
import { scanRoots } from "../assets/scan.ts";
import { loadGameSchemas } from "../project/gameSchemas.ts";
import { resolveDevProject } from "../server/devProject.ts";
import { createHlodAssets } from "../world/hlodAssets.ts";
import { contentPath, diskHlodInput, loadHlodLevel } from "../world/hlodInput.ts";
import { lakeStats } from "./lakeStats.ts";
import { riverChanges, riverStats, summarizeRiver, type FullRiverStats } from "./riverStats.ts";
import { formatSceneStats, readModelInfo, sceneStats, type SceneStats } from "./sceneStats.ts";

interface Args { project: string; level: string; json: boolean; top: number; saveRivers?: string; compareRivers?: string }

export const STATS_USAGE = "Usage: npm run forge -- stats --project <path> --level <level folder> [--json] [--top <n>] " +
  "[--compare-rivers <file>] [--save-rivers <file>]\nOnly --save-rivers writes a file, the specified report, after comparison.";

export function parseStatsArgs(args: readonly string[]): Args {
  let project: string | undefined, level: string | undefined, json = false, top = 10;
  const reports: Pick<Args, "saveRivers" | "compareRivers"> = {};
  for (let at = 0; at < args.length; at += 1) {
    const word = args[at]!;
    if (word === "--json") json = true;
    else if (word === "--project") project = args[(at += 1)];
    else if (word === "--level") level = args[(at += 1)];
    else if (word === "--top") top = Number(args[(at += 1)]);
    else if (word === "--save-rivers" || word === "--compare-rivers") {
      const path = args[++at];
      if (!path || path.startsWith("--")) throw new Error(STATS_USAGE);
      reports[word === "--save-rivers" ? "saveRivers" : "compareRivers"] = resolve(process.env.INIT_CWD ?? process.cwd(), path);
    }
    else throw new Error(`Unknown option: ${word}`);
  }
  if (!project || !level || !Number.isInteger(top) || top < 0) throw new Error(STATS_USAGE);
  return { project, level: level.replaceAll("\\", "/").replace(/\/+$/, ""), json, top, ...reports };
}

const schema = "forge.riverReports/1";

function isRiver(value: unknown): value is FullRiverStats {
  if (!isJsonObject(value) || !isId(value.actor, "actor") || typeof value.name !== "string") return false;
  if ("issue" in value) return typeof value.issue === "string";
  const { river, actor, seed, generator, totals, rows, cells, layers, reachBanks, reachProblems, lockProblems, skipped } = value;
  const uint = (n: unknown) => typeof n === "number" && n === (n >>> 0);
  return river === actor && Number.isFinite(seed) && Number.isInteger(generator) && isJsonObject(totals) && uint(totals.placed)
    && Array.isArray(rows) && rows.every(r => isJsonObject(r) && typeof r.layer === "string" && uint(r.placed) && uint(r.digest))
    && Array.isArray(cells) && cells.every(c => isJsonObject(c) && typeof c.layer === "string" && uint(c.count) && uint(c.digest)
      && Number.isInteger(c.x) && Number.isInteger(c.z) && Number.isFinite(c.size))
    && Array.isArray(layers) && layers.every(l => isJsonObject(l) && typeof l.layer === "string" && Array.isArray(l.links))
    && [reachBanks, reachProblems, lockProblems, skipped].every(Array.isArray);
}

function parseReports(text: string, path: string) {
  let data: unknown;
  try { data = JSON.parse(text); } catch { /* Same diagnostic for other files and malformed JSON. */ }
  if (!isJsonObject(data) || data.schema !== schema || !isId(data.level, "level") ||
      !Array.isArray(data.rivers) || !data.rivers.every(isRiver)) throw new Error(`Not a ${schema} report: ${path}`);
  return { level: data.level, rivers: data.rivers };
}

async function saveReports(path: string, level: string, rivers: FullRiverStats[]) {
  const text = JSON.stringify({ schema, level, rivers });
  try {
    await writeFile(path, text, { flag: "wx" });
    return;
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "EEXIST") throw error;
  }
  // Validate and replace through the same handle. Never truncate a foreign file on open.
  const file = await open(path, "r+");
  try {
    parseReports(await file.readFile("utf8"), path);
    const bytes = Buffer.from(text);
    let at = 0;
    while (at < bytes.length) at += (await file.write(bytes, at, bytes.length - at, at)).bytesWritten;
    await file.truncate(bytes.length);
  } finally {
    await file.close();
  }
}

/** A level document with the project's scanned assets, read from disk. */
export async function openStatsLevel(args: Pick<Args, "project" | "level">, engineRoot: string) {
  const project = await resolveDevProject(engineRoot, { FORGE_PROJECT_ROOT: args.project });
  if (!project.manifest) throw new Error(`Not a project: ${project.problems.join("; ") || project.root}`);
  const registry = await loadEngineRegistry(engineRoot);
  await loadGameSchemas(engineRoot, project.root, project.manifest.game.module, registry, { readOnly: true });
  const roots = projectIndexRoots(engineRoot, project.root, project.manifest);
  const scan = await scanRoots(roots);
  const index = buildAssetIndex(scan.files, { strict: true, registry });
  // The level folder as given (project-relative), or as the asset index labels it (`engine:…`).
  const wanted = args.level;
  const level = [...index.levels.values()].find((entry) => {
    const labelled = `${entry.root}${entry.folder ? `/${entry.folder}` : ""}`;
    const root = roots.find((candidate) => candidate.label === entry.root);
    const onDisk = root ? relative(project.root, root.dir).replaceAll("\\", "/") : null;
    return labelled === wanted || (onDisk !== null && `${onDisk}${entry.folder ? `/${entry.folder}` : ""}` === wanted);
  });
  if (!level) throw new Error(`Not a level folder: ${args.level}`);
  const input = diskHlodInput(scan.files, index, registry, roots);
  const folder = contentPath({ root: level.root, path: level.folder });
  return { doc: loadHlodLevel(folder, input), folder, input, files: scan.files };
}

export async function runStats(args: Args, engineRoot: string): Promise<SceneStats> {
  const { doc, folder, input, files: scanned } = await openStatsLevel(args, engineRoot);
  const prior = args.compareRivers ? parseReports(await readFile(args.compareRivers, "utf8"), args.compareRivers) : null;
  if (prior && prior.level !== doc.id) throw new Error(`River report is for another level: ${prior.level}, expected ${doc.id}`);
  const files = new Map(scanned.map((file) => [contentPath(file), file]));
  const json = (name: string): unknown => files.get(`${folder}/${name}`)?.json ?? null;
  const cellIndex = json(CELL_INDEX_FILE) as { cells?: Record<string, unknown> } | null;
  const { nodeIO } = await createHlodAssets(input, () => undefined);
  const [stats, lakes, rivers] = await Promise.all([sceneStats({
    folder: args.level, level: doc, cells: Object.keys(cellIndex?.cells ?? {}).length, input,
    model: (id) => readModelInfo((path) => nodeIO.read(path), input, id),
    foliageIndex: json("foliage.json") as Parameters<typeof sceneStats>[0]["foliageIndex"],
    hlodIndex: json(HLOD_INDEX_FILE) as Parameters<typeof sceneStats>[0]["hlodIndex"],
  }), lakeStats(doc, input), riverStats(doc, input)]);
  const changes = prior && riverChanges(prior.rivers, rivers);
  if (args.saveRivers) await saveReports(args.saveRivers, doc.id, rivers);
  return { ...stats, foliage: {
    ...stats.foliage,
    ...(lakes.length ? { lakeEcosystems: lakes } : {}),
    // A comparison answers with the difference alone, as its text does.
    ...(rivers.length && !changes ? { riverEcosystems: rivers.map(summarizeRiver) } : {}),
    ...(changes ? { riverChanges: changes } : {}),
  } };
}

export async function statsMain(argv: readonly string[], engineRoot: string): Promise<number> {
  try {
    const args = parseStatsArgs(argv);
    const stats = await runStats(args, engineRoot);
    console.log(args.json ? JSON.stringify(stats, null, 2) : formatSceneStats(stats, args.top));
    return 0;
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    if (argv.includes("--json")) console.log(JSON.stringify({ error: message }));
    else console.error(`forge stats: ${message}`);
    return 1;
  }
}
