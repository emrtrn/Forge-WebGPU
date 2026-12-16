import { execFile } from "node:child_process";
import { mkdir, mkdtemp, readFile, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { promisify } from "node:util";
import { isJsonObject } from "../../src/core/index.ts";
import { sha256 } from "./outputs.ts";

const REPO = "SamG-Coder/ProcThreeTree";
const SHA = /^[a-f0-9]{40}$/;
const VERSION = /^\d+\.\d+\.\d+$/;
export const TREEGEN_PIN = {
  version: "2.1.0",
  commit: "a9ef045835155df44eb5b3ec6ad1fbef980a5646",
  archiveSha256: "e030cc757d765d5caf25b4e1d87e2cfb94f27578d58b01f1c48b6b0f1499eb73",
} as const;
export interface TreeGenSource { readonly version: string; readonly commit: string; readonly archiveSha256: string }

export const treegenSourceUrl = (commit: string): string => `https://github.com/${REPO}/tree/${commit}`;
const archiveUrl = (commit: string): string => `https://codeload.github.com/${REPO}/zip/${commit}`;
const sourceDir = (root: string, commit: string): string => join(root, ".forge-cache", "treegen", commit);
const absent = (error: unknown): boolean => (error as NodeJS.ErrnoException).code === "ENOENT";

export async function resolveTreeGenSource(root: string, raw: unknown): Promise<TreeGenSource> {
  if (!isJsonObject(raw) || typeof raw.commit !== "string" || !SHA.test(raw.commit)) throw new Error("Invalid TreeGen source commit");
  const source = raw.commit === TREEGEN_PIN.commit ? TREEGEN_PIN
    : JSON.parse(await readFile(join(sourceDir(root, raw.commit), "source.json"), "utf8")) as TreeGenSource;
  if (source.commit !== raw.commit || source.version !== raw.version ||
      !VERSION.test(source.version) || source.archiveSha256 !== raw.archiveSha256 || !/^[a-f0-9]{64}$/.test(source.archiveSha256)) {
    throw new Error("TreeGen recipe does not match its pinned or locally staged source");
  }
  return source;
}

async function download(commit: string): Promise<Uint8Array> {
  const response = await fetch(archiveUrl(commit), { signal: AbortSignal.timeout(60_000) });
  if (!response.ok) throw new Error(`TreeGen archive download: HTTP ${response.status}`);
  return new Uint8Array(await response.arrayBuffer());
}

async function readArchive(root: string, source: TreeGenSource): Promise<Uint8Array> {
  const path = join(sourceDir(root, source.commit), "source.zip");
  let archive: Uint8Array;
  try {
    archive = await readFile(path);
  } catch (error) {
    if (!absent(error) || source.commit !== TREEGEN_PIN.commit) throw error;
    try {
      archive = await readFile(join(root, ".forge-cache", "pg10", "treegen-pilot", "source.zip"));
    } catch (error) {
      if (!absent(error)) throw error;
      archive = await download(source.commit);
    }
  }
  if (sha256(archive) !== source.archiveSha256) throw new Error("TreeGen archive SHA-256 does not match the selected source");
  return archive;
}

async function extract<T>(
  root: string, commit: string, archive: Uint8Array, names: readonly string[], handle: (folder: string) => Promise<T>,
): Promise<T> {
  const scratch = await mkdtemp(join(tmpdir(), "forge-treegen-"));
  try {
    const zip = join(scratch, "source.zip");
    const prefix = `ProcThreeTree-${commit}`;
    const paths = names.map(name => `${prefix}/${name}`);
    await writeFile(zip, archive);
    if (names.includes("src")) await symlink(join(root, "node_modules"), join(scratch, "node_modules"), "junction");
    const windows = process.platform === "win32";
    await promisify(execFile)(windows ? join(process.env.SystemRoot ?? "C:/Windows", "System32/tar.exe") : "unzip", windows
      ? ["-xf", zip, "-C", scratch, ...paths]
      : ["-q", zip, ...paths.map(path => path.endsWith("/src") ? `${path}/*` : path), "-d", scratch]);
    return await handle(join(scratch, prefix));
  } finally {
    await rm(scratch, { recursive: true, force: true });
  }
}

export async function withTreeGenSource<T>(root: string, source: TreeGenSource, handle: (folder: string) => Promise<T>): Promise<T> {
  const archive = await readArchive(root, source);
  // From 2.16 on, src imports this calendar from docs. Entry names are stored plainly in the zip.
  const calendar = "docs/phenology/michigan-phenology.json";
  const extra = Buffer.from(archive).includes(`ProcThreeTree-${source.commit}/${calendar}`) ? [calendar] : [];
  return extract(root, source.commit, archive, ["src", "package.json", ...extra], handle);
}

export async function treeGenStudio(root: string, source: TreeGenSource = TREEGEN_PIN): Promise<Buffer> {
  return extract(root, source.commit, await readArchive(root, source), ["index.html"], folder => readFile(join(folder, "index.html")));
}

async function api(path: string): Promise<unknown> {
  const response = await fetch(`https://api.github.com/repos/${REPO}/${path}`, {
    headers: { Accept: "application/vnd.github+json", "X-GitHub-Api-Version": "2022-11-28" }, signal: AbortSignal.timeout(8_000),
  });
  if (!response.ok) throw new Error(`TreeGen GitHub API: HTTP ${response.status}`);
  return response.json();
}

async function checkRelease() {
  const release = await api("releases/latest");
  if (!isJsonObject(release) || typeof release.tag_name !== "string" || !/^v\d+\.\d+\.\d+$/.test(release.tag_name)) {
    throw new Error("TreeGen latest release has no supported version tag");
  }
  const version = release.tag_name.slice(1);
  let ref = await api(`git/ref/tags/${encodeURIComponent(release.tag_name)}`);
  for (let depth = 0; depth < 8; depth++) {
    const object = isJsonObject(ref) ? ref.object : null;
    if (!isJsonObject(object) || typeof object.sha !== "string" || !SHA.test(object.sha)) break;
    if (object.type === "commit") return { pinned: TREEGEN_PIN, latest: { version, commit: object.sha }, updateAvailable: object.sha !== TREEGEN_PIN.commit };
    if (object.type !== "tag") break;
    ref = await api(`git/tags/${object.sha}`);
  }
  throw new Error("TreeGen release tag did not resolve to a commit");
}

let recent: { checkedAt: number; result: ReturnType<typeof checkRelease> } | undefined;
export function treeGenRelease(refresh = false): ReturnType<typeof checkRelease> {
  if (refresh || !recent || Date.now() - recent.checkedAt > 6 * 60 * 60 * 1000) {
    const result = checkRelease().catch(error => { recent = undefined; throw error; });
    recent = { checkedAt: Date.now(), result };
  }
  return recent.result;
}

export async function stageTreeGenRelease(root: string): Promise<TreeGenSource> {
  const { latest, updateAvailable } = await treeGenRelease(true);
  if (!updateAvailable) return TREEGEN_PIN;
  const archive = await download(latest.commit);
  const source = { ...latest, archiveSha256: sha256(archive) };
  const license = await extract(root, latest.commit, archive, ["LICENSE", "package.json", "index.html"], async folder => {
    const pkg = JSON.parse(await readFile(join(folder, "package.json"), "utf8")) as { version: string; license: string };
    if (pkg.version !== latest.version || pkg.license !== "MIT") throw new Error("TreeGen archive version or licence did not match the release");
    return readFile(join(folder, "LICENSE"));
  });
  const folder = sourceDir(root, source.commit);
  await mkdir(folder, { recursive: true });
  await writeFile(join(folder, "source.zip"), archive);
  await writeFile(join(folder, "LICENSE"), license);
  await writeFile(join(folder, "source.json"), `${JSON.stringify(source, null, 2)}\n`);
  return source;
}
