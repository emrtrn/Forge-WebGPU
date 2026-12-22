import assert from "node:assert/strict";
import { beforeAll, test } from "vitest";
import { riverSections } from "../water/ecosystem/riverSections.ts";
import { buildRiverWaterRibbon } from "../water/riverRibbon.ts";
import { BRIDGE_BANK_REACH } from "./bridges.ts";
import { createBriefTerrain, naturalLandscape, type BriefTerrain } from "./briefTerrain.ts";
import { waterSpline } from "./build/temporarySteps.ts";
import { worldGeologySelection } from "./geologyProfile.ts";
import { randomWorldBrief } from "./randomWorld.ts";
import { riverDistances } from "./riverBed.ts";
import { riverShapeAt } from "./riverShape.ts";
import { normalizeWorldBrief, type WorldBrief } from "./worldBrief.ts";

let brief: WorldBrief, terrain: BriefTerrain, first: BriefTerrain;
beforeAll(() => {
  const raw = randomWorldBrief({
    id: "r", name: "r", seed: 4, landform: "valley", size: "2km", mountainHeight: "low", settlements: [],
    rivers: 1, lakes: 0, paths: false, terrainVersion: 3, cover: "meadow", geology: worldGeologySelection("auto", "granite"),
  }).brief;
  brief = naturalLandscape(normalizeWorldBrief(raw).brief!);
  terrain = createBriefTerrain(brief);
  first = createBriefTerrain({ ...brief, riverBeds: 1 });
});

function frame(index: number) {
  const { points } = terrain.courses[0]!;
  const [x, z] = points[index]!, a = points[index - 1]!, b = points[index + 1]!;
  const dx = b[0] - a[0], dz = b[1] - a[1], length = Math.hypot(dx, dz);
  return (offset: number): [number, number] => [x - dz / length * offset, z + dx / length * offset];
}

test("version 2 keeps the course, its levels and the ground outside the bridge corridor", () => {
  assert.equal(brief.riverBeds, 2);
  const { shape, sections, ...course } = terrain.courses[0]!, { sections: before, ...plain } = first.courses[0]!;
  assert.ok(shape);
  assert.deepEqual(course, plain);
  assert.deepEqual(sections, before);
  assert.deepEqual(shape, createBriefTerrain(brief).courses[0]!.shape);
  const reach = course.width / 2 + BRIDGE_BANK_REACH;
  for (let i = 0; i < shape.distance.length; i++) {
    assert.ok(-shape.leftLip[i]! <= reach + 1e-9 && shape.rightLip[i]! <= reach + 1e-9);
    assert.ok(shape.leftLip[i]! < shape.leftToe[i]! && shape.leftToe[i]! < shape.axis[i]!);
    assert.ok(shape.axis[i]! < shape.rightToe[i]! && shape.rightToe[i]! < shape.rightLip[i]!);
  }
  let outside = 0;
  for (let x = -200; x <= 200; x += 10) for (let z = -950; z <= 950; z += 10) {
    const hit = first.water(x, z);
    if (hit && hit.distance <= reach + hit.side) continue;
    assert.equal(terrain.height(x, z), first.height(x, z));
    outside++;
  }
  assert.ok(outside > 3000);
});

test("gravel stands dry inside the channel while the main stream stays open past every bar", () => {
  const { points, surface, shape } = terrain.courses[0]!;
  const arc = riverDistances(points);
  let bars = 0, islands = 0, cuts = 0;
  for (let i = 2; i < points.length - 2; i++) {
    const s = riverShapeAt(shape!, arc[i]!);
    if (s.hold > 0) continue;
    const at = frame(i);
    // The 0.5 m bake samples the banks at their full steepness.
    const rise = (offset: number): number => terrain.riverSample!(...at(offset), [i - 1, i])!.height - surface[i]!;
    assert.ok(rise(s.axis) <= -.3, `the stream is shut at ${arc[i]}`);
    if (rise(s.isle) > .1 && s.isleTop > .1 && Math.abs(s.isle - s.axis) > s.isleHalf) {
      islands++;
      assert.ok([-1, 1].every(side => rise(s.isle + side * (s.isleHalf + 1)) < 0), `the island touches the bank at ${arc[i]}`);
    }
    for (const [lip, toe, shore] of [[s.leftLip, s.leftToe, s.leftShore], [s.rightLip, s.rightToe, s.rightShore]] as const) {
      if (Math.abs(toe) - Math.abs(shore) > 4 && rise((toe + 2 * shore) / 3) > .05) bars++;
      if (Math.abs(lip - toe) < 1.3 && rise(toe) < -.15 && rise(lip) > .4) cuts++;
    }
  }
  assert.ok(bars > 60 && islands > 40 && cuts > 60, `${bars} bars, ${islands} islands, ${cuts} cut banks`);
});

test("the ribbon spans both arms round an island and its current carries both", () => {
  const spline = waterSpline(terrain.courses[0]!);
  const options = { widthScale: 1, surfaceLevel: spline.points[0]!.position[1], falls: { width: 1 }, heightAt: terrain.height };
  const ribbon = buildRiverWaterRibbon(spline, { ...options, localFlow: true });
  const rows = riverSections(ribbon).filter(row => !row.fall);
  const split = rows.filter(row => row.spans.filter(({ left, right }) => right - left > 2).length > 1);
  assert.ok(split.length > 40, `${split.length} divided sections`);
  assert.ok(rows.filter(row => row.spans.length > 0).length > .995 * rows.length);
  assert.ok(ribbon.flowSpeedMultipliers.every(v => v >= .5 && v <= 1.8));
  // An island takes room, not half the river: the speed beside it stays near its neighbours'.
  const mean = split.reduce((sum, row) => sum + row.multiplier, 0) / split.length;
  assert.ok(mean > .6 && mean < 1.7, `${mean}`);
});
