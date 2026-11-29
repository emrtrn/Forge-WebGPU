import assert from "node:assert/strict";
import { test } from "vitest";
import {
  INTERACTION_MAX_ANGLE,
  rankInteractionCandidates,
  type InteractionCandidate,
  type InteractionViewer,
} from "./interactionTarget.ts";

type ActorId = InteractionCandidate["actor"];

const actorA = "actor_a" as ActorId;
const actorB = "actor_b" as ActorId;
const actorC = "actor_c" as ActorId;
const viewer: InteractionViewer = { origin: [0, 0, 0], forward: [0, 0, -1] };

test("ranks the candidate in front and rejects a nearer one behind", () => {
  const ranked = rankInteractionCandidates(viewer, [
    { actor: actorA, position: [0, 0, 1], distance: 3 },
    { actor: actorB, position: [0, 0, -2], distance: 3 },
  ]);

  assert.deepEqual(ranked, [{ actor: actorB, angle: 0, distance: 2 }]);
});

test("ranks a smaller angle first even when the candidate is farther away", () => {
  const ranked = rankInteractionCandidates(viewer, [
    { actor: actorA, position: [1, 0, -1], distance: 5 },
    { actor: actorB, position: [0, 0, -4], distance: 5 },
  ]);

  assert.deepEqual(ranked.map(({ actor }) => actor), [actorB, actorA]);
});

test("breaks ties by distance and then by input order", () => {
  const ranked = rankInteractionCandidates(viewer, [
    { actor: actorA, position: [0, 0, -3], distance: 4 },
    { actor: actorC, position: [0, 1, -1], distance: 4 },
    { actor: actorB, position: [0, -1, -1], distance: 4 },
  ]);

  assert.deepEqual(ranked.map(({ actor }) => actor), [actorC, actorB, actorA]);
});

test("uses the ranking tolerance for angle and distance ties", () => {
  const tinyAngle = 5e-10;
  const ranked = rankInteractionCandidates(viewer, [
    { actor: actorC, position: [0, 0, -2], distance: 3 },
    { actor: actorB, position: [Math.sin(tinyAngle), 0, -Math.cos(tinyAngle)], distance: 3 },
    { actor: actorA, position: [0, 0, -(1 - 5e-10)], distance: 3 },
  ]);

  assert.deepEqual(ranked.map(({ actor }) => actor), [actorB, actorA, actorC]);
});

test("uses each candidate's own 3D reach and includes the reach boundary", () => {
  const ranked = rankInteractionCandidates({ ...viewer, origin: [1, 1, 1] }, [
    { actor: actorA, position: [1, 2.2, 0.1], distance: 1 },
    { actor: actorB, position: [1, 1, -0.5], distance: 2 },
    { actor: actorC, position: [1, 1, -0.5], distance: 1.5 },
  ]);

  assert.deepEqual(ranked, [
    { actor: actorB, angle: 0, distance: 1.5 },
    { actor: actorC, angle: 0, distance: 1.5 },
  ]);
});

test("accepts zero reach only at the origin", () => {
  const ranked = rankInteractionCandidates(viewer, [
    { actor: actorA, position: [0, 0, 0], distance: 0 },
    { actor: actorB, position: [0, 1e-10, 0], distance: 0 },
  ]);

  assert.deepEqual(ranked, [{ actor: actorA, angle: 0, distance: 0 }]);
});

test("includes exactly 60 degrees and rejects 61 degrees", () => {
  const boundary = Math.PI / 3;
  const outside = 61 * Math.PI / 180;
  const ranked = rankInteractionCandidates(viewer, [
    { actor: actorA, position: [Math.sin(boundary), 0, -Math.cos(boundary)], distance: 2 },
    { actor: actorB, position: [Math.sin(outside), 0, -Math.cos(outside)], distance: 2 },
  ]);

  assert.equal(INTERACTION_MAX_ANGLE, boundary);
  assert.deepEqual(ranked.map(({ actor }) => actor), [actorA]);
  assert.ok(Math.abs(ranked[0]!.angle - boundary) <= 1e-9);
});

test("ignores the forward vector's length and Y component", () => {
  const candidates: InteractionCandidate[] = [
    { actor: actorA, position: [1, 3, -2], distance: 4 },
    { actor: actorB, position: [0, 0, -1], distance: 4 },
  ];
  const expected = rankInteractionCandidates(viewer, candidates);

  assert.deepEqual(rankInteractionCandidates({ ...viewer, forward: [0, -5, -2] }, candidates), expected);
  assert.deepEqual(rankInteractionCandidates({ ...viewer, forward: [0, 0, -Number.MAX_VALUE] }, candidates), expected);
});

test("gives all reachable targets zero angle when looking straight down", () => {
  const ranked = rankInteractionCandidates({ ...viewer, forward: [0, -1, 0] }, [
    { actor: actorA, position: [0, 0, -2], distance: 2 },
    { actor: actorB, position: [0, 0, 1], distance: 2 },
  ]);

  assert.deepEqual(ranked, [
    { actor: actorB, angle: 0, distance: 1 },
    { actor: actorA, angle: 0, distance: 2 },
  ]);
});

test("gives a target directly above the origin zero angle", () => {
  const ranked = rankInteractionCandidates(viewer, [
    { actor: actorA, position: [0, 2, 0], distance: 2 },
  ]);

  assert.deepEqual(ranked, [{ actor: actorA, angle: 0, distance: 2 }]);
});

test("rejects non-finite positions and non-finite or negative reach", () => {
  const ranked = rankInteractionCandidates(viewer, [
    { actor: actorA, position: [NaN, 0, -1], distance: 2 },
    { actor: actorA, position: [0, Infinity, -1], distance: 2 },
    { actor: actorA, position: [0, 0, -1], distance: NaN },
    { actor: actorA, position: [0, 0, -1], distance: -1 },
    { actor: actorA, position: [0, 0, -1], distance: Infinity },
    { actor: actorB, position: [0, 0, -1], distance: 2 },
  ]);

  assert.deepEqual(ranked, [{ actor: actorB, angle: 0, distance: 1 }]);
});

test("accepts iterables, leaves inputs untouched, and returns fresh arrays", () => {
  const frozenViewer = Object.freeze({
    origin: Object.freeze([0, 0, 0] as const),
    forward: Object.freeze([0, 0, -1] as const),
  });
  const candidates = Object.freeze([
    Object.freeze({ actor: actorA, position: Object.freeze([1, 0, -2] as const), distance: 3 }),
    Object.freeze({ actor: actorB, position: Object.freeze([0, 0, -1] as const), distance: 3 }),
  ]);
  const ranked = rankInteractionCandidates(frozenViewer, candidates.values());
  const reranked = rankInteractionCandidates(frozenViewer, candidates);
  const empty = rankInteractionCandidates(frozenViewer, []);

  assert.deepEqual(ranked.map(({ actor }) => actor), [actorB, actorA]);
  assert.deepEqual(reranked, ranked);
  assert.notEqual(reranked, ranked);
  assert.deepEqual(empty, []);
  assert.notEqual(rankInteractionCandidates(frozenViewer, []), empty);
});
