// Ground Marker: render binding. Every marker of the world is one instance of
// the shared drawing (render/sync/groundMarkers.ts), which exists from the
// first marker on; components and places are read each frame.
import { Matrix4 } from "three/webgpu";
import { parseComponentTypeTag, type ActorId, type WorldActor } from "../../core/index.ts";
import { createGroundMarkers, writeGroundMarker, type GroundMarkers } from "../../render/sync/groundMarkers.ts";
import { defineRenderBinding } from "../../render/sync/renderBinding.ts";
import { componentWorldMatrix } from "../../render/sync/transforms.ts";
import { GroundMarker, type GroundMarkerData } from "./schema.ts";

export default defineRenderBinding({
  feature: "forge.groundMarker",
  create(ctx) {
    const placed = new Map<ActorId, readonly string[]>();
    const matrix = new Matrix4();
    let drawing: GroundMarkers | null = null;
    const add = (actors: readonly WorldActor[]) => {
      for (const { id, components } of actors) {
        const keys = Object.keys(components).filter((key) => parseComponentTypeTag(components[key]!.type)?.name === GroundMarker.name);
        if (keys.length > 0) placed.set(id, keys);
      }
      if (placed.size > 0 && ctx.late) drawing ??= createGroundMarkers(ctx.late);
    };
    return {
      actorsAdded: add,
      actorsRemoved(actors) { for (const { id } of actors) placed.delete(id); },
      actorsChanged(changes) {
        for (const { actor, transformOnly } of changes) {
          if (transformOnly) continue;
          placed.delete(actor.id);
          add([actor]);
        }
      },
      sync({ camera }) {
        if (!drawing) return;
        if (!camera) return drawing.hide();
        const markers = [...placed].flatMap(([id, keys]) => {
          const actor = ctx.world.actor(id);
          return actor ? keys.map((key) => ({ actor, key, look: actor.components[key] as unknown as GroundMarkerData })) : [];
        }).filter(({ look }) => look.opacity > 0);
        drawing.update({ camera, exposure: ctx.output.exposure, count: markers.length }, (data) => {
          markers.forEach(({ actor, key, look }, index) => writeGroundMarker(data, index, componentWorldMatrix(ctx.world, actor, key, matrix), look));
        });
      },
      dispose() { drawing?.dispose(); },
    };
  },
});
