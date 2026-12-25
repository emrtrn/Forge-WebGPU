import assert from "node:assert/strict";
import { test } from "vitest";
import type { Vec3 } from "../../../core/index.ts";
import type { ForgeLandscapeSpline } from "../../terrain/landscape.ts";
import { RIVER_FALL_RUNOUT } from "../riverFalls.ts";
import { buildRiverWaterRibbon } from "../riverRibbon.ts";
import { analyzeRiverHabitat, buildRiverPatch, riverHabitatAnalysisSteps, RiverHabitatFlag, riverPatchKeys, riverPatchSteps,
  sampleRiverHabitat, type RiverHabitatPatch } from "./riverHabitat.ts";

const { wet, unknown, fall, contested } = RiverHabitatFlag;
type Station = [x: number, y: number, z: number, halfWidth: number];
type Bed = (x: number, z: number) => number | null;
function channel(line: Station[], heightAt: Bed, breakAt = -1) {
  const spline: ForgeLandscapeSpline = {
    id: "river", smooth: false,
    points: line.map(([x, y, z, width], i) => ({ id: String(i), position: [x, y, z], width, falloff: 0 })),
    segments: line.slice(1).map((_, i) => ({ id: "s" + i, startPointId: String(i), endPointId: String(i + 1) }))
      .filter((_, i) => i + 1 !== breakAt),
  };
  return buildRiverWaterRibbon(spline, { surfaceLevel: line[0]![1], widthScale: 1, sampleSpacing: 1, heightAt,
    falls: { width: 1 }, segmentProfiles: [{ splineSegmentRef: "s0", flowSpeedMultiplier: 1.5 }] });
}
const zero: Vec3 = [0, 0, 0];
function river(line: Station[], bed: Bed, breakAt = -1) {
  return analyzeRiverHabitat(channel(line, bed, breakAt), zero, "brook", 7, bed);
}
function near(actual: number, expected: number) {
  assert.ok(Math.abs(actual - expected) < 1e-5, `${actual} != ${expected}`);
}
function at(patch: RiverHabitatPatch, x: number, z: number) {
  const sample = sampleRiverHabitat(patch, x, z);
  assert.ok(sample);
  return sample;
}

test("translated sloping reach has two real banks, signed depth and local levels at both stations", () => {
  const bed = (x: number, z: number) => 12 - x / 4 + Math.abs(z) - 2.5;
  const ribbon = channel([[0, 12, 0, 4], [24, 6, 0, 4]], bed);
  const analysis = analyzeRiverHabitat(ribbon, [-31, 40, -13], "brook", 7, (x, z) => 40 + bed(x + 31, z + 13));
  const patch = buildRiverPatch(analysis, "-1_-1");
  for (const x of [5, 17.25]) for (const lateral of [-4, -2.5, -1, 1, 2.5, 4]) {
    const s = at(patch, x - 31, lateral - 13);
    near(s.level, 52 - x / 4);
    near(s.ground, 40 + bed(x, lateral));
    near(s.depth, 2.5 - Math.abs(lateral));
    near(s.distance, s.depth);
    near(s.lateral, lateral);
    near(s.arc, x * Math.hypot(1, 0.25));
    near(s.width, 5);
    near(s.curvature, 0);
    near(s.flowX, 1);
    near(s.multiplier, 1.5);
    assert.equal(s.flags, Math.abs(lateral) < 2.5 ? wet : 0);
  }
});

test("a widening bank carries the level at the perpendicular foot onto dry ground", () => {
  const patch = buildRiverPatch(river([[0, 12, 8, 6], [24, 6, 8, 6]],
    (x, z) => 12 - x / 4 + Math.abs(z - 8) - 1 - x / 8), "0_0");
  for (const z of [4, 12]) {
    const s = at(patch, 8, z);
    const station = 8 + 16 / 65;
    near(s.distance, -16 / Math.sqrt(65));
    near(s.level, 12 - station / 4);
    near(s.arc, station * Math.hypot(1, 0.25));
    near(s.width, 2 + station / 4);
    assert.equal(s.flags, 0);
  }
});

const line: Station[] = [[0, 2, 8, 4], [64, 2, 8, 4]];
const bed: Bed = (_, z) => Math.abs(z - 8);
test("analysis can pause repeatedly and resume without changing patch ownership or samples", () => {
  const ribbon = channel(line, bed);
  const steps = riverHabitatAnalysisSteps(ribbon, zero, "brook", 7, bed);
  let pauses = 0, step = steps.next();
  while (!step.done) {
    pauses++;
    step = steps.next();
  }
  assert.ok(pauses > 5);
  const synchronous = analyzeRiverHabitat(ribbon, zero, "brook", 7, bed);
  assert.deepEqual(riverPatchKeys(step.value), riverPatchKeys(synchronous));
  assert.deepEqual(buildRiverPatch(step.value, "1_0"), buildRiverPatch(synchronous, "1_0"));
});

test("all shared fields match, either build order, and only one patch owns a cell border", () => {
  const analysis = river(line, bed);
  const a = buildRiverPatch(analysis, "0_0"), b = buildRiverPatch(analysis, "1_0");
  assert.deepEqual(buildRiverPatch(analysis, "1_0"), b);
  assert.deepEqual(buildRiverPatch(analysis, "0_0"), a);
  for (const key of Object.keys(a) as (keyof RiverHabitatPatch)[]) {
    const left = a[key], right = b[key];
    if (typeof left !== "object" || typeof right !== "object") continue;
    for (let z = 0; z <= 32; z++) assert.equal(left[z * 33 + 32], right[z * 33], key);
  }
  assert.equal(sampleRiverHabitat(a, 32, 8), null);
  assert.equal(sampleRiverHabitat(b, 31.99, 8), null);
  assert.equal(sampleRiverHabitat(b, 32, 32), null);
  for (const x of [31, 31.99, 32, 32.01]) {
    const s = at(x < 32 ? a : b, x, 8.25);
    near(s.arc, x);
    near(s.distance, 1.75);
    near(s.depth, 1.75);
  }
});

test("a dry bar has two shores and splits the local wet width", () => {
  const patch = buildRiverPatch(river(line, (_, z) => Math.abs(Math.abs(z - 8) - 2) + 1), "0_0");
  const bar = at(patch, 10, 8);
  assert.equal(bar.flags, 0);
  near(bar.distance, -1);
  near(bar.depth, -1);
  for (const z of [6, 10]) {
    const s = at(patch, 10, z);
    near(s.distance, 1);
    near(s.width, 2);
    assert.equal(s.flags, wet);
  }
});

test("open ends, submerged ribbon edges and terrain holes cannot become banks", () => {
  const patch = buildRiverPatch(river([[3, 2, 8, 4], [26, 2, 8, 4]], x => x === 14 ? null : 0), "0_0");
  for (const [x, z] of [[3, 8], [8, 12], [13, 8], [15, 8]] as const) {
    const s = at(patch, x, z);
    assert.equal(s.flags, wet);
    near(s.distance, 16);
  }
  for (const [x, z] of [[2, 8], [8, 13], [14, 8], [13.5, 8]] as const) {
    const s = at(patch, x, z);
    assert.ok(s.flags & unknown);
    assert.ok(!(s.flags & wet));
  }
  assert.ok(Number.isNaN(at(patch, 14, 8).ground));
  assert.ok(Number.isNaN(at(patch, 13.5, 8).depth));
});

test("wet requires both sources and a disagreement over 2 cm is unknown", () => {
  const patch = buildRiverPatch(analyzeRiverHabitat(channel(line, bed), zero, "brook", 1,
    (x, z) => x === 4 ? null : x === 5 ? 2.01 : z === 8 ? 3 : 0), "0_0");
  for (const [x, z] of [[4, 8], [7, 8], [7, 12]] as const) assert.equal(at(patch, x, z).flags, unknown);
  assert.equal(at(patch, 5, 8).flags, 0);
});

test("fall exclusion covers the lip, film, run-out and neighbouring dry bank", () => {
  const patch = buildRiverPatch(river([[0, 8, 8, 4], [10, 8, 8, 4], [13, 2, 8, 4], [30, 2, 8, 4]],
    (x, z) => Math.max(0, 6 - (2 / 3) * Math.max(0, x - 10) ** 2) + Math.abs(z - 8)), "0_0");
  const end = 13 + RIVER_FALL_RUNOUT;
  for (const x of [9, 10, 12, 13, end - 1, end, end + 1]) {
    const s = at(patch, x, 8);
    assert.ok(s.flags & wet);
    assert.equal(!!(s.flags & fall), x >= 10 && x < end, String(x));
  }
  assert.ok(at(patch, 14, 12).flags & fall);
  assert.equal(at(patch, 18, 12).flags, 0);
});

test("opposing reaches choose the nearer shore and never blend across a divider, even on one chain", () => {
  const turns: Station[] = [[0, 4, 6, 3], [30, 4, 6, 3], [30, 2, 14, 3], [0, 2, 14, 3]];
  for (const split of [false, true]) {
    const patch = buildRiverPatch(river(turns, (_, z) => z <= 10 ? 2 + Math.abs(z - 6) : Math.abs(z - 14),
      split ? 2 : -1), "0_0");
    for (const z of [7, 9, 10, 10.25, 10.75, 11, 13, 15]) {
      const s = at(patch, 8, z), first = z <= 10.5;
      assert.equal(s.chain, split && !first ? 1 : 0);
      near(s.level, first ? 4 : 2);
      near(s.flowX, first ? 1 : -1);
      near(s.lateral, first ? Math.floor(z) - 6 : 14 - Math.ceil(z));
      near(s.arc, first ? 8 : split ? 22 : 52 + Math.hypot(8, 2));
      assert.equal(s.flags, z >= 8 && z <= 12 ? 0 : wet);
    }
  }
});

test("crossing chains and distant strips are contested only above 5 cm, independent of triangle order", () => {
  for (const split of [false, true]) for (const level of [2.04, 2.05, 4]) {
    const ribbon = channel([[0, level, 8, 2], [24, level, 8, 2], [12, 2, 24, 2], [12, 2, 0, 2]], () => 0, split ? 2 : -1);
    const build = () => buildRiverPatch(analyzeRiverHabitat(ribbon, zero, "brook", 3, () => 0), "0_0");
    const patch = build(), s = at(patch, 12, 8);
    assert.equal(s.flags, level === 4 ? wet | contested : wet);
    near(s.level, level);
    near(s.arc, 12);
    assert.equal(at(patch, 8, 8).flags, wet);
    const indices = ribbon.indices;
    const reversed = [];
    for (let i = indices.length - 3; i >= 0; i -= 3) reversed.push(indices[i]!, indices[i + 1]!, indices[i + 2]!);
    ribbon.surface.indices = reversed;
    assert.deepEqual(build(), patch);
  }
});

test("right means -Z looking along -X and -X looking along +Z", () => {
  for (const [dx, dz] of [[-1, 0], [0, 1]] as const) {
    const patch = buildRiverPatch(river([[16, 2, 8, 4], [16 + 12 * dx, 2, 8 + 12 * dz, 4]],
      (x, z) => Math.abs((z - 8) * dx - (x - 16) * dz)), "0_0");
    for (const offset of [-3, -1, 1, 3]) {
      const s = at(patch, 16 + dx * 6 - dz * offset, 8 + dz * 6 + dx * offset);
      near(s.lateral, offset);
      near(s.flowX, dx);
      near(s.flowZ, dz);
    }
  }
});

test("patch transfer detaches only its own buffer and cooperative steps produce identical data", () => {
  const analysis = river(line, bed), patch = buildRiverPatch(analysis, "0_0");
  const copy = structuredClone(patch);
  assert.equal(copy.body, "brook");
  assert.equal(copy.version, 7);
  assert.equal(copy.key, "0_0");
  assert.equal(patch.flags.buffer.byteLength, 47 * 33 * 33);
  assert.equal(patch.calm.buffer, patch.flags.buffer);
  const moved = structuredClone(patch, { transfer: [patch.flags.buffer as ArrayBuffer] });
  assert.equal(patch.level.byteLength, 0);
  assert.deepEqual(moved, copy);
  const steps = riverPatchSteps(analysis, "0_0");
  let step = steps.next();
  assert.ok(!step.done);
  while (!step.done) step = steps.next();
  assert.deepEqual(step.value, moved);
  near(at(moved, 12, 8).depth, 2);
});

test("keys follow only the wet corridor, including negative tiles and rounded end caps", () => {
  const keys = riverPatchKeys(river([[-49, 2, -17, 4], [145, 2, -17, 4]], (_, z) => Math.abs(z + 17)));
  assert.deepEqual(keys, [...keys].sort());
  assert.ok(keys.includes("-3_-1") && keys.includes("5_-1") && keys.includes("0_0"));
  assert.ok(!keys.includes("-3_0") && !keys.includes("5_-2"));
  const diagonal = riverPatchKeys(river([[-256, 2, -256, 2], [256, 2, 256, 2]], () => 0));
  assert.ok(diagonal.length > 16);
  assert.ok(diagonal.every(key => {
    const [x, z] = key.split("_").map(Number);
    return Math.abs(x! - z!) <= 1;
  }));
  assert.deepEqual(riverPatchKeys(river(line, () => 5)), []);
});
