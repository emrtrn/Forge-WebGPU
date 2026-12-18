import { readFile, readdir } from "node:fs/promises";
import { join } from "node:path";
import { refuseReason, type Middleware } from "../server/forgeServer.ts";

/** Play needs only a membership check. The browser verifies the version and
 * full input signature, then generates missing or stale LODs in its worker.
 * Preprocessing the whole catalog belongs to the static content build. */
export async function cachedTriangleKeys(cacheDir: string): Promise<string[]> {
  try {
    return (await readdir(cacheDir, { withFileTypes: true }))
      .filter((entry) => entry.isFile() && /^[a-f0-9]{16}\.json$/.test(entry.name))
      .map((entry) => entry.name.slice(0, 16)).sort();
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return [];
    throw error;
  }
}

export function triangleMiddleware(engineRoot: string): Middleware {
  const cacheDir = join(engineRoot, ".forge-cache/triangles");
  return (req, res, next) => {
    const match = /^\/__forge\/triangles\/(index|[a-f0-9]{16})\.json$/.exec((req.url ?? "").split("?")[0]!);
    if (!match) { next(); return; }
    if (req.method !== "GET" || refuseReason(req)) { res.statusCode = 403; res.end(); return; }
    void (async () => {
      res.setHeader("Content-Type", "application/json");
      if (match[1] === "index") {
        res.end(JSON.stringify(await cachedTriangleKeys(cacheDir)));
      } else res.end(await readFile(join(cacheDir, `${match[1]}.json`)));
    })().catch((error: unknown) => { res.statusCode = 500; res.end(JSON.stringify({ error: String(error) })); });
  };
}
