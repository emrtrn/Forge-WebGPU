import { createServiceKey, type ActorId, type Vec3 } from "../../core/index.ts";
import type { CrowdAgentSettings } from "./navCrowd.ts";

export interface CrowdMotion {
  /** `blocked`: there is no way to the last goal. */
  readonly state: "idle" | "moving" | "blocked";
  /** Where it is sent; null when it stands. */
  readonly goal: Readonly<Vec3> | null;
  /** Metres a second. */
  readonly velocity: Readonly<Vec3>;
}

/** Walks actors with a `forge.crowdAgent` over the navigation mesh, around obstacles and each other. */
export interface CrowdService {
  /** Sends an actor to a point; false when it is not a crowd agent. */
  moveTo(actor: ActorId, goal: Readonly<Vec3>): boolean;
  stop(actor: ActorId): void;
  /** Settings for this run, over the component's own. */
  configure(actor: ActorId, settings: Partial<CrowdAgentSettings>): boolean;
  /** Null when the actor is not a crowd agent. */
  motion(actor: ActorId): CrowdMotion | null;
}

export const CrowdServiceKey = createServiceKey<CrowdService>("forge.crowd");
