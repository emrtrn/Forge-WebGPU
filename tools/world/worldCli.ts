// Shared by the World Builder CLIs.

import { readFile } from "node:fs/promises";
import { join, relative, resolve, sep } from "node:path";
import { decodeGeologyAnalysis } from "../../src/engine/terrain/geologyAnalysis.ts";
import { TERRAIN_DEF_SUFFIX, TERRAIN_GEOLOGY_SUFFIX } from "../../src/engine/terrain/terrainTypes.ts";
import type { WorldBriefRunResult } from "./worldBriefRun.ts";

/** Report the part as written on disk, in the same generation frame the editor reads. */
export async function geologyAnalysisSummary(project: string, { build, folder, level }: WorldBriefRunResult): Promise<string | null> {
  if (!build.geologyAnalysisBytes) return null;
  const part = level.terrainFile.slice(0, -TERRAIN_DEF_SUFFIX.length) + TERRAIN_GEOLOGY_SUFFIX;
  const bytes = await readFile(join(project, folder, part));
  const { width, height } = decodeGeologyAnalysis(bytes);
  return `Geology analysis ${part} (${width} x ${height}, ${bytes.length} bytes)`;
}

/** The engine's samples and test fixtures are read-only (A9): no World Builder run writes there. */
export function refuseEngineFixture(engineRoot: string, projectRoot: string): void {
  for (const folder of ["samples", "tests/fixtures"]) {
    const rel = relative(resolve(engineRoot, folder), resolve(projectRoot));
    if (rel === "" || (!rel.startsWith("..") && !rel.startsWith(sep) && !/^[a-z]:/i.test(rel))) {
      throw new Error(`${projectRoot} is inside the engine's ${folder}/, which is read-only; create a project with npm run create-project`);
    }
  }
}
