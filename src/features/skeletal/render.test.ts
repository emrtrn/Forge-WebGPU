import { expect, test } from "vitest";
import { AnimationClip, Bone, BoxGeometry, DirectionalLight, Group, InstancedMesh, Mesh, MeshStandardNodeMaterial, PerspectiveCamera, Scene, Vector3, VectorKeyframeTrack, type Camera } from "three/webgpu";
import { createSchemaRegistry, createServices, installFeatures, type AssetId, type WorldActor } from "../../core/index.ts";
import { actorId } from "../../core/level/testKit.ts";
import { SkeletalClipsKey } from "../../engine/animation/skeletalClips.ts";
import { SkeletalMeshServiceKey } from "../../engine/animation/skeletalMeshes.ts";
import { ZONE_SHADOW_LAYER } from "../../render/gpu/gpuDrivenBatch.ts";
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

/** One figure whose hand rises a metre a second for ten seconds, seen by a camera that looks along -Z from the origin. */
async function crowdFigure(component: Record<string, unknown> = {}) {
  const registry = createSchemaRegistry();
  installFeatures([feature], registry);
  const world = createWorld({ features: [feature], registry, strict: true, resolveClass: () => undefined });
  world.init();
  const rig = new Group(), bone = new Bone(), body = new Mesh(new BoxGeometry(0.5, 1.8, 0.5).translate(0, 0.9, 0), new MeshStandardNodeMaterial());
  bone.name = "hand";
  body.name = "Body";
  rig.add(bone, body);
  const prop = new Group();
  prop.name = "Axe";
  const model: ModelTemplate = {
    scene: rig, slots: [], slotMaterials: [], animationEvents: [{ clip: "Lift", name: "step", time: 0.5 }],
    animations: [new AnimationClip("Lift", 10, [new VectorKeyframeTrack("hand.position", [0, 10], [0, 0, 0, 0, 10, 0])])],
    sockets: [{ name: "Grip", bone: "hand", local: { p: [0, 0, 0], r: [0, 0, 0, 1], s: [1, 1, 1] } }],
  };
  const assets: Record<string, ModelTemplate> = { [`ast_${"a".repeat(32)}`]: model, [`ast_${"b".repeat(32)}`]: { scene: prop, slots: [], slotMaterials: [] } };
  const scene = new Scene(), root = new Group();
  scene.add(root);
  const instance = binding.create({ scene, root, world: world.context, resources: { model: async (id: string) => assets[id], release() {} } } as unknown as RenderBindingContext);
  const [actor] = world.context.spawnActors([{
    id: actorId("a"), name: "Guard", class: null, parent: null, spatiallyLoaded: false, transform: { p: [0, 0, -10], r: [0, 0, 0, 1], s: [1, 1, 1] },
    components: { body: { type: "forge.skeletalMesh@1", model: `ast_${"a".repeat(32)}`, attachments: [{ socket: "Grip", model: `ast_${"b".repeat(32)}` }], ...component } },
  }]);
  world.beginPlay();
  instance.actorsAdded!([actor!]);
  await new Promise<void>((done) => setTimeout(done, 0));
  const camera = new PerspectiveCamera(45, 1, 0.1, 100);
  const mesh = () => root.getObjectByName("Body") as Mesh;
  /** What three calls before it draws a mesh, in any pass. */
  const draw = () => mesh().onBeforeRender(null as never, null as never, null as never, null as never, null as never, null as never);
  return {
    scene, root, world, mesh, draw,
    sync: (dt: number, seenBy: Camera | null = camera) => instance.sync!({ dt, camera: seenBy, cullCamera: seenBy }),
    move: (p: [number, number, number]) => { actor!.transform.p = p; },
    hand: () => root.getObjectByName("Axe")!.parent!.matrix.elements[13]!,
    end: () => { instance.dispose!(); world.dispose(); },
  };
}

test("a figure out of view keeps its clip time and events, and is posed the moment it comes back or something draws it", async () => {
  const figure = await crowdFigure({ castShadow: false });
  const heard: string[] = [];
  figure.world.services.require(SkeletalClipsKey).onAnimationEvent(({ name }) => heard.push(name));
  try {
    figure.sync(0.1);
    figure.draw();
    expect(figure.hand()).toBeCloseTo(0.1);

    figure.move([0, 0, 50]);
    figure.sync(0.1);
    figure.sync(0.4);
    figure.world.tick(0.01);
    expect(heard).toEqual(["step"]);
    expect(figure.hand()).toBeCloseTo(0.1);

    figure.draw(); // A reflection's camera, say.
    expect(figure.hand()).toBeCloseTo(0.6);

    figure.sync(1);
    figure.move([0, 0, -10]);
    figure.sync(0.1);
    expect(figure.hand()).toBeCloseTo(1.7);
  } finally {
    figure.end();
  }
});

test("a small figure is posed on some frames, never far behind its clip", async () => {
  const figure = await crowdFigure({ castShadow: false });
  try {
    figure.sync(0.1);
    figure.draw();
    const lag = (z: number) => {
      figure.move([0, 0, z]);
      let time = figure.hand(), poses = 0;
      figure.sync(0.1);
      time = figure.hand();
      for (let i = 0; i < 12; i += 1) {
        const before = figure.hand();
        figure.sync(0.1);
        time += 0.1;
        if (figure.hand() !== before) poses += 1;
        expect(time - figure.hand()).toBeLessThan(0.35);
      }
      return poses;
    };
    expect(lag(-5)).toBe(12);
    expect(lag(-40)).toBeLessThan(12);
  } finally {
    figure.end();
  }
});

test("out of view, a figure casts only while its shadow can fall into the view", async () => {
  const figure = await crowdFigure();
  const sun = new DirectionalLight();
  sun.castShadow = true;
  figure.scene.add(sun, sun.target);
  const shineTowards = (x: number, y: number, z: number) => { sun.position.set(-x, -y, -z); figure.scene.updateMatrixWorld(true); };
  try {
    shineTowards(0, -0.2, -1);
    figure.sync(0);
    figure.draw();
    figure.move([0, 0, 15]);
    figure.sync(0);
    expect(figure.mesh().castShadow).toBe(true);
    shineTowards(0, -0.2, 1);
    figure.sync(0);
    expect(figure.mesh().castShadow).toBe(false);
    figure.move([0, 0, -10]);
    figure.sync(0);
    expect(figure.mesh().castShadow).toBe(true);
  } finally {
    figure.end();
  }
});

test("a capsule shadow stands in for the model's own, only where shadow maps are drawn", async () => {
  const figure = await crowdFigure({ shadowShape: "capsule", capsuleRadius: 0.3 });
  try {
    figure.sync(0);
    expect(figure.mesh().castShadow).toBe(false);
    const capsules = figure.root.getObjectByName("capsule shadows") as InstancedMesh;
    expect([capsules.castShadow, capsules.count, capsules.layers.mask]).toEqual([true, 1, 1 << ZONE_SHADOW_LAYER]);
    capsules.geometry.computeBoundingBox();
    const box = capsules.geometry.boundingBox!.clone().applyMatrix4(capsules.matrix.fromArray(capsules.instanceMatrix.array));
    expect([box.min.y, box.max.y, box.max.x].map((value) => +value.toFixed(3))).toEqual([0, 1.8, 0.3]);
    expect(box.getCenter(new Vector3()).z).toBeCloseTo(-10);
  } finally {
    figure.end();
  }
});
