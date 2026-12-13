// node tests/smoke/tge/naturalPrepare.mjs
// Generate and replay the brief before writing the three diagnostic variants.
import assert from "node:assert/strict";
import { readFile, readdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { createId } from "../../../src/core/index.ts";
import { worldLevel } from "../../../src/engine/worldbuilder/build/worldLevel.ts";
import { randomWorldRequest, DEFAULT_RANDOM_WORLD_CHOICES } from "../../../src/engine/worldbuilder/randomWorldChoices.ts";
import { worldGeologySelection } from "../../../src/engine/worldbuilder/geologyProfile.ts";
import { runRandomWorld } from "../../../tools/world/randomWorldRun.ts";
import { runWorldBrief } from "../../../tools/world/worldBriefRun.ts";
import { openWorldProject } from "../../../tools/world/worldProject.ts";
import { writeWorld } from "../../../tools/world/worldWrite.ts";
import { REPO_ROOT } from "../renderPaths.ts";
import { git } from "../smokePage.ts";
import { digest, prepareStarter, tileFingerprint } from "./shared.mjs";

const jsonHash = value => digest(JSON.stringify(value));
export function fingerprint(build) {
  return { ...tileFingerprint(build), analysis: digest(build.geologyAnalysisBytes),
    formations: jsonHash(build.def.geology.formations), placements: jsonHash(build.groups), foliage: jsonHash(build.foliage) };
}

export async function packHashes() {
  const result = {};
  for (const pack of ["worldbuilder", "starter"]) {
    const dir = join(REPO_ROOT, "content/packs", pack);
    const files = (await readdir(dir, { recursive: true, withFileTypes: true })).filter(f => f.isFile());
    const entries = [];
    for (const f of files) {
      const file = join(f.parentPath, f.name);
      const relative = file.slice(dir.length + 1).replaceAll("\\", "/");
      // Stages 1–5 compare the original shared inputs. The reviewed Hills
      // surface is local to the study and has separate IDs in the new preset.
      if (pack === "worldbuilder" && (relative.startsWith("natural-hills/") || relative.startsWith("natural-beach/"))) continue;
      entries.push([relative, digest(await readFile(file))]);
    }
    result[pack] = { files: entries.length, hash: jsonHash(entries.sort()) };
  }
  return result;
}

async function prepare() {
  const { run, projectRoot } = await prepareStarter("natural-");
  console.log(run);
  const opts = { engineRoot: REPO_ROOT, projectRoot };
  const data = { commit: git(["rev-parse", "HEAD"]), trackedDiff: digest(git(["diff", "HEAD", "--", "src", "tools/world"])),
    packs: await packHashes(), scenes: [] };
  for (const [name, seed, landform, forest] of [["Hills", 91, "hills", "high"], ["Coast", 1203, "coast", "medium"]]) {
    const {terrainVersion, ...settings} = randomWorldRequest({ ...DEFAULT_RANDOM_WORLD_CHOICES, seed, landform, forest, size: "1km",
      cover: "meadow", settlements: [], roads: "between", lakes: 0, rivers: 0, seaSide: "west" });
    const world = { ...settings, geology: worldGeologySelection("rugged", "granite") };
    assert.equal(world.geology.generatorVersion, 5);
    const folder = "content/levels/" + name;
    const start = performance.now();
    const first = await runRandomWorld({ ...opts, out: folder, world });
    const generationMs = performance.now() - start;
    const original = fingerprint(first.build);
    const replay = performance.now();
    const { build, level } = await runWorldBrief({ ...opts, brief: first.brief, force: true });
    const rebuildMs = performance.now() - replay;
    const repeated = fingerprint(build);
    assert.deepEqual(repeated, original);
    const { warnings, deferred, review } = build;
    const scene = { name, world, brief: first.brief, generationMs, rebuildMs, original, repeated,
      counts: level.counts, modules: build.def.geology.formations.length, rules: build.foliage.length,
      warnings, deferred, review, levels: { covered: folder } };
    console.log(name, scene.counts, scene.modules, scene.rules, warnings, deferred);
    assert.equal(level.counts.placeholders, 0);
    assert.ok(!deferred.some(s => /placeholder|foliage:/.test(s)));
    await writeViews(projectRoot, scene, build);
    data.scenes.push(scene);
    await writeFile(join(run, "generation.json"), JSON.stringify(data, null, 2));
  }
}
export async function writeViews(projectRoot, scene, build) {
  const { levels: { covered: folder }, original } = scene;
  const project = await openWorldProject(REPO_ROOT, projectRoot);
  const structural = build.groups.map(g => ({ ...g, placements: g.placements.filter(p =>
    /^geology\.(cliff|outcrop|ledge|shelf)$/.test(p.role)) })).filter(g => g.placements.length);
  assert.equal(structural.reduce((n, g) => n + g.placements.length, 0), scene.modules);
  for (const mode of ["rock", "bare", "clay"]) {
    const def = mode === "clay" ? { ...build.def, layers: build.def.layers.map(({ id, name, physicalMaterial }) =>
      ({ id, name, physicalMaterial, color: "#acacac" })) } : build.def;
    const variant = worldLevel({ ...build, def, groups: mode === "rock" ? structural : [], foliage: [] },
      { levelId: createId("level"), terrainId: "terrain" });
    scene.levels[mode] = folder + "-" + mode;
    await writeWorld(project, { folder: scene.levels[mode], level: variant, tileBytes: build.tileBytes,
      globalBytes: build.globalBytes, geologyAnalysisBytes: build.geologyAnalysisBytes });
  }
  for (const path of Object.values(scene.levels)) {
    const dir = join(projectRoot, path, "terrain");
    for (const [key, bytes] of build.tileBytes) {
      assert.equal(digest(await readFile(join(dir, "terrain.tiles", key + ".tile.bin"))), digest(bytes));
    }
    assert.equal(digest(await readFile(join(dir, "terrain.global.bin"))), original.global);
  }
}

if (import.meta.main) await prepare();
