import { componentTypeTag } from "../../core/index.ts";
import { defineFeatureEditor, type DetailsExtensionContext } from "../../editor-sdk/index.ts";
import { TerrainEditingKey } from "../../engine/terrain/terrainEditing.ts";
import { Lake, LakeBedAuthoringKey, LakeEcosystem, MirrorPlane, Ocean, ReflectiveSurface, River, RIVER_WATER_LOOK_KEYS, RiverEcosystem, WaterStatusKey } from "./schema.ts";
import { createWaterBrushDetails } from "./editorBrush.ts";
import { createReachDetails } from "./editorReaches.ts";
import { createLockDetails } from "./editorLocks.ts";
import { createCountDetails } from "./editorCounts.ts";
import { createRiverLayerDetails, createRiverPreviewDetails, createRiverWaterDetails } from "./editorRiver.ts";

const types = [[Ocean, "Ocean"], [Lake, "Lake"], [River, "River"], [MirrorPlane, "Mirror Plane"], [ReflectiveSurface, "Reflective Surface"]] as const;

export default defineFeatureEditor({
  feature: "forge.water",
  components: {
    "forge.ocean": { icon: "reflection", outliner: "environment" },
    "forge.lake": { icon: "reflection", outliner: "environment" },
    "forge.river": {
      icon: "reflection", outliner: "environment",
      hiddenFields: ({ waterPreset }) => waterPreset === "custom" ? [] : RIVER_WATER_LOOK_KEYS,
    },
    "forge.mirrorPlane": { icon: "reflection", outliner: "environment" },
    "forge.reflectiveSurface": { icon: "reflection", outliner: "environment" },
  },
  addActor: types.map(([type, label]) => ({
    key: type.name,
    label,
    category: "Visual Effects",
    icon: "reflection",
    spatiallyLoaded: false,
    components: { water: { type: componentTypeTag(type) } },
    ...(type === Lake || type === Ocean || type === River ? { terrainLink: "water" } : {}),
    ...(type === Lake ? { lift: 0.05 } : {}),
  })),
  details: { [LakeEcosystem.name]: (ctx) => createWaterBrushDetails(ctx, "lake"),
    [RiverEcosystem.name]: (ctx) => {
      const element = ctx.document.createElement("div");
      const layers = createRiverLayerDetails(ctx), brush = createWaterBrushDetails(ctx, "river");
      element.append(...createRiverPreviewDetails(ctx), layers.element, createReachDetails(ctx), brush.element, createLockDetails(ctx), createCountDetails(ctx));
      return { element, dispose() { layers.dispose?.(); brush.dispose?.(); } };
    },
    ...Object.fromEntries([Ocean, Lake, River].map((type) => [type.name, (ctx: DetailsExtensionContext) => {
    const line = ctx.document.createElement("div");
    line.className = "detail-hint";
    line.dataset.testid = "water-status";
    const host = ctx.document.createElement("div");
    host.append(line);
    if (type === Lake) {
      const bake = ctx.document.createElement("button");
      bake.type = "button";
      bake.textContent = "Bake Lake Bed";
      bake.dataset.testid = "lake-bed-bake";
      bake.addEventListener("click", () => {
        const target = ctx.target(), authoring = ctx.service(LakeBedAuthoringKey);
        if (!target || !authoring) return;
        bake.disabled = true;
        void authoring.bake(target.actor, target.key).then((message) => ctx.status(message), (error: unknown) => {
          ctx.status(error instanceof Error ? error.message : String(error), "error");
        }).finally(() => { bake.disabled = false; });
      });
      host.append(bake);
    }
    const spline = type === River ? ctx.document.createElement("select") : null;
    const noSplines: readonly { id: string; name?: string }[] = [];
    let choices: typeof noSplines | null = null;
    if (spline) {
      spline.setAttribute("aria-label", "River terrain spline");
      spline.dataset.testid = "river-terrain-spline";
      spline.addEventListener("change", () => ctx.edit("Select river terrain spline", { spline: spline.value }));
      host.prepend(spline);
      host.append(createRiverWaterDetails(ctx));
    }
    const refresh = () => {
      const target = ctx.target();
      const message = target && ctx.service(WaterStatusKey)?.get(target.actor, target.key);
      if (message && message !== line.textContent) line.textContent = message;
      if (spline) {
        const value = ctx.value();
        const terrain = ctx.service(TerrainEditingKey)?.list().find((candidate) => candidate.actor === value.terrain);
        const available = terrain?.session.world.def.splines ?? noSplines;
        if (available !== choices) {
          choices = available;
          const blank = ctx.document.createElement("option");
          blank.textContent = "Terrain spline seçin";
          blank.value = "";
          spline.replaceChildren(blank, ...choices.map(({ id, name }) => {
            const option = ctx.document.createElement("option");
            option.textContent = name || id;
            option.value = id;
            return option;
          }));
        }
        spline.value = typeof value.spline === "string" ? value.spline : "";
      }
    };
    refresh();
    ctx.onFrame(refresh);
    return { element: host };
  }])) },
});
