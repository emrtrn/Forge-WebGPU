import assert from "node:assert/strict";
import { test } from "vitest";
import type { Vec3 } from "../../core/index.ts";
import { crossingSpans, roadMarkingAt, roadMarkings, type RoadMarkingRoad } from "./roadMarkings.ts";
import { pathSegmentLengths } from "./roadPath.ts";

const rules = { centre: "dashed", edges: true } as const;

function road(points: readonly Vec3[], options: Partial<Omit<RoadMarkingRoad, "path">> = {}): RoadMarkingRoad {
  const path = pathSegmentLengths(points);
  return { path, from: 0, to: path.total, closed: false, joined: [false, false], openings: [], ...options };
}

function between(from: Vec3, to: Vec3, steps: number): Vec3[] {
  return Array.from({ length: steps + 1 }, (_, i) => [
    from[0] + (to[0] - from[0]) * i / steps,
    from[1] + (to[1] - from[1]) * i / steps,
    from[2] + (to[2] - from[2]) * i / steps,
  ]);
}

function arc(x: number, z: number, radius: number, from: number, to: number, steps: number): Vec3[] {
  return Array.from({ length: steps + 1 }, (_, i) => {
    const angle = from + (to - from) * i / steps;
    return [x + radius * Math.cos(angle), 0, z + radius * Math.sin(angle)];
  });
}

function tightTurn(): Vec3[] {
  const bend = arc(0, 35, 35, -Math.PI / 2, 0, 28);
  return [
    ...between([-80, 0, 0], bend[0]!, 40),
    ...bend.slice(1),
    ...between(bend.at(-1)!, [35, 0, 115], 40).slice(1),
  ];
}

test("a left mouth protects the centre and interrupts only the left edge", () => {
  const main = road(between([0, 0, 0], [72, 96, 0], 48), { openings: [{ from: 50, to: 60, side: -1 }] });
  const markings = roadMarkings(main, rules);
  assert.deepEqual(markings, {
    centre: [{ from: 0, to: 30, kind: "dashed" }, { from: 30, to: 80, kind: "solid" }, { from: 80, to: 120, kind: "dashed" }],
    left: [{ from: 0, to: 49.7 }, { from: 60.3, to: 120 }],
    right: [{ from: 0, to: 120 }],
  });
  assert.deepEqual(roadMarkingAt(markings, 30), { centre: 2, left: 1, right: 1 });
  assert.deepEqual(roadMarkingAt(markings, 55), { centre: 2, left: 0, right: 1 });
  assert.deepEqual(roadMarkingAt(markings, 80), { centre: 1, left: 1, right: 1 });
  assert.deepEqual(roadMarkingAt(markings, 120), { centre: 1, left: 1, right: 1 });
  assert.deepEqual(roadMarkingAt(markings, 120.001), { centre: 0, left: 0, right: 0 });
});

test("joined ends get solid approaches and setbacks while open ends stay painted", () => {
  const points = between([0, 0, 0], [140, 0, 0], 70);
  const clipped = { from: 10, to: 130 };
  const start = roadMarkings(road(points, { ...clipped, joined: [true, false] }), rules);
  const end = roadMarkings(road(points, { ...clipped, joined: [false, true] }), rules);
  assert.deepEqual(start.centre, [{ from: 11, to: 40, kind: "solid" }, { from: 40, to: 130, kind: "dashed" }]);
  assert.deepEqual(end.centre, [{ from: 10, to: 100, kind: "dashed" }, { from: 100, to: 129, kind: "solid" }]);
  assert.deepEqual(start.left, [{ from: 11, to: 130 }]);
  assert.deepEqual(end.right, [{ from: 10, to: 129 }]);
  assert.deepEqual(roadMarkingAt(end, 130), { centre: 0, left: 0, right: 0 });
});

test("nearby mouths share a solid centre approach and overlapping edge cuts are clipped", () => {
  const points = between([0, 0, 0], [170, 0, 0], 85);
  const main = road(points, { openings: [{ from: 90, to: 95, side: -1 }, { from: 30, to: 35, side: -1 }] });
  assert.deepEqual(roadMarkings(main, rules).centre, [
    { from: 0, to: 10, kind: "dashed" }, { from: 10, to: 115, kind: "solid" }, { from: 115, to: 170, kind: "dashed" },
  ]);
  const clipped = road(points, {
    from: 30, to: 60,
    openings: [{ from: 39, to: 60.5, side: 1 }, { from: 29, to: 35, side: 1 }, { from: 34, to: 37, side: 1 }],
  });
  assert.deepEqual(roadMarkings(clipped, { centre: "none", edges: true }), {
    centre: [], left: [{ from: 30, to: 60 }], right: [],
  });
});

test("a tight bend gets one solid span that reaches the straights on both sides", () => {
  const main = road(tightTurn());
  const { centre } = roadMarkings(main, rules);
  assert.deepEqual(centre.map(({ kind }) => kind), ["dashed", "solid", "dashed"]);
  const solid = centre[1]!;
  const bendEnd = main.to - 80;
  assert.ok(solid.from > 50 && solid.from < 75);
  assert.ok(solid.to > bendEnd + 5 && solid.to < bendEnd + 30);
  assert.equal(centre[0]!.to, solid.from);
  assert.equal(centre[2]!.from, solid.to);
});

test("a gentle 300 m radius or one sharp sample kink leaves the centre dashed", () => {
  const gentle = road(arc(0, 0, 300, 0, 1, 100));
  const kink = road([
    ...between([-80, 0, 0], [0, 0, 0], 40),
    ...between([0, 0, 0], [0, 0, 80], 40),
  ]);
  for (const main of [gentle, kink]) {
    assert.deepEqual(roadMarkings(main, rules).centre, [{ from: 0, to: main.to, kind: "dashed" }]);
  }
});

test("two centimetres of point noise preserves the marking pattern", () => {
  const points = tightTurn();
  const main = road(points);
  const noisy = road(points.map(([x, y, z], i) => [x + 0.02 * Math.sin(i * 17), y, z + 0.02 * Math.cos(i * 17)]));
  const cleanSpans = roadMarkings(main, rules).centre;
  const noisySpans = roadMarkings(noisy, rules).centre;
  assert.deepEqual(noisySpans.map(({ kind }) => kind), cleanSpans.map(({ kind }) => kind));
  for (const [i, span] of noisySpans.entries()) {
    assert.ok(Math.abs(span.from - cleanSpans[i]!.from) < 0.2);
    assert.ok(Math.abs(span.to - cleanSpans[i]!.to) < 0.2);
  }
});

test("a closed road carries bend paint and edge setbacks across the seam", () => {
  const finish = arc(150, 0, 35, -Math.PI / 2, 0, 28);
  const start = arc(150, 0, 35, 0, Math.PI / 2, 28);
  const left = arc(0, 0, 35, Math.PI / 2, 3 * Math.PI / 2, 56);
  const main = road([
    ...start,
    ...between(start.at(-1)!, left[0]!, 75).slice(1),
    ...left.slice(1),
    ...between(left.at(-1)!, finish[0]!, 75).slice(1),
    ...finish.slice(1),
  ], { closed: true });
  const markings = roadMarkings(main, rules);
  assert.deepEqual(roadMarkingAt(markings, 0), { centre: 2, left: 1, right: 1 });
  assert.deepEqual(roadMarkingAt(markings, main.to), { centre: 2, left: 1, right: 1 });
  assert.equal(roadMarkingAt(markings, 100).centre, 1);

  const mouth = roadMarkings({ ...main, openings: [{ from: main.to - 0.1, to: main.to + 5, side: 1 }] }, rules);
  assert.deepEqual(roadMarkingAt(mouth, 0), { centre: 2, left: 1, right: 0 });
  assert.deepEqual(roadMarkingAt(mouth, main.to), { centre: 2, left: 1, right: 0 });
  assert.equal(roadMarkingAt(mouth, 5.4).right, 1);
});

test("short stretches are measured through the seam of a ring", () => {
  const points = arc(0, 0, 300, 0, 2 * Math.PI, 960);
  points[points.length - 1] = points[0]!;
  const ring = road(points, { closed: true });
  const markings = roadMarkings({
    ...ring,
    openings: [{ from: ring.to - 38, to: ring.to - 30, side: -1 }, { from: 30, to: 38, side: 1 }],
  }, rules);
  assert.equal(roadMarkingAt(markings, 0).centre, 2);
  assert.equal(roadMarkingAt(markings, ring.to).centre, 2);
  assert.equal(roadMarkingAt(markings, ring.to / 2).centre, 1);

  const edges = roadMarkings({
    ...ring,
    openings: [{ from: 2, to: ring.to - 2, side: -1 }],
  }, { centre: "none", edges: true });
  assert.equal(edges.left.length, 2);
  assert.equal(roadMarkingAt(edges, 0).left, 1);
  assert.equal(roadMarkingAt(edges, ring.to).left, 1);
});

test("short, empty and repeated-point runs have usable spans", () => {
  const bend = road(arc(0, 0, 25, 0, 0.6, 10));
  assert.deepEqual(roadMarkings(bend, rules).centre, [{ from: 0, to: bend.to, kind: "solid" }]);
  assert.deepEqual(roadMarkings({ ...bend, to: 10 }, rules).centre, [{ from: 0, to: 10, kind: "dashed" }]);
  assert.deepEqual(roadMarkings({ ...bend, to: 10, joined: [true, false] }, rules).centre, [{ from: 1, to: 10, kind: "solid" }]);

  const short = road([[0, 0, 0], [0, 0, 0], [2, 0, 0], [2, 0, 0]]);
  assert.deepEqual(roadMarkings(short, { centre: "solid", edges: true }), {
    centre: [{ from: 0, to: 2, kind: "solid" }], left: [], right: [],
  });
  const empty = { centre: [], left: [], right: [] };
  assert.deepEqual(roadMarkings({ ...short, joined: [true, true] }, rules), empty);
  assert.deepEqual(roadMarkings({ ...short, from: 2, to: 1 }, rules), empty);
  assert.deepEqual(roadMarkings(road([[1, 2, 3], [1, 2, 3]]), rules), empty);
  const long = road([[0, 0, 0], [0, 0, 0], [40, 0, 0], [40, 0, 0]]);
  assert.deepEqual(roadMarkings(long, { centre: "dashed", edges: false }).centre, [{ from: 0, to: 40, kind: "dashed" }]);
});

test("a crossing cuts every line half a metre back, without restarting dashes", () => {
  const main = road([[0, 0, 0], [40, 0, 0]], { crossings: [{ from: 10.25, to: 13.25 }] });
  const marks = roadMarkings(main, rules);
  const spans = [{ from: 0, to: 9.75 }, { from: 13.75, to: 40 }];
  assert.deepEqual(marks.crossings, main.crossings);
  assert.deepEqual(marks.centre, spans.map((span) => ({ ...span, kind: "dashed" })));
  assert.deepEqual(marks.left, spans);
  assert.deepEqual(marks.right, spans);
});

test("only whole crossings clear of ends, mouths, bays and decks survive", () => {
  const main = road([[0, 0, 0], [80, 0, 0]], {
    from: 3, to: 77, openings: [{ from: 15, to: 20, side: 1 }],
    crossings: [3.9, 13, 20, 25, 35, 50, 74].map((from) => ({ from, to: from + 3 })),
  });
  assert.deepEqual(crossingSpans(main, [{ from: 36, to: 41 }], (start, end) => start < 51 && end > 50),
    [{ from: 25, to: 28 }]);
});

test("adjacent crossings keep their paint separate even when their setbacks meet", () => {
  const main = road([[0, 0, 0], [30, 0, 0]], { crossings: [{ from: 8, to: 11 }, { from: 11.75, to: 15 }] });
  const marks = roadMarkings(main, rules);
  assert.deepEqual(marks.crossings, main.crossings);
  assert.deepEqual(marks.left, [{ from: 0, to: 7.5 }, { from: 15.5, to: 30 }]);
});
