// Reads content roots from disk into the file list the core asset index takes
// (architecture §4.6, A10). Core never touches the disk; this is the Node side.
//
// - A root has a label and a folder (`ContentRoot`). The label is what files
//   carry in the index (`<label>/<path>`); a project's own roots are labelled
//   by their project-relative path (`content`), the engine's content and packs
//   by `engine:<path in the engine repo>` (A9), since they live outside the
//   project. References are GUIDs, so a label is only where a file is shown.
// - Every `.json` file is read and parsed; a parse failure is kept on the file
//   so the index reports it. Its revision (hash of the bytes) is put on it, so
//   the index can check a level's files against `cells.json`. Other files are
//   listed, not read.
// - Names starting with "." (`.forge-cache`, `.git`, editor droppings) are
//   skipped, files and folders alike; so are `*.md` files (a README in a
//   content folder is documentation, not an asset) and `forge.pack.json` (a
//   content pack's manifest, engineContent.ts).
// - A root that does not exist is listed as missing, not an error: a project
//   may have no samples, and the engine repo has no content yet.
// - Opening a file is what a scan costs (about a thousand small JSON files:
//   over half a second read one by one, a few percent of it parsing), so files
//   are read `PARALLEL` at a time, and a scanner kept between scans
//   (`createContentScanner`, the dev server's) only asks an unchanged file
//   for its size and times.

import { readdir, readFile, stat } from "node:fs/promises";
import { join, resolve, sep } from "node:path";
import type { ContentFile } from "../../src/core/index.ts";
import { fileRevision } from "./revision.ts";

/** A content pack's manifest (engineContent.ts); not an asset. */
export const PACK_MANIFEST_FILE = "forge.pack.json";

/** A content root: the label its files carry, and its folder on disk. */
export interface ContentRoot {
  /** `content`, or `engine:content/packs/starter` for a root outside the project. */
  readonly label: string;
  /** Absolute folder. */
  readonly dir: string;
}

export interface ScanResult {
  /** Labels of the roots that exist, in the order given. */
  readonly roots: readonly string[];
  /** Labels of the roots that do not exist. */
  readonly missing: readonly string[];
  /** Files in root order, then path order. */
  readonly files: readonly ContentFile[];
  /** Every folder under a root (`<label>/<path>`, empty ones too), in walk order; the Content Browser's tree. */
  readonly folders: readonly string[];
  /**
   * A binary file's size and modification time (`<size>-<ms>`), by `<label>/<path>`: what the
   * Content Browser's thumbnails are keyed by (the bytes are not read). Absent for JSON files.
   */
  readonly stamps?: ReadonlyMap<string, string>;
}

/** Files asked for (stat, read) at once. */
const PARALLEL = 32;

/**
 * A file written this recently is read again even when its size and times are the ones last seen: two writes
 * within one tick of the file system's clock look the same (up to 2 s on FAT).
 */
const SETTLE_MS = 2000;

/** A file as last read; trusted while its size and times are still these. */
interface SeenFile {
  readonly size: number;
  readonly mtimeMs: number;
  /** Moves on any write, also one that puts the old modification time back (a copy that keeps times). */
  readonly ctimeMs: number;
  readonly file: ContentFile;
}

/** A file the walk found. */
interface FoundFile {
  readonly absolute: string;
  readonly root: string;
  readonly path: string;
}

export interface ContentScannerOptions {
  /** Reads a file's bytes (tests count the reads). */
  readonly read?: (absolute: string) => Promise<Buffer>;
  /** The clock file times are held against, in ms (tests). */
  readonly now?: () => number;
}

/** Scans content roots as `scanRoots` does. */
export type ContentScanner = (roots: readonly ContentRoot[]) => Promise<ScanResult>;

function normalizeRoot(root: string): string {
  return root.replaceAll("\\", "/").replace(/\/+$/, "");
}

/** A project's own roots, given project-relative. */
export function projectContentRoots(projectRoot: string, roots: readonly string[]): ContentRoot[] {
  return roots.map((root) => {
    const label = normalizeRoot(root);
    return { label, dir: join(projectRoot, label) };
  });
}

/** Roots must not contain one another: a file would be indexed twice. */
function checkRoots(roots: readonly ContentRoot[]): void {
  const folder = (root: ContentRoot): string => {
    const absolute = resolve(root.dir);
    return process.platform === "win32" ? absolute.toLowerCase() : absolute;
  };
  for (const a of roots) {
    for (const b of roots) {
      if (a !== b && folder(b).startsWith(`${folder(a)}${sep}`)) {
        throw new Error(`Content roots must not nest: "${b.label}" is inside "${a.label}".`);
      }
    }
  }
  if (new Set(roots.map((root) => root.label)).size !== roots.length || new Set(roots.map(folder)).size !== roots.length) {
    throw new Error("A content root is listed twice.");
  }
}

async function isDirectory(path: string): Promise<boolean> {
  try {
    return (await stat(path)).isDirectory();
  } catch {
    return false;
  }
}

export function scanRoots(roots: readonly ContentRoot[]): Promise<ScanResult> {
  return createContentScanner()(roots);
}

/**
 * A scanner that remembers its last scan: a file whose size and times have not changed is not read again, and a
 * file with the same content is the same `ContentFile` object in both scans (so the two can be compared by
 * identity). Parsed JSON is therefore shared between scans and must not be written to.
 */
export function createContentScanner(options: ContentScannerOptions = {}): ContentScanner {
  const read = options.read ?? ((absolute: string) => readFile(absolute));
  const now = options.now ?? Date.now;
  let seen: ReadonlyMap<string, SeenFile> = new Map();

  return async (roots) => {
    checkRoots(roots);
    const present: string[] = [];
    const missing: string[] = [];
    const found: FoundFile[] = [];
    const folders: string[] = [];
    for (const root of roots) {
      if (!(await isDirectory(root.dir))) {
        missing.push(root.label);
        continue;
      }
      present.push(root.label);
      await walk(root.dir, "", root.label, found, folders);
    }
    const before = seen;
    const states = await inParallel(found, async ({ absolute, root, path }): Promise<SeenFile> => {
      const known = before.get(`${root}/${path}`);
      const start = now();
      // Asked before the read: a write that comes between is seen by the next scan.
      const { size, mtimeMs, ctimeMs } = await stat(absolute);
      const unchanged = known !== undefined && known.size === size && known.mtimeMs === mtimeMs && known.ctimeMs === ctimeMs;
      if (unchanged && start - Math.max(mtimeMs, ctimeMs) > SETTLE_MS) return known;
      const file = await readContentFile(absolute, root, path, read, known?.file);
      return { size, mtimeMs, ctimeMs, file };
    });
    const after = new Map<string, SeenFile>();
    const stamps = new Map<string, string>();
    for (const state of states) {
      const label = `${state.file.root}/${state.file.path}`;
      after.set(label, state);
      if (!isJsonPath(state.file.path)) stamps.set(label, `${state.size}-${Math.round(state.mtimeMs)}`);
    }
    seen = after;
    return { roots: present, missing, files: states.map((state) => state.file), folders, stamps };
  };
}

/** Runs `work` on every item, `PARALLEL` at a time; results in item order. */
async function inParallel<T, R>(items: readonly T[], work: (item: T) => Promise<R>): Promise<R[]> {
  const out = new Array<R>(items.length);
  let next = 0;
  const worker = async (): Promise<void> => {
    while (next < items.length) {
      const at = next++;
      out[at] = await work(items[at]!);
    }
  };
  await Promise.all(Array.from({ length: Math.min(PARALLEL, items.length) }, worker));
  return out;
}

/** `roots` are relative to `projectRoot`, with forward slashes. */
export async function scanContentRoots(projectRoot: string, roots: readonly string[]): Promise<ScanResult> {
  return scanRoots(projectContentRoots(projectRoot, roots));
}

async function walk(directory: string, relative: string, root: string, out: FoundFile[], folders: string[]): Promise<void> {
  const entries = await readdir(directory, { withFileTypes: true });
  entries.sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));
  for (const entry of entries) {
    if (entry.name.startsWith(".")) continue;
    if (entry.isFile() && (entry.name.toLowerCase().endsWith(".md") || entry.name === PACK_MANIFEST_FILE)) continue;
    const path = relative === "" ? entry.name : `${relative}/${entry.name}`;
    const absolute = join(directory, entry.name);
    if (entry.isDirectory()) {
      folders.push(`${root}/${path}`);
      await walk(absolute, path, root, out, folders);
    } else if (entry.isFile()) {
      out.push({ absolute, root, path });
    }
  }
}

function isJsonPath(path: string): boolean {
  return path.toLowerCase().endsWith(".json");
}

/** `known` is the file as last read: returned when the content is the same. */
async function readContentFile(absolute: string, root: string, path: string, read: (absolute: string) => Promise<Buffer>, known?: ContentFile): Promise<ContentFile> {
  if (!isJsonPath(path)) return known ?? { root, path };
  const bytes = await read(absolute);
  const revision = fileRevision(bytes);
  if (known?.revision === revision) return known;
  try {
    return { root, path, json: JSON.parse(bytes.toString("utf8")) as unknown, revision };
  } catch (error) {
    return { root, path, parseError: error instanceof Error ? error.message : String(error), revision };
  }
}
