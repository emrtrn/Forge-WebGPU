// PRE A2. Control sections for habitat sampling. Coordinates are metres in XZ, +Y up.
import assert from "node:assert/strict";
import { test } from "vitest";
import type { Vec3 } from "../../../core/index.ts";
import type { ForgeLandscapeSpline } from "../../terrain/landscape.ts";
import { puddleBedHeight } from "../../terrain/puddleBed.ts";
import { worldTerrainActorPosition } from "../../terrain/worldTerrainActor.ts";
import { bridgeRoute } from "../../worldbuilder/bridges.ts";
import { LakeSurfaceQuery } from "../lakeInteraction.ts";
import { createLakeFixture } from "../lakeTestFixture.ts";
import { buildOceanCoverage, sampleOceanCoverage } from "../oceanCoverage.ts";
import { buildRiverWaterRibbon } from "../riverRibbon.ts";
import { RiverSurfaceQuery } from "../riverSurface.ts";
import { buildLakeGeometry, prepareLakeSnapshot } from "../terrainLakeWater.ts";

type Section = [x: number, y: number, z: number, halfWidth: number];
function channel(line: Section[], bed: (x: number, z: number) => number | null,
  origin: Vec3 = [0, 0, 0], smooth = false) {
  const spline: ForgeLandscapeSpline = {
    id: "control", smooth,
    points: line.map(([x, y, z, width], i) => ({ id: String(i), position: [x, y, z], width, falloff: 0 })),
    segments: line.slice(1).map((_, i) => ({ id: "s" + i, startPointId: String(i), endPointId: String(i + 1) })),
  };
  const ribbon = buildRiverWaterRibbon(spline, { surfaceLevel: line[0]![1], widthScale: 1, sampleSpacing: 1,
    falls: { width: 1 }, heightAt: bed });
  return new RiverSurfaceQuery(ribbon.surface, origin);
}

test("the downstream right bank reverses with the course, while the bed stays in place", () => {
  const line: Section[] = [[0, 10, 0, 4], [24, 10, 0, 4]];
  const bed = (_: number, z: number) => 8 + Math.abs(z);
  for (const direction of [1, -1]) {
    const river = channel(direction === 1 ? line : [...line].reverse(), bed);
    const right = river.sampleAt(12, direction)!; // +X looks to +Z on the right.
    assert.equal(right.flowX, direction);
    assert.equal(right.depth, 1);
    assert.equal(river.depthAt(12, -direction), 1);
    for (const z of [-3, -2, 2, 3]) assert.equal(river.depthAt(12, z), null);
  }
});

test("sloping, widening reach over translated terrain retains local levels across a real tile seam", () => {
  const { def, tiles } = createLakeFixture([-164, 37, -264]);
  const origin = worldTerrainActorPosition(def);
  const bed = puddleBedHeight(def, tiles);
  const river = channel([[-10, 4, -12, 1], [10, 2, -12, 5]],
    (x, z) => bed(x + origin[0], z + origin[2])! - origin[1], origin);
  for (const x of [-105, -100.01, -100, -99.99, -95]) {
    const hit = river.sampleAt(x, -212)!;
    assert.ok(Math.abs(hit.level - (40 - (x + 100) / 10)) < 1e-6);
    assert.ok(Math.abs(hit.level - hit.depth - 37) < 1e-6);
  }
  assert.equal(river.depthAt(-105, -209), null);
  assert.ok(river.depthAt(-95, -209));
});

test("a dry sill and a missing strip both interrupt water, only the former has ground", () => {
  const bed = (x: number) => x >= 14 && x <= 17 ? null : x >= 4 && x <= 7 ? 3 : 0;
  const river = channel([[0, 2, 0, 3], [20, 2, 0, 3]], bed);
  assert.equal(bed(5), 3);
  assert.equal(bed(15), null);
  for (const x of [5, 15]) assert.equal(river.sampleAt(x, 0), null);
  for (const x of [2, 10, 19]) assert.equal(river.depthAt(x, 0), 2);
});

test("S bends mirror the tangent and keep the channel continuous", () => {
  for (const sign of [1, -1]) {
    const river = channel([[0, 2, 0, 2], [16, 2, sign * 6, 2], [32, 2, -sign * 6, 2], [48, 2, 0, 2]], () => 0, undefined, true);
    for (const [x, z, turn] of [[8, 4, 1], [24, 0, -1], [40, -4, 1]] as const) {
      const hit = river.sampleAt(x, z * sign)!;
      assert.ok(hit.flowX > 0 && hit.flowZ * sign * turn > 0);
      assert.equal(river.depthAt(x, z * sign + 4), null);
    }
  }
});

test("close opposing branches keep a dry divider and independent levels", () => {
  const a = channel([[0, 2, 0, 2], [20, 2, 0, 2]], () => 0);
  const b = channel([[20, 3, 5, 2], [0, 3, 8, 2]], () => 0);
  for (const river of [a, b]) assert.equal(river.sampleAt(19, 2.5), null);
  assert.equal(a.sampleAt(19, 0)?.level, 2);
  assert.equal(b.sampleAt(19, 5)?.level, 3);
  assert.ok(b.sampleAt(19, 5)!.flowX < 0);
});

test("protect the entire bridge span, including the dry approaches and the water below", () => {
  const bed = (_: number, z: number) => Math.abs(z) < 3 ? 0 : 3;
  const river = channel([[-20, 2, 0, 4], [20, 2, 0, 4]], bed);
  const { points, spans } = bridgeRoute([[0, -40], [0, 40]], [{ points: [[-20, 0], [20, 0]], halfWidth: 3 }], bed, "PRE");
  assert.equal(spans.length, 1);
  const span = spans[0]!;
  assert.ok(span.height > river.sampleAt(0, 0)!.level);
  assert.ok(points[span.start]![1] < -3 && points[span.start + 1]![1] > 3);
});

test("flag shared lake inlet samples for exclusion, including equal-level overlap", async () => {
  const fixture = createLakeFixture();
  const lake = new LakeSurfaceQuery(await buildLakeGeometry(await prepareLakeSnapshot(fixture, fixture.lake)));
  const bed = puddleBedHeight(fixture.def, fixture.tiles);
  const river = channel([[-38, 16, -12, 2], [-26, 12, -12, 2], [-20, 12, -12, 2]], bed);
  assert.equal(lake.depthAt(-34, -12), null);
  assert.ok(river.depthAt(-34, -12));
  assert.equal(river.depthAt(-23, -12), 2);
  assert.equal(lake.depthAt(-23, -12), 2);
  assert.equal(river.depthAt(-16, -12), null);
  assert.equal(lake.depthAt(-16, -12), 2);
});

test("Coast inlet belongs to the live river, ocean resumes outside and after removal", () => {
  const river = channel([[12, 0, 8, 2], [2, 0, 8, 2]], () => -2);
  const ocean = buildOceanCoverage({ bounds: { min: [0, 0], max: [16, 16] }, openEdges: ["west"], surfaceLevel: 0,
    offshoreDepth: 20, offshorePolicy: "connectedBoundary", inlets: ["control"] }, 1, () => -2,
  [{ start: [12, 8], end: [2, 8], width: 2 }]);
  assert.equal(river.depthAt(6, 8), 2);
  assert.equal(sampleOceanCoverage(ocean, 6, 8).status, "dry");
  assert.equal(river.depthAt(6, 11), null);
  assert.equal(sampleOceanCoverage(ocean, 6, 11).status, "wet");
  ocean.inlets = [];
  assert.equal(sampleOceanCoverage(ocean, 6, 8).status, "wet");
});
