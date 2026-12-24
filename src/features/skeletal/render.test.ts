import { expect, test } from "vitest";
import { AnimationClip, Bone, BoxGeometry, Group, Mesh, MeshStandardNodeMaterial, Vector3, VectorKeyframeTrack } from "three/webgpu";
import { createSchemaRegistry, createServices, installFeatures, type AssetId, type WorldActor } from "../../core/index.ts";
import { actorId } from "../../core/level/testKit.ts";
import { SkeletalClipsKey } from "../../engine/animation/skeletalClips.ts";
import { SkeletalMeshServiceKey } from "../../engine/animation/skeletalMeshes.ts";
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
      { socket: "Grip", model: "prop", local: { p: [0, 0, 1], r: [0, 0, 0, 1], s: [3, 3, 3] } }, { socket: "Missing", model: "unused" },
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
  expect(attached.getWorldPosition(new Vector3()).toArray()).toEqual([5, 0, 2]);
  expect(attached.getWorldScale(new Vector3()).toArray()).toEqual([6, 6, 6]);
  instance.sync!({ dt: 0.5, camera: null, cullCamera: null });
  expect(attached.getWorldPosition(new Vector3()).toArray()).toEqual([5, 1, 2]);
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

test("a mesh wears and holds what the component says, then what the game sets, and gives every asset back", async () => {
  const registry = createSchemaRegistry();
  installFeatures([feature], registry);
  const world = createWorld({ features: [feature], registry, strict: true, resolveClass: () => undefined });
  world.init();
  const asset = (letter: string) => `ast_${letter.repeat(32)}` as AssetId;
  const [rigId, axeId, crateId, blue, red, broken] = ["a", "b", "c", "d", "e", "f"].map(asset) as [AssetId, AssetId, AssetId, AssetId, AssetId, AssetId];
  const face = new MeshStandardNodeMaterial(), cloth = new MeshStandardNodeMaterial();
  const scene = new Group(), bone = new Bone();
  bone.name = "hand";
  const meshes = [face, cloth].map((material) => new Mesh(new BoxGeometry(), material));
  meshes[0]!.name = "Face";
  meshes[1]!.name = "Cloth";
  scene.add(bone, ...meshes);
  const models: Record<string, ModelTemplate> = {
    [rigId]: { scene, slots: [face, cloth], slotMaterials: [], sockets: [{ name: "Grip", bone: "hand", local: { p: [0, 0, 0], r: [0, 0, 0, 1], s: [1, 1, 1] } }] },
    ...Object.fromEntries([[axeId, "Axe"], [crateId, "Crate"]].map(([id, name]) => {
      const prop = new Group();
      prop.name = name!;
      return [id, { scene: prop, slots: [], slotMaterials: [] }];
    })),
  };
  const materials: Record<string, MeshStandardNodeMaterial> = { [blue]: new MeshStandardNodeMaterial(), [red]: new MeshStandardNodeMaterial() };
  const uses = new Map<string, number>();
  const use = (key: string, by: number) => uses.set(key, (uses.get(key) ?? 0) + by);
  const inUse = () => [...uses].filter(([, count]) => count !== 0).map(([key]) => key).sort();
  const resources = {
    model: async (id: string) => { use(`model:${id}`, 1); return models[id]!; },
    materialKey: (id: string) => `material:${id}`,
    material: async (id: string) => { use(`material:${id}`, 1); if (!materials[id]) throw new Error("no such material"); return materials[id]; },
    release: (key: string) => use(key, -1),
  } as unknown as WorldResources;
  const root = new Group();
  const instance = binding.create({ root, resources, world: world.context } as unknown as RenderBindingContext);
  const [actor] = world.context.spawnActors([{
    id: actorId("a"), name: "Worker", class: null, parent: null, spatiallyLoaded: false, transform: { p: [0, 0, 0], r: [0, 0, 0, 1], s: [1, 1, 1] },
    components: { body: { type: "forge.skeletalMesh@1", model: rigId, materials: [null, blue], attachments: [{ socket: "Grip", model: axeId }] } },
  }]);
  const settle = async () => {
    instance.sync!({ dt: 0, camera: null, cullCamera: null });
    await new Promise<void>((done) => setTimeout(done, 0));
  };
  const worn = (name: string) => (root.getObjectByName(name) as Mesh).material;
  const held = () => ["Axe", "Crate"].filter((name) => root.getObjectByName(name));
  const look = world.services.require(SkeletalMeshServiceKey), id = actor!.id;

  instance.actorsAdded!([actor!]);
  await settle();
  expect([worn("Face"), worn("Cloth")]).toEqual([face, materials[blue]]);
  expect(held()).toEqual(["Axe"]);

  expect(look.setMaterials(id, "body", [null, red])).toBe(true);
  look.setAttachments(id, "body", [{ socket: "Grip", model: crateId, local: { p: [0, 0, 0], r: [0, 0, 0, 1], s: [1, 1, 1] } }]);
  await settle();
  expect([worn("Face"), worn("Cloth")]).toEqual([face, materials[red]]);
  expect(held()).toEqual(["Crate"]);
  expect(inUse()).toEqual([`material:${red}`, `model:${crateId}`, `model:${rigId}`].sort());

  // Overtaken before it loads, the first change leaves nothing behind; a material that fails leaves the model's own.
  look.setMaterials(id, "body", [null, blue]);
  instance.sync!({ dt: 0, camera: null, cullCamera: null });
  look.setMaterials(id, "body", [null, broken]);
  look.setAttachments(id, "body", []);
  await settle();
  expect(worn("Cloth")).toBe(cloth);
  expect(held()).toEqual([]);

  look.setMaterials(id, "body", null);
  look.setAttachments(id, "body", null);
  await settle();
  expect(worn("Cloth")).toBe(materials[blue]);
  expect(held()).toEqual(["Axe"]);

  look.setAttachments(id, "body", []);
  instance.sync!({ dt: 0, camera: null, cullCamera: null });
  instance.actorsRemoved!([actor!]);
  await settle();
  expect(inUse()).toEqual([]);
  expect(look.setMaterials(id, "no-such-mesh", [])).toBe(false);
  world.context.destroyActors([id]);
  expect(look.attachments(id, "body")).toBeUndefined();
  world.dispose();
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
