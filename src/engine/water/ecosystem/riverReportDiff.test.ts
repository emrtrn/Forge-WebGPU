import assert from "node:assert/strict";
import { test } from "vitest";
import { editLakeBrushMask, lakeBrushDab } from "./lakeBrushMask.ts";
import type { RiverReport } from "./riverReport.ts";
import { compareRiverReports } from "./riverReportDiff.ts";
import { ecosystem, fixtureReport, layers, line, reach } from "./riverTestFixture.ts";

function diff(a: RiverReport, b: RiverReport) {
  const result = compareRiverReports(a, b);
  assert.ok(result.comparable);
  return result;
}

test("a brush on the right bank touches only its cell, leaving the left bank identical", () => {
  const before = fixtureReport();
  const dab = new Set<string>();
  lakeBrushDab(dab, 48, line(48) + 5, 3);
  const after = fixtureReport({ brushMask: editLakeBrushMask([], "grass", "erase", dab) });
  const result = diff(before, after);
  assert.ok(result.placed.after < result.placed.before);
  assert.deepEqual(result.changed, [{ layer: "grass", cells: 1, ...result.placed,
    bounds: { minX: 32, maxX: 64, minZ: 0, maxZ: 32 } }]);
  const cell = before.cells.find(c => c.x === 1 && c.z === 0)!;
  assert.deepEqual(result.cells, [{ layer: "grass", x: 1, z: 0, size: 32,
    before: cell.count, after: cell.count - (result.placed.before - result.placed.after) }]);
  assert.deepEqual(result.unchanged.banks, [{ reach: null, bank: "left" }]);
  assert.equal(result.banks[1]!.changed, true);
  assert.equal(result.unchanged.instances, result.placed.before - cell.count);
  assert.deepEqual(result.dependents, []);
});

test("regrouping by reach changes ownership, never the combined placements", () => {
  const base = fixtureReport({}, layers), split = fixtureReport({ reaches: [reach] }, layers);
  const result = diff(base, split);
  assert.deepEqual(split.layers, base.layers);
  assert.deepEqual(result.changed, []);
  assert.deepEqual(result.cells, []);
  assert.equal(result.unchanged.cells, base.cells.length);
  assert.equal(result.unchanged.instances, base.totals.placed);
  assert.deepEqual(result.unchanged.layers, layers.map(l => l.id));
  assert.deepEqual(result.banks.filter(b => b.reach).map(b => b.status), ["added", "added"]);
  assert.deepEqual(diff(split, base).banks.filter(b => b.reach).map(b => b.status), ["removed", "removed"]);
});

test("resolved links identify changed stand members, attachments and exclusions", () => {
  const before = fixtureReport({}, layers);
  const after = fixtureReport({ layerDensity: [...ecosystem.layerDensity, { layer: "tree", multiplier: 2.5 }] }, layers);
  const { dependents, unchanged } = diff(before, after);
  assert.ok(dependents.some(d => d.layer === "willow" && d.on === "tree" && d.link === "stand"));
  assert.ok(dependents.some(d => d.layer === "roots" && d.on === "tree" && d.link === "attached"));
  assert.ok(dependents.some(d => d.layer === "rocks" && d.on === "willow" && d.link === "around"));
  assert.ok(dependents.some(d => d.layer === "rocks" && d.on === "tree" && d.link === "keepClear"));
  assert.ok(unchanged.layers.includes("grass"));
  assert.ok(!dependents.some(d => d.layer === "grass"));
});

test("removing the centre layer still finds its former dependents in either direction", () => {
  const before = fixtureReport({}, layers);
  const after = fixtureReport({ layerDensity: [...ecosystem.layerDensity, { layer: "rocks", multiplier: 0 }] }, layers);
  const result = diff(before, after);
  assert.deepEqual(result.dependents, [{ layer: "moss", on: "rocks", link: "around" }]);
  assert.deepEqual(diff(after, before).dependents, result.dependents);
  assert.ok(result.problems.appeared.some(p => p.kind === "skipped" && p.layer === "rocks"));
  assert.deepEqual(diff(after, before).problems.resolved, result.problems.appeared);
});

test("seed, area and problem changes are comparable, a different river or generator is not", () => {
  const before = fixtureReport(), after = fixtureReport({ seed: 99 });
  const result = diff({ ...before, lockProblems: [{ id: "lock", reason: "excluded" }] },
    { ...after, area: null, reachProblems: [{ id: "reach", reason: "missing" }] });
  assert.deepEqual(result.seed, { before: ecosystem.seed, after: 99 });
  assert.deepEqual(result.area, { before: before.area, after: null });
  assert.ok(result.cells.length > 0);
  assert.deepEqual(result.problems, { appeared: [{ kind: "reach", id: "reach", reason: "missing" }],
    resolved: [{ kind: "lock", id: "lock", reason: "excluded" }] });
  for (const change of [{ river: "other" }, { generator: before.generator + 1 }]) {
    const mismatch = compareRiverReports(before, { ...after, ...change });
    assert.ok(!mismatch.comparable && mismatch.reason);
    assert.deepEqual(Object.keys(mismatch), ["river", "comparable", "reason"]);
  }
});

test("the same counts can conceal a move, even within one bank and one cell", () => {
  const before = fixtureReport(), after = structuredClone(before);
  after.rows[0]!.digest ^= 1;
  after.cells[0]!.digest ^= 1;
  const result = diff(before, after);
  assert.equal(result.cells.length, 1);
  assert.equal(result.cells[0]!.before, result.cells[0]!.after);
  assert.equal(result.banks[0]!.changed, true);
  assert.equal(result.banks[1]!.changed, false);
});
