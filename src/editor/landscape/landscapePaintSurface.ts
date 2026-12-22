// Landscape Paint's edge controls and the drawn terrain's surface order (plan TGE.2).
import { enumOf, formFields, num } from "../../core/index.ts";
import type { EditableTerrain } from "../../engine/terrain/terrainEditing.ts";
import type { TerrainLayerTransition, TerrainLayerTurf, WorldTerrainLayerDef } from "../../engine/terrain/terrainTypes.ts";
import { createFormView } from "../ui/formView.ts";

const EDGE_DEFAULTS = { scale: 6, edgeWidth: 0.6 };

export function edgeForm(
  document: Document, layer: WorldTerrainLayerDef | undefined, others: readonly { id: string; label: string }[],
  disabled: boolean, warn: (message: string) => void, commit: (transition: TerrainLayerTransition | undefined) => void,
) {
  const edge = layer?.transition;
  const active = (edge?.amount ?? 0) > 0;
  return createFormView({
    document, disabled, warn, testIdPrefix: "landscape-layer-edge",
    fields: formFields({
      amount: num({ default: 0, min: 0, max: 1, step: 0.01, slider: [0, 1], label: "Amount", hint: "Boya sınırını parçalar ve daraltır. 0 kenarı kaldırır." }),
      ...(active ? {
        scale: num({ default: EDGE_DEFAULTS.scale, min: 0.5, max: 50, step: 0.1, slider: [0.5, 50], label: "Size (m)", hint: "Kenardaki desenin metre cinsinden boyu." }),
        edgeLayer: enumOf(["", ...others.map(({ id }) => id)], {
          default: "", labels: Object.fromEntries([["", "None"], ...others.map(({ id, label }) => [id, label])]),
          label: "Edge Layer", hint: "Kenarın dışındaki bantta görünen katman.",
        }),
        edgeWidth: num({ default: EDGE_DEFAULTS.edgeWidth, min: 0, max: 1, step: 0.01, slider: [0, 1], label: "Edge Width", hint: "Bant genişliği. 0 bandı kapatır." }),
      } : {}),
    }),
    value: active ? { ...edge, edgeLayer: edge?.edgeLayer ?? "" } : { amount: 0 },
    onChange: ({ phase, next }) => {
      if (phase !== "commit") return;
      const amount = Number(next.amount);
      const edgeLayer = next.edgeLayer;
      commit(amount === 0 ? undefined : {
        amount, scale: Number(next.scale ?? EDGE_DEFAULTS.scale),
        ...(typeof edgeLayer === "string" && edgeLayer ? { edgeLayer } : {}),
        edgeWidth: Number(next.edgeWidth ?? EDGE_DEFAULTS.edgeWidth),
      });
    },
  });
}

/** Patches and clumps over a grass layer; both at zero take the pattern off. */
export function turfForm(
  document: Document, layer: WorldTerrainLayerDef | undefined, disabled: boolean, warn: (message: string) => void,
  commit: (turf: TerrainLayerTurf | undefined) => void,
) {
  const turf = layer?.turf;
  return createFormView({
    document, disabled, warn, testIdPrefix: "landscape-layer-turf",
    fields: formFields({
      dry: num({ default: 0, min: 0, max: 1, step: 0.01, slider: [0, 1], label: "Dry Patches", hint: "Çimin içindeki soluk, kuru yamaların gücü." }),
      contrast: num({ default: 0, min: 0, max: 1, step: 0.01, slider: [0, 1], label: "Clump Contrast", hint: "Çim öbeklerinin aralarındaki koyu zeminden ne kadar ayrıldığı." }),
    }),
    value: { dry: turf?.dry ?? 0, contrast: turf?.contrast ?? 0 },
    onChange: ({ phase, next }) => {
      if (phase !== "commit") return;
      const dry = Number(next.dry), contrast = Number(next.contrast);
      commit(dry || contrast ? { seed: turf?.seed ?? 0, dry, contrast } : undefined);
    },
  });
}

/** The main track shading precedes weather; rut water finishes the surface afterward. */
export function createSurfaceOrder(doc: Document) {
  const element = doc.createElement("div");
  element.dataset.testid = "landscape-surface-order";
  const heading = doc.createElement("div");
  heading.className = "detail-hint";
  heading.textContent = "Surface Order";
  heading.title = "Yüzeyin alttan üste işlem sırası.";
  const list = doc.createElement("ol");
  Object.assign(list.style, { margin: "4px 0 6px", paddingInlineStart: "24px" });
  element.append(heading, list);
  const rows = [
    ["layer-paint", "Layer Paint", "Auto Paint, Splines ve fırça bu ağırlıklara yazar. Son uygulanan boya geçerlidir."],
    ["edges", "Edges", "Boya katmanlarının görsel kenar geçişleri."],
    ["ground-detail", "Ground Detail", "Detay normali, orman tabanı yamaları veya çim öbekleri olan katmanlar."],
    ["far-tint", "Far Tint", "Uzakta bitki örtüsünün zemine verdiği ton."],
    ["tracks", "Tracks", "İzler ıslaklık ve kar örtüsünden önce gölgelenir. Oluk suyu en son çizilir."],
    ["wetness-snow", "Wetness & Snow", "Dünya ortamının canlı ıslaklık ve kar örtüsü."],
  ].map(([id, label, hint]) => {
    const item = doc.createElement("li");
    item.dataset.testid = `landscape-surface-order-${id}`;
    item.title = hint!;
    const row = doc.createElement("div");
    row.className = "detail-row";
    const name = doc.createElement("span");
    name.textContent = label!;
    const state = doc.createElement("span");
    row.append(name, state);
    item.append(row);
    list.append(item);
    return { item, state };
  });
  const layerCount = (count: number): string => `${count} layer${count === 1 ? "" : "s"}`;
  const draw = (terrain: EditableTerrain): void => {
    const { layers } = terrain.session.world.def;
    const surface = terrain.paintSurface?.();
    const edges = layers.filter(({ transition }) => (transition?.amount ?? 0) > 0).length;
    const details = surface?.detailLayers ?? 0;
    const tracks = surface?.trackLayers ?? 0;
    const wet = surface?.wetness === true, snow = surface?.snow === true;
    const states: readonly [boolean, string][] = [
      [layers.length > 0, layerCount(layers.length)],
      [edges > 0, layerCount(edges)],
      [details > 0, layerCount(details)],
      [surface?.farTint === true, surface?.farTint ? "Active" : "Off"],
      [tracks > 0 || surface?.snowTracks === true, layerCount(tracks) + (surface?.snowTracks ? " + Snow" : "")],
      [wet || snow, wet && snow ? "Wetness & Snow" : wet ? "Wetness" : snow ? "Snow" : "Off"],
    ];
    rows.forEach(({ item, state }, i) => {
      const [active, value] = states[i]!;
      if (state.textContent !== value) {
        state.textContent = value;
        item.style.opacity = active ? "" : "0.5";
      }
    });
  };
  return { element, draw };
}
