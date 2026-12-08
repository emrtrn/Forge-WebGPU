// `npm run measure:impostor:world` (PG3b.0 / ALWR-0): measure:impostor's cost test on measure:world-builder's
// World Builder world (FORGE_WB_SIZE, default 2 km). The World Builder config prepares the project copy and its
// server; this one points it at impostor.measure.ts. Never in the gate or CI.

import { defineConfig } from "@playwright/test";
import worldBuilder from "./worldBuilderMeasure.config.ts";
import { REPO_ROOT } from "./renderScenes.ts";

process.env.FORGE_IMPOSTOR_WORLD = "1";

export default defineConfig({
  ...worldBuilder,
  testMatch: "impostor.measure.ts",
  // FORGE_IMPOSTOR_WORLD_TEST=forest: the forest-from-afar comparison instead of the cost test.
  grep: process.env.FORGE_IMPOSTOR_WORLD_TEST === "forest" ? /impostor forest from afar/ : /impostor cost/,
  timeout: 1_800_000,
  outputDir: `${REPO_ROOT}/test-results/measure-impostor-world`,
});
