import assert from "node:assert/strict";
import { test } from "vitest";
import { IDENTITY_QUAT, rotate } from "../math/affine.ts";
import { cameraPlanarPan, forwardFromLookAngles } from "./cameraControl.ts";
import { clampPitch, headingYaw, lookQuaternion, orbitPosition, planarMove, wrapAngle } from "./orbitCamera.ts";

function assertClose(actual: number, expected: number): void {
  assert.ok(Math.abs(actual - expected) <= 1e-9, `Expected ${actual} to be within 1e-9 of ${expected}`);
}

test("lookQuaternion gives the identity at zero yaw and pitch", () => {
  const [x, y, z, w] = lookQuaternion({ yaw: 0, pitch: 0 });
  assertClose(x, 0);
  assertClose(y, 0);
  assertClose(z, 0);
  assertClose(w, 1);
});

test("lookQuaternion is unit length and matches the camera forward convention", () => {
  for (const angles of [
    { yaw: 0, pitch: 0 },
    { yaw: Math.PI / 2, pitch: 0 },
    { yaw: -0.73, pitch: 1.14 },
    { yaw: 2.37, pitch: -0.51 },
    { yaw: 7.41, pitch: 0.29 },
  ]) {
    const rotation = lookQuaternion(angles);
    assertClose(Math.hypot(...rotation), 1);
    const [x, y, z] = rotate(rotation, [0, 0, -1]);
    const expected = forwardFromLookAngles(angles);
    assertClose(x, expected.x);
    assertClose(y, expected.y);
    assertClose(z, expected.z);
  }
});

test("headingYaw recovers wrapped yaw across the supported pitch examples", () => {
  for (const yaw of [-7.1, -1.4, 0, 0.8, 5.6]) {
    for (const pitch of [-1.2, 0, 1.2]) {
      const heading = headingYaw(lookQuaternion({ yaw, pitch }), [0, 0, -1]);
      assert.ok(heading !== null);
      assertClose(heading, wrapAngle(yaw));
    }
  }
});

test("headingYaw returns null for a downward heading and accepts local +Z forward", () => {
  const down = lookQuaternion({ yaw: 0.8, pitch: -Math.PI / 2 });
  assert.equal(headingYaw(down, [0, 0, -1]), null);
  assert.equal(headingYaw(IDENTITY_QUAT, [0.0009, -1, 0]), null);
  assertClose(headingYaw(IDENTITY_QUAT, [0.001, -1, 0]) ?? NaN, -Math.PI / 2);
  assertClose(Math.abs(headingYaw(IDENTITY_QUAT, [0, 0, 1]) ?? NaN), Math.PI);
});

test("wrapAngle wraps positive and negative odd multiples of pi", () => {
  assertClose(wrapAngle(3 * Math.PI), Math.PI);
  assertClose(wrapAngle(-3 * Math.PI), -Math.PI);
  assertClose(wrapAngle(0), 0);
});

test("clampPitch clamps to the range, using the midpoint for an inverted range", () => {
  assertClose(clampPitch(0.3, -0.5, 1), 0.3);
  assertClose(clampPitch(-0.8, -0.5, 1), -0.5);
  assertClose(clampPitch(1.2, -0.5, 1), 1);
  assertClose(clampPitch(0.2, 1, -0.5), 0.25);
  assertClose(clampPitch(NaN, -0.5, 1), 0);
  assertClose(clampPitch(NaN, 0.2, 1), 0.2);
  assertClose(clampPitch(Infinity, -1, -0.2), -0.2);
});

test("planarMove uses camera-relative axes and preserves input magnitude", () => {
  for (const [yaw, forward, right, expectedX, expectedZ] of [
    [0, 1, 0, 0, -1],
    [0, 0, 1, 1, 0],
    [Math.PI / 2, 1, 0, -1, 0],
    [0, 1, 1, 1, -1],
  ] as const) {
    const { x, z } = planarMove(yaw, forward, right);
    assertClose(x, expectedX);
    assertClose(z, expectedZ);
  }
});

test("planarMove agrees with the direction of a diagonal camera pan", () => {
  const input = { forward: true, back: false, left: false, right: true };
  for (const yaw of [0, Math.PI / 2, -0.87, 2.45]) {
    const facing = forwardFromLookAngles({ yaw, pitch: 0.4 });
    const { dx, dz } = cameraPlanarPan(facing.x, facing.z, input, 1, 1);
    const { x, z } = planarMove(yaw, 1, 1);
    const panLength = Math.hypot(dx, dz);
    const moveLength = Math.hypot(x, z);
    assertClose(x / moveLength, dx / panLength);
    assertClose(z / moveLength, dz / panLength);
  }
});

test("orbitPosition offsets the camera along local +Z and raises it for a down tilt", () => {
  const pivot = [3, -2, 5] as const;
  const distance = 4;
  const [x, y, z] = orbitPosition(pivot, IDENTITY_QUAT, distance);
  assertClose(x, 3);
  assertClose(y, -2);
  assertClose(z, 9);

  const [pitchedX, pitchedY, pitchedZ] = orbitPosition(pivot, lookQuaternion({ yaw: 0, pitch: -0.3 }), distance);
  assert.ok(pitchedY > pivot[1]);
  assertClose(Math.hypot(pitchedX - pivot[0], pitchedY - pivot[1], pitchedZ - pivot[2]), distance);
});
