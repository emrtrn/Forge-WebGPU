import type { ActorId, Vec3 } from "../../core/index.ts";
import type { PhysicsService } from "../physics/physicsService.ts";

const SKIN = 0.016;
const WALKABLE_NORMAL_Y = 0.65;

export interface CharacterCapsule {
  readonly radius: number;
  readonly height: number;
}

export function capsuleGrounded(physics: PhysicsService, actor: ActorId, feet: Readonly<Vec3>, capsule: CharacterCapsule): boolean {
  const { radius, height } = capsule;
  const halfHeight = Math.max(0, height / 2 - radius);
  const hit = physics.castShape({
    shape: { kind: "capsule", radius, halfHeight },
    direction: [0, -1, 0], distance: 3 * SKIN,
    origin: [feet[0], feet[1] + radius + halfHeight, feet[2]],
  }, { ignore: [actor], physicalChannel: "pawn" });
  return hit !== null && hit.normal[1] >= WALKABLE_NORMAL_Y;
}

/** Sweeps the capsule's upper hemisphere for standing up and jumping. */
export function capsuleRiseLimit(
  physics: PhysicsService, actor: ActorId, feet: Readonly<Vec3>, capsule: CharacterCapsule, rise: number,
): number | null {
  const { radius, height } = capsule;
  const hit = physics.castShape({
    shape: { kind: "sphere", radius },
    direction: [0, 1, 0], distance: rise + SKIN,
    origin: [feet[0], feet[1] + Math.max(radius, height - radius), feet[2]],
  }, { ignore: [actor], physicalChannel: "pawn" });
  return hit ? Math.max(0, hit.distance - SKIN) : null;
}
