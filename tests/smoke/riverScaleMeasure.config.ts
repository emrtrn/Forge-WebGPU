// `npm run measure:river-scale` (PRE-13d): the river ecosystem over a 2 km coast with two rivers, lakes and the
// ocean. Headed real WebGPU; not in the gate or CI. `FORGE_RIVER_SCALE_PREPARED=1` reuses the last run's world.
// One part a run (`-- -g "river scale views"`): short, stopped after ten minutes, unless `FORGE_MEASURE_FULL=1`.
import { defineConfig, type PlaywrightTestConfig } from "@playwright/test";
import { RUN_LIMIT_MS } from "./measureLength.ts";
import smoke from "./playwright.config.ts";
import { REPO_ROOT, SMOKE_VIEWPORT } from "./renderPaths.ts";
import { prepareRiverScaleProject, SCALE_PROJECT } from "./riverScaleScene.ts";

type WebServer = Exclude<PlaywrightTestConfig["webServer"], undefined | readonly unknown[]>;
const server = smoke.webServer as WebServer;

// The config is evaluated again in the worker: prepare once, in the runner.
if (process.env.FORGE_RIVER_SCALE_PREPARED !== "1") {
  prepareRiverScaleProject();
  process.env.FORGE_RIVER_SCALE_PREPARED = "1";
}

export default defineConfig({
  ...smoke,
  globalTimeout: RUN_LIMIT_MS,
  testMatch: "riverScale.measure.ts",
  timeout: 2_400_000,
  outputDir: `${REPO_ROOT}/test-results/measure-river-scale`,
  use: { ...smoke.use, viewport: SMOKE_VIEWPORT, deviceScaleFactor: 1 },
  webServer: { ...server, env: { ...server.env, FORGE_PROJECT_ROOT: SCALE_PROJECT } },
});
