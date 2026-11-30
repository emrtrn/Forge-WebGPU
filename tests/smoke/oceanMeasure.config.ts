import { defineConfig } from "@playwright/test";
import smoke from "./playwright.config.ts";
import { REPO_ROOT, SMOKE_VIEWPORT } from "./renderPaths.ts";

export default defineConfig({
  ...smoke,
  testMatch: "ocean.measure.ts",
  outputDir: `${REPO_ROOT}/test-results/measure-ocean`,
  timeout: 900_000,
  use: { ...smoke.use, viewport: SMOKE_VIEWPORT },
});
