import assert from "node:assert/strict";
import { test } from "vitest";
import { splineToPolyline } from "../terrain/landscape.ts";
import { trailFlights } from "../terrain/trailFlights.ts";
import type { WorldTerrainSpline } from "../terrain/terrainTypes.ts";
import { withTrailSteps } from "./trailSteps.ts";

function trail(grades: number[], spacing = 1.5) {
  let y = 0;
  const path: WorldTerrainSpline = { id: "a", coordinateSpace: "world", smooth: true,
    points: [0, ...grades].map((grade, i) => ({
      id: "p" + i, position: [i * spacing, y += grade * spacing, 0], width: 1 + i / 20, falloff: 2,
    })),
    segments: grades.map((_, i) => ({ id: "s" + i, startPointId: "p" + i, endPointId: "p" + (i + 1) })) };
  const splines = [path];
  const water: { polygon: number[][] }[] = [];
  const edges = [{ id: "e", roadClass: "path" }];
  const source = { stage: "roads", edge: "e" };
  const recipe = { plan: { roadGraph: { nodes: [], edges }, settlements: [], water }, generated: { sites: [] },
    generatedBy: { splines: { a: source } } };
  const input = { recipe, profile: null, rocky: () => false,
    terrains: [{ id: "t", min: [-500, -500], max: [500, 500], layers: [], splines, locked: false }] } as unknown as Parameters<typeof withTrailSteps>[0];
  const run = () => withTrailSteps(input, splines);
  const result = () => run().splines[0]!;
  return { result, run, path, edges, water, input, source, splines };
}

test("20 degrees starts a run, 15 ends it, short gaps join and small rises go", () => {
  const flights = (...g: number[]) => trailFlights(trail([0, ...g, 0]).result());
  assert.equal(flights(0.36, 0.36).length, 0);
  assert.equal(flights(0.37).length, 1);
  assert.equal(flights(0.25, 0.3, 0.4, 0.3, 0.25)[0]!.to[0], 7.5);
  assert.equal(flights(0.4, 0.33, 0.24, 0.33, 0.4).length, 1);
  assert.equal(flights(0.4, 0.4, 0, 0, 0.4, 0.4).length, 2);
  const short = trail([0, 0, 0.37, 0, 0], 1.2);
  assert.equal(trailFlights(short.result()).length, 0);
});

test("a bend keeps its landing, elevations and junction ends, and bakes as two exact ramps", () => {
  const b = trail(Array(12).fill(0.4));
  b.path.points.forEach(({ position: p }, i) => {
    if (i > 6) { p[2] = p[0] - 9; p[0] = 9; }
  });
  const original = structuredClone(b.path);
  const s = b.result();
  assert.deepEqual(b.path, original);
  assert.deepEqual(b.run(), b.run());
  assert.deepEqual(s.points.map(p => p.id), ["p0", "p1", "p6", "p7", "p11", "p12"]);
  assert.equal(trailFlights(s).length, 2);
  for (const p of s.points) assert.deepEqual(p, original.points.find(q => q.id === p.id));
  for (const { segment, end } of splineToPolyline(s)) if (segment.steps) {
    const [x, y, z] = end.position;
    assert.ok(Math.abs(y - (x + z) * 0.4) < 1e-6);
    assert.ok(Math.min(Math.abs(x - 9), Math.abs(z)) <= 0.15);
  }
  assert.deepEqual(b.run().warnings, []);
});

test("long climbs leave a landing, reject a crooked chord and split at a profile break", () => {
  const b = trail([0, ...Array(11).fill(0.4), 0]);
  const s = b.result();
  assert.deepEqual(s.segments.map(seg => !!seg.steps), [false, true, false, true, false]);
  b.path.points[4]!.position[2] = 0.25;
  assert.ok(b.result().points.some(p => p.id === "p4"));
  const c = trail([0, 0.65, 0.65, 0.28, 0.28, 0]);
  assert.ok(c.result().points.some(p => p.id === "p3"));
});

test("grade refusals aggregate per trail and roads of other classes stay plain", () => {
  const b = trail([0, 1, 1, 1, 1, 1, 0]);
  assert.equal(trailFlights(b.result()).length, 0);
  assert.equal(b.run().warnings.length, 1);
  assert.match(b.run().warnings[0]!, /too steep for steps over 7\.5 m/);
  b.edges[0]!.roadClass = "track";
  assert.deepEqual(b.run().warnings, []);
});

test("water and roads cut flights, settlement shortcuts and rock take stone", () => {
  const b = trail([0, 0.4, 0.4, 0.4, 0.4, 0]);
  assert.equal(trailFlights(b.result())[0]!.style, "timber");
  assert.equal(trailFlights(withTrailSteps({ ...b.input, rocky: () => true }, b.splines).splines[0]!)[0]!.style, "stone");
  b.water.push({ polygon: [[0, -3], [10, -3], [10, 3], [0, 3]] });
  assert.equal(trailFlights(b.result()).length, 0);
  b.water.pop();
  b.splines.push({ ...b.path, id: "road", points: b.path.points.map(p => ({ ...p, position: [p.position[0], 0, 1.9] })) });
  assert.equal(trailFlights(b.result()).length, 0);
  b.splines.pop();
  b.source.stage = "footpaths";
  b.edges.pop();
  b.input.recipe.generated.sites.push({ center: [3, 0], coreRadius: 10, settlement: "town", dwellings: 1, program: [] });
  assert.equal(trailFlights(b.result())[0]!.style, "stone");
});
