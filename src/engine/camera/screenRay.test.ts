import { expect, test } from "vitest";
import { add, scale } from "../math/affine.ts";
import { lookQuaternion } from "./orbitCamera.ts";
import { screenPoint, screenRay } from "./screenRay.ts";

const pose = { position: [3, 20, 15] as const, quaternion: lookQuaternion({ yaw: 0.4, pitch: -0.9 }), fov: 44 };

test("the middle of the view looks along the camera, and up is up", () => {
  const level = { position: [0, 0, 0] as const, quaternion: [0, 0, 0, 1] as const, fov: 90 };
  expect(screenRay(level, 2, [0.5, 0.5]).direction.map((v) => v + 0)).toEqual([0, 0, -1]);
  const [x, y, z] = screenRay(level, 2, [1, 0]).direction;
  expect([x / -z, y / -z]).toEqual([expect.closeTo(2), expect.closeTo(1)]);
});

test("a point on the ray through a view point is seen at that view point", () => {
  for (const at of [[0.5, 0.5], [0.1, 0.9], [0.83, 0.2]] as const) {
    const ray = screenRay(pose, 16 / 9, at);
    const seen = screenPoint(pose, 16 / 9, add(ray.origin, scale(ray.direction, 27)))!;
    expect(seen[0]).toBeCloseTo(at[0]);
    expect(seen[1]).toBeCloseTo(at[1]);
  }
});

test("a point behind the camera is nowhere in the view", () => {
  const { origin, direction } = screenRay(pose, 1, [0.5, 0.5]);
  expect(screenPoint(pose, 1, add(origin, scale(direction, -5)))).toBeNull();
});
