// `npm run measure:lake-ecosystem` (PLE-09): the lake ecosystem's cost on the two reference lakes. A copy
// of samples/starter under .forge-cache gets the worldbuilder pack and PLE's reference world (1 km valley,
// forest, two lakes, 2 km, seed 1042: the same lakes every time, the forest cover's Temperate Forest Lake), and
// the same level without the lakes' ecosystem components. Headed real WebGPU. Not in the gate or CI.
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { cpSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { defineConfig, type PlaywrightTestConfig } from "@playwright/test";
import { LAKE_LEVELS, LAKE_PROJECT } from "./lakeEcosystemScene.ts";
import smoke from "./playwright.config.ts";
import { REPO_ROOT } from "./renderPaths.ts";

type WebServer = Exclude<PlaywrightTestConfig["webServer"], undefined | readonly unknown[]>;
const server = smoke.webServer as WebServer;

// The config is evaluated again in the worker: prepare once, in the runner.
if (process.env.FORGE_LAKE_ECOSYSTEM_PREPARED !== "1") {
  rmSync(LAKE_PROJECT, { recursive: true, force: true });
  cpSync(join(REPO_ROOT, "samples", "starter"), LAKE_PROJECT, { recursive: true, filter: (path) => !/[\\/](\.forge|node_modules)([\\/]|$)/.test(path) });
  const manifestPath = join(LAKE_PROJECT, "forge.project.json");
  const manifest = JSON.parse(readFileSync(manifestPath, "utf8")) as { contentPacks?: string[] };
  manifest.contentPacks = [...new Set([...(manifest.contentPacks ?? []), "starter", "worldbuilder"])];
  writeFileSync(manifestPath, `${JSON.stringify(manifest, null, 2)}\n`);
  execFileSync(process.execPath, [
    "tools/world-random.ts", "--project", LAKE_PROJECT, "--out", LAKE_LEVELS.on,
    "--size", "2km", "--landform", "valley", "--lakes", "2", "--cover", "forest", "--seed", "1042",
  ], { cwd: REPO_ROOT, stdio: "inherit" });
  // A new level gets random ids, and the plants are seeded by their lake's: fixed ones, so every run measures the same plants.
  const levelPath = join(LAKE_PROJECT, LAKE_LEVELS.on, "level.json");
  let level = readFileSync(levelPath, "utf8");
  const lakes = (JSON.parse(level) as { actors: { id: string; name: string }[] }).actors.filter(({ name }) => name.startsWith("Lake "));
  for (const { id, name } of lakes) level = level.replaceAll(id, `act_${createHash("sha256").update(`measure:${name}`).digest("hex").slice(0, 32)}`);
  writeFileSync(levelPath, level);
  cpSync(join(LAKE_PROJECT, LAKE_LEVELS.on), join(LAKE_PROJECT, LAKE_LEVELS.off), { recursive: true });
  const barePath = join(LAKE_PROJECT, LAKE_LEVELS.off, "level.json");
  const bare = JSON.parse(readFileSync(barePath, "utf8")) as { actors: { components: Record<string, { type: string }> }[] };
  let removed = 0;
  for (const { components } of bare.actors) for (const key of Object.keys(components)) {
    if (!components[key]!.type.startsWith("forge.lakeEcosystem@")) continue;
    delete components[key];
    removed += 1;
  }
  if (removed !== 2) throw new Error(`measure:lake-ecosystem: ${removed} lake ecosystems in the world, expected 2`);
  writeFileSync(barePath, `${JSON.stringify(bare, null, 2)}\n`);
  process.env.FORGE_LAKE_ECOSYSTEM_PREPARED = "1";
}

export default defineConfig({
  ...smoke,
  testMatch: "lakeEcosystem.measure.ts",
  timeout: 900_000,
  outputDir: `${REPO_ROOT}/test-results/measure-lake-ecosystem`,
  webServer: { ...server, env: { ...server.env, FORGE_PROJECT_ROOT: LAKE_PROJECT } },
});
