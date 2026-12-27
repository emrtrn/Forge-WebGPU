/**
 * PSL.8: the rules of a settlement's street network, asked of what the
 * generators build, over several seeds, every layout, flat and sloping ground,
 * and again after the streets nobody needs are gone.
 */
import assert from "node:assert/strict";
import { describe, test } from "vitest";
import type { StreetLine } from "./masks.ts";
import type { WorldPoint } from "./normalize.ts";
import { mulberry32 } from "./parcels.ts";
import type { LocalSettlementLayout } from "./settlementLayout.ts";
import { anchored, degrees, emitStreets, innerStreets, lotFront, pruneStreets, settleEnds, streetGraph } from "./streetGraph.ts";
import { crowdsJunction, distance, nearestOn, streetProblems, type RuleLine } from "./streetRules.ts";
import { growInnerStreets, type InnerStreetRequest, type PlannedStreet } from "./streets.ts";

const WIDTH = 6, BLOCK = 44;

const road = (id: string, points: WorldPoint[]): StreetLine =>
  ({ id, edge: id, roadClass: "collector", points, halfWidths: points.map(() => 4.5), heights: points.map(() => 0) });

/** A bending main road with a branch, as the plan's roads come through a town. */
const ROADS: StreetLine[] = [
  road("main", Array.from({ length: 41 }, (_, i): WorldPoint => [-400 + i * 20, 40 * Math.sin((-400 + i * 20) / 130)])),
  road("branch", [[0, 4.5], [60, 90], [160, 210], [300, 330]]),
];

function request(layout: LocalSettlementLayout, seed: number, overrides: Partial<InnerStreetRequest> = {}): InnerStreetRequest {
  return {
    idPrefix: "wb-street-v", center: [10, 5], coreRadius: 230, streets: ROADS, width: WIDTH, maxSlopeDeg: 9, minTurnRadius: 12,
    spacing: 60, block: BLOCK, length: [40, 110], layoutAt: () => layout, targetFrontage: 9000, seed, maxAttempts: 160,
    sampleHeight: () => 0, blockedAt: () => false, ...overrides,
  };
}

const lineOf = ({ id, points }: PlannedStreet): RuleLine => ({ id, points, halfWidths: points.map(() => WIDTH / 2) });

function assertSound(streets: readonly PlannedStreet[], label: string): void {
  const lines = streets.map(lineOf);
  const problems = lines.flatMap((line, i) => streetProblems(line, [...ROADS, ...lines.filter((_, k) => k !== i)], BLOCK)
    .map(({ rule, at }) => `${line.id} ${rule} at ${at.map(Math.round).join(", ")}`));
  assert.deepEqual(problems, [], label);
  const graph = streetGraph(streets, ROADS, WIDTH);
  assert.equal(anchored(graph).edges.length, graph.edges.length, `${label}: every street is reached from a road`);
}

const tidy = (streets: readonly PlannedStreet[]) =>
  emitStreets(settleEnds(streetGraph(streets, ROADS, WIDTH), ROADS, WIDTH, BLOCK), ROADS, { width: WIDTH, minTurnRadius: 12 }, BLOCK);

describe("what the rules catch", () => {
  const main: RuleLine = { points: [[0, 0], [200, 0]], halfWidths: [4, 4] };
  const rules = (points: WorldPoint[], ...others: RuleLine[]) =>
    streetProblems({ points, halfWidths: points.map(() => 3) }, [main, ...others], BLOCK).map(({ rule }) => rule);
  test("a square side street, a crossing pair and a row a block away are sound", () => {
    assert.deepEqual(rules([[100, 4], [100, 80]]), []);
    assert.deepEqual(rules([[100, 4], [100, 80]], { points: [[100, -4], [100, -80]], halfWidths: [3, 3] }), []);
    assert.deepEqual(rules([[0, 55], [200, 55]]), []);
  });
  test("a crossing, a parallel run, a sharp mouth and an end left short are not", () => {
    assert.deepEqual(rules([[100, -60], [100, 60]]), ["overlap"]);
    assert.deepEqual(rules([[20, 30], [180, 30]]), ["parallel"]);
    assert.ok(rules([[60, 4], [160, 60]]).includes("sharp"));
    assert.deepEqual(rules([[100, 14], [100, 90]]), ["nearMiss"]);
  });
  test("a junction keeps room for a lot to the next, unless both cross as one", () => {
    const side: RuleLine = { points: [[100, 4], [100, 80]], halfWidths: [3, 3] };
    const crowds = (x: number) => crowdsJunction({ points: [[x, -4], [x, -80]], halfWidths: [3, 3] }, [main, side], 30);
    assert.deepEqual([crowds(100), crowds(115), crowds(140)], [false, true, false]);
  });
});

describe.each(["organic", "contourFollow", "grid", "radial", "hybrid"] as const)("%s", layout => {
  test.each([1, 2, 3, 5, 8, 13, 21, 34])("seed %i keeps the street rules", seed => {
    // Contours need a slope; the others get gentle, uneven ground on odd seeds.
    const slope = layout === "contourFollow" ? 0.07 : seed % 2 ? 0.02 : 0;
    const sampleHeight = (x: number, z: number) => z * slope + slope * 40 * Math.sin((x + seed * 31) / 70) * Math.cos(z / 90);
    const options = request(layout, seed, { sampleHeight, coreRadius: 170 + 15 * (seed % 6), center: [10 + seed, 5 - seed] });
    const grown = growInnerStreets(options).streets, streets = tidy(grown);
    if (layout !== "contourFollow") assert.ok(streets.length >= 4, `${streets.length} streets`);
    assertSound(streets, "built");
    assert.deepEqual(tidy(growInnerStreets(options).streets), streets, "deterministic");
    if (!streets.length) return;

    // Lots along two streets in three, then without the streets they do not need.
    const random = mulberry32(seed);
    const lots = streets.filter(() => random() < 0.67).flatMap(({ points }) => {
      const at = Math.floor(random() * (points.length - 1)), a = points[at]!, b = points[at + 1]!;
      const length = distance(a, b), n: WorldPoint = [-(b[1] - a[1]) / length, (b[0] - a[0]) / length];
      const front = (p: WorldPoint, depth: number): WorldPoint => [p[0] + n[0] * depth, p[1] + n[1] * depth];
      return [lotFront([front(a, 3.6), front(b, 3.6), front(b, 23), front(a, 23)])];
    });
    const { graph } = pruneStreets(streetGraph(streets, ROADS, WIDTH), ROADS, lots, WIDTH, BLOCK);
    const left = emitStreets(graph, ROADS, { width: WIDTH, minTurnRadius: 12 }, BLOCK);
    assertSound(left, "trimmed");
    const count = degrees(graph);
    for (const edge of graph.edges) for (const node of [edge.a, edge.b]) {
      if (count[node] !== 1 || graph.nodes[node]!.road) continue;
      const end = { points: edge.points, halfWidths: edge.points.map(() => WIDTH / 2) };
      assert.ok(lots.some(({ at }) => nearestOn(end, at, 8)), "a dead end serves a lot");
    }
    // A looser end leaves the streets as sound.
    const loose = emitStreets(pruneStreets(streetGraph(streets, ROADS, WIDTH), ROADS, lots, WIDTH, BLOCK, 1, 0, 10).graph,
      ROADS, { width: WIDTH, minTurnRadius: 12 }, BLOCK);
    assertSound(loose, "one looser cut");
    const few = emitStreets(settleEnds(innerStreets(streetGraph(streets, ROADS, WIDTH), options.center, 6), ROADS, WIDTH, BLOCK),
      ROADS, { width: WIDTH, minTurnRadius: 12 }, BLOCK);
    assertSound(few, "shrunk");
  });
});
