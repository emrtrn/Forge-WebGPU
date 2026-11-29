// The spring arm's wall probe (Forge springArmCamera): a sphere swept from the
// pivot along the arm; the camera stops just short of the first camera-blocking
// hit. The camera service's follow mode and the gameplay controllers share it.

import type { ActorId, Vec3 } from "../../core/index.ts";
import { add, scale } from "../math/affine.ts";
import type { PhysicsService } from "../physics/physicsService.ts";

const WALL_GAP = 0.015;

/** The camera position `length` along `direction` from `pivot`, pulled in at camera-blocking geometry. */
export function springArmPosition(
  physics: PhysicsService | undefined,
  pivot: Readonly<Vec3>,
  direction: Readonly<Vec3>,
  length: number,
  probeRadius: number,
  ignore: readonly ActorId[],
): Vec3 {
  const hit = length > 0 ? physics?.castShape({
    origin: [pivot[0], pivot[1], pivot[2]], direction: [direction[0], direction[1], direction[2]], distance: length,
    shape: { kind: "sphere", radius: probeRadius },
  }, { ignore: [...ignore], channel: "camera" }) : null;
  return add(pivot, scale(direction, hit ? Math.max(0, hit.distance - WALL_GAP) : length));
}
