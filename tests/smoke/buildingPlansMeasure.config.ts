// `npm run measure:building-plans` (buildings plan PB5): the L, T and U plans, shops and porches of `Games/ForgeEditor`
// `content/levels/PB5`. Headed real WebGPU; not in the gate or CI.
import { fileURLToPath } from "node:url";
import { defineConfig, type PlaywrightTestConfig } from "@playwright/test";
import { RUN_LIMIT_MS } from "./measureLength.ts";
import smoke from "./playwright.config.ts";
import { REPO_ROOT, SMOKE_VIEWPORT } from "./renderPaths.ts";

type WebServer = Exclude<PlaywrightTestConfig["webServer"], undefined | readonly unknown[]>;
const server = smoke.webServer as WebServer;

export default defineConfig({
  ...smoke,
  globalTimeout: RUN_LIMIT_MS,
  testMatch: "buildingPlans.measure.ts",
  timeout: 600_000,
  outputDir: `${REPO_ROOT}/test-results/measure-building-plans`,
  use: { ...smoke.use, viewport: SMOKE_VIEWPORT, deviceScaleFactor: 1 },
  webServer: { ...server, env: { ...server.env, FORGE_PROJECT_ROOT: fileURLToPath(new URL("../../../Games/ForgeEditor", import.meta.url)) } },
});
