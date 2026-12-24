import { AnimationMixer, Group, LoopOnce, LoopRepeat, Matrix4, Mesh, SkinnedMesh, type AnimationAction, type AnimationClip, type Material, type Object3D, type Skeleton } from "three/webgpu";
import { clone } from "three/addons/utils/SkeletonUtils.js";
import { parseComponentTypeTag, type ActorId, type WorldActor } from "../../core/index.ts";
import type { ModelAnimationEvent } from "../../core/assets/modelAnimationEvents.ts";
import { clipAnimationEvents, forEachCrossedAnimationEvent, SkeletalAnimationEventQueueKey } from "../../engine/animation/animationEvents.ts";
import { SkeletalClipsKey } from "../../engine/animation/skeletalClips.ts";
import { SkeletalMeshServiceKey, type SocketModel } from "../../engine/animation/skeletalMeshes.ts";
import { VehicleDriverKey } from "../../engine/physics/vehicle/worldVehicle.ts";
import { canCastShadow } from "../../render/materials/shadowCasting.ts";
import { assignSlotMaterials, slotMaterialIds } from "../../render/resources/modelSlots.ts";
import { resourceKey } from "../../render/resources/resourceCache.ts";
import { createSocketPose, modelBones } from "../../render/resources/skeletalSockets.ts";
import type { ModelTemplate } from "../../render/resources/worldResources.ts";
import { defineRenderBinding } from "../../render/sync/renderBinding.ts";
import { tagActorObject, tagPartSlots } from "../../render/sync/pickTags.ts";
import { componentWorldMatrix, composeTransform } from "../../render/sync/transforms.ts";
import { SkeletalMesh } from "./schema.ts";

type Materials = readonly (string | null)[];

/** A model in a socket. */
interface Held {
  readonly mount: Group;
  readonly skeletons: Set<Skeleton>;
  readonly place: () => void;
}

/** The loaded model of a view, with the materials its meshes came with. */
interface Rig {
  readonly template: ModelTemplate;
  readonly root: Object3D;
  readonly own: ReadonlyMap<Mesh, Material | Material[]>;
}

interface SkeletalView {
  readonly actor: ActorId;
  readonly key: string;
  readonly holder: Group;
  readonly castShadow: boolean;
  /** Cache uses, in groups that are given back together. */
  readonly claims: Set<string[]>;
  readonly skeletons: Set<Skeleton>;
  readonly events: Map<AnimationClip, readonly ModelAnimationEvent[]>;
  /** The component's own look; the Skeletal Mesh service may set another. */
  readonly authored: { readonly materials: Materials; readonly attachments: readonly SocketModel[] };
  /** The look last asked for, and the cache uses of the one that shows: a new look replaces the old when it has loaded. */
  materials: Materials;
  materialKeys: string[];
  attachments: readonly SocketModel[];
  attachmentKeys: string[];
  held: readonly Held[];
  rig: Rig | null;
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
    const alive = (entry: SkeletalView) => entries.get(id(entry.actor, entry.key)) === entry;
    const claim = (entry: SkeletalView): string[] => {
      const keys: string[] = [];
      entry.claims.add(keys);
      return keys;
    };
    const giveBack = (entry: SkeletalView, keys: string[]) => {
      if (entry.claims.delete(keys)) for (const key of keys) ctx.resources.release(key);
    };
    /** The material of each slot; one that fails leaves its slot on the model's own. */
    const loadMaterials = (template: ModelTemplate, overrides: Materials, keys: string[]) =>
      Promise.all(slotMaterialIds(template, overrides).map((guid, index) => {
        const own = template.slots[index]!;
        if (!guid) return own;
        keys.push(ctx.resources.materialKey(guid));
        return ctx.resources.material(guid).catch(() => own);
      }));
    const dress = async (entry: SkeletalView, { template, root, own }: Rig, wanted: Materials) => {
      entry.materials = wanted;
      const keys = claim(entry);
      const materials = await loadMaterials(template, wanted, keys);
      if (!alive(entry) || entry.materials !== wanted) return giveBack(entry, keys);
      for (const [mesh, material] of own) mesh.material = material;
      assignSlotMaterials(root, template.slots, materials);
      setupMeshes(root, entry.skeletons, entry.castShadow);
      giveBack(entry, entry.materialKeys);
      entry.materialKeys = keys;
    };
    const hold = async (entry: SkeletalView, { template, root }: Rig, data: SocketModel, keys: string[], current: () => boolean): Promise<Held | null> => {
      const socket = template.sockets?.find(({ name }) => name === data.socket);
      const bone = socket ? modelBones(root).get(socket.bone) : null;
      if (!socket || !bone || !data.model) return null;
      keys.push(resourceKey.model(data.model));
      const prop = await ctx.resources.model(data.model);
      if (!current()) return null;
      const materials = await loadMaterials(prop, [], keys);
      if (!current()) return null;
      const copy = clone(prop.scene), mount = new Group(), skeletons = new Set<Skeleton>();
      mount.name = socket.name;
      mount.matrixAutoUpdate = false;
      assignSlotMaterials(copy, prop.slots, materials);
      setupMeshes(copy, skeletons, entry.castShadow);
      mount.add(copy);
      const pose = createSocketPose(root, bone, socket), offset = composeTransform(data.local, new Matrix4());
      return { mount, skeletons, place: () => { pose(mount.matrix); mount.matrix.multiply(offset); mount.matrixWorldNeedsUpdate = true; } };
    };
    const letGo = (held: readonly Held[]) => {
      for (const { mount, skeletons } of held) {
        mount.removeFromParent();
        for (const skeleton of skeletons) skeleton.dispose();
      }
    };
    const equip = async (entry: SkeletalView, rig: Rig, wanted: readonly SocketModel[]) => {
      entry.attachments = wanted;
      const keys = claim(entry);
      const current = () => alive(entry) && entry.attachments === wanted;
      const held = (await Promise.all(wanted.map((data) => hold(entry, rig, data, keys, current).catch(() => null)))).filter((one) => one !== null);
      if (!current()) {
        letGo(held);
        return giveBack(entry, keys);
      }
      letGo(entry.held);
      giveBack(entry, entry.attachmentKeys);
      entry.attachmentKeys = keys;
      entry.held = held;
      for (const { mount } of held) entry.holder.add(mount);
    };
    /** The look to show now: the one set in this run, else the component's. */
    const wantedLook = ({ actor, key, authored }: SkeletalView) => {
      const service = ctx.world.services.get(SkeletalMeshServiceKey);
      return {
        materials: service?.materials(actor, key) ?? authored.materials,
        attachments: service?.attachments(actor, key) ?? authored.attachments,
      };
    };
    const add = (actors: readonly WorldActor[]) => {
      for (const actor of actors) for (const [key, component] of Object.entries(actor.components)) {
        if (parseComponentTypeTag(component.type)?.name !== SkeletalMesh.name || typeof component.model !== "string") continue;
        const guid = component.model;
        const holder = new Group();
        holder.name = `${actor.name}/${key}`;
        holder.matrixAutoUpdate = false;
        tagActorObject(holder, actor.id);
        const authored: SkeletalView["authored"] = {
          materials: Array.isArray(component.materials) ? component.materials as Materials : [],
          attachments: Array.isArray(component.attachments) ? component.attachments as unknown as readonly SocketModel[] : [],
        };
        const entry: SkeletalView = {
          actor: actor.id, key, holder, castShadow: component.castShadow === true, claims: new Set([[resourceKey.model(guid)]]),
          skeletons: new Set(), events: new Map(), authored, materials: authored.materials, materialKeys: [],
          attachments: authored.attachments, attachmentKeys: [], held: [], rig: null, mixer: null, clips: [],
          authoredClip: typeof component.clip === "string" ? component.clip : "",
          loop: component.loop === true, active: new Map(), waiting: true,
        };
        entries.set(id(actor.id, key), entry);
        ctx.root.add(holder);
        void ctx.resources.model(guid).then(async (template) => {
          if (!alive(entry)) return;
          const { scene, animations } = template;
          const rig = clone(scene);
          const own = new Map<Mesh, Material | Material[]>();
          rig.traverse((object) => {
            if (!(object instanceof Mesh)) return;
            const material = object.material as Material | Material[];
            own.set(object, material);
            tagPartSlots(object, [material].flat().map((one) => template.slots.indexOf(one)));
          });
          const loaded: Rig = { template, root: rig, own };
          const look = wantedLook(entry);
          await Promise.all([dress(entry, loaded, look.materials), equip(entry, loaded, look.attachments)]);
          if (!alive(entry)) return;
          holder.add(rig);
          entry.rig = loaded;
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
        letGo(entry.held);
        entry.holder.removeFromParent();
        for (const keys of [...entry.claims]) giveBack(entry, keys);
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
          entry.holder.visible = entry.rig !== null && !driver?.seated(entry.actor);
          componentWorldMatrix(ctx.world, actor, entry.key, entry.holder.matrix);
          entry.holder.matrixWorldNeedsUpdate = true;
          if (entry.rig) {
            const look = wantedLook(entry);
            if (look.materials !== entry.materials) void dress(entry, entry.rig, look.materials);
            if (look.attachments !== entry.attachments) void equip(entry, entry.rig, look.attachments);
          }
          const mixer = entry.mixer;
          if (!mixer) {
            for (const { place } of entry.held) place();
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
          for (const { place } of entry.held) place();
        }
      },
      dispose() { for (const { actor } of entries.values()) remove(actor); },
    };
  },
});
