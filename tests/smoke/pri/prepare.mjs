// node tests/smoke/pri/prepare.mjs [name] [--seed=<n>] [--force]
//
// PRI.0: the roads plan's reference worlds and their baseline, in `.forge-cache/pri/<name>/`
// (default `baseline`):
// - `starter/`: a copy of samples/starter with the worldbuilder pack and `PriVillage`, a fixed-seed
//   World Builder world with a town, a village, a hamlet, a river and roads leaving the map. Its brief
//   is beside the level (`content/levels/PriVillage/PriVillage.worldbrief.json`); replaying it must
//   give the same terrain and placements.
// - Derekavak from the reference project (`FORGE_REFERENCE_ROOT`), read only.
// - `cameras.json`: each level's road poses (poses.mjs) and drive; `capture.mjs` shoots them.
// - `generation.json`: the choices, counts, warnings, `forge stats` of both levels, commit and pack hashes.
import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { cp, mkdir, readFile, readdir, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { decodeTerrainTile } from "../../../src/engine/terrain/terrainTileCodec.ts";
import { terrainHeightAt } from "../../../src/engine/terrain/terrainHeightQuery.ts";
import { DEFAULT_RANDOM_WORLD_CHOICES, randomWorldRequest } from "../../../src/engine/worldbuilder/randomWorldChoices.ts";
import { roadSplineId } from "../../../src/engine/worldbuilder/stages/roads.ts";
import { runRandomWorld } from "../../../tools/world/randomWorldRun.ts";
import { runWorldBrief } from "../../../tools/world/worldBriefRun.ts";
import { runStats } from "../../../tools/stats/statsCli.ts";
import { REFERENCE_ROOT, REPO_ROOT } from "../renderPaths.ts";
import { git } from "../smokePage.ts";
import { digest } from "../tge/shared.mjs";
import { roadPoses } from "./poses.mjs";

export const PRI_ROOT = join(REPO_ROOT, ".forge-cache", "pri");
export const REFERENCE_PROJECT = join(REFERENCE_ROOT, "webgpu-scenes");
export const VILLAGE_LEVEL = "content/levels/PriVillage";
export const DEREKAVAK_LEVEL = "content/levels/Derekavak";

export function villageChoices(seed) {
  return randomWorldRequest({ ...DEFAULT_RANDOM_WORLD_CHOICES, seed, size: "2km", landform: "hills",
    settlements: ["town", "village", "hamlet"], roads: "exits", rivers: 1, lakes: 0, cover: "farmland" });
}

export async function packHashes() {
  const result = {};
  for (const pack of ["worldbuilder", "starter"]) {
    const dir = join(REPO_ROOT, "content/packs", pack);
    const files = (await readdir(dir, { recursive: true, withFileTypes: true })).filter((f) => f.isFile());
    const entries = [];
    for (const f of files) {
      const file = join(f.parentPath, f.name);
      entries.push([file.slice(dir.length + 1).replaceAll("\\", "/"), digest(await readFile(file))]);
    }
    result[pack] = { files: entries.length, hash: digest(JSON.stringify(entries.sort())) };
  }
  return result;
}

/** A level's terrain from disk: its definition (splines included) and a height sampler. */
export async function loadTerrain(projectRoot, level) {
  const dir = join(projectRoot, level, "terrain");
  const name = (await readdir(dir)).find((f) => f.endsWith(".terrain.json"));
  assert.ok(name, `no terrain in ${dir}`);
  const def = JSON.parse(await readFile(join(dir, name), "utf8")).data;
  const tilesDir = join(dir, name.replace(/\.terrain\.json$/, ".tiles"));
  const map = new Map();
  for (const f of await readdir(tilesDir)) {
    const tile = decodeTerrainTile(await readFile(join(tilesDir, f)));
    map.set(tile.x + "_" + tile.z, tile);
  }
  const tiles = { tile: (x, z) => map.get(x + "_" + z) };
  return { def, sampleHeight: (x, z) => terrainHeightAt(def, tiles, x, z) };
}

export const fingerprint = (build) => ({
  tiles: digest(JSON.stringify([...build.tileBytes].sort(([a], [b]) => a.localeCompare(b)).map(([k, b]) => [k, digest(b)]))),
  global: digest(build.globalBytes), splines: digest(JSON.stringify(build.def.splines ?? [])),
  placements: digest(JSON.stringify(build.groups)),
});

export async function prepareStarter(run) {
  const projectRoot = join(run, "starter");
  await cp(join(REPO_ROOT, "samples", "starter"), projectRoot, {
    recursive: true, filter: (path) => !/[\\/](\.forge(?:-cache|-journal|-staging|-session)?|node_modules)([\\/]|$)/.test(path),
  });
  const manifest = join(projectRoot, "forge.project.json");
  const project = JSON.parse(await readFile(manifest, "utf8"));
  project.contentPacks = [...new Set([...project.contentPacks, "worldbuilder"])];
  await writeFile(manifest, JSON.stringify(project, null, 2));
  return projectRoot;
}

async function stats(project, level) {
  const s = await runStats({ project, level, json: true, top: 10 }, REPO_ROOT);
  return JSON.parse(JSON.stringify(s));
}

async function prepare() {
  const args = process.argv.slice(2);
  const name = args.find((a) => !a.startsWith("--")) ?? "baseline";
  const seed = Number(args.find((a) => a.startsWith("--seed="))?.slice(7) ?? 41);
  const run = join(PRI_ROOT, name);
  if (existsSync(run)) {
    if (!args.includes("--force")) throw new Error(`${run} exists; --force replaces it`);
    await rm(run, { recursive: true, force: true });
  }
  await mkdir(run, { recursive: true });
  const projectRoot = await prepareStarter(run);
  const opts = { engineRoot: REPO_ROOT, projectRoot };
  const world = villageChoices(seed);

  const start = performance.now();
  const first = await runRandomWorld({ ...opts, out: VILLAGE_LEVEL, world });
  const generationMs = performance.now() - start;
  const replayStart = performance.now();
  const replay = await runWorldBrief({ ...opts, brief: first.brief, force: true });
  const rebuildMs = performance.now() - replayStart;
  assert.deepEqual(fingerprint(replay.build), fingerprint(first.build), "the brief replay differs from the generated world");
  const { build } = replay;

  const edges = new Map(build.recipe.plan.roadGraph.edges.map((e) => [roadSplineId(e.id), e.roadClass]));
  const waterIds = new Set(build.ground.courses.map((c) => c.id));
  const settlements = build.recipe.plan.settlements.map((s) => ({ id: s.id, type: s.type, center: s.center }));
  const village = settlements.find((s) => s.type === "village") ?? settlements[0];
  assert.ok(village, "the reference world has no settlement");
  const villageTerrain = await loadTerrain(projectRoot, VILLAGE_LEVEL);
  const villageCameras = roadPoses({ splines: villageTerrain.def.splines ?? [], sampleHeight: villageTerrain.sampleHeight,
    isWater: (s) => waterIds.has(s.id), classOf: (s) => edges.get(s.id) ?? "street", center: village.center });

  const derekavakTerrain = await loadTerrain(REFERENCE_PROJECT, DEREKAVAK_LEVEL);
  const home = derekavakTerrain.def.splines.find((s) => s.id === "road-konut-terasi");
  const homeCenter = home ? home.points.reduce(([x, z], { position: p }) => [x + p[0] / home.points.length, z + p[2] / home.points.length], [0, 0]) : [0, 0];
  const derekavakCameras = roadPoses({ splines: derekavakTerrain.def.splines ?? [], sampleHeight: derekavakTerrain.sampleHeight,
    isWater: (s) => !s.id.startsWith("road-"), classOf: () => null, center: homeCenter });

  const cameras = { fov: 60, scenes: {
    PriVillage: { project: "run", level: VILLAGE_LEVEL, ...villageCameras },
    Derekavak: { project: "reference", level: DEREKAVAK_LEVEL, ...derekavakCameras },
  } };
  await writeFile(join(run, "cameras.json"), JSON.stringify(cameras, null, 2));

  const layers = build.def.layers.map((l) => l.id);
  const roadPaint = {};
  for (const s of build.def.splines ?? []) {
    if (waterIds.has(s.id)) continue;
    const cls = edges.get(s.id) ?? "street";
    const paint = [...new Set(s.segments.map((g) => g.paint?.layerId ?? "-"))].join("+");
    roadPaint[cls] = [...new Set([...(roadPaint[cls] ?? []), paint])];
  }
  const data = {
    commit: git(["rev-parse", "HEAD"]),
    // The world builder carries another session's uncommitted work on this date; this pins what ran.
    trackedDiff: digest(git(["diff", "HEAD", "--", "src", "tools/world", "content/packs"])),
    packs: await packHashes(), seed, world, brief: first.brief, generationMs, rebuildMs,
    counts: replay.level.counts, warnings: build.warnings, deferred: build.deferred,
    settlements, layers, roadPaint, roads: villageCameras.roads.length,
    missing: { PriVillage: villageCameras.missing, Derekavak: derekavakCameras.missing },
    stats: { PriVillage: await stats(projectRoot, VILLAGE_LEVEL), Derekavak: await stats(REFERENCE_PROJECT, DEREKAVAK_LEVEL) },
  };
  await writeFile(join(run, "generation.json"), JSON.stringify(data, null, 2));
  console.log(run);
  console.log({ seed, generationMs: Math.round(generationMs), counts: data.counts, settlements: settlements.map((s) => s.type),
    layers, roadPaint, missing: data.missing, warnings: data.warnings.length });
}

if (import.meta.main) await prepare();
