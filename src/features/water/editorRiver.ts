import { createServiceKey, normalizeJsonAsset } from "../../core/index.ts";
import type { DetailsExtensionContext } from "../../editor-sdk/index.ts";
import { RIVER_ECOSYSTEM_CATEGORIES, riverCategoryLabels, RiverEcosystemProfileAssetType, type RiverEcosystemData, type RiverEcosystemProfileData } from "./schema.ts";

type Layer = Pick<RiverEcosystemProfileData["layers"][number], "id" | "category">;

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
  element.append(row, add);

  let disposed = false;
  const entries = () => (ctx.value().layerDensity as RiverEcosystemData["layerDensity"] | undefined) ?? [];
  const refresh = () => { add.disabled = !service.writable || !select.value || !!select.selectedOptions[0]?.disabled; };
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
    select.disabled = select.selectedIndex < 0;
    refresh();
  }).catch(() => {
    if (!disposed) problem("Nehir ekosistemi profili bulunamadı veya okunamadı. Kayıtlı yoğunluk ayarları korunuyor.");
  });
  return { element, dispose: () => { disposed = true; } };
}
