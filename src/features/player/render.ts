import { Box3, Matrix4 } from "three/webgpu";
import { parseComponentTypeTag, type ActorId, type ComponentData, type WorldActor } from "../../core/index.ts";
import { transformPoint, type Mat4 } from "../../engine/math/affine.ts";
import { roadDecorationPlacements } from "../../engine/spline/gameplaySpline.ts";
import { actorMatrix, componentMatrix } from "../../engine/world/worldMatrices.ts";
import { modelParts } from "../../render/resources/modelParts.ts";
import { slotMaterialIds } from "../../render/resources/modelSlots.ts";
import { resourceKey } from "../../render/resources/resourceCache.ts";
import { createInstanceBatch } from "../../render/sync/instanceBatches.ts";
import { defineRenderBinding } from "../../render/sync/renderBinding.ts";
import { composeTransform } from "../../render/sync/transforms.ts";
import { GameplaySpline } from "./schema.ts";

type Spline = ComponentData<typeof GameplaySpline>;

export default defineRenderBinding({
  feature: "forge.player",
  create(ctx) {
    const entries = new Map<ActorId, { ready(): boolean; frame(actor: WorldActor): void; dispose(): void }[]>();
    const matrix = new Matrix4();
    const make = (id: ActorId, key: string, spline: Spline, decoration: Spline["decorations"][number]) => {
      const guid = decoration.model!;
      const held = [resourceKey.model(guid)];
      const batch = createInstanceBatch({ name: "Road Decorations", source: "roadDecorations", parent: ctx.root, castShadow: true, pick: false });
      let previous: Mat4 | null = null, placements = 0, disposed = false, pending = true;
      void ctx.resources.model(guid).then(async (model) => {
        if (disposed) return;
        const materials = await Promise.all(slotMaterialIds(model, []).map((id, i) => {
          const fallback = model.slots[i]!;
          if (!id) return fallback;
          held.push(ctx.resources.materialKey(id));
          return ctx.resources.material(id).catch(() => fallback);
        }));
        if (!disposed) batch.setParts(modelParts(model, materials), 0, 0, new Box3().setFromObject(model.scene));
      }).finally(() => { pending = false; }).catch(() => {});
      return {
        ready: () => !pending,
        frame(actor: WorldActor) {
          const world = componentMatrix(actor, key, actorMatrix(actor, ctx.world.actor));
          if (!previous || world.some((value, i) => value !== previous![i])) {
            previous = world;
            const points = spline.points.map((point) => transformPoint(world, point));
            const next = roadDecorationPlacements(points, spline.closed, decoration.spacing, decoration.lateralOffset, decoration.scale);
            next.forEach((placement, i) => batch.set(String(i), composeTransform(placement, matrix), null, id));
            for (let i = next.length; i < placements; i++) batch.delete(String(i));
            placements = next.length;
          }
          batch.flush();
        },
        dispose() {
          disposed = true; batch.dispose();
          for (const resource of held) ctx.resources.release(resource);
        },
      };
    };
    const add = (actors: readonly WorldActor[]) => {
      for (const actor of actors) {
        const decorations = Object.entries(actor.components).flatMap(([key, component]) => {
          if (parseComponentTypeTag(component.type)?.name !== GameplaySpline.name) return [];
          const spline = component as unknown as Spline;
          return (spline.decorations ?? []).filter(({ model }) => model).map((rule) => make(actor.id, key, spline, rule));
        });
        if (decorations.length) entries.set(actor.id, decorations);
      }
    };
    const remove = (id: ActorId) => {
      for (const entry of entries.get(id) ?? []) entry.dispose();
      entries.delete(id);
    };
    return {
      actorsAdded: add,
      actorsRemoved(actors) { for (const { id } of actors) remove(id); },
      actorsChanged(changes) {
        for (const { actor, transformOnly } of changes) if (!transformOnly) { remove(actor.id); add([actor]); }
      },
      isActorReady: (id) => entries.get(id)?.every((entry) => entry.ready()) ?? true,
      sync() {
        for (const [id, decorations] of entries) {
          const actor = ctx.world.actor(id);
          if (actor) for (const decoration of decorations) decoration.frame(actor);
        }
      },
      dispose() { for (const id of entries.keys()) remove(id); },
    };
  },
});
