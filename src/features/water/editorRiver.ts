import { createServiceKey, normalizeJsonAsset } from "../../core/index.ts";
import type { DetailsExtensionContext } from "../../editor-sdk/index.ts";
import type { RiverMask } from "../../engine/water/ecosystem/riverMaskGrid.ts";
import { NO_RIVER_ISLAND, RIVER_ECOSYSTEM_CATEGORIES, RIVER_WATER_LOOKS, riverCategoryLabels, RiverEcosystemProfileAssetType, RiverInactiveProfilesKey, riverWaterLabels, WaterStatusKey, type RiverEcosystemData, type RiverEcosystemProfileData } from "./schema.ts";

type Layer = Pick<RiverEcosystemProfileData["layers"][number], "id" | "category">;

type Mode = RiverMask["mode"] | "off";
export interface RiverPreview {
  mode: Mode;
  layer: string;
  drawn: Mode;
}
export const RiverPreviewKey = createServiceKey<RiverPreview>("forge.editor.riverPreview");

const modes: Record<Mode, [string, string]> = {
  off: ["Off", "Renkli maske kapalı."],
  depth: ["Water Depth", "Sarı kıyı, turkuaz sığ su, mavi 2 m ve üzeri."],
  flow: ["Flow", "Maviden turuncuya akış hızı artar (0–3 m/sn)."],
  curvature: ["Curvature", "Turuncu dış kıyı, beyaz düz hat, yeşil iç kıyı."],
  shelter: ["Shelter", "Mavi açık (0), sarı korunaklı (1)."],
  reaches: ["Reaches", "Her kesim ayrı renkte, seçili kesim daha belirgin."],
  brush: ["Brush", "Yeşil boya, sarı silgi, kırmızı dışlama. Kilit açık mavi, pasifse mor."],
};

export function createRiverPreviewDetails(ctx: DetailsExtensionContext) {
  const doc = ctx.document, row = doc.createElement("label"), caption = doc.createElement("span");
  const select = doc.createElement("select"), hint = doc.createElement("div");
  const preview = ctx.service(RiverPreviewKey);
  row.className = "detail-row";
  caption.textContent = "Mask Preview";
  select.dataset.testid = "river-mask-preview";
  hint.className = "detail-hint";
  for (const [value, [label]] of Object.entries(modes)) {
    const option = doc.createElement("option");
    option.value = value;
    option.textContent = label;
    select.append(option);
  }
  row.append(caption, select);
  select.disabled = !preview;
  if (preview) {
    select.value = preview.mode;
    hint.textContent = modes[preview.mode][1];
    select.addEventListener("change", () => {
      preview.mode = select.value as Mode;
      select.ariaBusy = String(preview.drawn !== preview.mode);
      hint.textContent = modes[preview.mode][1];
    });
    ctx.onFrame(() => {
      const busy = String(preview.drawn !== preview.mode);
      if (select.ariaBusy !== busy) select.ariaBusy = busy;
    });
  }
  return [row, hint];
}

/** What Auto chose, and a Custom river that starts from the water now drawn. */
export function createRiverWaterDetails(ctx: DetailsExtensionContext) {
  const doc = ctx.document, element = doc.createElement("div"), line = doc.createElement("div");
  const customize = doc.createElement("button");
  line.className = "detail-hint";
  line.dataset.testid = "river-water-preset";
  customize.type = "button";
  customize.className = "detail-inline-button";
  customize.textContent = "Customize Water";
  customize.title = "Görünen suyun değerlerini kopyalar ve Water Preset'i Custom yapar.";
  customize.dataset.testid = "river-water-customize";
  const drawn = () => {
    const target = ctx.target();
    return target ? ctx.service(WaterStatusKey)?.riverWater?.(target.actor, target.key) : undefined;
  };
  customize.addEventListener("click", () => {
    const preset = drawn();
    if (preset) ctx.edit("Customize River Water", { waterPreset: "custom", ...RIVER_WATER_LOOKS[preset] });
  });
  const refresh = () => {
    const preset = ctx.value().waterPreset === "custom" ? undefined : drawn();
    const text = preset ? `Su görünümü: ${riverWaterLabels[preset]}` : "";
    if (line.textContent !== text) line.textContent = text;
    element.hidden = !preset;
  };
  element.append(line, customize);
  refresh();
  ctx.onFrame(refresh);
  return element;
}

export const RiverEcosystemLayersKey = createServiceKey<{
  readonly writable: boolean;
  layers(profile: string): Promise<readonly Layer[]>;
}>("forge.editor.riverEcosystemLayers");

export function createRiverEcosystemLayers(writable: boolean, read: (profile: string) => Promise<string | undefined>) {
  // Details is rebuilt on every committed edit. Share pending reads until the profile changes.
  const cache = new Map<string, Promise<readonly Layer[]>>();
  const load = async (profile: string) => {
    const text = await read(profile);
    if (!text) throw new Error("Profil bulunamadı.");
    const { value, ok } = normalizeJsonAsset(RiverEcosystemProfileAssetType, JSON.parse(text), { strict: true });
    if (!ok || !value || value.id !== profile) throw new Error("Profil katmanları okunamadı.");
    const seen = new Set<string>();
    return value.layers.filter(({ id }) => {
      if (!id || seen.has(id)) return false;
      seen.add(id);
      return true;
    }).map(({ id, category }) => ({ id, category }));
  };
  return {
    writable,
    layers(profile: string) {
      const pending = cache.get(profile);
      if (pending) return pending;
      const result = load(profile);
      cache.set(profile, result);
      void result.catch(() => { if (cache.get(profile) === result) cache.delete(profile); });
      return result;
    },
    invalidateProfile(profile: string) { cache.delete(profile); },
  };
}

export function createRiverLayerDetails(ctx: DetailsExtensionContext) {
  const doc = ctx.document, element = doc.createElement("div");
  const service = ctx.service(RiverEcosystemLayersKey), profile = ctx.value().profile;
  const problem = (message: string) => {
    const line = doc.createElement("div");
    line.className = "detail-hint";
    line.dataset.testid = "river-profile-problem";
    line.textContent = message;
    element.replaceChildren(line);
  };
  if (!service || typeof profile !== "string" || !profile) {
    problem("Katmanları görmek için bir nehir ekosistemi profili seçin.");
    return { element };
  }

  const row = doc.createElement("label"), caption = doc.createElement("span"), select = doc.createElement("select");
  row.className = "detail-row";
  caption.textContent = "Profile Layer";
  select.dataset.testid = "river-layer-select";
  row.append(caption, select);
  const add = doc.createElement("button");
  add.type = "button";
  add.className = "detail-inline-button";
  add.textContent = "Add Layer Density";
  add.dataset.testid = "river-layer-add";
  select.disabled = add.disabled = true;
  const notice = doc.createElement("div"), target = ctx.target();
  notice.className = "detail-hint";
  notice.dataset.testid = "river-profile-inactive";
  notice.textContent = NO_RIVER_ISLAND;
  notice.hidden = true;
  element.append(notice, row, add);

  let disposed = false;
  const entries = () => (ctx.value().layerDensity as RiverEcosystemData["layerDensity"] | undefined) ?? [];
  const profileInactive = () => !!target && ctx.service(RiverInactiveProfilesKey)?.get(target.actor) === profile;
  const refresh = () => {
    const inactive = profileInactive();
    notice.hidden = !inactive;
    select.disabled = inactive || select.selectedIndex < 0;
    add.disabled = inactive || !service.writable || !select.value || !!select.selectedOptions[0]?.disabled;
  };
  ctx.onFrame(() => {
    if (profileInactive() !== !notice.hidden) refresh();
  });
  select.addEventListener("change", refresh);
  add.addEventListener("click", () => {
    const layer = select.value, current = entries();
    if (disposed || !service.writable || !layer || current.some(entry => entry.layer.trim() === layer)) return;
    ctx.edit("Add Layer Density", { layerDensity: [...current, { layer, multiplier: 1 }] });
  });
  void service.layers(profile).then(layers => {
    if (disposed) return;
    const used = new Set(entries().map(entry => entry.layer.trim()));
    for (const category of RIVER_ECOSYSTEM_CATEGORIES) {
      const group = doc.createElement("optgroup");
      group.label = riverCategoryLabels[category];
      for (const layer of layers) {
        if (layer.category !== category) continue;
        const option = doc.createElement("option");
        option.value = option.textContent = layer.id;
        option.disabled = used.has(layer.id);
        group.append(option);
      }
      if (group.childElementCount) select.append(group);
    }
    select.selectedIndex = Array.from(select.options).findIndex(option => !option.disabled);
    refresh();
  }).catch(() => {
    if (!disposed) problem("Nehir ekosistemi profili bulunamadı veya okunamadı. Kayıtlı yoğunluk ayarları korunuyor.");
  });
  return { element, dispose: () => { disposed = true; } };
}
