import assert from "node:assert/strict";
import { test } from "vitest";
import type { Vec3 } from "../../core/index.ts";
import { resolveLandscapeSplineMeshChains, type LandscapeSplineMeshChain } from "./landscape.ts";
import { roundedRoadChain } from "./roadCentreline.ts";
import { buildRoadMeshes, type RoadMeshPart } from "./roadMesh.ts";
import type { WorldTerrainSpline } from "./terrainTypes.ts";
import { roadSection } from "../procgen/road/roadSection.ts";

/** A planned road: its points 8 m apart, turning 30 degrees at each, as World Builder writes it. */
function road(turns: number[], length = 8): WorldTerrainSpline {
  const points: Vec3[] = [[0, 0, 0]];
  let heading = 0;
  for (const turn of [0, ...turns]) {
    heading += (turn * Math.PI) / 180;
    const [x, , z] = points.at(-1)!;
    points.push([x + Math.sin(heading) * length, 0, z + Math.cos(heading) * length]);
  }
  return {
    id: "road", coordinateSpace: "world", smooth: true, smoothness: 0,
    points: points.map((position, i) => ({ id: String(i), position, width: 9, falloff: 3 })),
    segments: points.slice(1).map((_, i) => ({
      id: `s${i}`, startPointId: String(i), endPointId: String(i + 1), mesh: { enabled: true, assetId: "road", deform: true },
    })),
  };
}

const chainOf = (spline: WorldTerrainSpline): LandscapeSplineMeshChain => resolveLandscapeSplineMeshChains(spline, 32)[0]!;

/** An 8 m module, 5.6 m wide, a ring each metre. */
function module(): RoadMeshPart {
  const positions: number[] = [], indices: number[] = [];
  for (let ring = 0; ring <= 8; ring++) {
    positions.push(-2.8, 0, ring - 4, 2.8, 0, ring - 4);
    const a = ring * 2;
    if (ring < 8) indices.push(a, a + 2, a + 1, a + 1, a + 2, a + 3);
  }
  return { attributes: { position: { size: 3, values: Float32Array.from(positions) } }, indices: Uint32Array.from(indices) };
}

const section = roadSection({
  carriageway: { lanes: 1, laneWidth: 5.6, centre: 0, crown: 0, material: null }, left: [], right: [], mirror: true,
  edge: { width: 0.1, embed: 0.05, lift: 0 }, module: { length: 8, ringSpacing: 1 }, paintMargin: 0,
});

function foldedTriangles(spline: WorldTerrainSpline, roadModule: boolean): number {
  const source = { splines: [spline], normalAt: (): Vec3 => [0, 1, 0] };
  const { chunks, problems } = buildRoadMeshes(source, new Map([["road", { parts: [module()], ...(roadModule ? { roadModule: { section, partOf: [0] } } : {}) }]]), { cellSize: 512 });
  assert.deepEqual(problems, []);
  let folded = 0;
  for (const { attributes, indices } of chunks) {
    const p = attributes.position!.values;
    for (let i = 0; i < indices.length; i += 3) {
      const [a, b, c] = [indices[i]! * 3, indices[i + 1]! * 3, indices[i + 2]! * 3] as const;
      const up = (p[b + 2]! - p[a + 2]!) * (p[c]! - p[a]!) - (p[b]! - p[a]!) * (p[c + 2]! - p[a + 2]!);
      if (up <= 0) folded++;
    }
  }
  return folded;
}

test("a road module does not fold onto itself at a planned road's corners", () => {
  const turns = road([30, -30, 30, 30, 0, -25]);
  assert.ok(foldedTriangles(turns, false) > 0, "the fixture folds without rounding");
  assert.equal(foldedTriangles(turns, true), 0);
});

test("rounding keeps the ends, the segments' joints and straight roads, and stays near the planned line", () => {
  const chain = chainOf(road([30, 0, -30]));
  const rounded = roundedRoadChain(chain);
  assert.deepEqual(rounded.points[0], chain.points[0]);
  assert.deepEqual(rounded.points.at(-1), chain.points.at(-1));
  let distance = 0;
  for (const [i, segment] of rounded.segments.entries()) {
    assert.equal(segment.id, chain.segments[i]!.id);
    assert.equal(segment.distanceStart, distance);
    if (i) assert.deepEqual(segment.points[0], rounded.segments[i - 1]!.points.at(-1));
    distance = segment.distanceEnd;
  }
  assert.equal(rounded.totalLength, distance);
  const corner = chain.segments[0]!.points.at(-1)!, moved = rounded.segments[0]!.points.at(-1)!;
  const off = Math.hypot(moved[0] - corner[0], moved[2] - corner[2]);
  assert.ok(off > 0.2 && off < 0.5, `${off}`);
  for (const [x, , z] of roundedRoadChain(chainOf(road([0, 0]))).points) assert.ok(Math.abs(x) < 1e-9 && z >= 0 && z <= 24 + 1e-9);
});

test("a closed road rounds the corner at its first point too", () => {
  const square = road([]);
  const corners: Vec3[] = [[0, 0, 0], [0, 0, 20], [20, 0, 20], [20, 0, 0]];
  square.points = corners.map((position, i) => ({ id: String(i), position, width: 9, falloff: 3 }));
  square.segments = corners.map((_, i) => ({ ...square.segments[0]!, id: `s${i}`, startPointId: String(i), endPointId: String((i + 1) % 4) }));
  const rounded = roundedRoadChain(chainOf(square));
  const inset = corners.map(([x, , z]) => Math.min(...rounded.points.map((p) => Math.hypot(p[0] - x, p[2] - z))));
  for (const value of inset) assert.ok(Math.abs(value - inset[0]!) < 1e-6 && value > 0.5);
  assert.deepEqual(rounded.segments[0]!.points[0], rounded.segments.at(-1)!.points.at(-1));
});
