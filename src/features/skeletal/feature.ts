import { defineFeature, defineSubsystem, type ActorId } from "../../core/index.ts";
import type { BlendSampleWeight } from "../../engine/animation/blendSpace.ts";
import { SkeletalClipsKey } from "../../engine/animation/skeletalClips.ts";
import { SkeletalMesh } from "./schema.ts";

export default defineFeature({
  id: "forge.skeletal",
  components: [SkeletalMesh],
  subsystems: [defineSubsystem({
    id: "forge.skeletalClips",
    create(world) {
      type Selection = string | readonly BlendSampleWeight[];
      const clips = new Map<ActorId, Map<string, Selection>>();
      const select = (actor: ActorId, component: string, value: Selection | null) => {
        let selection = clips.get(actor);
        if (value === null) {
          selection?.delete(component);
          if (selection?.size === 0) clips.delete(actor);
          return;
        }
        if (!world.actor(actor)) return;
        if (!selection) clips.set(actor, selection = new Map());
        selection.set(component, value);
      };

      world.services.provide(SkeletalClipsKey, {
        play: select,
        current(actor, component) {
          const value = clips.get(actor)?.get(component);
          return typeof value === "string" ? value : undefined;
        },
        blend(actor, component, weights) {
          const byClip = new Map<string, number>();
          for (const { clip, weight } of weights) {
            if (clip && Number.isFinite(weight) && weight > 0 && weight <= 1) {
              byClip.set(clip, (byClip.get(clip) ?? 0) + weight);
            }
          }
          const blend = Array.from(byClip, ([clip, weight]) => ({ clip, weight }));
          select(actor, component, blend.length > 0 ? blend : null);
        },
        currentBlend(actor, component) {
          const value = clips.get(actor)?.get(component);
          return typeof value === "string" ? undefined : value;
        },
      });
      return {
        actorsRemoved(actors) { for (const { id } of actors) clips.delete(id); },
        // A moved actor keeps its clips; an edited one goes back to its authored clip.
        actorsChanged(changes) { for (const { actor, transformOnly } of changes) if (!transformOnly) clips.delete(actor.id); },
        dispose: () => clips.clear(),
      };
    },
  })],
});
