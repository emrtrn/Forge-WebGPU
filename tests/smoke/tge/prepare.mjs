// node tests/smoke/tge/prepare.mjs — creates a fresh, editable reference project.
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { cp, mkdir, mkdtemp, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { createId } from "../../../src/core/index.ts";
import { worldLevel } from "../../../src/engine/worldbuilder/build/worldLevel.ts";
import { runRandomWorld } from "../../../tools/world/randomWorldRun.ts";
import { runWorldBrief } from "../../../tools/world/worldBriefRun.ts";
import { openWorldProject } from "../../../tools/world/worldProject.ts";
import { writeWorld } from "../../../tools/world/worldWrite.ts";
import { git } from "../smokePage.ts";
import { REPO_ROOT } from "../renderPaths.ts";

import { baselinePoses, routeDeltaX } from "./poses.mjs";

const base = join(REPO_ROOT, ".forge-cache", "tge");
await mkdir(base, { recursive: true });
const run = await mkdtemp(join(base, "baseline-"));
const projectRoot = join(run, "starter");
await cp(join(REPO_ROOT, "samples", "starter"), projectRoot, {
  recursive: true, filter: path => !/[\\/](\.forge(?:-cache|-journal|-staging|-session)?|node_modules)([\\/]|$)/.test(path),
});
const manifest = join(projectRoot, "forge.project.json");
const project = JSON.parse(await readFile(manifest, "utf8"));
project.contentPacks = [...new Set([...project.contentPacks, "worldbuilder"])];
await writeFile(manifest, JSON.stringify(project, null, 2));

const digest = value => createHash("sha256").update(value).digest("hex");
function fingerprint(build) {
  const tiles = [...build.tileBytes].sort(([a], [b]) => a.localeCompare(b))
    .map(([key, bytes]) => [key, digest(bytes)]);
  return { tileCount: tiles.length, tiles: digest(JSON.stringify(tiles)), global: digest(build.globalBytes),
    placements: digest(JSON.stringify(build.groups)), foliage: digest(JSON.stringify(build.foliage)),
    placementCount: build.groups.reduce((sum, group) => sum + group.placements.length, 0) };
}

const record = { commit: git(["rev-parse", "HEAD"]), scenes: [] };
for (const [name, landform, seed] of [["Coast", "coast", 1203], ["Valley", "valley", 37687]]) {
  const level = "content/levels/" + name;
  const options = { engineRoot: REPO_ROOT, projectRoot };
  const world = { size: "1km", landform, seed, mountainHeight: "medium", cover: "meadow",
    settlements: [], roads: "between", lakes: 0, rivers: 0, ...(landform === "coast" ? { seaSide: "west" } : {}) };
  const start = performance.now();
  const first = await runRandomWorld({ ...options, out: level, world });
  const firstMs = performance.now() - start;
  const original = fingerprint(first.build);
  const repeat = performance.now();
  const { build } = await runWorldBrief({ ...options, brief: first.brief, force: true });
  const rebuildMs = performance.now() - repeat;
  assert.deepEqual(fingerprint(build), original, name + " deterministic rebuild");

  // Both views use the exact same generated height/weight bytes, water and lighting.
  const bareLevel = level + "Bare";
  const bare = worldLevel({ ...build, groups: [], foliage: [] }, { levelId: createId("level"), terrainId: "terrain" });
  await writeWorld(await openWorldProject(REPO_ROOT, projectRoot), {
    folder: bareLevel, level: bare, tileBytes: build.tileBytes, globalBytes: build.globalBytes,
  });
  const poses = baselinePoses[name];
  const aboveGround = ([x,y,z]) => {
    const ground = build.sampleHeight(x, z);
    assert.ok(Number.isFinite(ground) && y > ground, name + " camera above ground at " + [x,y,z]);
  };
  for (const pose of poses) aboveGround(pose.position);
  const [x,y,z] = poses[0].position;
  for (let offset = 0; offset <= routeDeltaX; offset += build.def.spacing) aboveGround([x+offset,y,z]);
  record.scenes.push({ name, level, bareLevel, brief: first.brief, world, firstMs, rebuildMs, fingerprint: original, poses });
  console.log(name, original, poses);
}
await writeFile(join(run, "generation.json"), JSON.stringify(record, null, 2));
console.log(run);
