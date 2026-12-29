// `npm run measure:drive`: a real drive on the island L01 of Games/ForgeEditor, on a copy of the project made for
// each run (FORGE_DRIVE_PREPARED=1 keeps the last copy). Headed real WebGPU at the page's own frame rate; not in
// the gate or CI. What it measures and its switches: drive.measure.ts.
import { defineConfig, type PlaywrightTestConfig } from "@playwright/test";
import { copyDriveProject, DRIVE_PROJECT } from "./driveScene.ts";
import { RUN_LIMIT_MS } from "./measureLength.ts";
import smoke from "./playwright.config.ts";
import { REPO_ROOT } from "./renderPaths.ts";

type WebServer = Exclude<PlaywrightTestConfig["webServer"], undefined | readonly unknown[]>;
const server = smoke.webServer as WebServer;

// The config is evaluated again in the worker: copy once, in the runner.
if (process.env.FORGE_DRIVE_PREPARED !== "1") {
  copyDriveProject();
  process.env.FORGE_DRIVE_PREPARED = "1";
}

export default defineConfig({
  ...smoke,
  globalTimeout: RUN_LIMIT_MS,
  testMatch: "drive.measure.ts",
  timeout: 600_000,
  outputDir: `${REPO_ROOT}/test-results/measure-drive`,
  webServer: { ...server, env: { ...server.env, FORGE_PROJECT_ROOT: DRIVE_PROJECT } },
});
