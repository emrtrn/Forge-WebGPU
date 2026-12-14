// node tests/smoke/psl/natural.mjs <new-run> [reference-run]
// Keep the old elevated cameras fixed. Ground-level cameras can be underground on bare terrain.
import assert from "node:assert/strict";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { runRandomWorld } from "../../../tools/world/randomWorldRun.ts";
import { REPO_ROOT } from "../renderPaths.ts";
import { git } from "../smokePage.ts";
import { fingerprint, packHashes, prepareStarter } from "../pri/prepare.mjs";

const [name, source = "psl1"] = process.argv.slice(2);
for (const run of [name, source]) assert.match(run, /^[a-z0-9_-]+$/i);
const root = join(REPO_ROOT, ".forge-cache", "psl");
const load = async file => JSON.parse(await readFile(join(root, source, file), "utf8"));
const reference = await load("generation.json");
const cameras = await load("cameras.json");
const id = "PslMountainTowns";
const world = { ...reference.scenes[id].world, settlements: [] };
const packs = await packHashes();
assert.deepEqual(packs, reference.packs);
const run = join(root, name);
await mkdir(run);
const projectRoot = await prepareStarter(run);
const level = "content/levels/" + id;
const commit = git(["rev-parse", "HEAD"]);
const { build, brief, notes } = await runRandomWorld({ engineRoot: REPO_ROOT, projectRoot, out: level, world,
  onProgress: step => console.log(name, step) });
assert.equal(build.recipe.generated.sites.length, 0);
assert.equal(build.recipe.plan.roadGraph.edges.length, 0);
const poses = cameras.scenes[id].poses.filter(p => p.id.endsWith("-overview") || p.id.endsWith("-near"));
await writeFile(join(run, "generation.json"), JSON.stringify({ commit, packs, scenes: {
  [id]: { world, brief, notes, hashes: fingerprint(build) },
} }, null, 2));
await writeFile(join(run, "cameras.json"), JSON.stringify({ fov: cameras.fov, scenes: {
  [id]: { project: "run", level, poses },
} }, null, 2));
