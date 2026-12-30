import assert from "node:assert/strict";
import { test } from "vitest";
import { roadSnowOffset } from "../environment/snowSurface.ts";
import { createRoadTops, roadSnowLift, type RoadHit } from "./roadTops.ts";

test("road tops take the highest upward triangle across chunks in world coordinates", () => {
  const face = (y: number, down = false) => ({
    positions: new Float32Array([-1, y, -1, -1, y + 2, 3, 3, y, -1]),
    indices: new Uint32Array(down ? [0, 2, 1] : [0, 1, 2]),
  });
  const tops = createRoadTops([face(2), face(1), face(3, true)], [4000, 10, -50]);
  assert.equal(tops.topAt(4000, -50), 12.5);
  assert.equal(tops.topAt(4001, -49), 13); // diagonal
  assert.equal(tops.topAt(4002, -48), null);
  assert.equal(tops.topAt(3998, -50), null);
  assert.equal(tops.intersects(4000, -50, 4001, -49), true);
});

test("only the highest triangle supplies the frame, including traffic variation along an edge", () => {
  const face = (top: number, profile: number) => ({
    profile, positions: new Float32Array([0, top, 0, 0, top, 4, 4, top, 0]), indices: new Uint32Array([0, 1, 2]),
    uv: new Float32Array([-2, 8, -2, 12, 2, 8]), use: new Float32Array([1, 0, 1, 1, 1, .5]),
  });
  const tops = createRoadTops([face(2, 1), face(1, 2)], [0, 0, 0]);
  const hit = { strip: false };
  assert.equal(tops.topAt(1, 1), 2);
  assert.equal(tops.topAt(1, 1, hit), 2);
  assert.deepEqual(hit, { strip: false, profile: 1, across: -1, along: 9, traffic: .375, churn: 0, framed: true });
  const edge = tops.edgeAt(-.5, 3, 1, 1.5)!;
  assert.equal(edge.traffic, .75);
  assert.equal(edge.along, 11);
  assert.equal(edge.profile, 1);
});

test("the 20 cm stone sill keeps its transposed frame as the mouth fades into the side road", () => {
  const surface = (from: number, to: number, frame: number, traffic: number) => ({
    profile: 1, positions: new Float32Array([-3, 0, from, -3, 0, to, 3, 0, from, 3, 0, to]),
    indices: new Uint32Array([0, 1, 2, 2, 1, 3]),
    uv: new Float32Array([from, -3, to, -3, from, 3, to, 3]),
    use: new Float32Array(Array(4).fill([frame, traffic]).flat()),
  });
  const tops = createRoadTops([surface(-3, 0, 0, .9), surface(0, .2, 2, .2), surface(.2, 3, 1, .2)], [0, 0, 0]);
  const hit: RoadHit = { strip: false };
  tops.topAt(.75, .1, hit);
  assert.equal(hit.framed, true);
  assert.ok(Math.abs(hit.across! - .75) < 1e-5);
  assert.ok(Math.abs(hit.along! - .1) < 1e-5);
  assert.ok(hit.churn! > .98 && hit.traffic! > .88);
});

test("open ground inside a chunk's bounds holds no road", () => {
  const tops = createRoadTops([{
    positions: new Float32Array([0, 0, 0, 0, 0, 2, 2, 0, 0, 30, 0, 30, 30, 0, 28, 28, 0, 30]), indices: new Uint32Array([0, 1, 2, 3, 4, 5]),
  }], [0, 0, 0]);
  assert.equal(tops.intersects(1, 1, 12, 12), true);
  assert.equal(tops.intersects(10, 10, 12, 12), false);
});

test("the edge beside a road is the closest one, across chunks and their 32 m cells", () => {
  const strip = (minX: number, maxX: number, y: number) => ({
    positions: new Float32Array([minX, y, -40, minX, y, 40, maxX, y, -40, maxX, y, 40]), indices: new Uint32Array([0, 1, 2, 2, 1, 3]),
  });
  const tops = createRoadTops([strip(-4, 0, 1), strip(33, 36, 2)], [100, 10, 0]);
  assert.deepEqual(tops.edgeAt(100.5, 3, 1), { x: 100, z: 3, top: 11, distance: .5 });
  assert.deepEqual(tops.edgeAt(131.8, 3, 1.5), { x: 133, z: 3, top: 12, distance: 133 - 131.8 });
  assert.equal(tops.edgeAt(101.1, 3, 1), null);
  assert.equal(tops.edgeAt(100.5, 3, 1, 11.1), null);
  assert.ok(Math.abs(tops.edgeAt(100.3, 40.4, 1)!.distance - .5) < 1e-9); // corner
});

test("ground snow tolerates a shallow overlap and excludes decks and contacts on another level", () => {
  assert.equal(roadSnowLift(0.3, 0), 0.3);
  assert.equal(roadSnowLift(-0.02, 0), 0);
  assert.equal(roadSnowLift(-0.04, 0), null);
  assert.equal(roadSnowLift(0.31, 0, 0.31), null);
  assert.equal(roadSnowLift(0.12, 0, 3), null);
  assert.equal(roadSnowOffset(.12, 0), 0);
  assert.ok(Math.abs(roadSnowOffset(.12, .015) - .11) < 1e-9);
  assert.equal(roadSnowOffset(.12, .03), .12);
  assert.ok(Math.abs(roadSnowOffset(.02, .03, .12) - .08) < 1e-9);
  assert.ok(Math.abs(roadSnowOffset(.02, .1, .12) - .14) < 1e-9);
});
