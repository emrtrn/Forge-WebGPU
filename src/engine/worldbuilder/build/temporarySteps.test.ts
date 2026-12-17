import assert from "node:assert/strict";
import { test } from "vitest";
import type { WorldBrief } from "../worldBrief.ts";
import type { BriefTerrain } from "../briefTerrain.ts";
import { rockBlocked, scatterRocks, seatedRockHeight } from "./temporarySteps.ts";

// PLE-03: a lake's shore rocks are its ecosystem's (one per cluster, with collision); the cover's water rocks
// follow rivers only, so a lake never gets both.
test("water rocks follow rivers, never a lake's shore", () => {
  const brief = { seed: 1042, landmarks: [] } as unknown as WorldBrief;
  const lake = { id: "lake-1", polygon: [[-20, -20], [20, -20], [20, 20], [-20, 20]], min: [-20, -20], max: [20, 20], surface: 0, transition: 8 };
  const river = { id: "river-1", width: 6, points: [[-200, 0], [-100, 0], [0, 0], [100, 0], [200, 0]] };
  const terrain = (courses: unknown[]) => ({ courses, lakes: [lake], valleyAt: () => null }) as unknown as BriefTerrain;
  const bounds = { min: [-256, -256] as [number, number], max: [256, 256] as [number, number] };
  const counts = { high: 0, slopes: 0, water: 30 };
  assert.equal(scatterRocks(brief, terrain([]), bounds, counts).length, 0, "a lake alone gets no water rocks");
  const byRiver = scatterRocks(brief, terrain([river]), bounds, counts);
  assert.equal(byRiver.length, 30);
  assert.ok(byRiver.every((rock) => rock.id.startsWith("rock-river-")));
});

test("a rock on a slope sinks until its downhill rim meets the ground, never out of sight", () => {
  const slope = (rise: number) => (x: number) => 10 + x * rise;
  assert.equal(seatedRockHeight(slope(0), [0, 0], 10, 2), 10);
  assert.ok(Math.abs(seatedRockHeight(slope(0.4), [0, 0], 10, 2) - (10 - 0.4 * 1.8 + 0.3)) < 1e-9);
  assert.equal(seatedRockHeight(slope(3), [0, 0], 10, 2), 10 - 1.2);
  assert.equal(seatedRockHeight(() => null, [0, 0], 10, 2), 10, "off the terrain's edge");
});

test("a rock is kept off a road its side reaches, not only one its middle is on", () => {
  const road = ([, z]: [number, number]) => Math.abs(z) < 3;
  assert.ok(rockBlocked({ at: [0, 1], scale: 1 }, road));
  assert.ok(rockBlocked({ at: [0, 7], scale: 4 }, road));
  assert.ok(!rockBlocked({ at: [0, 7], scale: 1 }, road));
});
