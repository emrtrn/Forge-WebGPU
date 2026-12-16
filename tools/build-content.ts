// `npm run build`'s second half (plan phase 4 step 2b; architecture §4.8
// build, A9): after `vite build` put the project's game code in dist, this
// writes what the game reads at run time beside it, so a production build
// opens without the dev server:
//
//   dist/forge/files/project/<content root>/...  the project's content
//   dist/forge/files/engine/content/...          the engine's content and the
//                                                content packs the project picks
//   dist/forge/files/engine/assets/...           what the project uses of the local
//                                                model library
//   dist/forge/identity.json                     the project as /__forge/identity
//                                                answers, read-only, no machine path
//   dist/forge/classes.json                      the actor classes
//   dist/forge/asset-files.json                  the renderer's GUID -> file table
//
// The game reads them through core's static content client under the page's
// base URL (`import.meta.env.BASE_URL`), so a build served from a sub folder
// works (F06). Every readable file is copied, as the dev server would serve it:
// content packs are picked whole (A9). A project with problems does not build.
//
// Usage: node tools/build-content.ts [--out <dist>] [--project <root>]

import { copyFile, mkdir, rm, writeFile } from "node:fs/promises";
import { dirname, join, posix, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { buildAssetIndex, STATIC_CONTENT_DIR, staticContentFile, type AssetIndex, type ContentFile } from "../src/core/index.ts";
import { LIBRARY_LABEL, listContentPacks, projectIndexRoots } from "./assets/engineContent.ts";
import { loadEngineRegistry } from "./assets/engineRegistry.ts";
import { loadGameSchemas } from "./project/gameSchemas.ts";
import { scanRoots } from "./assets/scan.ts";
import { createClassStore } from "./save/documentCheck.ts";
import { identityOf, resolveDevProject } from "./server/devProject.ts";
import { rendererAssetFiles } from "./server/forgeServer.ts";
import { createModelBoundsIndex } from "./assets/modelBounds.ts";
import { diskHlodInput } from "./world/hlodInput.ts";
import { hlodStaleness, hlodWarningLine } from "./world/hlodStale.ts";
import { prepareTriangleModels } from "./triangles/triangleCache.ts";

const ENGINE_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");

/** `files` without the library's unused ones: kept are the assets the other roots refer to, at any depth, and loose files beside them. */
export function withoutUnusedLibrary(files: readonly ContentFile[], index: Pick<AssetIndex, "entries" | "references">): ContentFile[] {
  const inLibrary = (id: string): boolean => index.entries.get(id)?.root === LIBRARY_LABEL;
  const targets = new Map<string, string[]>();
  for (const { from, target } of index.references) if (inLibrary(target)) targets.set(from, [...(targets.get(from) ?? []), target]);
  const used = new Set<string>();
  const use = (id: string): void => {
    if (used.has(id)) return;
    used.add(id);
    for (const next of targets.get(id) ?? []) use(next);
  };
  for (const [from, list] of targets) if (!inLibrary(from)) list.forEach(use);
  const owner = new Map<string, boolean>(), folders = new Set<string>();
  for (const { id, root, path } of index.entries.values()) {
    if (root !== LIBRARY_LABEL) continue;
    owner.set(path, used.has(id));
    if (used.has(id)) folders.add(posix.dirname(path));
  }
  return files.filter(({ root, path }) => root !== LIBRARY_LABEL
    || (owner.get(path.replace(/\.meta\.json$/, "")) ?? folders.has(posix.dirname(path))));
}

export interface BuildContentResult {
  readonly project: string;
  readonly files: number;
  readonly assets: number;
  readonly classes: number;
}

export async function buildContent(options: { readonly outDir: string; readonly projectRoot?: string; readonly engineRoot?: string }): Promise<BuildContentResult> {
  const engineRoot = options.engineRoot ?? ENGINE_ROOT;
  const project = await resolveDevProject(engineRoot, options.projectRoot === undefined ? process.env : { FORGE_PROJECT_ROOT: options.projectRoot });
  if (project.problems.length > 0 || project.manifest === null) {
    throw new Error(`The project at ${project.root} does not build:\n  ${project.problems.join("\n  ")}`);
  }
  const manifest = project.manifest;
  const registry = await loadEngineRegistry(engineRoot);
  await loadGameSchemas(engineRoot, project.root, manifest.game.module, registry);

  const packs = await listContentPacks(engineRoot);
  const roots = projectIndexRoots(engineRoot, project.root, {
    contentRoots: manifest.contentRoots,
    contentPacks: manifest.contentPacks.filter((pack) => packs.includes(pack)),
  });
  const everything = await scanRoots(roots);
  // The local library is read whole but ships only what the project uses of it.
  const scan = { ...everything, files: withoutUnusedLibrary(everything.files, buildAssetIndex(everything.files, { strict: false, registry })) };
  const index = buildAssetIndex(scan.files, { strict: false, registry });
  for (const warning of await hlodStaleness(diskHlodInput(scan.files, index, registry, roots))) console.warn(hlodWarningLine(warning));
  const classes = createClassStore(project.root, registry, index).all();
  const dirOf = new Map(roots.map((root) => [root.label, root.dir]));
  const bounds = await createModelBoundsIndex((label) => {
    const root = roots.find(({ label: prefix }) => label.startsWith(`${prefix}/`))!;
    return join(root.dir, label.slice(root.label.length + 1));
  })(index, scan.stamps);
  const assets = rendererAssetFiles(index, bounds);

  const out = join(resolve(options.outDir), STATIC_CONTENT_DIR);
  await rm(out, { recursive: true, force: true });
  await prepareTriangleModels([...index.entries.values()].filter((entry) => entry.type === "forge.model").map((entry) => join(dirOf.get(entry.root)!, ...entry.path.split("/"))), join(engineRoot, ".forge-cache/triangles"), join(out, "triangles"));
  for (const file of scan.files) {
    const target = join(out, ...staticContentFile(`${file.root}/${file.path}`).split("/"));
    await mkdir(dirname(target), { recursive: true });
    await copyFile(join(dirOf.get(file.root)!, ...file.path.split("/")), target);
  }
  // The build may be published: the identity names no folder of the building machine.
  const identity = identityOf({ ...project, readOnly: true });
  await writeFile(join(out, "identity.json"), `${JSON.stringify({ ...identity, project: { ...identity.project, root: "" } }, null, 2)}\n`);
  await writeFile(join(out, "classes.json"), `${JSON.stringify({ classes })}\n`);
  await writeFile(join(out, "asset-files.json"), `${JSON.stringify({ assets })}\n`);
  return { project: manifest.name, files: scan.files.length, assets: Object.keys(assets).length, classes: classes.length };
}

async function main(argv: readonly string[]): Promise<number> {
  const value = (flag: string): string | undefined => {
    const at = argv.indexOf(flag);
    return at >= 0 ? argv[at + 1] : undefined;
  };
  const project = value("--project");
  try {
    const result = await buildContent({ outDir: value("--out") ?? join(ENGINE_ROOT, "dist"), ...(project === undefined ? {} : { projectRoot: project }) });
    console.log(`build-content: ${result.project}: ${result.files} files, ${result.assets} assets, ${result.classes} classes into ${STATIC_CONTENT_DIR}/.`);
    return 0;
  } catch (error) {
    console.error(`build-content: ${error instanceof Error ? error.message : String(error)}`);
    return 1;
  }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) process.exitCode = await main(process.argv.slice(2));
