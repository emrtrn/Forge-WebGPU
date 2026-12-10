import { defineConfig } from "@playwright/test";
import lakeSeasons from "./lakeSeasonsMeasure.config.ts";
import { REPO_ROOT } from "./renderPaths.ts";

// PLE-12: the seasons' world (the lake ecosystem world with a World Environment), frozen.
export default defineConfig({
  ...lakeSeasons,
  testMatch: "lakeIce.measure.ts",
  outputDir: `${REPO_ROOT}/test-results/measure-lake-ice`,
});
