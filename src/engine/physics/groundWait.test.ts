// A dynamic body that waits for the ground under it (plan phase 8g, the K-180
// spawn): it holds still until a static collider is under every probe, then falls.
import assert from "node:assert/strict";
import { test } from "vitest";
import type { Vec3 } from "../../core/index.ts";
import { PhysicsSubsystem } from "./physicsSubsystem.ts";
import type { PhysicsBody } from "./physicsTypes.ts";

const SLICE = 1 / 60;

const box = (id: string, position: Vec3, size: Vec3, isStatic: boolean): PhysicsBody => ({
  id,
  transform: { position, rotation: [0, 0, 0], scale: [1, 1, 1] },
  collider: { shape: "box", size, isStatic, isSensor: false, ...(isStatic ? {} : { simulatePhysics: true }) },
});

async function world() {
  const physics = new PhysicsSubsystem({ backend: "rapier" });
  physics.setGravity([0, -9.81, 0]);
  // Poses are synced only with a sink.
  physics.setTransformSink(() => {});
  physics.replaceBodies([box("crate", [0, 2, 0], [1, 1, 1], false)]);
  const warn = console.warn;
  console.warn = () => {};
  try {
    await physics.init();
  } finally {
    console.warn = warn;
  }
  let frame = 0;
  const tick = (seconds: number): void => {
    for (let index = 0; index < Math.round(seconds / SLICE); index += 1) {
      frame += 1;
      physics.update({ deltaSeconds: SLICE, elapsedSeconds: frame * SLICE, frame });
    }
  };
  const height = (): number => physics.simulatedTransform("crate")?.position[1] ?? NaN;
  return { physics, tick, height };
}

test("a body waiting for the ground holds still until the ground streams in, then lands on it", async () => {
  const { physics, tick, height } = await world();
  physics.waitForGround("crate");
  tick(1);
  assert.ok(Math.abs(height() - 2) < 1e-6, `held at 2, got ${height()}`);
  assert.equal(physics.isWaitingForGround("crate"), true);
  physics.addBodies([box("ground", [0, -0.5, 0], [20, 1, 20], true)]);
  tick(SLICE);
  assert.equal(physics.isWaitingForGround("crate"), false);
  tick(2);
  assert.ok(Math.abs(height() - 0.5) < 0.05, `rests on the ground, got ${height()}`);
});

test("every probe needs ground under it", async () => {
  const { physics, tick, height } = await world();
  physics.waitForGround("crate", [[-3, 0, 0], [3, 0, 0]]);
  // Ground under the left probe only, like one terrain tile of two.
  physics.addBodies([box("left", [-5, -0.5, 0], [6, 1, 6], true)]);
  tick(0.5);
  assert.equal(physics.isWaitingForGround("crate"), true);
  assert.ok(Math.abs(height() - 2) < 1e-6);
  physics.addBodies([box("right", [5, -0.5, 0], [6, 1, 6], true)]);
  tick(SLICE);
  assert.equal(physics.isWaitingForGround("crate"), false);
});
