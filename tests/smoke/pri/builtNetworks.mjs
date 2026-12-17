// node tests/smoke/pri/builtNetworks.mjs [name] [--size=2km] [--seeds=2] [--cover=meadow]
//   [--landforms=plain,hills,mountains,valley,island,coast] [--settlements=town,village,hamlet] [--force]
//
// PRI.3 acceptance: builds each landform with settlements and without, and checks the road network the
// build saved (`WorldBuild.roadNetwork`), where `networkSheet.mjs` draws the planned one. One river
// (none on the island) and one lake. Table on the console; record `.forge-cache/pri/<name>/built.json`
// (default `built`). Exits 1 when a network has an issue, a left-out edge, a tight bend or a grade
// over its limit. Also checks the generated trails against their plan and earthwork allowance.
// Not in the gate or CI.
import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { mkdir, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { parseArgs } from "node:util";
import { LANDFORMS } from "../../../src/engine/worldbuilder/randomWorld.ts";
import { DEFAULT_RANDOM_WORLD_CHOICES, randomWorldRequest } from "../../../src/engine/worldbuilder/randomWorldChoices.ts";
import { runRandomWorld } from "../../../tools/world/randomWorldRun.ts";
import { REPO_ROOT } from "../renderPaths.ts";
import { git } from "../smokePage.ts";
import { PRI_ROOT, prepareStarter } from "./prepare.mjs";

const { values, positionals } = parseArgs({ allowPositionals: true, options: {
  size: { type: "string", default: "2km" }, seeds: { type: "string", default: "2" }, cover: { type: "string", default: "meadow" },
  landforms: { type: "string", default: LANDFORMS.join(",") }, settlements: { type: "string", default: "town,village,hamlet" },
  force: { type: "boolean", default: false },
} });
const landforms = values.landforms.split(",");
assert.ok(landforms.every((l) => LANDFORMS.includes(l)), "unknown landform");
const seeds = values.seeds.split(",").map(Number);
const run = join(PRI_ROOT, positionals[0] ?? "built");
if (existsSync(run)) {
  assert.ok(values.force, `${run} exists; --force replaces it`);
  await rm(run, { recursive: true, force: true });
}
await mkdir(run, { recursive: true });
const projectRoot = await prepareStarter(run);
const record = { commit: git(["rev-parse", "HEAD"]), worlds: [] };
const round = (n) => Number(n.toFixed(2));
for (const landform of landforms) for (const seed of seeds) for (const settlements of [values.settlements.split(",").filter(Boolean), []]) {
  const name = `${landform}-${seed}-${settlements.length ? "settled" : "wild"}`;
  const world = randomWorldRequest({ ...DEFAULT_RANDOM_WORLD_CHOICES, seed, size: values.size, landform, settlements,
    rivers: landform === "island" ? 0 : 1, lakes: 1, cover: values.cover });
  const start = performance.now();
  const { build, notes } = await runRandomWorld({ engineRoot: REPO_ROOT, projectRoot, out: `content/levels/${name}`, world });
  const { roadNetwork: n } = build;
  const p = n.paths;
  const failures = [...n.issues, ...n.omittedEdges.map((e) => e.reason),
    ...n.tightBends.map((b) => `${b.edge}: ${b.radius} m bend, limit ${b.limit}`),
    ...n.overLimitGrades.map((g) => `${g.edge}: grade ${g.grade}, limit ${g.limit}`),
    ...p.omittedTrails.map((e) => e.reason)];
  if (p.worstDeviationM > 1) failures.push(`Trail deviation ${p.worstDeviationM} m exceeds 1 m`);
  if (Math.max(p.maxCut, p.maxFill) > 0.6 + 1e-8) failures.push(`Trail cut/fill ${p.maxCut}/${p.maxFill} m exceeds 0.6 m beyond the trailhead`);
  record.worlds.push({ name, world, seconds: round((performance.now() - start) / 1000), network: n, failures, notes,
    settlements: build.settlements, warnings: build.warnings });
  console.log(name, `${n.report.totalKm} km`, `${n.report.densityKmPerKm2} km/km2`, `bridges ${n.bridges}`, `cut ${round(n.maxCut)}`, `fill ${round(n.maxFill)}`,
    `off plan ${round(n.worstDeviationM)} m`, `placed ${build.settlements.filter((s) => s.center).length}/${settlements.length}`,
    `trails ${round(p.totalKm)} km, landmarks ${p.reachedLandmarks}/${p.plannedLandmarks}, omitted ${p.omittedTrails.length},`,
    `trail cut/fill ${round(p.maxCut)}/${round(p.maxFill)} m, at trailheads ${round(p.maxTrailheadCut)}/${round(p.maxTrailheadFill)} m,`,
    `trail grade ${round(p.steepestGradeDeg)}°, ${round(100 * p.shareAbove18Deg)}% above 18°, off plan ${p.worstDeviationM.toFixed(3)} m`,
    failures.length ? failures : "ok");
  await writeFile(join(run, "built.json"), JSON.stringify(record, null, 2));
}
if (record.worlds.some((w) => w.failures.length)) process.exitCode = 1;
