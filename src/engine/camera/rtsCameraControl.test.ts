// Ported from Forge WebGL tests/engine/rtsCameraGameMode.test.ts @ forge-webgl-final (04b5fb23): the pure camera
// checks (A), unchanged; the session checks (B) drive Forge's Three.js Game Mode and stay behind (plan S11).
import assert from "node:assert/strict";
import { test } from "vitest";
import { wheelNotches } from "../input/wheelNotches.ts";
import {
  combinePanIntent,
  DEFAULT_RTS_CAMERA_SETTINGS,
  edgePanIntent,
  groundFocusFromCamera,
  keyPanIntent,
  panSpeedForDistance,
  rtsCameraPosition,
  rtsPanStep,
  zoomDistance,
} from "./rtsCameraControl.ts";

const check = test;

check("rts camera: the screen-edge band ramps in, and an off-canvas pointer stops the pan", () => {
  const margin = 0.1;
  assert.deepEqual(edgePanIntent(null, margin), { forward: 0, right: 0 });
  // Dead centre: nothing.
  assert.deepEqual(edgePanIntent({ x: 0.5, y: 0.5 }, margin), { forward: 0, right: 0 });
  // Top edge pushes the focus away from the camera; bottom pulls it back.
  assert.equal(edgePanIntent({ x: 0.5, y: 0 }, margin).forward, 1);
  assert.equal(edgePanIntent({ x: 0.5, y: 1 }, margin).forward, -1);
  // Right edge pushes screen-right, left edge screen-left.
  assert.equal(edgePanIntent({ x: 1, y: 0.5 }, margin).right, 1);
  assert.equal(edgePanIntent({ x: 0, y: 0.5 }, margin).right, -1);
  // Half a band in is half the push, not a switch.
  assert.ok(Math.abs(edgePanIntent({ x: 0.5, y: 0.05 }, margin).forward - 0.5) < 1e-9);
  // Outside the canvas saturates rather than overshooting.
  assert.equal(edgePanIntent({ x: 0.5, y: -0.4 }, margin).forward, 1);
  // A zero margin disables edge panning entirely.
  assert.deepEqual(edgePanIntent({ x: 0, y: 0 }, 0), { forward: 0, right: 0 });
});

check("rts camera: keys and the edge band add up, but never past full speed", () => {
  const keys = keyPanIntent({ forward: true, back: false, left: false, right: true });
  assert.deepEqual(keys, { forward: 1, right: 1 });
  assert.deepEqual(keyPanIntent({ forward: true, back: true, left: true, right: true }), {
    forward: 0,
    right: 0,
  });
  // Holding W while the cursor also sits on the top edge is still one unit.
  const combined = combinePanIntent(keys, { forward: 1, right: 0 });
  assert.deepEqual(combined, { forward: 1, right: 1 });
  // Opposing sources cancel.
  assert.deepEqual(combinePanIntent(keys, { forward: -1, right: -1 }), {
    forward: 0,
    right: 0,
  });
});

check("rts camera: panning follows the heading and diagonals are not faster", () => {
  // Yaw 0 looks toward -z, so "forward" moves the focus along -z at exactly speed*dt.
  const straight = rtsPanStep({ forward: 1, right: 0 }, 0, 10, 0.5);
  assert.ok(Math.abs(straight.dx) < 1e-9);
  assert.ok(Math.abs(straight.dz - -5) < 1e-9);
  // Screen-right is world +x at yaw 0.
  const right = rtsPanStep({ forward: 0, right: 1 }, 0, 10, 0.5);
  assert.ok(Math.abs(right.dx - 5) < 1e-9);
  assert.ok(Math.abs(right.dz) < 1e-9);
  // A corner push covers the same ground per second as a straight one.
  const diagonal = rtsPanStep({ forward: 1, right: 1 }, 0, 10, 0.5);
  assert.ok(Math.abs(Math.hypot(diagonal.dx, diagonal.dz) - 5) < 1e-9);
  // A 90 degree heading turns "forward" into world -x.
  const turned = rtsPanStep({ forward: 1, right: 0 }, 90, 10, 0.5);
  assert.ok(Math.abs(turned.dx - -5) < 1e-9);
  assert.ok(Math.abs(turned.dz) < 1e-9);
  // Degenerate inputs never move the focus.
  assert.deepEqual(rtsPanStep({ forward: 0, right: 0 }, 0, 10, 0.5), { dx: 0, dz: 0 });
  assert.deepEqual(rtsPanStep({ forward: 1, right: 0 }, 0, 10, 0), { dx: 0, dz: 0 });
});

check("rts camera: zoom stays inside its range and drives the pan speed", () => {
  const settings = DEFAULT_RTS_CAMERA_SETTINGS;
  const start = 30;
  // Scrolling away zooms out, scrolling toward zooms in.
  assert.ok(zoomDistance(start, 1, settings) > start);
  assert.ok(zoomDistance(start, -1, settings) < start);
  // Neither direction can leave the authored range, however hard it is spun.
  assert.equal(zoomDistance(start, 100, settings), settings.maxDistance);
  assert.equal(zoomDistance(start, -100, settings), settings.minDistance);
  // One notch is the same proportion close up and far out.
  const nearRatio = zoomDistance(15, 1, settings) / 15;
  const farRatio = zoomDistance(30, 1, settings) / 30;
  assert.ok(Math.abs(nearRatio - farRatio) < 1e-9);
  // Zoomed out pans faster; the ends are exactly the authored speeds.
  assert.equal(panSpeedForDistance(settings, settings.minDistance), settings.panSpeedNear);
  assert.equal(panSpeedForDistance(settings, settings.maxDistance), settings.panSpeedFar);
  assert.ok(
    panSpeedForDistance(settings, 30) > panSpeedForDistance(settings, 15),
    "pan speed must grow with the zoom distance",
  );
  // Out-of-range distances clamp instead of extrapolating.
  assert.equal(panSpeedForDistance(settings, 1e6), settings.panSpeedFar);
});

check("rts camera: the camera sits behind and above its focus, and reads the ground back", () => {
  const settings = DEFAULT_RTS_CAMERA_SETTINGS;
  const focus = { x: 4, y: 0, z: -6 };
  const distance = 25;
  const position = rtsCameraPosition(focus, distance, settings);
  // Exactly `distance` away from the focus, and above it.
  const away = Math.hypot(position.x - focus.x, position.y - focus.y, position.z - focus.z);
  assert.ok(Math.abs(away - distance) < 1e-9);
  assert.ok(position.y > focus.y);
  // At yaw 0 the camera sits on +z of its focus (it looks toward -z).
  assert.ok(Math.abs(position.x - focus.x) < 1e-9);
  assert.ok(position.z > focus.z);

  // Looking from there back down recovers the same ground point.
  const forward = {
    x: focus.x - position.x,
    y: focus.y - position.y,
    z: focus.z - position.z,
  };
  const ground = groundFocusFromCamera(position, forward);
  assert.ok(ground);
  assert.ok(Math.abs(ground.x - focus.x) < 1e-9);
  assert.ok(Math.abs(ground.z - focus.z) < 1e-9);
  // A camera that looks up or along the plane has no ground focus at all.
  assert.equal(groundFocusFromCamera(position, { x: 0, y: 1, z: -1 }), null);
  assert.equal(groundFocusFromCamera(position, { x: 0, y: 0, z: -1 }), null);
});

check("rts camera: wheel deltas normalize to notches whatever the browser reports", () => {
  // Pixel mode (0), line mode (1), page mode (2) — one notch each.
  assert.equal(wheelNotches(100, 0), 1);
  assert.equal(wheelNotches(3, 1), 1);
  assert.equal(wheelNotches(1, 2), 1);
  assert.equal(wheelNotches(-100, 0), -1);
  assert.equal(wheelNotches(0, 0), 0);
  assert.equal(wheelNotches(Number.NaN, 0), 0);
  // A coarse trackpad flick cannot jump the whole zoom range in one event.
  assert.equal(wheelNotches(100000, 0), 3);
  assert.equal(wheelNotches(-100000, 0), -3);
});

