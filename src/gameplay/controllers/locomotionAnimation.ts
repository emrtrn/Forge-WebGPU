// Locomotion animation (plan S11): blends an actor's idle / walk / sprint clips
// by its measured horizontal speed, and plays the airborne clip while its
// character movement reports it off the ground. Whatever moves the actor (a
// controller, a path follower, a script) drives it the same way. The Starter
// TPS and samples/rts pilots did this in their own code.

import { createServiceKey, type ActorId, type SubsystemContext, type WorldActor } from "../../core/index.ts";
import { resolveBlendSpaceWeights, type AssetSkeletonBlendSpaceDef } from "../../engine/animation/blendSpace.ts";
import { SkeletalClipsKey } from "../../engine/animation/skeletalClips.ts";
import { CharacterMovementKey } from "../character/characterMovement.ts";

export interface LocomotionSettings {
  readonly mesh: string;
  readonly idleClip: string;
  readonly walkClip: string;
  readonly walkSpeed: number;
  readonly sprintClip: string;
  readonly sprintSpeed: number;
  readonly airborneClip: string;
  readonly smoothing: number;
}

/** Clips an actor walks with instead of its component's. "" as the sprint clip leaves it without one. */
export type LocomotionClips = Partial<Pick<LocomotionSettings, "idleClip" | "walkClip" | "sprintClip">>;

export interface LocomotionAnimationService {
  /**
   * Changes the clips of an actor's Locomotion Animation for this run (an actor
   * that carries something); what is left out stays the component's, and null
   * goes back to all of them.
   */
  setClips(actor: ActorId, clips: LocomotionClips | null): void;
}

export const LocomotionAnimationKey = createServiceKey<LocomotionAnimationService>("forge.locomotionAnimation");

/** The 1D blend space of these settings: idle at rest, walk, then sprint when it has a clip. */
export function locomotionBlendSpace(settings: LocomotionSettings): AssetSkeletonBlendSpaceDef {
  const samples = [{ clip: settings.idleClip, x: 0 }, { clip: settings.walkClip, x: settings.walkSpeed }];
  if (settings.sprintClip && settings.sprintSpeed > settings.walkSpeed) samples.push({ clip: settings.sprintClip, x: settings.sprintSpeed });
  return { name: "Locomotion", type: "1d", axisX: { name: "Speed", min: 0, max: samples.at(-1)!.x }, samples };
}

interface Tracked {
  readonly settings: LocomotionSettings;
  readonly space: AssetSkeletonBlendSpaceDef;
  x: number;
  z: number;
  speed: number;
  airborne: boolean;
  shown: number;
}

export function createLocomotionAnimation(world: SubsystemContext, find: (actor: WorldActor) => LocomotionSettings | undefined) {
  const tracked = new Map<ActorId, Tracked>();
  const changedClips = new Map<ActorId, LocomotionClips>();
  const track = (actor: WorldActor) => {
    const own = find(actor);
    const settings = own && { ...own, ...changedClips.get(actor.id) };
    const previous = tracked.get(actor.id);
    if (!settings) {
      if (previous) stop(actor.id, previous);
      return;
    }
    if (previous && JSON.stringify(previous.settings) === JSON.stringify(settings)) return;
    tracked.set(actor.id, {
      settings, space: locomotionBlendSpace(settings), x: actor.transform.p[0], z: actor.transform.p[2],
      speed: previous?.speed ?? 0, airborne: false, shown: Number.NaN,
    });
  };
  const stop = (id: ActorId, entry: Tracked) => {
    tracked.delete(id);
    if (world.actor(id)) world.services.get(SkeletalClipsKey)?.play(id, entry.settings.mesh, null);
  };
  return {
    setClips(id: ActorId, clips: LocomotionClips | null) {
      if (clips) changedClips.set(id, clips);
      else changedClips.delete(id);
      const actor = world.actor(id);
      if (actor) track(actor);
    },
    added(actors: readonly WorldActor[]) { for (const actor of actors) track(actor); },
    changed(actors: readonly WorldActor[]) { for (const actor of actors) track(actor); },
    removed(actors: readonly { readonly id: ActorId }[]) {
      for (const { id } of actors) {
        tracked.delete(id);
        changedClips.delete(id);
      }
    },
    tick(dt: number) {
      if (!(dt > 0)) return;
      const clips = world.services.get(SkeletalClipsKey);
      const movement = world.services.get(CharacterMovementKey);
      for (const [id, entry] of tracked) {
        const actor = world.actor(id);
        if (!actor || !clips) continue;
        const [x, , z] = actor.transform.p;
        const measured = Math.hypot(x - entry.x, z - entry.z) / dt;
        entry.x = x;
        entry.z = z;
        const smoothed = entry.speed + (measured - entry.speed) * (1 - Math.exp(-entry.settings.smoothing * dt));
        entry.speed = smoothed < 0.01 ? 0 : smoothed;
        const airborne = entry.settings.airborneClip !== "" && movement?.motion(id)?.grounded === false;
        if (airborne) {
          if (!entry.airborne) clips.play(id, entry.settings.mesh, entry.settings.airborneClip);
          entry.airborne = true;
          continue;
        }
        if (!entry.airborne && entry.speed === entry.shown) continue;
        entry.airborne = false;
        entry.shown = entry.speed;
        clips.blend(id, entry.settings.mesh, resolveBlendSpaceWeights(entry.space, { x: entry.speed }));
      }
    },
    stop() { for (const [id, entry] of [...tracked]) stop(id, entry); },
  };
}
