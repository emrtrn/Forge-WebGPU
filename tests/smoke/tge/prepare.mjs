// node tests/smoke/tge/prepare.mjs — creates a fresh, editable reference project.
import assert from "node:assert/strict";
import { writeFile } from "node:fs/promises";
import { join } from "node:path";
import { runRandomWorld } from "../../../tools/world/randomWorldRun.ts";
import { runWorldBrief } from "../../../tools/world/worldBriefRun.ts";
import { openWorldProject } from "../../../tools/world/worldProject.ts";
import { git } from "../smokePage.ts";
import { REPO_ROOT } from "../renderPaths.ts";

import { baselinePoses, routeDeltaX } from "./poses.mjs";
import { baselineWorld, digest, prepareStarter, tileFingerprint, writeBareLevel } from "./shared.mjs";

const { run, projectRoot } = await prepareStarter("baseline-");

function fingerprint(build) {
  return { ...tileFingerprint(build),
    placements: digest(JSON.stringify(build.groups)), foliage: digest(JSON.stringify(build.foliage)),
    placementCount: build.groups.reduce((sum, group) => sum + group.placements.length, 0) };
}

const record = { commit: git(["rev-parse", "HEAD"]), scenes: [] };
for (const [name, landform, seed] of [["Coast", "coast", 1203], ["Valley", "valley", 37687]]) {
  const level = "content/levels/" + name;
  const options = { engineRoot: REPO_ROOT, projectRoot };
  const world = baselineWorld(landform, seed);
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
  await writeBareLevel(await openWorldProject(REPO_ROOT, projectRoot), bareLevel, build);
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
