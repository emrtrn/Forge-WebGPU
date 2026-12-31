import assert from "node:assert/strict";
import { test } from "vitest";
import type { ForgeLandscapeSpline } from "../terrain/landscape.ts";
import { createBriefTerrain } from "../worldbuilder/briefTerrain.ts";
import { waterSpline } from "../worldbuilder/build/temporarySteps.ts";
import { randomWorldBrief } from "../worldbuilder/randomWorld.ts";
import { normalizeWorldBrief } from "../worldbuilder/worldBrief.ts";
import { riverFallSegments, shapeRiverFalls } from "./riverFalls.ts";
import { RIVER_FALL_SPRAY_LIMITS, riverFallSpray, type RiverFall } from "./riverFallSpray.ts";
import { buildRiverWaterRibbon } from "./riverRibbon.ts";
import { RiverSurfaceQuery } from "./riverSurface.ts";

test("saved mountain splines identify exactly the falls carved by World Builder", () => {
  let count = 0;
  // Worlds with room for the second river, which joins the first.
  for (const seed of [2, 5]) {
    const { brief, issues } = normalizeWorldBrief(randomWorldBrief({
      id: "r", name: "r", seed, size: "2km", landform: "mountains", mountainHeight: "high", settlements: [], rivers: 2, lakes: 0,
    }).brief);
    assert.deepEqual(issues, []);
    const { courses } = createBriefTerrain(brief!);
    assert.equal(courses.length, 2);
    for (const course of courses) {
      const ids = course.falls.map(fall => `s${course.anchors.indexOf(fall.top)}`);
      assert.deepEqual(riverFallSegments(waterSpline(course)), new Set(ids), `seed ${seed}, ${course.id}`);
      count += ids.length;
    }
  }
  assert.ok(count > 0);
});

function river(drop: number): ForgeLandscapeSpline {
  return {
    id: "river",
    points: [0, 20, 24, 44].map((x, i) => ({
      id: `p${i}`, position: [x, x <= 20 ? drop : 0, 0], width: 4, falloff: 1,
    })),
    segments: [0, 1, 2].map(i => ({ id: `s${i}`, startPointId: `p${i}`, endPointId: `p${i + 1}` })),
  };
}

test("the sheet clears the chord, fits the upstream channel and leaves only a wet film on the bed", () => {
  const heightAt = (x: number, z: number) => {
    if (x === 14 && (z < -1.5 || z > 2.5)) return 11;
    return x <= 20 ? 8 : 0;
  };
  const ribbon = buildRiverWaterRibbon(river(8), { surfaceLevel: 10, widthScale: 1, sampleSpacing: 1, heightAt, falls: { width: 1 } });
  assert.deepEqual(ribbon.falls, [{ height: 8, lip: [20, 10, 0], foot: [24, 2, 0], left: 1.5, right: 2.5, seconds: Math.sqrt(16 / 9.81), initialDrop: 0 }]);
  const { positions, fall, plunge } = ribbon;
  const width = 9;
  assert.equal(fall.length, ribbon.bedDepths.length * 4);
  assert.equal(plunge.length, ribbon.bedDepths.length);
  let previous = Infinity;
  for (let i = 4; i < plunge.length; i += width) {
    const x = positions[3 * i]!, y = positions[3 * i + 1]!;
    assert.ok(y <= previous);
    previous = y;
    if (x < 24) assert.equal(plunge[i], 0);
    if (x >= 20 && x <= 24) {
      assert.equal(positions[3 * (i - 4) + 2], -1.5);
      assert.equal(positions[3 * (i + 4) + 2], 2.5);
      assert.equal(fall[4 * (i + 4) + 3], 1);
    }
    if (x > 20 && x < 24) {
      assert.ok(y > 10 - 2 * (x - 20));
      assert.equal(ribbon.waterDepths[i], 0.5);
      assert.equal(ribbon.rapidness[i], 1);
    }
  }
  const foot = (20 + 12) * width + 4;
  assert.equal(plunge[foot], 1);
  assert.deepEqual(fall.slice(4 * foot, 4 * foot + 4), [1, 0, Math.sqrt(16 / 9.81), 0]);
  const query = new RiverSurfaceQuery(ribbon.surface);
  const mid = query.sampleAt(22, 0);
  assert.ok(mid && mid.depth < 0.2 && mid.level < 0.2);
  assert.equal(query.depthAt(10, 0), 2);
  assert.equal(query.depthAt(34, 0), 2);
});

test("a terrain ramp that ends past the foot does not break through the water", () => {
  const heightAt = (x: number, z: number) => Math.abs(z) > 3 ? 12 : x <= 20 ? 8 : x < 26 ? 8 - 8 * (x - 20) / 6 : 0;
  const { positions, bedDepths, falls } = buildRiverWaterRibbon(river(8), { surfaceLevel: 10, widthScale: 1, sampleSpacing: 1, heightAt, falls: { width: 1 } });
  assert.equal(falls.length, 1);
  for (let i = 0; i < bedDepths.length; i++) {
    if (Math.abs(positions[3 * i + 2]!) < 2) assert.ok(bedDepths[i]! > 0.05, `dry at ${positions[3 * i]}`);
  }
});

test("consecutive steep segments form a single fall starting at the chain's first sample", () => {
  const samples = river(8).points.slice(0, 3).map((point, i) => ({
    ...point, position: [0, 8 - 4 * i, i * 2] as [number, number, number], segmentId: i < 2 ? "a" : "b",
  }));
  assert.equal(shapeRiverFalls(samples, new Set()).samples, samples);
  const shaped = shapeRiverFalls(samples, new Set(["a", "b"]));
  assert.equal(shaped.falls.length, 1);
  assert.equal(shaped.samples[0]!.fallAge, undefined);
  assert.deepEqual(shaped.samples[6]!.position, [0, 6, 2]);
  assert.equal(shaped.samples[6]!.segmentId, "a");
  assert.equal(shaped.samples[7]!.segmentId, "b");
});

test("disabled falls and gentle rivers keep the original ribbon and share its query arrays", () => {
  const options = { surfaceLevel: 10, widthScale: 1.1, heightAt: () => 0 };
  const plain = buildRiverWaterRibbon(river(1), options);
  const gentle = buildRiverWaterRibbon(river(1), { ...options, falls: { width: 1 } });
  for (const key of ["positions", "indices", "bedDepths", "foamMasks"] as const) assert.deepEqual(gentle[key], plain[key]);
  for (const ribbon of [plain, gentle, buildRiverWaterRibbon(river(8), options)]) {
    assert.deepEqual(ribbon.falls, []);
    assert.deepEqual(ribbon.fall, []);
    assert.deepEqual(ribbon.plunge, []);
    assert.equal(ribbon.surface.positions, ribbon.positions);
    assert.equal(ribbon.surface.bedDepths, ribbon.bedDepths);
  }
});

test("spray starts on the sheet, stays within the river's budget and thins every fall alike", () => {
  const fall = (x: number, height: number): RiverFall => ({ height, lip: [x, height, 0], foot: [x + 4, 0, 0], left: 2, right: 3, seconds: 1, initialDrop: 0 });
  const falls = Array.from({ length: 12 }, (_, i) => fall(i * 100, i % 2 ? 30 : 10));
  for (const kind of ["strands", "mist"] as const) {
    const { count, start } = riverFallSpray(falls, kind);
    assert.ok(count > 0.9 * RIVER_FALL_SPRAY_LIMITS[kind] && count <= RIVER_FALL_SPRAY_LIMITS[kind]);
    const share = (to: number) => falls.map((_, at) => {
      let own = 0;
      for (let i = 0; i < to; i++) if (Math.abs(start[4 * i]! - at * 100 - 2) < 50) own++;
      return own;
    });
    const all = share(count), half = share(Math.ceil(count / 2));
    for (const [at, own] of all.entries()) assert.ok(Math.abs(half[at]! - own / 2) <= 1);
    for (let i = 0; i < count; i++) assert.ok(start[4 * i + 2]! >= -2 && start[4 * i + 2]! <= 3);
  }
});
