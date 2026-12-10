import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { defineConfig } from "@playwright/test";
import lakeEcosystem from "./lakeEcosystemMeasure.config.ts";
import { LAKE_LEVELS, LAKE_PROJECT } from "./lakeEcosystemScene.ts";
import { REPO_ROOT } from "./renderPaths.ts";

// A World Builder level has no World Environment of its own, and without one there is no season to change.
// The imported config prepares the world in the runner only; so does this.
if (process.env.FORGE_LAKE_SEASONS_PREPARED !== "1") {
  const path = join(LAKE_PROJECT, LAKE_LEVELS.on, "level.json");
  const level = JSON.parse(readFileSync(path, "utf8")) as { actors: object[] };
  level.actors.push({
    id: `act_${"5ea50".padEnd(32, "0")}`, name: "World Environment", class: null, parent: null, spatiallyLoaded: false,
    transform: { p: [0, 0, 0], r: [0, 0, 0, 1], s: [1, 1, 1] },
    components: { environment: { type: "forge.worldEnvironment@3" } },
  });
  writeFileSync(path, `${JSON.stringify(level, null, 2)}\n`);
  process.env.FORGE_LAKE_SEASONS_PREPARED = "1";
}

export default defineConfig({
  ...lakeEcosystem,
  testMatch: "lakeSeasons.measure.ts",
  outputDir: `${REPO_ROOT}/test-results/measure-lake-seasons`,
});
