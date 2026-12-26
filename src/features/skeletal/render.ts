// Skeletal meshes. A crowd of them is mostly CPU work, so each frame does only
// what shows:
//
// - The bones stay out of the scene (render/resources/skeletalRig.ts).
// - A mesh is posed when it is in view or its shadow can fall into it, every
//   frame when it is large on screen, else every second or third. Clip time and
//   animation events advance every frame whatever is posed (ClipPlayhead).
// - Whatever else draws one (a reflection, a lamp's shadow map) poses it as it
//   draws, so no view ever shows an old pose.
// - Its shadow is the model's own, or a capsule (render/sync/capsuleShadows.ts).

import { AnimationMixer, Box3, Group, LoopRepeat, Matrix4, Mesh, Quaternion, SkinnedMesh, Sphere, Vector3, WebGPUCoordinateSystem, type AnimationAction, type AnimationClip, type Camera, type Material, type Object3D, type Skeleton } from "three/webgpu";
import { clone } from "three/addons/utils/SkeletonUtils.js";
import { parseComponentTypeTag, type ActorId, type WorldActor } from "../../core/index.ts";
import type { ModelAnimationEvent } from "../../core/assets/modelAnimationEvents.ts";
import { clipAnimationEvents, SkeletalAnimationEventQueueKey, type SkeletalAnimationEvent } from "../../engine/animation/animationEvents.ts";
import { animationFrameStep, sphereReaches } from "../../engine/animation/animationRate.ts";
import { advancePlayhead, type ClipPlayhead } from "../../engine/animation/clipPlayhead.ts";
import { SkeletalClipsKey, type SkeletalClips } from "../../engine/animation/skeletalClips.ts";
import { SkeletalMeshServiceKey, type SocketModel } from "../../engine/animation/skeletalMeshes.ts";
import { VehicleDriverKey } from "../../engine/physics/vehicle/worldVehicle.ts";
import { frustumPlanesOf } from "../../engine/world/instanceCulling.ts";
import { canCastShadow } from "../../render/materials/shadowCasting.ts";
import { assignSlotMaterials, slotMaterialIds } from "../../render/resources/modelSlots.ts";
import { resourceKey } from "../../render/resources/resourceCache.ts";
import { createSkeletalReach, createSkeletalRig, figureBounds, trimRestTracks, type SkeletalReach, type SkeletalRig } from "../../render/resources/skeletalRig.ts";
import { createSocketPose, modelBones } from "../../render/resources/skeletalSockets.ts";
import type { ModelTemplate } from "../../render/resources/worldResources.ts";
import { createCapsuleShadows } from "../../render/sync/capsuleShadows.ts";
import { defineRenderBinding } from "../../render/sync/renderBinding.ts";
import { createShadowReach } from "../../render/sync/shadowReach.ts";
import { tagActorObject, tagPartSlots } from "../../render/sync/pickTags.ts";
import { componentWorldMatrix, composeTransform } from "../../render/sync/transforms.ts";
import { SkeletalMesh } from "./schema.ts";

type Materials = readonly (string | null)[];
type AnimationEventQueue = (event: SkeletalAnimationEvent) => void;

/** A model in a socket. */
interface Held {
  readonly mount: Group;
  readonly skeletons: Set<Skeleton>;
  readonly casters: readonly Mesh[];
  /** How far from its bone it can be, metres. */
  readonly reach: number;
  readonly place: () => void;
}

/** What every mesh of a model shares. */
interface ModelFacts {
  readonly clips: ReadonlyMap<string, AnimationClip>;
  /** What holds it in every pose of a clip. */
  readonly reach: SkeletalReach;
  /** As it stands without a clip. */
  readonly bounds: Box3;
  /** Its longest side, metres. */
  readonly size: number;
}

/** The loaded model of a view, with the materials its meshes came with. */
interface Rig {
  readonly template: ModelTemplate;
  readonly model: SkeletalRig;
  readonly facts: ModelFacts;
  readonly own: ReadonlyMap<Mesh, Material | Material[]>;
}

/** A clip that plays: where it stands, and three's action for it once posed. */
interface Playing extends ClipPlayhead {
  action: AnimationAction | null;
  weight: number;
  /** The frame that last asked for it. */
  asked: number;
}

interface SkeletalView {
  readonly actor: ActorId;
  readonly key: string;
  readonly holder: Group;
  readonly shadow: "model" | "capsule" | "none";
  readonly capsuleRadius: number;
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
  readonly authoredClip: string;
  readonly speed: number;
  readonly loop: boolean;
  readonly playing: Map<AnimationClip, Playing>;
  waiting: boolean;
  /** Its turn among the frames that pose the small ones. */
  readonly phase: number;
  /** Its meshes that cast, and whether they do now: not when the shadow cannot reach the view. */
  casters: readonly Mesh[];
  casting: boolean;
  /** Not drawn in its present materials yet: drawn once wherever it is, so its shaders compile with the level. */
  fresh: boolean;
  drawn: boolean;
  /** Holds it in every pose of the clips that play, in the holder's space. */
  readonly bounds: Sphere;
  /** The clips moved on since the last pose. */
  stale: boolean;
  /** `sync` decides its poses (in view, or its shadow can be); otherwise whatever draws it does. */
  managed: boolean;
}

/** Readies meshes to draw; returns those that cast a shadow. */
function setupMeshes(root: Object3D, skeletons: Set<Skeleton>, castShadow: boolean): Mesh[] {
  const casters: Mesh[] = [];
  root.traverse((object) => {
    if (object instanceof Mesh) {
      object.castShadow = castShadow && canCastShadow(object.material as Material | Material[]);
      object.receiveShadow = true;
      if (object.castShadow) casters.push(object);
    }
    if (object instanceof SkinnedMesh) { object.frustumCulled = false; skeletons.add(object.skeleton); }
  });
  return casters;
}

function cast(casters: readonly Mesh[], on: boolean): void {
  for (const mesh of casters) mesh.castShadow = on;
}

const longest = ({ x, y, z }: Vector3): number => Math.max(Math.abs(x), Math.abs(y), Math.abs(z));

/** What culling asks of a camera; null without one: everything is in view, at full size. */
function viewOf(camera: Camera | null) {
  if (!camera) return null;
  camera.updateMatrixWorld();
  const matrix = new Matrix4().multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
  // Before its first WebGPU render a camera may still hold a WebGL-style projection.
  const planes = frustumPlanesOf(matrix.elements, camera.coordinateSystem === WebGPUCoordinateSystem ? "zeroToOne" : "minusOneToOne");
  const eye = new Vector3().setFromMatrixPosition(camera.matrixWorld);
  const { elements } = camera.projectionMatrix, perspective = elements[15] === 0;
  return {
    planes,
    /** How much of the view's height `metres` at `at` span. */
    span: (at: Vector3, metres: number): number => metres * elements[5]! / 2 / (perspective ? Math.max(eye.distanceTo(at), 1e-3) : 1),
  };
}

export default defineRenderBinding({
  feature: "forge.skeletal",
  create(ctx) {
    const entries = new Map<string, SkeletalView>();
    const factsOf = new WeakMap<ModelTemplate, ModelFacts>();
    const capsules = createCapsuleShadows(ctx.root);
    const shadows = createShadowReach();
    const body = new Sphere(), toMesh = new Matrix4();
    let frame = 0, made = 0;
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
    /** Shows where the clips stand now. */
    const pose = (entry: SkeletalView): void => {
      let total = 0;
      for (const { weight } of entry.playing.values()) total += weight;
      for (const [clip, playing] of entry.playing) {
        // The playhead owns the time (loops, the end of a single run); the mixer only reads the clip there.
        playing.action ??= entry.mixer!.clipAction(clip).reset().setLoop(LoopRepeat, Infinity).play();
        playing.action.time = playing.time;
        playing.action.setEffectiveWeight(playing.weight / total);
      }
      entry.mixer?.update(0);
      entry.rig?.model.pose();
      for (const { place } of entry.held) place();
      entry.stale = false;
    };
    /** three calls it before each draw of a mesh, in any pass. */
    const watch = (entry: SkeletalView, root: Object3D): void => root.traverse((object) => {
      if (!(object instanceof Mesh)) return;
      object.onBeforeRender = () => {
        entry.drawn = true;
        if (entry.managed || !entry.stale) return;
        pose(entry);
        entry.holder.updateMatrixWorld(true);
      };
    });
    const dress = async (entry: SkeletalView, { template, model, own }: Rig, wanted: Materials) => {
      entry.materials = wanted;
      const keys = claim(entry);
      const materials = await loadMaterials(template, wanted, keys);
      if (!alive(entry) || entry.materials !== wanted) return giveBack(entry, keys);
      for (const [mesh, material] of own) mesh.material = material;
      assignSlotMaterials(model.figure, template.slots, materials);
      entry.casters = setupMeshes(model.figure, entry.skeletons, entry.shadow === "model");
      cast(entry.casters, entry.casting);
      entry.fresh = true;
      entry.drawn = false;
      giveBack(entry, entry.materialKeys);
      entry.materialKeys = keys;
    };
    const hold = async (entry: SkeletalView, { template, model }: Rig, data: SocketModel, keys: string[], current: () => boolean): Promise<Held | null> => {
      const socket = template.sockets?.find(({ name }) => name === data.socket);
      const bone = socket ? modelBones(model.root).get(socket.bone) : null;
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
      const casters = setupMeshes(copy, skeletons, entry.shadow === "model");
      mount.add(copy);
      watch(entry, copy);
      const atSocket = createSocketPose(model.root, bone, socket), offset = composeTransform(data.local, new Matrix4());
      const size = new Box3().setFromObject(copy).getBoundingSphere(new Sphere()), shift = new Vector3(), scale = new Vector3();
      offset.decompose(shift, new Quaternion(), scale);
      const own = size.isEmpty() ? 0 : size.center.length() + size.radius;
      const reach = Math.hypot(...socket.local.p) + Math.max(...socket.local.s.map(Math.abs)) * (shift.length() + longest(scale) * own);
      return { mount, skeletons, casters, reach, place: () => { atSocket(mount.matrix); mount.matrix.multiply(offset); mount.matrixWorldNeedsUpdate = true; } };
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
      for (const { mount, casters, place } of held) {
        cast(casters, entry.casting);
        place();
        entry.holder.add(mount);
      }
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
          actor: actor.id, key, holder, claims: new Set([[resourceKey.model(guid)]]),
          shadow: component.castShadow !== true ? "none" : component.shadowShape === "capsule" ? "capsule" : "model",
          capsuleRadius: typeof component.capsuleRadius === "number" ? component.capsuleRadius : 0.35,
          skeletons: new Set(), events: new Map(), authored, materials: authored.materials, materialKeys: [],
          attachments: authored.attachments, attachmentKeys: [], held: [], rig: null, mixer: null,
          authoredClip: typeof component.clip === "string" ? component.clip : "",
          speed: typeof component.speed === "number" ? component.speed : 1,
          loop: component.loop === true, playing: new Map(), waiting: true,
          phase: made++, casters: [], casting: true, fresh: true, drawn: false, bounds: new Sphere(), stale: true, managed: false,
        };
        entries.set(id(actor.id, key), entry);
        ctx.root.add(holder);
        void ctx.resources.model(guid).then(async (template) => {
          if (!alive(entry)) return;
          const { animations = [] } = template;
          const model = createSkeletalRig(template.scene);
          let facts = factsOf.get(template);
          if (!facts) {
            const clips = new Map<string, AnimationClip>();
            for (const clip of animations) if (!clips.has(clip.name)) clips.set(clip.name, trimRestTracks(clip, template.scene));
            const bounds = figureBounds(model), size = bounds.getSize(new Vector3());
            facts = { clips, reach: createSkeletalReach(template.scene), bounds, size: Math.max(size.x, size.y, size.z) };
            factsOf.set(template, facts);
          }
          const own = new Map<Mesh, Material | Material[]>();
          for (const mesh of model.meshes) {
            const material = mesh.material as Material | Material[];
            own.set(mesh, material);
            tagPartSlots(mesh, [material].flat().map((one) => template.slots.indexOf(one)));
          }
          watch(entry, model.figure);
          const loaded: Rig = { template, model, facts, own };
          const look = wantedLook(entry);
          await Promise.all([dress(entry, loaded, look.materials), equip(entry, loaded, look.attachments)]);
          if (!alive(entry)) return;
          holder.add(model.figure);
          entry.rig = loaded;
          bound(entry, loaded);
          if (animations.length) {
            entry.mixer = new AnimationMixer(model.root);
            if (template.animationEvents?.length) {
              for (const clip of facts.clips.values()) {
                const markers = clipAnimationEvents(template.animationEvents, clip.name, clip.duration);
                if (markers.length) entry.events.set(clip, markers);
              }
            }
          }
        }).finally(() => { entry.waiting = false; }).catch(() => {});
      }
    };
    /** Bounds a view by the clips that play now; three culls its skinned meshes by it in every pass. */
    const bound = (entry: SkeletalView, { model, facts }: Rig): void => {
      if (entry.playing.size === 0) facts.bounds.getBoundingSphere(entry.bounds);
      else entry.bounds.makeEmpty();
      for (const clip of entry.playing.keys()) entry.bounds.union(facts.reach(clip));
      for (const mesh of model.meshes) {
        if (mesh instanceof SkinnedMesh) (mesh.boundingSphere ??= new Sphere()).copy(entry.bounds).applyMatrix4(toMesh.copy(mesh.matrix).invert());
      }
    };
    /** Moves the clips that play on by `dt` and queues the events they cross; the pose comes later, if at all. True when other clips play than before. */
    const play = (entry: SkeletalView, clips: ReadonlyMap<string, AnimationClip>, dt: number, selection: SkeletalClips | undefined, queue: AnimationEventQueue | undefined): boolean => {
      if (!entry.mixer) return false;
      let changed = false;
      let total = 0, count = 0;
      const ask = (clip: AnimationClip, weight: number): void => {
        let playing = entry.playing.get(clip);
        if (!playing) {
          entry.playing.set(clip, playing = { time: 0, started: false, action: null, weight: 0, asked: 0 });
          entry.stale = changed = true;
        }
        if (playing.weight !== weight) entry.stale = true;
        playing.weight = weight;
        playing.asked = frame;
        total += weight;
        count += 1;
      };
      for (const { clip, weight } of selection?.currentBlend(entry.actor, entry.key) ?? []) {
        const source = clips.get(clip);
        if (source) ask(source, weight);
      }
      if (total === 0) {
        const requested = selection?.current(entry.actor, entry.key) ?? entry.authoredClip;
        const clip = requested ? clips.get(requested) : clips.values().next().value;
        if (clip) ask(clip, 1);
      }
      for (const [clip, playing] of entry.playing) {
        if (playing.asked !== frame) {
          playing.action?.stop();
          entry.playing.delete(clip);
          entry.stale = changed = true;
          continue;
        }
        const markers = queue && count === 1 ? entry.events.get(clip) ?? null : null;
        const moved = advancePlayhead(playing, { advance: dt * entry.speed, duration: clip.duration, loop: entry.loop }, markers,
          ({ name, time }) => queue!({ actor: entry.actor, component: entry.key, clip: clip.name, name, time }));
        if (moved) entry.stale = true;
      }
      return changed;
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
      sync({ dt, cullCamera }) {
        frame += 1;
        const selection = ctx.world.services.get(SkeletalClipsKey);
        const queue = ctx.world.services.get(SkeletalAnimationEventQueueKey);
        const driver = ctx.world.services.get(VehicleDriverKey);
        const view = entries.size > 0 ? viewOf(cullCamera) : null;
        if (view) shadows.update(ctx.scene, ctx.root);
        capsules.begin();
        for (const entry of entries.values()) {
          const actor = ctx.world.actor(entry.actor);
          if (!actor) continue;
          const { rig, holder } = entry;
          holder.visible = rig !== null && !driver?.seated(entry.actor);
          componentWorldMatrix(ctx.world, actor, entry.key, holder.matrix);
          holder.matrixWorldNeedsUpdate = true;
          if (!rig) continue;
          const look = wantedLook(entry);
          if (look.materials !== entry.materials) void dress(entry, rig, look.materials);
          if (look.attachments !== entry.attachments) void equip(entry, rig, look.attachments);
          if (play(entry, rig.facts.clips, dt, selection, queue)) bound(entry, rig);

          if (entry.fresh && entry.drawn) {
            entry.fresh = false;
            for (const mesh of rig.model.meshes) mesh.frustumCulled = true;
          }
          let shown = holder.visible, casts = shown, step = 1;
          if (view) {
            body.copy(entry.bounds);
            for (const { reach } of entry.held) body.radius = Math.max(body.radius, entry.bounds.radius + reach);
            body.applyMatrix4(holder.matrix);
            const seen = entry.fresh || sphereReaches(view.planes, body.center.x, body.center.y, body.center.z, body.radius);
            casts &&= seen || (entry.shadow === "model" && shadows.enters(view.planes, body));
            shown &&= seen;
            step = animationFrameStep(view.span(body.center, rig.facts.size * holder.matrix.getMaxScaleOnAxis()));
          }
          if (casts !== entry.casting) {
            entry.casting = casts;
            cast(entry.casters, casts);
            for (const { casters } of entry.held) cast(casters, casts);
          }
          const managed = shown || casts;
          // One that comes into view is posed at once, whatever its turn.
          if (managed && entry.stale && (!entry.managed || step === 1 || (frame + entry.phase) % step === 0)) pose(entry);
          entry.managed = managed;
          if (entry.shadow === "capsule" && holder.visible) capsules.add(holder.matrix, rig.facts.bounds.min.y, rig.facts.bounds.max.y, entry.capsuleRadius);
        }
        capsules.end();
      },
      dispose() {
        for (const { actor } of entries.values()) remove(actor);
        capsules.dispose();
      },
    };
  },
});
