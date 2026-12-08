// Lake plants hitch measurement (lakeHitch.measure.ts): the render smoke's browser, GPU and server. Never in the gate or CI.
// The copied reference project starts slowly (its asset index), so the server may take minutes.

import { defineConfig } from "@playwright/test";
import smoke from "./playwright.config.ts";
import { REPO_ROOT } from "./renderPaths.ts";

const server = Array.isArray(smoke.webServer) ? smoke.webServer[0]! : smoke.webServer!;

export default defineConfig({
  ...smoke,
  testMatch: "lakeHitch.measure.ts",
  outputDir: `${REPO_ROOT}/test-results/measure-lake-hitch`,
  webServer: { ...server, timeout: 600_000 },
});
