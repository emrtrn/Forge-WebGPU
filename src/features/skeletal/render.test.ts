import { expect, test } from "vitest";
import { AnimationClip, Bone, Group, Vector3, VectorKeyframeTrack } from "three/webgpu";
import { createServices, type WorldActor } from "../../core/index.ts";
import { actorId } from "../../core/level/testKit.ts";
import type { RenderBindingContext } from "../../render/sync/renderBinding.ts";
import type { ModelTemplate, WorldResources } from "../../render/resources/worldResources.ts";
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

  instance.sync!({ dt: 0, camera: null });
  const attached = root.getObjectByName("Test Prop")!;
  expect(attached.getWorldPosition(new Vector3()).toArray()).toEqual([5, 0, 0]);
  expect(attached.getWorldScale(new Vector3()).toArray()).toEqual([2, 2, 2]);
  instance.sync!({ dt: 0.5, camera: null });
  expect(attached.getWorldPosition(new Vector3()).toArray()).toEqual([5, 1, 0]);
  expect(bone.position.toArray()).toEqual([0, 0, 0]);
  instance.actorsRemoved!([actor]);
  expect(root.getObjectByName("Test Prop")).toBeUndefined();
  expect(released).toEqual(["model:rig", "model:prop"]);
});
