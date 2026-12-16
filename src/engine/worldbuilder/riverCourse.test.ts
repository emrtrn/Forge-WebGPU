import assert from "node:assert/strict";
import { test } from "vitest";
import { splineToPolyline } from "../terrain/landscape.ts";
import { createBriefTerrain } from "./briefTerrain.ts";
import { waterSpline } from "./build/temporarySteps.ts";
import { randomWorldBrief } from "./randomWorld.ts";
import { RIVER_FALL_HEIGHT, riverProfiles, type RiverLine, type RiverProfile } from "./riverCourse.ts";
import { normalizeWorldBrief } from "./worldBrief.ts";

const river = (points: Array<[number, number]>): RiverLine => ({ line: points, smooth: true, halfWidth: 4, halfBed: 5, flat: 7 });
const straight = Array.from({ length: 21 }, (_, index): [number, number] => [0, index * 24]);
const neverRises = ({ level }: RiverProfile): void => level.slice(1).forEach((value, index) => assert.ok(value <= level[index]! + 1e-9, "never uphill"));

test("a gentle slope has no falls; a steep one is taken in falls instead of a trench", () => {
  const [gentle] = riverProfiles([river(straight)], (_, z) => 200 - 0.08 * z);
  assert.equal(gentle!.falls.length, 0);
  assert.equal(gentle!.anchors.length, straight.length, "the line's own points only");

  const ground = (_: number, z: number): number => 400 - 0.5 * z;
  const [steep] = riverProfiles([river(straight)], ground);
  neverRises(steep!);
  assert.ok(steep!.falls.length >= 4, `${steep!.falls.length} falls`);
  for (const { top, bottom, height } of steep!.falls) {
    assert.ok(height >= RIVER_FALL_HEIGHT && height < 30, `fall of ${height} m`);
    const [a, b] = [steep!.points[top]!, steep!.points[bottom]!];
    assert.ok(Math.hypot(a[0] - b[0], a[1] - b[1]) < 5, "a fall is short");
    assert.ok(steep!.anchors.includes(top) && steep!.anchors.includes(bottom), "the spline passes through its lip and foot");
  }
  steep!.points.forEach(([x, z], index) => {
    const cut = ground(x, z) - steep!.level[index]!;
    assert.ok(cut > -0.1 && cut < 35, `cut of ${cut} m at ${z}`);
  });
});

test("a tributary comes down to the river it joins", () => {
  const main = river(straight);
  const side = river([[-200, 120], [-140, 150], [-80, 190], [-40, 215], [0, 240]]);
  const [a, b] = riverProfiles([main, side], (x, z) => 100 - 0.1 * z + 0.15 * Math.abs(x));
  neverRises(a!);
  neverRises(b!);
  const joint = a!.points.findIndex(([, z]) => z >= 240);
  assert.ok(Math.abs(a!.level[joint]! - b!.level.at(-1)!) < 0.5, `${a!.level[joint]} and ${b!.level.at(-1)}`);
});

test("a set mouth takes the last drop as a riffle below the falls", () => {
  const ground = (_: number, z: number) => 400 - 0.5 * z;
  const [course] = riverProfiles([{ ...river(straight), mouth: 155 }], ground);
  assert.ok(course && Math.abs(course.surface.at(-1)! - 155) < 1e-6);
  neverRises(course);
  assert.ok(course.falls.length > 0);
  for (const fall of course.falls) assert.ok(course.points[fall.bottom]![1] <= 440);
  course.points.forEach(([x, z], i) => assert.ok(course.surface[i]! <= ground(x, z) + 1e-6));
});

test("mountain rivers run on the mountains, not down at the datum, and the saved spline draws the carved level", () => {
  let falls = 0;
  for (const seed of [3, 7]) {
    const { brief, issues } = normalizeWorldBrief(randomWorldBrief({
      id: "r", name: "r", seed, size: "2km", landform: "mountains", mountainHeight: "high", settlements: [], roads: "between", rivers: 2, lakes: 0,
    }).brief);
    assert.deepEqual(issues, []);
    const terrain = createBriefTerrain(brief!);
    const dry = createBriefTerrain({ ...brief!, water: [] });
    assert.equal(terrain.courses.length, 2);
    for (const course of terrain.courses) {
      falls += course.falls.length;
      const cuts = course.points.map(([x, z], index) => dry.ground(x, z) - course.surface[index]!).sort((a, b) => a - b);
      assert.ok(cuts[cuts.length >> 1]! < 20, `seed ${seed} ${course.id}: median cut ${cuts[cuts.length >> 1]}`);
      assert.ok(course.surface[0]! > 60, `seed ${seed} ${course.id}: source at ${course.surface[0]}`);
      for (const { start, end } of splineToPolyline(waterSpline(course), 24)) assert.ok(end.position[1] <= start.position[1] + 0.05, "the ribbon never climbs");
    }
  }
  assert.ok(falls > 0, "steep courses have falls");
});

test("a brief no longer clears the mountains off its water", () => {
  const { brief } = randomWorldBrief({ id: "r", name: "r", seed: 1, size: "1km", landform: "mountains", mountainHeight: "low", settlements: [], roads: "between" });
  const { relief } = brief.terrain as { relief: { clear: Record<string, unknown> } };
  assert.ok(!("water" in relief.clear));
  relief.clear.water = { inner: 25, falloff: 200 };
  assert.ok(normalizeWorldBrief(brief).issues.some((issue) => issue.includes("clear.water")));
});
