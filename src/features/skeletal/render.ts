import { AnimationMixer, Group, LoopOnce, LoopRepeat, Mesh, SkinnedMesh, type AnimationAction, type AnimationClip, type Material, type Object3D, type Skeleton } from "three/webgpu";
import { clone } from "three/addons/utils/SkeletonUtils.js";
import { parseComponentTypeTag, type ActorId, type WorldActor } from "../../core/index.ts";
import type { ModelAnimationEvent } from "../../core/assets/modelAnimationEvents.ts";
import { clipAnimationEvents, forEachCrossedAnimationEvent, SkeletalAnimationEventQueueKey } from "../../engine/animation/animationEvents.ts";
import { SkeletalClipsKey } from "../../engine/animation/skeletalClips.ts";
import { VehicleDriverKey } from "../../engine/physics/vehicle/worldVehicle.ts";
import { canCastShadow } from "../../render/materials/shadowCasting.ts";
import { assignSlotMaterials, slotMaterialIds } from "../../render/resources/modelSlots.ts";
import { resourceKey } from "../../render/resources/resourceCache.ts";
import { createSocketPose, modelBones } from "../../render/resources/skeletalSockets.ts";
import type { ModelTemplate } from "../../render/resources/worldResources.ts";
import { defineRenderBinding } from "../../render/sync/renderBinding.ts";
import { tagActorObject } from "../../render/sync/pickTags.ts";
import { componentWorldMatrix } from "../../render/sync/transforms.ts";
import { SkeletalMesh, type SkeletalAttachment } from "./schema.ts";

interface SkeletalView {
  readonly actor: ActorId;
  readonly key: string;
  readonly resources: string[];
  readonly holder: Group;
  readonly skeletons: Set<Skeleton>;
  readonly sockets: (() => void)[];
  readonly events: Map<AnimationClip, readonly ModelAnimationEvent[]>;
  mixer: AnimationMixer | null;
  clips: readonly AnimationClip[];
  authoredClip: string;
  loop: boolean;
  readonly active: Map<AnimationClip, { action: AnimationAction; advanced: boolean }>;
  waiting: boolean;
}

function setupMeshes(root: Object3D, skeletons: Set<Skeleton>, castShadow: boolean): void {
  root.traverse((object) => {
    if (object instanceof Mesh) { object.castShadow = castShadow && canCastShadow(object.material as Material | Material[]); object.receiveShadow = true; }
    if (object instanceof SkinnedMesh) { object.frustumCulled = false; skeletons.add(object.skeleton); }
  });
}

export default defineRenderBinding({
  feature: "forge.skeletal",
  create(ctx) {
    const entries = new Map<string, SkeletalView>();
    const id = (actor: ActorId, key: string) => `${actor}/${key}`;
    const loadAttachment = async (entry: SkeletalView, template: ModelTemplate, rig: Object3D, data: SkeletalAttachment, castShadow: boolean) => {
      const socket = template.sockets?.find(({ name }) => name === data.socket);
      const bone = socket ? modelBones(rig).get(socket.bone) : null;
      if (!socket || !bone || !data.model) return;
      const active = () => entries.get(id(entry.actor, entry.key)) === entry;
      entry.resources.push(resourceKey.model(data.model));
      const prop = await ctx.resources.model(data.model);
      if (!active()) return;
      const materials = await Promise.all(slotMaterialIds(prop, []).map((guid, index) => {
        const fallback = prop.slots[index]!;
        if (!guid) return fallback;
        entry.resources.push(ctx.resources.materialKey(guid));
        return ctx.resources.material(guid).catch(() => fallback);
      }));
      if (!active()) return;
      const copy = clone(prop.scene), mount = new Group();
      mount.name = socket.name;
      mount.matrixAutoUpdate = false;
      const pose = createSocketPose(rig, bone, socket);
      entry.sockets.push(() => { pose(mount.matrix); mount.matrixWorldNeedsUpdate = true; });
      assignSlotMaterials(copy, prop.slots, materials);
      setupMeshes(copy, entry.skeletons, castShadow);
      mount.add(copy);
      entry.holder.add(mount);
    };
    const add = (actors: readonly WorldActor[]) => {
      for (const actor of actors) for (const [key, component] of Object.entries(actor.components)) {
        if (parseComponentTypeTag(component.type)?.name !== SkeletalMesh.name || typeof component.model !== "string") continue;
        const guid = component.model;
        const holder = new Group();
        holder.name = `${actor.name}/${key}`;
        holder.matrixAutoUpdate = false;
        tagActorObject(holder, actor.id);
        const entry: SkeletalView = {
          actor: actor.id, key, resources: [resourceKey.model(guid)], holder, skeletons: new Set(), sockets: [], events: new Map(), mixer: null, clips: [],
          authoredClip: typeof component.clip === "string" ? component.clip : "",
          loop: component.loop === true, active: new Map(), waiting: true,
        };
        entries.set(id(actor.id, key), entry);
        ctx.root.add(holder);
        void ctx.resources.model(guid).then(async (template) => {
          if (entries.get(id(actor.id, key)) !== entry) return;
          const { scene, animations } = template;
          const rig = clone(scene);
          setupMeshes(rig, entry.skeletons, component.castShadow === true);
          holder.add(rig);
          if (animations?.length) {
            entry.clips = animations;
            entry.mixer = new AnimationMixer(rig);
            entry.mixer.timeScale = typeof component.speed === "number" ? component.speed : 1;
            if (template.animationEvents?.length) {
              for (const clip of animations) {
                const markers = clipAnimationEvents(template.animationEvents, clip.name, clip.duration);
                if (markers.length) entry.events.set(clip, markers);
              }
            }
          }
          const attachments = Array.isArray(component.attachments) ? component.attachments as unknown as readonly SkeletalAttachment[] : [];
          await Promise.allSettled(attachments.map((data) => loadAttachment(entry, template, rig, data, component.castShadow === true)));
        }).finally(() => { entry.waiting = false; }).catch(() => {});
      }
    };
    const remove = (actor: ActorId) => {
      for (const [key, entry] of entries) {
        if (entry.actor !== actor) continue;
        entries.delete(key);
        entry.mixer?.stopAllAction();
        if (entry.mixer) entry.mixer.uncacheRoot(entry.mixer.getRoot());
        for (const skeleton of entry.skeletons) skeleton.dispose();
        entry.holder.removeFromParent();
        for (const resource of entry.resources) ctx.resources.release(resource);
      }
    };
    return {
      actorsAdded: add,
      actorsRemoved(actors) { for (const { id: actor } of actors) remove(actor); },
      actorsChanged(changes) {
        for (const { actor, transformOnly } of changes) if (!transformOnly) { remove(actor.id); add([actor]); }
      },
      isActorReady(actor) { return ![...entries.values()].some((entry) => entry.actor === actor && entry.waiting); },
      sync({ dt }) {
        const selection = ctx.world.services.get(SkeletalClipsKey);
        const queue = ctx.world.services.get(SkeletalAnimationEventQueueKey);
        const driver = ctx.world.services.get(VehicleDriverKey);
        for (const entry of entries.values()) {
          const actor = ctx.world.actor(entry.actor);
          if (!actor) continue;
          entry.holder.visible = !driver?.seated(entry.actor);
          componentWorldMatrix(ctx.world, actor, entry.key, entry.holder.matrix);
          entry.holder.matrixWorldNeedsUpdate = true;
          const mixer = entry.mixer;
          if (!mixer) {
            for (const apply of entry.sockets) apply();
            continue;
          }
          const requested = selection?.current(entry.actor, entry.key) ?? entry.authoredClip;
          const blend = selection?.currentBlend(entry.actor, entry.key);
          const desired = new Map<AnimationClip, number>();
          let totalWeight = 0;
          for (const { clip, weight } of blend ?? []) {
            const source = entry.clips.find(({ name }) => name === clip);
            if (!source) continue;
            desired.set(source, weight);
            totalWeight += weight;
          }
          if (totalWeight === 0) {
            const clip = requested ? entry.clips.find(({ name }) => name === requested) : entry.clips[0];
            if (clip) {
              desired.set(clip, 1);
              totalWeight = 1;
            }
          }
          for (const [clip, { action }] of entry.active) {
            if (desired.has(clip)) continue;
            action.stop();
            entry.active.delete(clip);
          }
          for (const [clip, weight] of desired) {
            let active = entry.active.get(clip);
            if (!active) {
              const action = mixer.clipAction(clip).reset().setLoop(entry.loop ? LoopRepeat : LoopOnce, entry.loop ? Infinity : 1);
              action.clampWhenFinished = !entry.loop;
              action.play();
              active = { action, advanced: false };
              entry.active.set(clip, active);
            }
            const { action } = active;
            action.setEffectiveWeight(weight / totalWeight);
            const advance = dt * mixer.timeScale * action.getEffectiveTimeScale();
            if (advance > 0 && action.isRunning()) {
              const markers = entry.events.get(clip);
              if (queue && markers && desired.size === 1) {
                forEachCrossedAnimationEvent(markers, {
                  start: action.time, advance, duration: clip.duration, loop: entry.loop, entering: !active.advanced,
                }, ({ name, time }) => queue({ actor: entry.actor, component: entry.key, clip: clip.name, name, time }));
              }
              active.advanced = true;
            }
          }
          mixer.update(dt);
          for (const apply of entry.sockets) apply();
        }
      },
      dispose() { for (const { actor } of entries.values()) remove(actor); },
    };
  },
});
