import { defineConfig, type PlaywrightTestConfig } from "@playwright/test";
import smoke from "./playwright.config.ts";
import { REPO_ROOT, SMOKE_VIEWPORT } from "./renderPaths.ts";
import { prepareRiverProject } from "./riverReference.ts";

type WebServer = Exclude<PlaywrightTestConfig["webServer"], undefined | readonly unknown[]>;
const server = smoke.webServer as WebServer;
// Workers inherit the runner's project. An explicit path reuses a saved edit without regenerating it.
const project = process.env.FORGE_PRE_PROJECT ??= prepareRiverProject();
export default defineConfig({
  ...smoke,
  testMatch: "riverReference.measure.ts",
  timeout: 900_000,
  outputDir: REPO_ROOT + "/test-results/river-reference",
  use: { ...smoke.use, viewport: SMOKE_VIEWPORT },
  webServer: { ...server, env: { ...server.env, FORGE_PROJECT_ROOT: project } },
});
