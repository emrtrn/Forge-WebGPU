import { expect, test } from "vitest";
import { BoxGeometry, Group, Mesh, MeshStandardMaterial, MeshStandardNodeMaterial } from "three/webgpu";
import { createServices, type WorldActor } from "../../core/index.ts";
import { actorId } from "../../core/level/testKit.ts";
import type { WorldResources } from "../../render/resources/worldResources.ts";
import type { RenderBindingContext } from "../../render/sync/renderBinding.ts";
import binding from "./render.ts";

test("a ghost shows its own see-through copy, follows the live component and gives everything back", async () => {
  const scene = new Group(), root = new Group(), own = new MeshStandardMaterial({ color: "#884422" }), painted = new MeshStandardNodeMaterial();
  scene.add(new Mesh(new BoxGeometry(), own), new Mesh(new BoxGeometry(), painted));
  const actor = {
    id: actorId("a"), name: "Ghost", parent: null, origin: "spawned", transform: { p: [4, 0, 0], r: [0, 0, 0, 1], s: [2, 2, 2] },
    components: { ghost: { type: "forge.modelGhost@1", model: "depot", color: "#00ff00", tint: 0.5, opacity: 0.4 } },
  } as unknown as WorldActor;
  const released: string[] = [];
  const resources = { model: async () => ({ scene, slots: [own, painted], slotMaterials: [] }), release: (key: string) => released.push(key) } as unknown as WorldResources;
  const instance = binding.create({ root, resources, world: { actor: () => actor, services: createServices() } } as unknown as RenderBindingContext);
  const frame = { dt: 0, camera: null, cullCamera: null };
  instance.actorsAdded!([actor]);
  expect(instance.isActorReady!(actor.id)).toBe(false);
  await new Promise<void>((done) => setTimeout(done, 0));
  expect(instance.isActorReady!(actor.id)).toBe(true);

  instance.sync!(frame);
  const holder = root.children[0]!, drawn: Mesh[] = [];
  holder.traverse((object) => { if (object instanceof Mesh) drawn.push(object); });
  const seen = drawn.filter(({ material }) => (material as MeshStandardNodeMaterial).colorWrite);
  expect(seen).toHaveLength(2);
  expect(seen.every(({ material, castShadow }) => (material as MeshStandardNodeMaterial).transparent && !castShadow && material !== own && material !== painted)).toBe(true);
  expect(own.transparent || painted.transparent, "the model's materials are left alone").toBe(false);
  const look = seen[0]!.material as unknown as { forgeGhostOpacity: number; color: { getHexString(): string } };
  expect(look.forgeGhostOpacity).toBe(0.4);
  expect(look.color.getHexString()).toBe("884422");
  expect([holder.matrix.elements[0], holder.matrix.elements[12]]).toEqual([2, 4]);

  Object.assign(actor.components.ghost!, { opacity: 0 });
  instance.sync!(frame);
  expect(holder.visible).toBe(false);
  instance.actorsRemoved!([actor]);
  expect(root.children).toEqual([]);
  expect(released).toEqual(["model:depot"]);
});
