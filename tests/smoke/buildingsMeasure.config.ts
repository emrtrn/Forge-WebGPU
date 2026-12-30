// `npm run measure:buildings` (buildings plan PB3): what World Builder's generated buildings cost in a town and a city.
// Headed real WebGPU; not in the gate or CI. The worlds take about six minutes to make (no GPU);
// `FORGE_BUILDINGS_PREPARED=1` reuses the last run's. One world a run: `-- -g "town cost"`, `-- -g "city cost"`,
// `-- -g "town fences"` (`FORGE_BUILDINGS_WORLDS=fences` makes only its worlds, in two minutes),
// `-- -g "town rooms"`, `-- -g "city rooms"`, `-- -g "room distance day"` and `… night"` (PB6g; `FORGE_BUILDINGS_WORLDS=rooms`),
// `-- -g "town handover"`, `-- -g "city handover"`; each is stopped after ten minutes unless `FORGE_MEASURE_FULL=1`.
import { defineConfig, type PlaywrightTestConfig } from "@playwright/test";
import { BUILDINGS_PROJECT, prepareBuildingsProject, type Worlds } from "./buildingsScene.ts";
import { RUN_LIMIT_MS } from "./measureLength.ts";
import smoke from "./playwright.config.ts";
import { REPO_ROOT, SMOKE_VIEWPORT } from "./renderPaths.ts";

type WebServer = Exclude<PlaywrightTestConfig["webServer"], undefined | readonly unknown[]>;
const server = smoke.webServer as WebServer;

// The config is evaluated again in the worker: prepare once, in the runner.
if (process.env.FORGE_BUILDINGS_PREPARED !== "1") {
  prepareBuildingsProject((process.env.FORGE_BUILDINGS_WORLDS ?? "buildings") as Worlds);
  process.env.FORGE_BUILDINGS_PREPARED = "1";
}

export default defineConfig({
  ...smoke,
  globalTimeout: RUN_LIMIT_MS,
  testMatch: "buildings.measure.ts",
  timeout: 1_800_000,
  outputDir: `${REPO_ROOT}/test-results/measure-buildings`,
  use: { ...smoke.use, viewport: SMOKE_VIEWPORT, deviceScaleFactor: 1 },
  webServer: { ...server, env: { ...server.env, FORGE_PROJECT_ROOT: BUILDINGS_PROJECT } },
});
