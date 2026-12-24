import { expect, test } from "vitest";
import type { ActorId, SubsystemContext, WorldActor } from "../../core/index.ts";
import { SkeletalClipsKey } from "../../engine/animation/skeletalClips.ts";
import { createLocomotionAnimation } from "./locomotionAnimation.ts";

test("an actor walks with changed clips until they are taken back", () => {
  const id = "act_a" as ActorId;
  const actor = { id, transform: { p: [0, 0, 0] }, components: {} } as unknown as WorldActor;
  let shown: string[] = [];
  const clips = { blend: (_actor: ActorId, _mesh: string, list: readonly { clip: string; weight: number }[]) => { shown = list.filter(({ weight }) => weight > 0).map(({ clip }) => clip); }, play() {} };
  const world = { actor: () => actor, services: { get: (key: unknown) => (key === SkeletalClipsKey ? clips : undefined) } } as unknown as SubsystemContext;
  const locomotion = createLocomotionAnimation(world, () => ({
    mesh: "body", idleClip: "Idle", walkClip: "Walk", walkSpeed: 3, sprintClip: "Sprint", sprintSpeed: 6, airborneClip: "", smoothing: 1000,
  }));
  const run = (speed: number): string[] => {
    actor.transform.p[0] += speed * 0.1;
    locomotion.tick(0.1);
    return shown;
  };
  locomotion.added([actor]);
  expect(run(0)).toEqual(["Idle"]);

  locomotion.setClips(id, { idleClip: "Hold", walkClip: "Hold_Walk", sprintClip: "" });
  // A standing actor changes at once; an edit elsewhere on it does not undo it.
  expect(run(0)).toEqual(["Hold"]);
  locomotion.changed([actor]);
  expect(run(6)).toEqual(["Hold_Walk"]);

  locomotion.setClips(id, null);
  expect(run(6)).toEqual(["Sprint"]);
});
