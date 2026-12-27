// `npm run measure:river-ecosystem` (PRE-13b): what each part of a river ecosystem costs at the two close bank
// poses, a walk along and across the river in Play, and the collision against the drawn models. Headed real
// WebGPU; not in the gate or CI. `FORGE_PRE_PROJECT` reuses a project of measure:river-reference,
// `FORGE_RIVER_ECOSYSTEM_PREPARED=1` the levels of the last run.
import { defineConfig, type PlaywrightTestConfig } from "@playwright/test";
import smoke from "./playwright.config.ts";
import { REPO_ROOT, SMOKE_VIEWPORT } from "./renderPaths.ts";
import { prepareRiverEcosystemProject, RIVER_PROJECT } from "./riverEcosystemScene.ts";

type WebServer = Exclude<PlaywrightTestConfig["webServer"], undefined | readonly unknown[]>;
const server = smoke.webServer as WebServer;

// The config is evaluated again in the worker: prepare once, in the runner.
if (process.env.FORGE_RIVER_ECOSYSTEM_PREPARED !== "1") {
  prepareRiverEcosystemProject();
  process.env.FORGE_RIVER_ECOSYSTEM_PREPARED = "1";
}

export default defineConfig({
  ...smoke,
  testMatch: /river(Ecosystem|Walk|Route|Visibility|Stream|Motion|Aquatic|Mediterranean|Braided|Transition|Seasons)\.measure\.ts/,
  timeout: 900_000,
  outputDir: `${REPO_ROOT}/test-results/measure-river-ecosystem`,
  use: { ...smoke.use, viewport: SMOKE_VIEWPORT, deviceScaleFactor: 1 },
  webServer: { ...server, env: { ...server.env, FORGE_PROJECT_ROOT: RIVER_PROJECT } },
});
