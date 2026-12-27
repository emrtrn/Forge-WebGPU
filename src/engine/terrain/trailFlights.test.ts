import assert from "node:assert/strict";
import { test } from "vitest";
import { buildSteps, stepRisers } from "../procgen/structures/steps.ts";
import type { WorldTerrainSpline } from "./terrainTypes.ts";
import { splineToPolyline } from "./landscape.ts";
import { splitLandscapeSplineSegment, NO_ACTIVE_SPLINE } from "./landscapeSplineEdit.ts";
import { normalizeTerrainSplines } from "./terrainSplineData.ts";
import { trailFlights } from "./trailFlights.ts";

function stairs(): WorldTerrainSpline {
  return { id: "trail", coordinateSpace: "world", smooth: true,
    points: [
      { id: "high", position: [0, 5, 4], width: 2, falloff: 1 },
      { id: "low", position: [0, 3, 0], width: 1.6, falloff: 1 },
      { id: "turn", position: [2, 3, 0], width: 1.6, falloff: 1 },
    ],
    segments: [
      { id: "a", startPointId: "high", endPointId: "low", steps: { style: "stone" } },
      { id: "b", startPointId: "low", endPointId: "turn" },
    ] };
}

test("a flight saves, splits on its chord and gives each half its own style record", () => {
  const s = stairs();
  assert.deepEqual(normalizeTerrainSplines(JSON.parse(JSON.stringify([s]))), [s]);
  const split = splitLandscapeSplineSegment([s], { ...NO_ACTIVE_SPLINE, splineId: s.id }, "a");
  assert.ok(split.ok);
  const road = split.splines[0]!;
  assert.deepEqual(road.points[1]!.position, [0, 4, 2]);
  assert.equal(trailFlights(road).length, 2);
  road.segments[0]!.steps!.style = "timber";
  assert.equal(road.segments[1]!.steps!.style, "stone");
  assert.deepEqual(normalizeTerrainSplines([road]), [road]);
  assert.throws(() => normalizeTerrainSplines([{ ...s, segments: [{ ...s.segments[0], steps: { style: "steel" } }] }]), /steps/);
});

test("the low tread precedes the ramp and the entire tread surface clears it", () => {
  for (const style of ["stone", "timber"] as const) for (const rise of [0.45, 2, 2.64]) {
    const s = stairs();
    s.points[0]!.position[1] = 3 + rise;
    s.segments[0]!.steps = { style };
    const [flight] = trailFlights(s);
    assert.ok(flight);
    assert.equal(flight.width, 1.8);
    assert.equal(flight.style, style);
    assert.equal(flight.from[2], -4 / stepRisers(rise));
    const ground = (_x: number, z: number) => 3 + Math.max(0, z) * rise / 4;
    for (const sub of splineToPolyline(s)) if (sub.segment.steps) {
      for (const [x, y, z] of [sub.start.position, sub.end.position]) assert.ok(Math.abs(ground(x, z) - y) < 1e-7);
    }
    // On each flat top the greatest intrusion is at its uphill edge.
    for (const seed of [1, 3, 9, 41]) {
      const mesh = buildSteps(flight, { style, seed, ground });
      assert.equal(mesh.treads, stepRisers(rise) + 1);
      for (let i = 0; i < mesh.treads; i++) {
        const front = mesh.collision.points[i * 24 + 2]!, back = mesh.collision.points[i * 24 + 14]!;
        assert.ok(back - front >= 0.24 - 1e-7);
      }
      for (const { positions, normals } of mesh.parts) for (let i = 0; i < positions.length; i += 3) {
        if (normals[i + 1]! > 0.999) assert.ok(ground(positions[i]!, positions[i + 2]!) - positions[i + 1]! <= 0.01);
      }
    }
  }
});
