import assert from "node:assert/strict";
import { test } from "vitest";
import { fineEnd } from "./junctionLanding.ts";
import type { WorldPoint } from "./normalize.ts";
import { designRoadNetwork, type NetworkRoad } from "./roadProfile.ts";
import { circumradius } from "./route.ts";
import { checkedStreetProfile } from "./settlementAccess.ts";
import type { InnerStreetRequest } from "./streets.ts";

const along = (count: number, step: number, from = 0): WorldPoint[] => Array.from({ length: count }, (_, i) => [0, from + i * step]);
const gradeAt = (points: readonly WorldPoint[], heights: readonly number[], i: number) => Math.abs(heights[i]! - heights[i - 1]!) / Math.abs(points[i]![1] - points[i - 1]![1]);

test("a side road starts level until it is clear of the main road's ground, then takes its grade", () => {
  const main: NetworkRoad = { id: "main", points: [[-60, 0], [-20, 0], [20, 0], [60, 0]], ground: [5, 5, 5, 5], width: 14, maxGrade: 0.1, earthworkLimitM: 4, smoothM: 32, groundReach: 13 };
  const points = along(31, 3, 7);
  const branch: NetworkRoad = { id: "branch", points, ground: points.map(([, z]) => 5 - 0.12 * (z - 7)), width: 10, maxGrade: 0.18, earthworkLimitM: 4, smoothM: 20 };
  const [, landed] = designRoadNetwork([main, branch]);
  const { groundReach: _, ...plain } = main;
  const [, before] = designRoadNetwork([plain, branch]);
  assert.equal(landed!.heights[0], 5);
  assert.ok(gradeAt(points, before!.heights, 1) > 0.1);
  for (const i of [1, 2]) assert.ok(gradeAt(points, landed!.heights, i) <= 0.02 + 1e-9, `leg ${i}`);
  assert.ok(landed!.maxGrade <= 0.18 + 1e-9 && landed!.maxFill <= 4 + 1e-9);
  // Without the room for a landing the road is still built within its limits.
  const [, tight] = designRoadNetwork([main, { ...branch, ground: points.map(([, z]) => 5 - 0.18 * (z - 7) - (z > 7 ? 0.7 : 0)), earthworkLimitM: 0.75 }]);
  assert.ok(!tight!.earthworkExceeded && tight!.maxGrade <= 0.18 + 1e-9);
});

test("a street gets a landing on the road it leaves, and never loses its place to it", () => {
  const points = along(16, 4, 9), ground = (z: number) => 5 - Math.min(1.2, 0.12 * (z - 9));
  const request = { width: 11.7, maxSlopeDeg: 7, sampleHeight: (_x: number, z: number) => ground(z), blockedAt: () => false } as unknown as InnerStreetRequest;
  const road = { points: [[-60, 0], [60, 0]] as WorldPoint[], halfWidths: [9, 9], heights: [5, 5] };
  const profile = (extra: Partial<InnerStreetRequest>, earthwork?: number) =>
    checkedStreetProfile(points, { ...request, ...extra }, 6.84, [{ index: 0, height: 5 }], earthwork, [road])!;
  const plain = profile({}), landed = profile({ groundPast: 4.2 });
  assert.ok(gradeAt(points, plain, 1) > 0.11);
  assert.ok(gradeAt(points, landed, 1) <= 0.02 + 1e-9);
  assert.ok(Math.max(...points.slice(1).map((_, i) => gradeAt(points, landed, i + 1))) < 0.07);
  assert.deepEqual(profile({ groundPast: 4.2 }, 0.001), profile({}, 0.001));
});

test("short legs at a road's end keep the bend's radius", () => {
  const arc: WorldPoint[] = Array.from({ length: 6 }, (_, i) => [30 * Math.cos(i / 3), 30 * Math.sin(i / 3)]);
  const fine = fineEnd(arc, 1);
  assert.deepEqual([fine[0], fine.at(-1)], [arc[0], arc.at(-1)]);
  assert.ok(fine.length > arc.length);
  for (let i = 1; i < fine.length - 1; i++) assert.ok(circumradius(fine[i - 1]!, fine[i]!, fine[i + 1]!) > 27, `point ${i}`);
});
