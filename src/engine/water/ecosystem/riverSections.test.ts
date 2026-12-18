import assert from "node:assert/strict";
import { test } from "vitest";
import type { ForgeLandscapeSpline } from "../../terrain/landscape.ts";
import { RIVER_FALL_RUNOUT } from "../riverFalls.ts";
import { buildRiverWaterRibbon, type BuildRiverWaterRibbonOptions, type RiverWaterRibbonData } from "../riverRibbon.ts";
import { RiverSurfaceQuery } from "../riverSurface.ts";
import { riverFlow, riverInnerBank, riverSections, riverShoreSegments, RiverShoreKind } from "./riverSections.ts";

type Station = [x: number, y: number, z: number, halfWidth: number];
function channel(line: Station[], heightAt: (x: number, z: number) => number | null,
  options: Partial<BuildRiverWaterRibbonOptions> = {}, smooth = false, breakAt = -1) {
  const spline: ForgeLandscapeSpline = {
    id: "sections", smooth,
    points: line.map(([x, y, z, width], i) => ({ id: String(i), position: [x, y, z], width, falloff: 0 })),
    segments: line.slice(1).map((_, i) => ({ id: "s" + i, startPointId: String(i), endPointId: String(i + 1) }))
      .filter((_, i) => i + 1 !== breakAt),
  };
  return buildRiverWaterRibbon(spline, { surfaceLevel: line[0]![1], widthScale: 1, sampleSpacing: 1, heightAt, ...options });
}

function near(actual: number, expected: number) {
  assert.ok(Math.abs(actual - expected) < 1e-5, `${actual} != ${expected}`);
}

function segments(ribbon: RiverWaterRibbonData) {
  const { positions, kinds } = riverShoreSegments(ribbon);
  assert.equal(positions.length, 6 * kinds.length);
  return Array.from(kinds, (kind, i) => ({
    kind, a: Array.from(positions.slice(6 * i, 6 * i + 3)), b: Array.from(positions.slice(6 * i + 3, 6 * i + 6)),
  }));
}

test("sloping, widening reach measures both banks and local level in metres with even and odd row widths", () => {
  for (const width of [5, 5.5]) {
    const ribbon = channel([[-12, 10, -4, 3], [12, 3, -4, width]],
      (x, z) => 10 - (x + 12) * 7 / 24 + Math.abs(z + 4) - (1.5 + (x + 12) / 12), { normalTileLength: 7.25 });
    const rows = riverSections(ribbon);
    for (const station of [5, 20]) {
      const { center, spans, distance } = rows[station]!;
      near(distance, station);
      near(center[0], -12 + station * 24 / 25);
      near(center[1], 10 - station * 7 / 25);
      near(center[2], -4);
      assert.equal(spans.length, 1);
      near(spans[0]!.left, -1.5 - station * 2 / 25);
      near(spans[0]!.right, 1.5 + station * 2 / 25);
      assert.equal(spans[0]!.leftEnd, "shore");
      assert.equal(spans[0]!.rightEnd, "shore");
    }
    for (const { a, b, kind } of segments(ribbon)) {
      if (kind === RiverShoreKind.end) continue;
      assert.equal(kind, RiverShoreKind.shore);
      for (const [x, y, z] of [a, b]) {
        near(y!, 10 - (x! + 12) * 7 / 24);
        near(Math.abs(z! + 4), 1.5 + (x! + 12) / 12);
      }
    }
  }
});

const straight: Station[] = [[0, 2, 0, 4], [20, 2, 0, 4]];
test("a V bed clips between samples and exactly on zero vertices, with water on the right", () => {
  for (const depth of [2, 2.35]) {
    const ribbon = channel(straight, (_, z) => 2 - depth + Math.abs(z));
    const span = riverSections(ribbon)[10]!.spans[0]!;
    near(span.left, -depth);
    near(span.right, depth);
    near(span.maxDepth, depth);
    let length = 0;
    for (const { kind, a, b } of segments(ribbon)) {
      if (kind === RiverShoreKind.end) continue;
      assert.equal(kind, RiverShoreKind.shore);
      near(Math.abs(a[2]!), depth);
      near(b[2]!, a[2]!);
      assert.ok((b[0]! - a[0]!) * a[2]! < 0);
      length += Math.abs(b[0]! - a[0]!);
    }
    near(length, 40);
  }
});

test("touching zero on an interior edge with water on both sides creates no duplicate shoreline", () => {
  const ribbon = channel(straight, (_, z) => z === 0 ? 2 : 0);
  const edges = segments(ribbon);
  assert.equal(edges.length, 56);
  assert.ok(edges.every(e => e.kind === RiverShoreKind.end || e.kind === RiverShoreKind.ribbon));
});

test("a dry bar splits spans, a missing strip ends them at the last supported edge", () => {
  for (const missing of [false, true]) {
    const ribbon = channel(straight, (_, z) => z === 0 ? (missing ? null : 4) : 0);
    const spans = riverSections(ribbon)[7]!.spans;
    const end = missing ? "unknown" : "shore", offset = missing ? 1 : 0.5;
    assert.deepEqual(spans, [
      { left: -4, right: -offset, leftEnd: "ribbon", rightEnd: end, maxDepth: 2 },
      { left: offset, right: 4, leftEnd: end, rightEnd: "ribbon", maxDepth: 2 },
    ]);
  }
});

test("a dry sill has shores but missing terrain leaves open unknown edges", () => {
  const ribbon = channel(straight, x => x >= 14 && x <= 17 ? null : x >= 4 && x <= 7 ? 4 : 0);
  const rows = riverSections(ribbon);
  for (const i of [5, 15]) assert.deepEqual(rows[i]!.spans, []);
  const edges = segments(ribbon);
  for (const x of [3.5, 7.5, 13, 18]) {
    const cuts = edges.filter(({ a, b }) => a[0] === x && b[0] === x);
    assert.ok(cuts.length);
    assert.ok(cuts.every(({ kind }) => kind === (x < 10 ? RiverShoreKind.shore : RiverShoreKind.unknown)));
  }
});

test("a fully submerged ribbon has only two lateral edges and two open ends, no internal seams", () => {
  const ribbon = channel(straight, () => -5);
  assert.deepEqual(riverSections(ribbon)[4]!.spans,
    [{ left: -4, right: 4, leftEnd: "ribbon", rightEnd: "ribbon", maxDepth: 7 }]);
  const edges = segments(ribbon);
  assert.equal(edges.length, 56);
  for (const { kind, a, b } of edges) {
    assert.equal(kind, a[0] === b[0] ? RiverShoreKind.end : RiverShoreKind.ribbon);
    if (kind === RiverShoreKind.end) assert.ok(a[0] === 0 || a[0] === 20);
    else assert.equal(Math.abs(a[2]!), 4);
  }
});

test("flow normalizes the downstream tangent and applies the authored profile once to sections and raw hits", () => {
  for (const [x, z] of [[1, 0], [-1, 0], [0, 1], [0, -1]] as const) {
    const ribbon = channel([[0, 2, 0, 3], [x * 8, 2, z * 8, 3]], () => 0,
      { segmentProfiles: [{ splineSegmentRef: "s0", flowSpeedMultiplier: 1.5 }] });
    const hit = new RiverSurfaceQuery(ribbon.surface).sampleAt(x * 4, z * 4)!;
    for (const sample of [hit, riverSections(ribbon)[4]!]) {
      assert.deepEqual(riverFlow(sample, 3), { speed: 4.5, direction: [x, z] });
      assert.deepEqual(riverFlow(sample, 0), { speed: 0, direction: null });
    }
  }
  assert.deepEqual(riverFlow({ flowX: 0, flowZ: 0, multiplier: 1 }, 2), { speed: 2, direction: null });
  assert.deepEqual(riverFlow({ flowX: 0.3, flowZ: 0.4, multiplier: 1 }, 2).direction, [0.6, 0.8]);
});

test("mirroring swaps S turns and reversing keeps the geometric inner bank on the same world side", () => {
  for (const sign of [1, -1]) for (const reverse of [false, true]) {
    const line: Station[] = [[0, 2, 0, 2], [16, 2, sign * 6, 2], [32, 2, -sign * 6, 2], [48, 2, 0, 2]];
    const rows = riverSections(channel(reverse ? line.reverse() : line, () => 0, {}, true));
    for (const x of [16, 32]) {
      const row = rows.find(r => Math.abs(r.center[0] - x) < 1e-6)!;
      const inner = riverInnerBank(row);
      assert.equal(Math.sign(row.flow[0] * inner), x === 16 ? -sign : sign);
      assert.equal(riverInnerBank(row, 1), 0);
    }
  }
});

test("bend curvature uses metres even on short chains with uneven spacing", () => {
  const line: Station[] = [[0, 2, 0, 2], [3, 2, 0, 2], [3, 2, 0.1, 2], [3, 2, 3, 2]];
  for (const sampleSpacing of [0.2, 2]) {
    const ribbon = channel(line, () => 0, { sampleSpacing });
    const turn = riverSections(ribbon).find(r => r.distance === 3)!;
    near(turn.curvature, Math.SQRT2 / 3);
    near(riverSections(ribbon, { curvatureWindow: 2 })[turn.row]!.curvature, Math.SQRT2);
  }
});

test("separate straight chains reset distance and curvature and have independent open ends", () => {
  const ribbon = channel([[0, 2, 0, 2], [4, 2, 0, 2], [5, 1, 0, 2], [5, 1, -3, 2]], () => 0, {}, false, 2);
  const rows = riverSections(ribbon);
  assert.equal(rows.length, 9);
  assert.deepEqual(rows.map(r => r.distance), [0, 1, 2, 3, 4, 0, 1, 2, 3]);
  assert.equal(rows[5]!.chain, 1);
  assert.equal(rows[5]!.row, 0);
  assert.ok(rows.every(r => r.curvature === 0 && riverInnerBank(r) === 0));
  assert.equal(segments(ribbon).filter(e => e.kind === RiverShoreKind.end).length, 16);
});

test("a squeezed sheet uses the query film and excludes exactly the lip through the run-out", () => {
  const ribbon = channel([[0, 10, 0, 4.5], [20, 10, 0, 4.5], [24, 2, 0, 4.5], [35, 2, 0, 4.5]],
    (x, z) => x < 20 && (z < -1.5 || z > 2.5) ? 12 : x <= 20 ? 8 : x < 26 ? 3 : 0,
    { falls: { width: 1 }, normalTileLength: 9.3 });
  const rows = riverSections(ribbon), end = 24 + RIVER_FALL_RUNOUT;
  for (const { center: [x, y, z], spans, fall } of rows) {
    near(z, 0);
    assert.equal(fall, x >= 20 && x < end);
    if (x > 20 && x < 24) {
      near(y, 3.1);
      near(spans[0]!.maxDepth, 0.1);
      near(spans[0]!.left, -1.5);
      near(spans[0]!.right, 2.5);
    }
  }
  const foot = rows.find(r => r.center[0] === 24)!;
  near(foot.center[1], 3.12);
  near(rows.at(-1)!.distance - foot.distance, 11);
  near(rows[20]!.distance, 20);
  let film = false;
  for (const { kind, a, b } of segments(ribbon)) {
    const x = (a[0]! + b[0]!) / 2;
    assert.equal(kind === RiverShoreKind.fall, x >= 20 && x < end);
    if (x > 21 && x < 23) {
      near(a[1]!, 3.1);
      near(b[1]!, 3.1);
      film = true;
    }
  }
  assert.ok(film);
});

test("a closed wet region joins bit-exactly into one oriented loop through vertices and triangle interiors", () => {
  const ribbon = channel(straight, (x, z) => 2 + (x - 10) ** 2 / 4 + z * z - 9);
  const edges = segments(ribbon);
  assert.deepEqual(segments(ribbon), edges);
  const next = new Map<string, string>();
  for (const { a, b, kind } of edges) {
    assert.equal(kind, RiverShoreKind.shore);
    assert.notDeepEqual(a, b);
    assert.ok(!next.has(a.join()));
    next.set(a.join(), b.join());
  }
  const start = edges[0]!.a.join();
  let current = start;
  do {
    const end = next.get(current);
    assert.ok(end);
    next.delete(current);
    current = end;
  } while (current !== start);
  assert.equal(next.size, 0);
});

test("a run-out ending between rows splits the boundary at the metre limit", () => {
  const ribbon = channel([[0, 8, 0, 3], [2, 2, 0, 3], [12.5, 2, 0, 3]], () => 0, { falls: { width: 1 } });
  const end = 2 + RIVER_FALL_RUNOUT;
  const rows = riverSections(ribbon);
  assert.ok(rows.every(r => r.fall === (r.center[0] < end)));
  assert.ok(rows.every(r => Math.abs(r.center[0] - end) > 1e-5));
  const edges = segments(ribbon);
  assert.ok(edges.some(e => e.a[0] === end));
  for (const { kind, a, b } of edges) {
    if (kind === RiverShoreKind.fall) assert.ok(Math.max(a[0]!, b[0]!) <= end);
    else assert.ok(Math.min(a[0]!, b[0]!) >= end);
  }
});
