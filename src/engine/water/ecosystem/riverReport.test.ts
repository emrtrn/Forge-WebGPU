import assert from "node:assert/strict";
import { test } from "vitest";
import { FoliageTerrainStore } from "../../foliage/proceduralFoliage.ts";
import { decomposeMat4 } from "../../math/affine.ts";
import { createFlatTerrainTile } from "../../terrain/terrainTypes.ts";
import { finishWork } from "../../work/cooperativeWork.ts";
import { editLakeBrushMask, lakeBrushDab } from "./lakeBrushMask.ts";
import { resolveLakeEcosystemAround } from "./lakeEcosystemRules.ts";
import { riverEcosystemRules, type RiverEcosystemInput } from "./riverEcosystemRules.ts";
import { resolveRiverReaches } from "./riverReaches.ts";
import { riverReportSteps } from "./riverReport.ts";
import { bed, ecosystem, grass, layers, line, origin, reach, set, type } from "./riverTestFixture.ts";

class RecordingStore extends FoliageTerrainStore {
  matrices: number[][] = [];
  override generate(...args: Parameters<FoliageTerrainStore["generate"]>) {
    const cell = super.generate(...args);
    for (let i = 0; i < cell.count; i++) this.matrices.push(Array.from(cell.matrices.subarray(i * 16, i * 16 + 16)));
    return cell;
  }
}

function run(options: Partial<RiverEcosystemInput> = {}, profile = [grass], collision = false, wall = false) {
  const store = new RecordingStore();
  const def = { origin, spacing: 1, tileQuads: 128, tilesX: 1, tilesZ: 1, layers: [] };
  const tile = createFlatTerrainTile(def, 0, 0);
  for (let i = 0; i < tile.heights.length; i++) tile.heights[i] = bed(i % tile.size, Math.floor(i / tile.size));
  store.setTerrain("land", def);
  store.setTile("land", tile);
  store.setWater("brook", set);
  if (wall) store.setObstacles("brook", new Float32Array([8, 23, 1, 0, 3, 2, 0]));
  const typeOf = () => ({ ...type, footprint: [], cullEnd: 120, collision });
  const { spans, problems } = resolveRiverReaches(set, options.reaches ?? []);
  const result = riverEcosystemRules("brook", { ...ecosystem, ...options }, profile, spans, undefined, { water: set, typeOf });
  const resolved = resolveLakeEcosystemAround(result.rules, typeOf);
  const report = finishWork(riverReportSteps({
    river: "brook", seed: ecosystem.seed, spans, blend: ecosystem.reachBlend, rules: resolved.rules, water: set,
    store, terrainId: "land", bounds: { minX: 0, minZ: 0, maxX: 128, maxZ: 128 }, typeOf,
    skipped: [...result.skipped, ...resolved.skipped], reachProblems: problems,
    lockProblems: "lockProblems" in result ? result.lockProblems : [],
  }));
  for (const row of [...report.rows, report.totals]) {
    assert.equal(row.candidates, row.placed + row.budget + Object.values(row.rejected).reduce((a, b) => a + b, 0));
    assert.equal(row.eligible, row.placed + row.budget + (row.rejected.lock ?? 0));
    assert.equal(row.rejected.budget, undefined);
    assert.equal(row.rejected.reach, undefined);
  }
  assert.equal(report.totals.placed, report.cells.reduce((n, cell) => n + cell.count, 0));
  return { report, matrices: store.matrices };
}

test("a silent reach partitions the report without changing totals or matrices", () => {
  const base = run({}, layers);
  const split = run({ reaches: [reach] }, layers);
  assert.deepEqual(split.report.totals, base.report.totals);
  assert.equal(split.report.outside, base.report.outside);
  assert.ok(split.report.outside > 0);
  assert.deepEqual(split.matrices.sort(), base.matrices.sort());
  assert.deepEqual(split.report, run({ reaches: [reach] }, layers).report);
  assert.deepEqual(split.report.rows.map(r => [r.reach, r.bank, r.layer]),
    [null, reach.id].flatMap(id => ["left", "right"].flatMap(bank => layers.map(l => [id, bank, l.id]))));
});

test("erase, obstacles and a locked slot account for the affected plants", () => {
  const base = run();
  const cells = new Set<string>();
  lakeBrushDab(cells, 48, line(48), 12);
  const erased = run({ brushMask: editLakeBrushMask([], "grass", "erase", cells) }).report;
  assert.ok(erased.totals.placed < base.report.totals.placed && erased.totals.rejected.brush);
  const wall = run({}, [grass], false, true).report;
  assert.ok(wall.totals.rejected.obstacle);
  assert.equal(wall.totals.placed + wall.totals.rejected.obstacle, base.report.totals.placed);

  const { p, r, s } = decomposeMat4(base.matrices[0]!);
  const lock = { id: "one", layer: "grass", foliageType: "grass", position: p, rotation: r, scale: s, ground: p[1] };
  const locked = run({ locks: [lock] }).report;
  assert.equal(locked.locks, 1);
  assert.equal(locked.totals.rejected.lock, 1);
  assert.equal(locked.totals.placed, base.report.totals.placed);
  assert.equal(locked.totals.candidates, base.report.totals.candidates + 1);
  assert.equal(locked.cells.find(c => c.rule.startsWith("river-lock:"))?.size, 64);
});

test("dense colliding scatter reports the real full cell cap", () => {
  const { report } = run({}, [{ ...grass, density: 10 }], true);
  assert.ok(report.totals.budget > 0);
  assert.ok(report.cells.some(c => c.size === 64 && c.count === 4096));
});
