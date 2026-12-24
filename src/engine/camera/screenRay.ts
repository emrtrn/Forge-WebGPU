// Between the game view and the world, for the cursor: a view point is 0..1
// from the view's top-left, as `InputService.pointerPosition` gives it.

import type { Vec2, Vec3 } from "../../core/index.ts";
import { add, normalize, rotate, scale } from "../math/affine.ts";
import type { RuntimeCameraPose, ScreenRay } from "./worldCamera.ts";

const halfHeight = (pose: RuntimeCameraPose): number => Math.tan((pose.fov * Math.PI) / 360);

/** The ray from the camera through a view point. `aspect` is the view's width over its height. */
export function screenRay(pose: RuntimeCameraPose, aspect: number, [x, y]: Readonly<Vec2>): ScreenRay {
  const half = halfHeight(pose);
  return {
    origin: [...pose.position],
    direction: normalize(rotate(pose.quaternion, [(2 * x - 1) * half * aspect, (1 - 2 * y) * half, -1])),
  };
}

/** Where a world point is in the view (outside 0..1 when out of sight); null behind the camera. */
export function screenPoint(pose: RuntimeCameraPose, aspect: number, position: Readonly<Vec3>): Vec2 | null {
  const [qx, qy, qz, qw] = pose.quaternion;
  const [x, y, z] = rotate([-qx, -qy, -qz, qw], add(position, scale(pose.position, -1)));
  if (z > -1e-6) return null;
  const half = halfHeight(pose) * -z;
  return [0.5 + x / (2 * half * aspect), 0.5 - y / (2 * half)];
}
