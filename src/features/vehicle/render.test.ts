import { expect, test } from "vitest";
import { BoxGeometry, Group, Mesh, MeshBasicMaterial, Raycaster, Vector3 } from "three/webgpu";
import { createSchemaRegistry, installFeatures, type ActorDoc } from "../../core/index.ts";
import { actorId } from "../../core/level/testKit.ts";
import { resolveQualitySettings } from "../../engine/perf/qualityProfiles.ts";
import { VehicleServiceKey } from "../../engine/physics/vehicle/worldVehicle.ts";
import { createResourceCache } from "../../render/resources/resourceCache.ts";
import { actorOfHit } from "../../render/sync/pickTags.ts";
import { createRenderFeature, type RenderWorld } from "../../render/sync/renderWorld.ts";
import { createWorld } from "../../runtime/world.ts";
import feature from "./feature.ts";
import binding from "./render.ts";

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
