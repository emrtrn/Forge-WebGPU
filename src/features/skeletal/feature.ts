import { defineFeature, defineSubsystem, type ActorId, type WorldActor } from "../../core/index.ts";
import type { BlendSampleWeight } from "../../engine/animation/blendSpace.ts";
import { SkeletalClipsKey } from "../../engine/animation/skeletalClips.ts";
import { SkeletalAnimationEventQueueKey, type SkeletalAnimationEvent } from "../../engine/animation/animationEvents.ts";
import { TimeControlKey } from "../../engine/time/timeControl.ts";
import { SkeletalMesh } from "./schema.ts";

export default defineFeature({
  id: "forge.skeletal",
  components: [SkeletalMesh],
  subsystems: [defineSubsystem({
    id: "forge.skeletalClips",
    tickGroups: ["postPhysics"],
    create(world) {
      type Selection = string | readonly BlendSampleWeight[];
      const clips = new Map<ActorId, Map<string, Selection>>();
      const listeners = new Set<(event: SkeletalAnimationEvent) => void>();
      let pending: { event: SkeletalAnimationEvent; source: WorldActor }[] = [];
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
        onAnimationEvent(listener) {
          listeners.add(listener);
          return () => { listeners.delete(listener); };
        },
      });
      world.services.provide(SkeletalAnimationEventQueueKey, (event) => {
        const source = world.actor(event.actor);
        if (source && listeners.size) pending.push({ event, source });
      });
      return {
        tick() {
          if (pending.length === 0 || world.services.get(TimeControlKey)?.paused) return;
          const batch = pending;
          pending = [];
          for (const { event, source } of batch) {
            for (const listener of [...listeners]) {
              if (world.actor(event.actor) !== source) break;
              listener(event);
            }
          }
        },
        actorsRemoved(actors) { for (const { id } of actors) clips.delete(id); },
        // A moved actor keeps its clips; an edited one goes back to its authored clip.
        actorsChanged(changes) { for (const { actor, transformOnly } of changes) if (!transformOnly) clips.delete(actor.id); },
        endPlay() { pending = []; },
        dispose() { clips.clear(); listeners.clear(); pending = []; },
      };
    },
  })],
});
