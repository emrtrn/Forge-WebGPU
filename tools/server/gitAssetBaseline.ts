import { execFile } from "node:child_process";
import { dirname, isAbsolute, relative, sep } from "node:path";
import { promisify } from "node:util";

const git = promisify(execFile);

/** The committed version of a resolved content file. No history or untracked files have no baseline. */
export async function readGitAssetBaseline(file: string): Promise<string | null> {
  const cwd = dirname(file);
  try {
    const { stdout } = await git("git", ["rev-parse", "--show-toplevel"], { cwd, windowsHide: true });
    const repo = stdout.trim();
    const path = relative(repo, file);
    if (!path || isAbsolute(path) || path === ".." || path.startsWith(`..${sep}`)) return null;
    const blob = await git("git", ["show", `HEAD:${path.split(sep).join("/")}`], {
      cwd: repo, windowsHide: true, maxBuffer: 16 * 1024 * 1024,
    });
    return blob.stdout;
  } catch (error) {
    if (error && typeof error === "object" && "code" in error && (error.code === 128 || error.code === "ENOENT")) return null;
    throw error;
  }
}
