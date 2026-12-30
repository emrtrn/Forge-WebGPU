import { defineConfig, type PlaywrightTestConfig } from "@playwright/test";
import { copyDriveProject, DRIVE_PROJECT } from "./driveScene.ts";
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
  globalTimeout: 480_000,
  testMatch: ["snowSurface.measure.ts", "snowCaps.measure.ts"],
  timeout: 240_000,
  outputDir: `${REPO_ROOT}/test-results/measure-snow-surface`,
  webServer: { ...server, env: { ...server.env, FORGE_PROJECT_ROOT: DRIVE_PROJECT } },
});
