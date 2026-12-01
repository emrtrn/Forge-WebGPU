import type { ActorId } from "../../core/index.ts";
import { worldMatrixOf } from "../../engine/edit/hierarchy.ts";
import { composeMat4, multiplyMat4, transformPoint } from "../../engine/math/affine.ts";
import { lakeBedDistance } from "../../engine/terrain/lakeBed.ts";
import { worldTerrainSplines } from "../../engine/terrain/landscapeSplineEdit.ts";
import type { TerrainEditing } from "../../engine/terrain/terrainEditing.ts";
import { lakePlacement } from "../../engine/water/lakePlacement.ts";
import { lakeBedStillCurrent, preflightLakeBed, prepareLakeBed } from "../../engine/water/terrainLakeBed.ts";
import { type LakeData } from "../../features/water/schema.ts";
import type { EditorSession } from "../session/editorSession.ts";
import { pushTerrainPatchStep } from "./landscapeSteps.ts";

export function createLakeBedAuthoring(editor: EditorSession, editing: TerrainEditing) {
  let job: AbortController | null = null;
  return {
    async bake(actorId: ActorId, key: string): Promise<string> {
      if (job) throw new Error("Bir göl yatağı işlemi sürüyor.");
      const actor = editor.level.actor(actorId);
      if (!actor || actor.class !== null || actor.locked) throw new Error("Düzenlenebilir bir Lake aktörü seçin.");
      const component = actor.components[key];
      if (component?.type !== "forge.lake@1") throw new Error("Lake bileşeni bulunamadı.");
      const data = component as unknown as LakeData;
      const terrain = data.terrain ? editing.find(data.terrain) : undefined;
      if (!terrain || editor.level.actor(terrain.actor)?.locked) throw new Error("Düzenlenebilir bir terrain bağlayın.");
      const world = terrain.session.world;
      const spline = worldTerrainSplines(world.def).find(({ id }) => id === data.bed.outlineSpline);
      if (!spline || spline.points.length < 3 || spline.segments.length !== spline.points.length) throw new Error("Yatak sınırı için tek bir kapalı spline seçin.");
      const points = new Map(spline.points.map((point) => [point.id, point]));
      const next = new Map(spline.segments.map((segment) => [segment.startPointId, segment.endPointId]));
      const first = spline.points[0]!.id;
      const ring: [number, number][] = [];
      const visited = new Set<string>();
      let at = first;
      while (points.has(at) && !visited.has(at)) {
        visited.add(at);
        const { position } = points.get(at)!;
        ring.push([position[0], position[2]]);
        at = next.get(at) ?? "";
      }
      if (at !== first || ring.length !== spline.points.length) throw new Error("Spline tek bir kapalı döngü oluşturmalı.");
      let matrix = worldMatrixOf((id) => editor.level.actor(id), actor);
      if (component.local) matrix = multiplyMat4(matrix, composeMat4(component.local.p, component.local.r, component.local.s));
      const [x, y, z] = transformPoint(matrix, [0, 0, 0]);
      const seed: [number, number] = [x, z];
      const { bed } = data;
      const lake = { ...lakePlacement(world.def, seed, data.size, y), seed, bed: {
        points: ring, smooth: spline.smooth === true, smoothness: spline.smoothness ?? 0.5,
        maxDepth: bed.depth, shoreSlopeDegrees: bed.shoreSlope, transitionWidth: bed.transition,
        ...(bed.shelfWidth > 0 ? { shelf: { width: bed.shelfWidth, depth: bed.shelfDepth } } : {}),
        ...(bed.shoreLayer ? { shorePaint: { layerId: bed.shoreLayer, strength: bed.shorePaint } } : {}),
      } };
      const plan = preflightLakeBed(world.def, lake);
      if (lakeBedDistance(plan.poly, x, z) <= 0) throw new Error("Lake tohumu kapalı spline'ın içinde olmalı.");
      const controller = new AbortController();
      job = controller;
      const before = JSON.stringify(actor);
      try {
        await terrain.demand(plan.keys);
        const preview = await prepareLakeBed(world, lake, undefined, controller.signal);
        controller.signal.throwIfAborted();
        if (editing.find(terrain.actor)?.session !== terrain.session || JSON.stringify(editor.level.actor(actorId)) !== before || !lakeBedStillCurrent(world, preview)) {
          throw new Error("Terrain veya Lake işlem sırasında değişti. Yeniden deneyin.");
        }
        if (preview.patches.length) pushTerrainPatchStep(editor, editing, terrain, "Bake Lake Bed", preview.patches, { apply: true });
        return preview.patches.length ? `${preview.patches.length} terrain tile güncellendi.` : "Göl yatağı güncel.";
      } finally {
        terrain.release(plan.keys);
        job = null;
      }
    },
    dispose() { job?.abort(); },
  };
}
