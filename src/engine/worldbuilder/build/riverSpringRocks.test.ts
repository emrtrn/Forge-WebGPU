import assert from "node:assert/strict";
import { test } from "vitest";
import { createBriefTerrain, risesInside } from "../briefTerrain.ts";
import { worldGeologySelection } from "../geologyProfile.ts";
import { randomWorldBrief } from "../randomWorld.ts";
import { normalizeWorldBrief } from "../worldBrief.ts";
import { planRiverSpringRocks } from "./riverSpringRocks.ts";

const river = (landform: "mountains" | "hills", seed: number) => {
  const { brief, issues } = normalizeWorldBrief(randomWorldBrief({
    id: "spring", name: "Spring", seed, size: "1km", landform, mountainHeight: "high",
    settlements: [], rivers: 1, lakes: 0, terrainVersion: 3, cover: "forest", geology: worldGeologySelection("auto", "granite"),
  }).brief);
  assert.deepEqual(issues, []);
  return { brief: brief!, ground: createBriefTerrain(brief!) };
};

test("a river that rises inside the map starts as shallow water among boulders, and still leaves the map", () => {
  const { brief, ground } = river("mountains", 11);
  const [course] = ground.courses;
  assert.ok(risesInside(brief, course!.points[0]!));
  assert.ok(!risesInside(brief, course!.points.at(-1)!));
  assert.ok(course!.surface[0]! - course!.bed[0]! < 0.1);
  const full = course!.water.bedDepth! - course!.water.surfaceDepth!;
  assert.ok(Math.abs(course!.surface[20]! - course!.bed[20]! - full) < 1e-9);
  const rocks = planRiverSpringRocks([course!], { seed: 11, sampleHeight: ground.height, skip: () => false });
  const head = rocks.filter(({ id }) => id.includes("-head-"));
  assert.ok(head.length >= 3);
  for (const { at, y, scale, id } of rocks) {
    assert.ok(y < ground.height(...at), id);
    assert.ok(Math.hypot(at[0] - course!.points[0]![0], at[1] - course!.points[0]![1]) < 24, id);
    if (head.some((rock) => rock.id === id)) assert.ok(y + 0.9 * scale > course!.surface[0]! + 0.3, `${id} stands out of the water`);
  }
});

test("a river that comes in from outside has no spring", () => {
  const { brief, ground } = river("hills", 2);
  assert.ok(!risesInside(brief, ground.courses[0]!.points[0]!));
});
