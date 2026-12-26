// node tests/smoke/psl/prepare.mjs baseline | psl1 [--only=PslMountainTowns]
// Fresh run folders only. Keep both runs for the visual comparison.
import assert from "node:assert/strict";
import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { DEFAULT_RANDOM_WORLD_CHOICES, randomWorldRequest } from "../../../src/engine/worldbuilder/randomWorldChoices.ts";
import { runRandomWorld } from "../../../tools/world/randomWorldRun.ts";
import { runWorldBrief } from "../../../tools/world/worldBriefRun.ts";
import { runStats } from "../../../tools/stats/statsCli.ts";
import { REPO_ROOT } from "../renderPaths.ts";
import { git } from "../smokePage.ts";
import { fingerprint, loadTerrain, packHashes, prepareStarter } from "../pri/prepare.mjs";
import { settlementPoses } from "./poses.mjs";

const cases = {
  PslMountainTowns: { landform: "mountains", settlements: ["town", "town"] },
  PslHillVillage: { landform: "hills", settlements: ["village", "hamlet"] },
  PslValley: { landform: "valley", rivers: 1, settlements: ["village", "town"] },
  PslPlain: { landform: "plain", settlements: ["town", "village"] },
};

const only = process.argv.find(a => a.startsWith("--only="))?.slice(7);
// Opt in to one layout at a time without changing the four reference worlds.
if (only) {
  const layouts = {
    PslOrganic: "organic", PslLinear: "linear", PslRadial: "radial", PslGrid: "grid", PslHybrid: "hybrid", PslCity: "grid",
  };
  if (Object.hasOwn(layouts, only)) cases[only] = {
    size: "1km", landform: "plain", cover: "farmland", geology: false,
    settlements: [only === "PslCity" ? "city" : "town"], settlementLayouts: [layouts[only]],
  };
  assert.ok(Object.hasOwn(cases, only));
}
const name = process.argv[2] ?? "baseline";
assert.match(name, /^[a-z0-9_-]+$/i);
const root = join(REPO_ROOT, ".forge-cache", "psl");
await mkdir(root, { recursive: true });
const run = join(root, name);
await mkdir(run);
const projectRoot = await prepareStarter(run);
const opts = { engineRoot: REPO_ROOT, projectRoot, onProgress: step => console.log(name, step) };
const cameras = { fov: 60, scenes: {} };
const generation = { commit: git(["rev-parse", "HEAD"]), packs: await packHashes(), scenes: {} };
for (const [id, choices] of Object.entries(cases)) {
  if (only && id !== only) continue;
  const level = "content/levels/" + id;
  const world = randomWorldRequest({ ...DEFAULT_RANDOM_WORLD_CHOICES, size: "2km", seed: 1, ...choices });
  console.log("Generating", id);
  const start = performance.now();
  const first = await runRandomWorld({ ...opts, out: level, world });
  const generationMs = performance.now() - start;
  const replay = await runWorldBrief({ ...opts, brief: first.brief, force: true });
  const { build } = replay;
  const hashes = fingerprint(build);
  assert.deepEqual(hashes, fingerprint(first.build), id + " changed on replay");
  assert.deepEqual(build.settlements, first.build.settlements);
  assert.equal(build.ground.courses.length, world.rivers);
  assert.equal(build.recipe.generated.sites.length, world.settlements.length);
  const poses = settlementPoses(build, await loadTerrain(projectRoot, level));
  cameras.scenes[id] = { project: "run", level, ...poses };
  generation.scenes[id] = {
    world, brief: first.brief, generationMs, hashes, counts: replay.level.counts, settlements: build.settlements,
    notes: first.notes, warnings: build.warnings, deferred: build.deferred, missing: poses.missing,
    stats: await runStats({ project: projectRoot, level, top: 10, json: true }, REPO_ROOT),
  };
  await writeFile(join(run, "generation.json"), JSON.stringify(generation, null, 2));
  await writeFile(join(run, "cameras.json"), JSON.stringify(cameras, null, 2));
  console.log(id, Math.round(generationMs), poses.missing, JSON.stringify(build.settlements));
}
