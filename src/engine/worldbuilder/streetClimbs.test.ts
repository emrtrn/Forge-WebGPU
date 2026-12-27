/** Climbing streets (PSL.8): off a road along the slope, at a grade a street can take, with level streets between them. */
import assert from "node:assert/strict";
import { test } from "vitest";
import type { StreetLine } from "./masks.ts";
import { climbStreets } from "./streetClimbs.ts";
import { streetProblems } from "./streetRules.ts";
import { growInnerStreets, type InnerStreetRequest } from "./streets.ts";

const BLOCK = 45, LIMIT_DEG = 6.84;
const ROAD: StreetLine = { id: "road", edge: "road", roadClass: "collector", points: [[-300, 0], [300, 0]], halfWidths: [4, 4], heights: [0, 0] };
/** Ground rising towards +z at `slopeDeg`, with metre-high bumps a street should not follow. */
const hill = (slopeDeg: number, bumps = 0) => (x: number, z: number) =>
  z * Math.tan(slopeDeg * Math.PI / 180) + bumps * Math.sin(x / 9) * Math.sin(z / 9);
const request = (over: Partial<InnerStreetRequest>): InnerStreetRequest => ({
  idPrefix: "wb-street-v1", center: [0, 0], coreRadius: 260, streets: [ROAD], width: 6, maxSlopeDeg: LIMIT_DEG, minTurnRadius: 12,
  spacing: 65, block: BLOCK, length: [40, 110], layoutAt: () => "contourFollow", targetFrontage: 6000, seed: 3,
  sampleHeight: hill(10), blockedAt: () => false, ...over,
});

test("a climb crosses a steep slope diagonally and keeps its grade", () => {
  const sampleHeight = hill(10), climbs = climbStreets(request({ sampleHeight }), BLOCK);
  assert.ok(climbs.length >= 2, `${climbs.length} climbs`);
  for (const { id, points } of climbs) {
    const [a, b] = [points.at(-6)!, points.at(-1)!], run = Math.hypot(b[0] - a[0], b[1] - a[1]);
    assert.ok(Math.abs(sampleHeight(...b) - sampleHeight(...a)) / run <= Math.tan(LIMIT_DEG * Math.PI / 180), `${id} is too steep`);
    assert.ok(Math.abs(b[0] - a[0]) > 0.5 * run, `${id} leans across the slope`);
    assert.ok(Math.abs(points[1]![1] - points[0]![1]) > 0.7 * Math.hypot(points[1]![0] - points[0]![0], points[1]![1] - points[0]![1]), `${id} leaves the road squarely`);
  }
});

test("a climb goes straight up a gentle slope, bumps or not, and none hangs on a trail", () => {
  for (const { id, points } of climbStreets(request({ sampleHeight: hill(4, 0.3) }), BLOCK)) {
    assert.ok(Math.abs(points.at(-1)![0] - points[0]![0]) < 0.35 * Math.abs(points.at(-1)![1]), `${id} wanders`);
  }
  assert.deepEqual(climbStreets(request({ streets: [{ ...ROAD, roadClass: "path" }] }), BLOCK), []);
});

test("level streets grow off the climbs and the network keeps the rules", () => {
  const input = request({});
  const { streets } = growInnerStreets({ ...input, climbs: climbStreets(input, BLOCK) });
  assert.ok(streets.some(({ pattern }) => pattern === "climb") && streets.some(({ pattern }) => pattern === "contourFollow"));
  const lines = [ROAD, ...streets.map(({ points }) => ({ points, halfWidths: points.map(() => 3) }))];
  streets.forEach((street, i) => {
    const problems = streetProblems(lines[i + 1]!, lines.slice(0, i + 1), BLOCK);
    assert.deepEqual(problems, [], street.id);
    if (street.pattern !== "contourFollow") return;
    const level = street.points.slice(Math.ceil(street.points.length / 2)).map(point => input.sampleHeight(...point)!);
    assert.ok(Math.max(...level) - Math.min(...level) < 3, `${street.id} leaves its level`);
  });
});
