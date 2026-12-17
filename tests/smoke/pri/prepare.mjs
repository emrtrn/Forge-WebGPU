// node tests/smoke/pri/prepare.mjs [name] [--seed=<n>] [--force]
//
// The roads plan's reference worlds (PRI.0, PRI.3g), in `.forge-cache/pri/<name>/` (default `baseline`):
// - `starter/`: a copy of samples/starter with the worldbuilder pack and three fixed-seed World Builder
//   worlds: `PriVillage` (hills, farmland; a town, a village, a hamlet and a river), `PriWild` (hills,
//   forest; no settlement, a river and a lake) and `PriMountains` (the mountain world with the highest
//   road embankment). Each brief is beside its level (`content/levels/<id>/<id>.worldbrief.json`);
//   replaying it must give the same terrain and placements. `--seed` is PriVillage's.
// - Derekavak from the reference project (`FORGE_REFERENCE_ROOT`), read only.
// - `cameras.json`: each level's road poses (poses.mjs) and drive; `capture.mjs` shoots them.
// - `generation.json`: per level the choices, counts, road network report, settlements, warnings and
//   `forge stats`; commit and pack hashes.
import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { cp, mkdir, readFile, readdir, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { decodeTerrainTile } from "../../../src/engine/terrain/terrainTileCodec.ts";
import { terrainHeightAt } from "../../../src/engine/terrain/terrainHeightQuery.ts";
import { DEFAULT_RANDOM_WORLD_CHOICES, randomWorldRequest } from "../../../src/engine/worldbuilder/randomWorldChoices.ts";
import { roadSplineId } from "../../../src/engine/worldbuilder/stages/roads.ts";
import { NATURAL_LANDMARK } from "../../../src/engine/worldbuilder/worldBrief.ts";
import { runRandomWorld } from "../../../tools/world/randomWorldRun.ts";
import { runWorldBrief } from "../../../tools/world/worldBriefRun.ts";
import { runStats } from "../../../tools/stats/statsCli.ts";
import { REFERENCE_ROOT, REPO_ROOT } from "../renderPaths.ts";
import { git } from "../smokePage.ts";
import { digest } from "../tge/shared.mjs";
import { networkPoses, roadPoses, surfacePoses, trailPoses } from "./poses.mjs";

export const PRI_ROOT = join(REPO_ROOT, ".forge-cache", "pri");
export const REFERENCE_PROJECT = join(REFERENCE_ROOT, "webgpu-scenes");
export const DEREKAVAK_LEVEL = "content/levels/Derekavak";

/** PriVillage and PriWild take the first seeds whose road network bridges the river; PriWild's also passes the lake. */
export const referenceWorlds = (seed = 2) => Object.fromEntries(Object.entries({
  PriVillage: { seed, landform: "hills", settlements: ["town", "village", "hamlet"], rivers: 1, lakes: 0, cover: "farmland" },
  PriWild: { seed: 4, landform: "hills", settlements: [], rivers: 1, lakes: 1, cover: "forest" },
  PriMountains: { seed: 2, landform: "mountains", settlements: ["town", "village", "hamlet"], rivers: 1, lakes: 1, cover: "meadow" },
}).map(([id, choices]) => [id, randomWorldRequest({ ...DEFAULT_RANDOM_WORLD_CHOICES, size: "2km", ...choices })]));

/** Text without its line ends: they differ between checkouts. */
export async function packHashes() {
  const result = {};
  for (const pack of ["worldbuilder", "starter"]) {
    const dir = join(REPO_ROOT, "content/packs", pack);
    const files = (await readdir(dir, { recursive: true, withFileTypes: true })).filter((f) => f.isFile());
    const entries = [];
    for (const f of files) {
      const file = join(f.parentPath, f.name);
      entries.push([file.slice(dir.length + 1).replaceAll("\\", "/"), digest(/\.(json|md)$/.test(file) ? (await readFile(file, "utf8")).replaceAll("\r\n", "\n") : await readFile(file))]);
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
  const source = join(REPO_ROOT, "samples", "starter");
  await cp(source, projectRoot, {
    recursive: true, filter: (path) => !/[\\/](\.forge(?:-cache|-journal|-staging|-session)?|node_modules)([\\/]|$)/.test(path.slice(source.length)),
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

/** Builds one reference world, replays its brief and reads its cameras. */
async function prepareWorld(opts, id, world) {
  const level = `content/levels/${id}`;
  const start = performance.now();
  const first = await runRandomWorld({ ...opts, out: level, world });
  const generationMs = performance.now() - start;
  const replayStart = performance.now();
  const replay = await runWorldBrief({ ...opts, brief: first.brief, force: true });
  const rebuildMs = performance.now() - replayStart;
  assert.deepEqual(fingerprint(replay.build), fingerprint(first.build), `${id}: the brief replay differs from the generated world`);
  const { build } = replay;

  const edges = new Map(build.recipe.plan.roadGraph.edges.map((e) => [roadSplineId(e.id), e.roadClass]));
  const waterIds = new Set(build.ground.courses.map((c) => c.id));
  const settlements = build.recipe.plan.settlements.map((s) => ({ id: s.id, type: s.type, center: s.center }));
  const { def, sampleHeight } = await loadTerrain(opts.projectRoot, level);
  const roads = { splines: def.splines ?? [], sampleHeight, isWater: (s) => waterIds.has(s.id), classOf: (s) => edges.get(s.id) ?? "street" };
  const cameras = roadPoses({ ...roads, center: (settlements.find((s) => s.type === "village") ?? settlements[0])?.center ?? null });
  const span = def.tileQuads * def.spacing, [x0, , z0] = def.origin;
  const network = networkPoses({ ...roads, natural: build.ground.height, lakes: build.ground.lakes.map((l) => l.polygon),
    bounds: { min: [x0, z0], max: [x0 + def.tilesX * span, z0 + def.tilesZ * span] } });
  const { landmarks, roadGraph } = build.recipe.plan;
  const trail = trailPoses({ ...roads, landmarks: landmarks.filter((l) => l.kind.startsWith(NATURAL_LANDMARK)),
    heads: roadGraph.nodes.filter((n) => roadGraph.edges.some((e) => !e.id.startsWith("trail-") && (e.from === n.id || e.to === n.id))).map((n) => n.position) });
  const surface = surfacePoses(roads);

  const roadPaint = {};
  for (const s of def.splines ?? []) {
    if (waterIds.has(s.id)) continue;
    const cls = roads.classOf(s);
    const paint = [...new Set(s.segments.map((g) => g.paint?.layerId ?? "-"))].join("+");
    roadPaint[cls] = [...new Set([...(roadPaint[cls] ?? []), paint])];
  }
  return {
    cameras: { project: "run", level, ...cameras, poses: [...network.poses, ...trail.poses, ...cameras.poses, ...surface.poses], missing: [...network.missing, ...trail.missing, ...cameras.missing, ...surface.missing] },
    record: { world, brief: first.brief, notes: first.notes, generationMs, rebuildMs, counts: replay.level.counts,
      roadNetwork: build.roadNetwork, settlements: build.settlements, warnings: build.warnings, deferred: build.deferred,
      layers: def.layers.map((l) => l.id), roadPaint, roads: cameras.roads.length, stats: await stats(opts.projectRoot, level) },
  };
}

async function prepare() {
  const args = process.argv.slice(2);
  const name = args.find((a) => !a.startsWith("--")) ?? "baseline";
  const seed = Number(args.find((a) => a.startsWith("--seed="))?.slice(7) ?? 2);
  const run = join(PRI_ROOT, name);
  if (existsSync(run)) {
    if (!args.includes("--force")) throw new Error(`${run} exists; --force replaces it`);
    await rm(run, { recursive: true, force: true });
  }
  await mkdir(run, { recursive: true });
  const projectRoot = await prepareStarter(run);
  const cameras = { fov: 60, scenes: {} };
  const data = { commit: git(["rev-parse", "HEAD"]),
    // Another session's uncommitted work would be in the build; this pins what ran.
    trackedDiff: digest(git(["diff", "HEAD", "--", "src", "tools/world", "content/packs"])),
    packs: await packHashes(), scenes: {} };
  for (const [id, world] of Object.entries(referenceWorlds(seed))) {
    const { cameras: scene, record } = await prepareWorld({ engineRoot: REPO_ROOT, projectRoot }, id, world);
    cameras.scenes[id] = scene;
    data.scenes[id] = record;
    const n = record.roadNetwork;
    console.log(id, { seconds: Math.round(record.generationMs / 1000), km: n.report.totalKm, bridges: n.bridges, issues: n.issues, omitted: n.omittedEdges,
      maxCut: n.maxCut, maxFill: n.maxFill, missing: scene.missing, layers: record.layers, roadPaint: record.roadPaint, counts: record.counts });
  }

  const terrain = await loadTerrain(REFERENCE_PROJECT, DEREKAVAK_LEVEL);
  const home = terrain.def.splines.find((s) => s.id === "road-konut-terasi");
  const homeCenter = home ? home.points.reduce(([x, z], { position: p }) => [x + p[0] / home.points.length, z + p[2] / home.points.length], [0, 0]) : [0, 0];
  cameras.scenes.Derekavak = { project: "reference", level: DEREKAVAK_LEVEL, ...roadPoses({ splines: terrain.def.splines ?? [], sampleHeight: terrain.sampleHeight,
    isWater: (s) => !s.id.startsWith("road-"), classOf: () => null, center: homeCenter }) };
  data.scenes.Derekavak = { stats: await stats(REFERENCE_PROJECT, DEREKAVAK_LEVEL) };
  await writeFile(join(run, "cameras.json"), JSON.stringify(cameras, null, 2));
  await writeFile(join(run, "generation.json"), JSON.stringify(data, null, 2));
  console.log(run);
}

if (import.meta.main) await prepare();
