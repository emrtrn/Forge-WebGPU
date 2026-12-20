// node tests/smoke/yuzey/roadPrepare.mjs .forge-cache/pri/yuzey0-1219 [PriWild ...]
import assert from "node:assert/strict";
import { cp, mkdtemp, readFile, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { captureRoadGround } from "../../../src/engine/terrain/roadGround.ts";
import { runWorldBrief } from "../../../tools/world/worldBriefRun.ts";
import { prepareStarter } from "../pri/prepare.mjs";
import { REPO_ROOT } from "../renderPaths.ts";

const [reference, ...only] = process.argv.slice(2);
const surface = JSON.parse(await readFile(join(resolve(reference), "surface.json"), "utf8"));
const run = await mkdtemp(join(REPO_ROOT, ".forge-cache/yuzey5-"));
console.log(run);
const projectRoot = await prepareStarter(run);
const scenes = {};
for (const name of only.length ? only : Object.keys(surface.sources)) {
  const { level, poses, sections } = surface.scenes[name];
  const { brief, world } = surface.sources[name];
  assert.equal(world.terrainVersion, 3);
  await cp(join(reference, "starter", level), join(projectRoot, level), { recursive: true });
  const passes = [];
  const { build } = await runWorldBrief({ engineRoot: REPO_ROOT, projectRoot, brief, force: true,
    onRoadBake: (road, patches) => passes.push({ id: road.id, patches }) });
  for (const s of sections) {
    const point = build.def.splines.find(r => r.id === s.splineId)?.points.find(p => p.id === s.pointId);
    assert.deepEqual([point?.position[0], point?.position[2]], s.center, s.id);
  }
  const ground = captureRoadGround(build.def, passes);
  assert.ok(ground.changes.length);
  console.log(name, ground.order.length, "roads,", ground.changes.length, "changed vertices");
  await writeFile(join(run, name + ".json"), JSON.stringify(ground));
  scenes[name] = { level, poses, sections };
  await writeFile(join(run, "roads.json"), JSON.stringify({ fov: surface.fov, scenes }));
}
