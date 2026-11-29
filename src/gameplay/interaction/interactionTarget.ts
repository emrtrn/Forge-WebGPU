// Interaction candidate ranking (plan Faz 6 S1): which interactable the possessed
// pawn would use. Pure; the forge.interaction subsystem adds the line-of-sight ray.

import type { ActorId, Vec3 } from "../../core/index.ts";

/** Half the camera's horizontal cone an interactable must be in: 60 degrees. */
export const INTERACTION_MAX_ANGLE = Math.PI / 3;

const MIN_HORIZONTAL_LENGTH = 1e-6;
const RANK_TOLERANCE = 1e-9;

export interface InteractionCandidate {
  readonly actor: ActorId;
  /** World position of the interactable actor. */
  readonly position: Readonly<Vec3>;
  /** The actor's own reach, metres (forge.interaction `distance`). */
  readonly distance: number;
}

export interface InteractionViewer {
  /** Where reach is measured from (the pawn's chest). */
  readonly origin: Readonly<Vec3>;
  /** Camera forward; only its horizontal (X, Z) part is used. Any length. */
  readonly forward: Readonly<Vec3>;
}

/** A candidate that passed reach and angle, with what it was ranked by. */
export interface RankedInteraction {
  readonly actor: ActorId;
  readonly angle: number; // radians, horizontal, in [0, PI]
  readonly distance: number; // 3D metres from origin
}

/**
 * Candidates within their own reach and within INTERACTION_MAX_ANGLE of the
 * horizontal camera forward, best first: smaller angle, then nearer, then the
 * input order. The caller tests line of sight in this order and takes the first clear one.
 */
export function rankInteractionCandidates(
  viewer: InteractionViewer,
  candidates: Iterable<InteractionCandidate>,
): RankedInteraction[] {
  const [originX, originY, originZ] = viewer.origin;
  const [forwardX, , forwardZ] = viewer.forward;
  const hasHeading = Math.hypot(forwardX, forwardZ) >= MIN_HORIZONTAL_LENGTH;
  const ranked: RankedInteraction[] = [];

  for (const candidate of candidates) {
    const dx = candidate.position[0] - originX;
    const dy = candidate.position[1] - originY;
    const dz = candidate.position[2] - originZ;
    const distance = Math.hypot(dx, dy, dz);
    if (!Number.isFinite(candidate.distance) || !(distance <= candidate.distance)) continue;

    const horizontalDistance = Math.hypot(dx, dz);
    let angle = 0;
    if (hasHeading && horizontalDistance >= MIN_HORIZONTAL_LENGTH) {
      const targetX = dx / horizontalDistance;
      const targetZ = dz / horizontalDistance;
      const cross = forwardX * targetZ - forwardZ * targetX;
      const dot = forwardX * targetX + forwardZ * targetZ;
      angle = Math.atan2(Math.abs(cross), dot);
    }
    if (!(angle <= INTERACTION_MAX_ANGLE + RANK_TOLERANCE)) continue;

    ranked.push({ actor: candidate.actor, angle, distance });
  }

  return ranked.sort((a, b) => {
    const angleDifference = a.angle - b.angle;
    if (Math.abs(angleDifference) > RANK_TOLERANCE) return angleDifference;
    const distanceDifference = a.distance - b.distance;
    return Math.abs(distanceDifference) > RANK_TOLERANCE ? distanceDifference : 0;
  });
}
