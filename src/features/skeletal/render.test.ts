import { expect, test } from "vitest";
import { AnimationClip, Bone, BoxGeometry, Group, Mesh, MeshStandardNodeMaterial, Vector3, VectorKeyframeTrack } from "three/webgpu";
import { createSchemaRegistry, createServices, installFeatures, type WorldActor } from "../../core/index.ts";
import { actorId } from "../../core/level/testKit.ts";
import { SkeletalClipsKey } from "../../engine/animation/skeletalClips.ts";
import type { RenderBindingContext } from "../../render/sync/renderBinding.ts";
import type { ModelTemplate, WorldResources } from "../../render/resources/worldResources.ts";
import { createWorld } from "../../runtime/world.ts";
import feature from "./feature.ts";
import binding from "./render.ts";

test("an attachment follows an animated bone, preserving metres and the actor scale", async () => {
  const rig = new Group(), bone = new Bone();
  rig.scale.setScalar(0.01);
  bone.name = "hand";
  rig.add(bone);
  const source: ModelTemplate = {
    scene: rig, slots: [], slotMaterials: [],
    animations: [new AnimationClip("Lift", 1, [new VectorKeyframeTrack("hand.position", [0, 1], [0, 0, 0, 0, 100, 0])])],
    sockets: [{ name: "Grip", bone: "hand", local: { p: [0.5, 0, 0], r: [0, 0, 0, 1], s: [1, 1, 1] } }],
  };
  const prop = new Group(), root = new Group();
  prop.name = "Test Prop";
  const actor: WorldActor = {
    id: actorId("a"), name: "Actor", parent: null, origin: "level",
    transform: { p: [4, 0, 0], r: [0, 0, 0, 1], s: [2, 2, 2] },
    components: { body: { type: "forge.skeletalMesh@1", model: "rig", clip: "Lift", loop: false, attachments: [
      { socket: "Grip", model: "prop" }, { socket: "Missing", model: "unused" },
    ] } },
  };
  const acquired: string[] = [], released: string[] = [];
  const resources = {
    async model(key: string) {
      acquired.push(key);
      return key === "rig" ? source : { scene: prop, slots: [], slotMaterials: [] };
    },
    release: (key: string) => released.push(key),
  } as unknown as WorldResources;
  const instance = binding.create({ root, resources, world: {
    actor: () => actor, services: createServices(),
  } } as unknown as RenderBindingContext);
  instance.actorsAdded!([actor]);
  await new Promise<void>((done) => setTimeout(done, 0));
  expect(instance.isActorReady!(actor.id)).toBe(true);
  expect(acquired).toEqual(["rig", "prop"]);

  instance.sync!({ dt: 0, camera: null, cullCamera: null });
  const attached = root.getObjectByName("Test Prop")!;
  expect(attached.getWorldPosition(new Vector3()).toArray()).toEqual([5, 0, 0]);
  expect(attached.getWorldScale(new Vector3()).toArray()).toEqual([2, 2, 2]);
  instance.sync!({ dt: 0.5, camera: null, cullCamera: null });
  expect(attached.getWorldPosition(new Vector3()).toArray()).toEqual([5, 1, 0]);
  expect(bone.position.toArray()).toEqual([0, 0, 0]);
  instance.actorsRemoved!([actor]);
  expect(root.getObjectByName("Test Prop")).toBeUndefined();
  expect(released).toEqual(["model:rig", "model:prop"]);
});

test("a model's glass casts no shadow, its body does", async () => {
  const scene = new Group(), root = new Group();
  const add = (name: string, material: MeshStandardNodeMaterial) => { const mesh = new Mesh(new BoxGeometry(), material); mesh.name = name; scene.add(mesh); };
  add("Body", new MeshStandardNodeMaterial());
  add("Visor", new MeshStandardNodeMaterial({ transparent: true, opacity: 0.3 }));
  const actor: WorldActor = {
    id: actorId("a"), name: "Actor", parent: null, origin: "level", transform: { p: [0, 0, 0], r: [0, 0, 0, 1], s: [1, 1, 1] },
    components: { body: { type: "forge.skeletalMesh@1", model: "rig", castShadow: true } },
  };
  const resources = { model: async () => ({ scene, slots: [], slotMaterials: [] }), release: () => {} } as unknown as WorldResources;
  const instance = binding.create({ root, resources, world: { actor: () => actor, services: createServices() } } as unknown as RenderBindingContext);
  instance.actorsAdded!([actor]);
  await new Promise<void>((done) => setTimeout(done, 0));
  expect(root.getObjectByName("Body")!.castShadow).toBe(true);
  expect(root.getObjectByName("Visor")!.castShadow).toBe(false);
});

test("animation events match the playing clip, including startup, wraps, speed and blend transitions", async () => {
  const registry = createSchemaRegistry();
  installFeatures([feature], registry);
  const world = createWorld({ features: [feature], registry, strict: true, resolveClass: () => undefined });
  world.init();
  const [actor] = world.context.spawnActors([{
    id: actorId("a"), name: "Actor", class: null, parent: null, spatiallyLoaded: false,
    transform: { p: [0, 0, 0], r: [0, 0, 0, 1], s: [1, 1, 1] },
    components: { body: { type: "forge.skeletalMesh@1", model: `ast_${"a".repeat(32)}`, clip: "A", speed: 2 } },
  }]);
  world.beginPlay();
  const skeletal = world.services.require(SkeletalClipsKey);
  const received: string[] = [];
  const stop = skeletal.onAnimationEvent(({ name }) => received.push(name));
  const model: ModelTemplate = {
    scene: new Group(), slots: [], slotMaterials: [],
    animations: [new AnimationClip("A", 1, []), new AnimationClip("B", 1, [])],
    animationEvents: [
      { clip: "A", name: "end", time: 1 }, { clip: "A", name: "start", time: 0 },
      { clip: "A", name: "half", time: 0.5 }, { clip: "B", name: "B-marker", time: 0.75 },
    ],
  };
  const instance = binding.create({ root: new Group(), world: world.context, resources: {
    model: async () => model, release() {},
  } } as unknown as RenderBindingContext);
  const sync = (dt: number) => instance.sync!({ dt, camera: null, cullCamera: null });
  try {
    instance.actorsAdded!([actor!]);
    await new Promise<void>((done) => setTimeout(done, 0));
    sync(0);
    world.tick(0);
    expect(received).toEqual([]);
    sync(0.25);
    expect(received).toEqual([]);
    world.tick(0.01);
    expect(received).toEqual(["start", "half"]);
    sync(0.75);
    world.tick(0.01);
    expect(received.splice(0)).toEqual(["start", "half", "end", "start", "half", "end", "start"]);
    skeletal.blend(actor!.id, "body", [{ clip: "A", weight: 0.5 }, { clip: "B", weight: 0.5 }]);
    sync(0.25);
    world.tick(0.01);
    expect(received).toEqual([]);
    skeletal.play(actor!.id, "body", "B");
    sync(0.125);
    world.tick(0.01);
    expect(received.splice(0)).toEqual(["B-marker"]);
    sync(0.5);
    world.context.destroyActors([actor!.id]);
    world.tick(0.01);
    expect(received).toEqual([]);
  } finally {
    stop();
    instance.dispose!();
    world.dispose();
  }
});
