// `npm run measure:river-falls`: a World Builder mountain world (1 km, seed 11) whose river falls, in a copy of
// samples/starter under .forge-cache. Headed real WebGPU. Not in the gate or CI.
import { execFileSync } from "node:child_process";
import { cpSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { defineConfig, type PlaywrightTestConfig } from "@playwright/test";
import smoke from "./playwright.config.ts";
import { REPO_ROOT } from "./renderPaths.ts";
import { FALLS_LEVEL, FALLS_PROJECT } from "./riverFallsScene.ts";

type WebServer = Exclude<PlaywrightTestConfig["webServer"], undefined | readonly unknown[]>;
const server = smoke.webServer as WebServer;

// The config is evaluated again in the worker: prepare once, in the runner.
if (process.env.FORGE_RIVER_FALLS_PREPARED !== "1") {
  rmSync(FALLS_PROJECT, { recursive: true, force: true });
  cpSync(join(REPO_ROOT, "samples", "starter"), FALLS_PROJECT, { recursive: true, filter: (path) => !/[\\/](\.forge|node_modules)([\\/]|$)/.test(path) });
  const manifestPath = join(FALLS_PROJECT, "forge.project.json");
  const manifest = JSON.parse(readFileSync(manifestPath, "utf8")) as { contentPacks?: string[] };
  manifest.contentPacks = [...new Set([...(manifest.contentPacks ?? []), "starter", "worldbuilder"])];
  writeFileSync(manifestPath, `${JSON.stringify(manifest, null, 2)}\n`);
  execFileSync(process.execPath, [
    "tools/world-random.ts", "--project", FALLS_PROJECT, "--out", FALLS_LEVEL,
    "--size", "1km", "--landform", "mountains", "--mountains", "high", "--rivers", "1", "--lakes", "0", "--cover", "forest", "--seed", "11",
  ], { cwd: REPO_ROOT, stdio: "inherit" });
  process.env.FORGE_RIVER_FALLS_PREPARED = "1";
}

export default defineConfig({
  ...smoke,
  testMatch: "riverFalls.measure.ts",
  timeout: 600_000,
  outputDir: `${REPO_ROOT}/test-results/measure-river-falls`,
  webServer: { ...server, env: { ...server.env, FORGE_PROJECT_ROOT: FALLS_PROJECT } },
});
