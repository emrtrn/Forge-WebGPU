// Model Ghost: render binding. The model's parts with see-through, tinted
// copies of its materials (render/materials/ghostMaterial.ts). The nearest
// surface hides the rest of the model: each part first writes its depth alone.
//
// A ghost is not batched: there are a handful at a time.
import { DoubleSide, Group, Mesh, MeshBasicNodeMaterial, type Material, type NodeMaterial } from "three/webgpu";
import { parseComponentTypeTag, type ActorId, type WorldActor } from "../../core/index.ts";
import { createGhostMaterial, setGhostLook } from "../../render/materials/ghostMaterial.ts";
import { modelParts } from "../../render/resources/modelParts.ts";
import { slotMaterialIds } from "../../render/resources/modelSlots.ts";
import { resourceKey } from "../../render/resources/resourceCache.ts";
import { tagActorObject } from "../../render/sync/pickTags.ts";
import { defineRenderBinding } from "../../render/sync/renderBinding.ts";
import { componentWorldMatrix } from "../../render/sync/transforms.ts";
import { ModelGhost, type ModelGhostData } from "./schema.ts";

interface Ghost {
  readonly actor: ActorId;
  readonly key: string;
  readonly holder: Group;
  readonly keys: string[];
  readonly materials: NodeMaterial[];
  state: "waiting" | "ready" | "removed";
}

export default defineRenderBinding({
  feature: "forge.modelGhost",
  create(ctx) {
    const ghosts = new Map<string, Ghost>();
    // The model's depth alone, a hair behind its surface.
    const depthOnly = new MeshBasicNodeMaterial({ transparent: true, colorWrite: false, side: DoubleSide, polygonOffset: true, polygonOffsetFactor: 1, polygonOffsetUnits: 1 });
    depthOnly.name = "ghost depth";

    const removed = ({ state }: Ghost): boolean => state === "removed";
    const load = async (ghost: Ghost, model: string): Promise<void> => {
      ghost.keys.push(resourceKey.model(model));
      const template = await ctx.resources.model(model);
      if (removed(ghost)) return;
      const chosen = await Promise.all(slotMaterialIds(template, []).map((guid, index) => {
        const own = template.slots[index]!;
        if (!guid) return own;
        ghost.keys.push(ctx.resources.materialKey(guid));
        return ctx.resources.material(guid).catch(() => own);
      }));
      if (removed(ghost)) return;
      const holder = new Group();
      for (const { geometry, material, local, name } of modelParts(template, chosen)) {
        const own = createGhostMaterial(ctx.surfaceWeather?.material(material as Material) ?? (material as Material));
        ghost.materials.push(own);
        for (const [drawn, order] of [[depthOnly, 0], [own, 1]] as const) {
          const mesh = new Mesh(geometry, drawn);
          mesh.name = name;
          mesh.renderOrder = order;
          mesh.matrixAutoUpdate = false;
          mesh.matrix.copy(local);
          mesh.receiveShadow = drawn === own;
          holder.add(mesh);
        }
      }
      await ctx.prepare?.([holder]).catch(() => {});
      if (removed(ghost)) return;
      ghost.holder.add(holder);
      ghost.state = "ready";
    };
    const add = (actors: readonly WorldActor[]) => {
      for (const actor of actors) for (const [key, component] of Object.entries(actor.components)) {
        if (parseComponentTypeTag(component.type)?.name !== ModelGhost.name) continue;
        const { model } = component as unknown as ModelGhostData;
        if (!model) continue;
        const ghost: Ghost = { actor: actor.id, key, holder: new Group(), keys: [], materials: [], state: "waiting" };
        ghost.holder.name = `${actor.name}/${key}`;
        ghost.holder.matrixAutoUpdate = false;
        ghost.holder.visible = false;
        tagActorObject(ghost.holder, actor.id);
        ctx.root.add(ghost.holder);
        ghosts.set(`${actor.id}/${key}`, ghost);
        // Counted by the cache and reported by the host; the ghost stays empty.
        load(ghost, model).catch(() => { if (ghost.state === "waiting") ghost.state = "ready"; });
      }
    };
    const remove = (actor: ActorId) => {
      for (const [id, ghost] of ghosts) {
        if (ghost.actor !== actor) continue;
        ghosts.delete(id);
        ghost.state = "removed";
        ghost.holder.removeFromParent();
        for (const material of ghost.materials) material.dispose();
        for (const key of ghost.keys) ctx.resources.release(key);
      }
    };
    return {
      isActorReady: (id) => ![...ghosts.values()].some(({ actor, state }) => actor === id && state === "waiting"),
      actorsAdded: add,
      actorsRemoved(actors) { for (const { id } of actors) remove(id); },
      actorsChanged(changes) {
        for (const { actor, transformOnly } of changes) if (!transformOnly) { remove(actor.id); add([actor]); }
      },
      sync() {
        for (const { actor: id, key, holder, materials } of ghosts.values()) {
          const actor = ctx.world.actor(id);
          if (!actor) continue;
          const look = actor.components[key] as unknown as ModelGhostData;
          holder.visible = look.opacity > 0;
          for (const material of materials) setGhostLook(material, look);
          componentWorldMatrix(ctx.world, actor, key, holder.matrix);
          holder.matrixWorldNeedsUpdate = true;
        }
      },
      dispose() {
        for (const { actor } of [...ghosts.values()]) remove(actor);
        depthOnly.dispose();
      },
    };
  },
});
