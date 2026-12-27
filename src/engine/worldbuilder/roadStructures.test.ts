import assert from "node:assert/strict";
import { test } from "vitest";
import type { WorldTerrainSpline } from "../terrain/terrainTypes.ts";
import type { RegionProfile } from "./regionProfile.ts";
import { withRoadDitches, type DitchRequest } from "./roadDitches.ts";

import { normalizeTerrainSplines } from "../terrain/terrainSplineData.ts";
import { splitLandscapeSplineSegment, NO_ACTIVE_SPLINE } from "../terrain/landscapeSplineEdit.ts";
import { withRoadStructures } from "./roadStructures.ts";

const profile = { roads: { collector: { width: 9, shoulder: 0, groundWidth: 9, meshAsset: "asphalt", ditch: { width: 4, depth: 0.4 }, maxSlopeDeg: 10, minTurnRadius: 30 } } } as unknown as RegionProfile;
const road = (id: string, points: [number, number][], mesh = "asphalt"): WorldTerrainSpline => ({
  coordinateSpace: "world", id, points: points.map(([x, z], i) => ({ id: `p${i}`, position: [x, 0, z], width: 9, falloff: 3 })),
  segments: points.slice(1).map((_, i) => ({ id: `s${i}`, startPointId: `p${i}`, endPointId: `p${i + 1}`, deform: { enabled: true, flatten: true, raiseTerrain: true, lowerTerrain: true }, mesh: { enabled: true, assetId: mesh } })),
});

function build(natural: DitchRequest["natural"], cls = "collector", points: [number, number][] = [[0, 0], [100, 0]]) {
  const main = road("a", points), splines = [main];
  const parcels: { polygon: [number, number][] }[] = [];
  const edges = [{ id: "e", roadClass: cls }];
  const recipe = { plan: { roadGraph: { nodes: [], edges }, settlements: [], water: [] }, protectedRegions: [], generated: { parcels, pads: [] },
    generatedBy: { splines: { a: { stage: "roads", edge: "e" } }, placements: {} } };
  const input = { recipe, profile, roadSections: true, natural, terrains: [{ id: "t", min: [-500, -500], max: [500, 500], layers: [], splines, locked: false }] } as unknown as DitchRequest;
  const run = () => withRoadStructures(input, splines);
  const first = () => run().splines[0]!;
  const spans = () => first().segments.flatMap(segment => {
    const runs: number[][] = [];
    for (const { side, span } of segment.structures ?? []) if (side === 1) {
      if (runs.at(-1)?.[1] === span[0]) runs.at(-1)![1] = span[1];
      else runs.push([...span]);
    }
    return runs;
  });
  return { run, first, spans, main, splines, parcels, input };
}

test("cut shoulders join only across a high enough saddle, walls taper, cap and displace ditches", () => {
  const points = Array.from({ length: 21 }, (_, i): [number, number] => [i * 5, 0]);
  const b = build(x => x < 10 ? 1 : x < 20 ? 2 : x > 45 && x < 54 ? 0.7 : 5, "collector", points);
  const result = b.run();
  assert.deepEqual(result, b.run());
  assert.equal(b.main.segments[2]!.structures, undefined);
  const [spline] = withRoadDitches(b.input, result.splines);
  assert.equal(spline!.segments[1]!.structures, undefined);
  for (const seg of spline!.segments.slice(2)) {
    assert.equal(seg.structures?.length, 2);
    assert.ok(!seg.deform?.ditches);
    const [a, z] = seg.structures![0]!.height!;
    assert.ok(Math.max(a, z) <= 3 && Math.abs(a - z) <= 1.75 + 1e-6);
  }
  assert.equal(spline!.segments[2]!.structures![0]!.height![0], 0.4);
  assert.equal(spline!.segments[6]!.structures![0]!.height![0], 3);
  assert.equal(spline!.segments.at(-1)!.structures![0]!.height![1], 0.4);
  assert.ok(build(() => 4).first().segments[0]!.structures!.some(s => s.height?.[0] === 3));
  assert.deepEqual(build(() => 2.5).spans(), []);
  assert.deepEqual(build(x => x < 11 ? 4 : 0).spans(), []);
  assert.deepEqual(build(x => x < 45 || x >= 54 ? 4 : 0.6).spans(), [[0, 0.45], [0.54, 1]]);
});

test("barrier hysteresis, class, width, bank and short gaps", () => {
  for (const width of [7, 13]) {
    const b = build(x => x < 10 || x > 90 ? -1.8 : x < 30 ? -2 : x > 45 && x < 60 ? -1 : -3, "local");
    for (const p of b.main.points) p.width = width;
    const item = b.first().segments[0]!.structures![0]!;
    assert.deepEqual(item.span, [0.1, 0.9]);
    assert.deepEqual(item.offset, [width / 2 - 0.35, width / 2 - 0.35]);
    assert.equal(item.style, "timber");
  }
  assert.deepEqual(build(() => -3, "track").spans(), []);
  assert.deepEqual(build(() => 4, "path").spans(), []);
  assert.deepEqual(build((_x, z) => Math.abs(z) < 9 ? 0 : -4).spans(), []);
  assert.deepEqual(build(x => x < 15 ? -3 : 0).spans(), []);
  assert.deepEqual(build(x => x < 45 || x >= 61 ? -4 : 0).spans(), [[0, 0.45], [0.61, 1]]);
});

test("a barrier comes in to the railing of a modelled bridge, and to nothing else", () => {
  const points = [0, 40, 60, 100].map((x): [number, number] => [x, 0]);
  const offsets = (deck: object) => {
    const b = build(() => -3, "local", points);
    Object.assign(b.main.segments[1]!, { deck });
    return b.first().segments.map(({ structures }) => (structures ?? []).filter(s => s.side === 1)
      .map(({ span, offset }) => [...span.map(v => v * 40), ...offset].map(v => Number(v.toFixed(3)))));
  };
  // The railing of a 7 m deck runs 3.76 m out; the barrier ends a metre before it.
  assert.deepEqual(offsets({ width: 7, style: "stone" }), [[[0, 29, 4.15, 4.15], [29, 39, 4.15, 3.76]], [], [[1, 11, 3.76, 4.15], [11, 40, 4.15, 4.15]]]);
  assert.deepEqual(offsets({ width: 7 }), [[[0, 39, 4.15, 4.15]], [], [[1, 40, 4.15, 4.15]]]);
});

test("clearance cuts spans inside a segment and reports long refusals once", () => {
  const b = build(() => 4);
  b.splines.push(road("street", [[50, -50], [50, 50]]));
  assert.deepEqual(b.spans(), [[0, 0.4], [0.6, 1]]);
  assert.equal(b.run().warnings.length, 1);
  b.splines.pop();
  b.parcels.push({ polygon: [[45, -5], [55, -5], [55, -12], [45, -12]] });
  assert.deepEqual(b.spans(), [[0, 0.39], [0.61, 1]]);
  b.parcels.pop();
  b.main.entrances = [{ position: [50, 0, -4.5], width: 6 }];
  assert.deepEqual(b.spans(), [[0, 0.46], [0.54, 1]]);
  assert.deepEqual(b.run().warnings, []);
  const trail = build(() => 4);
  trail.splines.push(road("trail", [[50, -50], [50, 50]]));
  trail.input.recipe.plan.roadGraph.edges.push({ ...trail.input.recipe.plan.roadGraph.edges[0]!, id: "t", roadClass: "path" });
  trail.input.recipe.generatedBy.splines.trail = { stage: "roads", edge: "t" };
  assert.deepEqual(trail.spans(), [[0, 0.44], [0.55, 1]]);
  const bridge = build(() => 4, "track", [[0, 0], [40, 0], [60, 0], [100, 0]]);
  bridge.main.segments[1]!.deform!.enabled = false;
  assert.deepEqual(bridge.spans(), [[0, 0.975], [0.025, 1]]);
});

test("a wall leaves out the inside of a hairpin tighter than the road is wide", () => {
  const turn = Array.from({ length: 13 }, (_, i): [number, number] => [100 + 4 * Math.sin(i * Math.PI / 12), 4 - 4 * Math.cos(i * Math.PI / 12)]);
  const { segments } = build(() => 5, "collector", [[0, -60], ...turn, [0, 68]]).first();
  const walls = (side: number) => segments.map((segment) => (segment.structures ?? []).some((piece) => piece.side === side));
  const [inner, outer] = walls(1).slice(1, -1).every(Boolean) ? [walls(-1), walls(1)] : [walls(1), walls(-1)];
  assert.ok(outer.every(Boolean));
  assert.ok(!inner.slice(2, -2).some(Boolean) && inner[0] && inner.at(-1));
});

test("a dry hollow drains across the bank, survives validation and belongs to just one split half", () => {
  const hollow = (x: number, z: number) => -4 + Math.abs(x - 50) / 10 + 0.05 * z;
  const b = build(hollow);
  const road = b.first(), seg = road.segments[0]!;
  assert.equal(seg.culverts?.length, 1);
  assert.ok(seg.culverts![0]!.mouths.every(m => m.offset > 7.49 && m.level < -1.5));
  assert.ok(seg.structures?.some(s => s.kind === "barrier"));
  assert.deepEqual(normalizeTerrainSplines(JSON.parse(JSON.stringify([road]))), [road]);
  const split = splitLandscapeSplineSegment([{ ...road, coordinateSpace: "world" }], { ...NO_ACTIVE_SPLINE, splineId: road.id }, seg.id);
  assert.ok(split.ok);
  assert.equal(split.splines[0]!.segments.flatMap(s => s.culverts ?? []).length, 1);
  seg.culverts![0]!.at = 2;
  assert.throws(() => normalizeTerrainSplines([road]));
  assert.equal(build(x => x / 10 - 10).first().segments[0]!.culverts, undefined);
  b.main.segments[0]!.deform!.enabled = false;
  assert.equal(b.first().segments[0]!.culverts, undefined);
  assert.equal(build((x, z) => hollow(x, 0) - Math.abs(z)).first().segments[0]!.culverts, undefined);
});

test("the deepest hollow wins within 120 m, a river excludes both mouths", () => {
  const b = build(x => Math.min(Math.abs(x - 50) / 8 - 3, Math.abs(x - 140) / 8 - 5), "local", [[0, 0], [200, 0]]);
  const pipes = () => b.first().segments[0]!.culverts ?? [];
  assert.equal(pipes().length, 1);
  assert.ok(Math.abs(pipes()[0]!.at - 0.7) < 0.01);
  Object.assign(b.input.recipe.plan, { water: [{ path: [[163, -50], [163, 50]], width: 4 }] });
  assert.ok(Math.abs(pipes()[0]!.at - 0.25) < 0.01);
  b.parcels.push({ polygon: [[45, -10], [55, -10], [55, 10], [45, 10]] });
  assert.deepEqual(pipes(), []);
});
