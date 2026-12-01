import assert from "node:assert/strict";
import { test } from "vitest";
import type { WorldBrief } from "../worldBrief.ts";
import type { BriefTerrain } from "../briefTerrain.ts";
import { scatterRocks } from "./temporarySteps.ts";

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
