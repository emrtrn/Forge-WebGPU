import { expect, test } from "vitest";
import { BoxGeometry, Group, Mesh, MeshBasicMaterial, Raycaster, Vector3 } from "three/webgpu";
import { createSchemaRegistry, installFeatures, type ActorDoc, type WorldActor } from "../../core/index.ts";
import type { RenderBindingContext } from "../../render/sync/renderBinding.ts";
import { actorId } from "../../core/level/testKit.ts";
import { resolveQualitySettings } from "../../engine/perf/qualityProfiles.ts";
import { VehicleServiceKey } from "../../engine/physics/vehicle/worldVehicle.ts";
import { DamageDentsKey } from "../../engine/physics/damageService.ts";
import { createResourceCache } from "../../render/resources/resourceCache.ts";
import { actorOfHit } from "../../render/sync/pickTags.ts";
import { createRenderFeature, type RenderWorld } from "../../render/sync/renderWorld.ts";
import { createWorld } from "../../runtime/world.ts";
import feature from "./feature.ts";
import binding from "./render.ts";

test("the intact body batches only rigid opaque parts and restores source order before detachment", async () => {
  const root = new Group(), scene = new Group(), axle = new Group();
  const geometry = new BoxGeometry(), metal = new MeshBasicMaterial(), glass = new MeshBasicMaterial({ transparent: true });
  const panel = (name: string, x: number, material = metal) => {
    const mesh = new Mesh(geometry, material);
    mesh.name = name; mesh.position.x = x;
    return mesh;
  };
  axle.name = "wheel";
  axle.add(panel("hub", 0, metal));
  scene.add(panel("left", -2), panel("right", 2), axle, panel("window", 0, glass), panel("rear", 1, glass));
  const actor = {
    id: actorId("2"), name: "Truck", parent: null, transform: { p: [0, 0, 0], r: [0, 0, 0, 1], s: [1, 1, 1] },
    components: { vehicle: { type: "forge.vehicle@1", model: "ast_00000000000000000000000000000001" } },
  } as unknown as WorldActor;
  const target = { meshes: () => [], revision: 0, gone: new Set<number>() };
  const dents = { of: () => ({ component: "vehicle", target, scale: [1, 1, 1], wear: null }) };
  const vehicles = {
    state: () => ({ wheels: [{ steering: 0, rotation: 1, suspensionLength: 0.1 }] }),
    definition: () => ({ wheels: [{ suspensionRestLength: 0.1, visualNode: "wheel" }] }),
  };
  const instance = binding.create({
    root, world: { actor: () => actor, services: { get: (key: unknown) => key === VehicleServiceKey ? vehicles : key === DamageDentsKey ? dents : null } },
    resources: { model: async () => ({ scene }), release() {} },
  } as unknown as RenderBindingContext);
  const sync = () => instance.sync!({ dt: 0, camera: null, cullCamera: null });
  try {
    instance.actorsAdded!([actor]);
    await expect.poll(() => !!root.getObjectByName("left")).toBe(true);
    sync();
    const body = root.getObjectByName("left")!.parent!;
    const merged = body.children.at(-1) as Mesh;
    expect(body.children.map(o => o.visible)).toEqual([false, false, true, true, true, true]);
    expect(root.getObjectByName("hub")!.visible).toBe(true);
    expect(root.getObjectByName("wheel")!.rotation.x).toBeCloseTo(1);
    merged.geometry.computeBoundingBox();
    expect(merged.geometry.boundingBox!.min.x).toBe(-2.5);
    expect(merged.geometry.boundingBox!.max.x).toBe(2.5);
    let disposed = false;
    merged.geometry.addEventListener("dispose", () => { disposed = true; });
    target.gone.add(0); target.revision++;
    sync(); sync();
    expect(disposed).toBe(true);
    expect(body.children.map(o => o.visible)).toEqual([false, true, true, true, true]);
    expect(scene.children.every(o => o.visible)).toBe(true);
  } finally { instance.dispose?.(); geometry.dispose(); metal.dispose(); glass.dispose(); }
});

test("streamed vehicles wait for their model before drawing fallback wheels, including on load failure", async () => {
  const root = new Group();
  const actor = {
    id: actorId("2"), name: "Truck", parent: null, transform: { p: [0, 0, 0], r: [0, 0, 0, 1], s: [1, 1, 1] },
    components: { vehicle: { type: "forge.vehicle@1", model: "ast_00000000000000000000000000000001" } },
  } as unknown as WorldActor;
  const vehicles = {
    state: () => ({ wheels: [{ steering: 0, rotation: 0, suspensionLength: 0.1 }] }),
    definition: () => ({ wheels: [{ radius: 0.5, position: [1, 0, 1], suspensionRestLength: 0.1, visualNode: "wheel" }] }),
  };
  const instance = binding.create({
    root, world: { actor: () => actor, services: { get: (key: unknown) => key === VehicleServiceKey ? vehicles : null } },
    resources: { model: async () => { throw new Error("missing model"); }, release() {} },
  } as unknown as RenderBindingContext);
  const sync = () => instance.sync!({ dt: 0, camera: null, cullCamera: null });
  try {
    instance.actorsAdded!([actor]);
    sync();
    expect(root.children[0]!.children).toHaveLength(0);
    await Promise.resolve();
    sync();
    expect(root.children[0]!.children).toHaveLength(1);
  } finally {
    instance.dispose?.();
  }
});

test("the rendered vehicle follows the editor pose and a hit on its body identifies the actor", async () => {
  const registry = createSchemaRegistry();
  installFeatures([feature], registry);
  const cache = createResourceCache();
  const attached: RenderWorld[] = [];
  const template = new Group();
  template.name = "Truck body";
  const geometry = new BoxGeometry(2, 2, 4);
  const material = new MeshBasicMaterial();
  template.add(new Mesh(geometry, material));
  const render = createRenderFeature({
    cache,
    models: { load: async () => ({ scene: template, slots: [], slotMaterials: [] }) },
    features: [feature],
    bindings: [binding],
    name: "editor",
    camera: () => null,
    quality: () => resolveQualitySettings("high"),
    attach: (world) => attached.push(world),
  });
  const world = createWorld({ mode: "editor", registry, strict: true, resolveClass: () => undefined, features: [feature, render] });
  const actor: ActorDoc = {
    id: actorId("1"),
    name: "Truck",
    class: null,
    parent: null,
    spatiallyLoaded: true,
    transform: { p: [6, 2, -4], r: [0, 0, 0, 1], s: [1, 1, 1] },
    components: {
      vehicle: {
        type: "forge.vehicle@1",
        parent: null,
        local: { p: [0, 1, 0], r: [0, 0, 0, 1], s: [1, 1, 1] },
        model: "ast_00000000000000000000000000000001",
      },
    },
  };
  world.init();
  try {
    expect(world.services.get(VehicleServiceKey)).toBeUndefined();
    world.addActors([actor], "level");
    world.beginPlay();
    const scene = attached[0]!.scene;
    await expect.poll(() => scene.getObjectByName("Truck body")).toBeDefined();
    world.tick(0.016);

    const body = scene.getObjectByName("Truck body")!;
    expect(body.getWorldPosition(new Vector3()).toArray()).toEqual([6, 3, -4]);
    scene.updateMatrixWorld(true);
    const ray = new Raycaster(new Vector3(6, 10, -4), new Vector3(0, -1, 0));
    const hit = ray.intersectObject(body, true)[0]!;
    expect(hit.point.y).toBeCloseTo(4);
    expect(actorOfHit(hit)).toBe(actor.id);

    world.updateActors([{ ...actor, transform: { p: [-2, 4, 8], r: [0, 1, 0, 0], s: [1, 1, 1] } }]);
    world.tick(0.016);
    expect(body.getWorldPosition(new Vector3()).toArray()).toEqual([-2, 5, 8]);
    expect(body.getWorldDirection(new Vector3()).toArray()).toEqual([0, 0, -1]);
  } finally {
    world.dispose();
    geometry.dispose();
    material.dispose();
  }
});
