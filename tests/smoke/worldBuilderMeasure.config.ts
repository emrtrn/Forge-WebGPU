// `npm run measure:world-builder`: the editor and Play on a World Builder world. A copy of
// samples/starter under .forge-cache gets the worldbuilder pack and a world built by
// `world:random` (the World Builder window's defaults: 2 km hills, forest, a village and a hamlet,
// roads to the edges, seed 1; FORGE_WB_SIZE = 1km | 2km | 4km | 8km | 16km) before the dev server starts on
// it. Headed real WebGPU, the editor's own frame rate (not uncapped: the hitches the person editing
// sees). Not in the gate or CI.
import { execFileSync } from "node:child_process";
import { cpSync, existsSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { defineConfig, type PlaywrightTestConfig } from "@playwright/test";
import smoke from "./playwright.config.ts";
import { REPO_ROOT } from "./renderScenes.ts";
import { WORLD_BUILDER_LEVEL, WORLD_BUILDER_PROJECT } from "./worldBuilderScene.ts";

type WebServer = Exclude<PlaywrightTestConfig["webServer"], undefined | readonly unknown[]>;
const server = smoke.webServer as WebServer;

// The config is evaluated again in the worker: prepare once, in the runner.
if (process.env.FORGE_WORLD_BUILDER_PREPARED !== "1") {
  if (existsSync(WORLD_BUILDER_PROJECT)) rmSync(WORLD_BUILDER_PROJECT, { recursive: true, force: true });
  cpSync(join(REPO_ROOT, "samples", "starter"), WORLD_BUILDER_PROJECT, { recursive: true, filter: (path) => !/[\\/](\.forge|node_modules)([\\/]|$)/.test(path) });
  const manifestPath = join(WORLD_BUILDER_PROJECT, "forge.project.json");
  const manifest = JSON.parse(readFileSync(manifestPath, "utf8")) as { contentPacks?: string[] };
  manifest.contentPacks = [...new Set([...(manifest.contentPacks ?? []), "starter", "worldbuilder"])];
  writeFileSync(manifestPath, `${JSON.stringify(manifest, null, 2)}\n`);
  execFileSync(process.execPath, [
    "tools/world-random.ts", "--project", WORLD_BUILDER_PROJECT, "--out", WORLD_BUILDER_LEVEL,
    "--size", process.env.FORGE_WB_SIZE ?? "2km", "--landform", "hills", "--settlements", "village,hamlet",
    "--roads", "exits", "--cover", "forest", "--seed", "1",
  ], { cwd: REPO_ROOT, stdio: "inherit" });
  process.env.FORGE_WORLD_BUILDER_PREPARED = "1";
}

export default defineConfig({
  ...smoke,
  testMatch: "worldBuilder.measure.ts",
  timeout: 900_000,
  outputDir: `${REPO_ROOT}/test-results/measure-world-builder`,
  webServer: { ...server, env: { ...server.env, FORGE_PROJECT_ROOT: WORLD_BUILDER_PROJECT } },
});
