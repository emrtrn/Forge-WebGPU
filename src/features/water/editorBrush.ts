import { createServiceKey, type ActorId } from "../../core/index.ts";
import type { DetailsExtensionContext } from "../../editor-sdk/index.ts";
import type { LakeBrushLayer, LakeBrushMode } from "../../engine/water/ecosystem/lakeBrushMask.ts";

export interface LakeBrushTarget { readonly actor: ActorId; readonly key: string }

export interface LakeBrushRequest extends LakeBrushTarget {
  readonly profile: string;
  readonly mode: LakeBrushMode;
  readonly radius: number;
  readonly layer: string;
  value(): Readonly<Record<string, unknown>>;
  commit(mask: readonly LakeBrushLayer[]): void;
}

export const LakeEcosystemBrushKey = createServiceKey<{
  layers(profile: string): Promise<readonly string[]>;
  get(target: LakeBrushTarget): LakeBrushRequest | null;
  start(request: LakeBrushRequest): boolean;
  stop(): void;
}>("forge.editor.lakeEcosystemBrush");

const tools = [
  ["paint", "Paint Layer", "Uygun ekolojik alanın seyrek kenarlarını doldurur."],
  ["erase", "Erase Layer", "Seçili katmanın örneklerini kaldırır."],
  ["restore", "Restore Layer", "Seçili katmanın boyasını ve silmelerini temizler."],
  ["exclude", "Exclude All Layers", "Bütün ekosistem katmanlarını bu alandan çıkarır."],
  ["clearExclusion", "Clear Exclusion", "Bütün katmanlara uygulanan yasağı kaldırır."],
] as const satisfies readonly [LakeBrushMode, string, string][];

export function createLakeBrushDetails(ctx: DetailsExtensionContext): { element: HTMLElement; dispose?(): void } {
  const doc = ctx.document, element = doc.createElement("div");
  const service = ctx.service(LakeEcosystemBrushKey), target = ctx.target(), profile = ctx.value().profile;
  if (!target || !service || typeof profile !== "string" || !profile || ctx.value().enabled !== true) return { element };

  const active = service.get(target);
  const mode = doc.createElement("select"), layer = doc.createElement("select"), radius = doc.createElement("input");
  mode.dataset.testid = "lake-brush-mode";
  layer.dataset.testid = "lake-brush-layer";
  radius.dataset.testid = "lake-brush-radius";
  radius.type = "number";
  radius.min = "2";
  radius.max = "30";
  radius.step = "1";
  radius.value = String(active?.radius ?? 6);
  for (const [value, label, hint] of tools) {
    const option = doc.createElement("option");
    option.value = value;
    option.textContent = label;
    option.title = hint;
    mode.append(option);
  }
  mode.value = active?.mode ?? "paint";

  const button = doc.createElement("button");
  button.type = "button";
  button.className = "detail-inline-button";
  button.dataset.testid = "lake-brush-toggle";
  const needsLayer = () => mode.value !== "exclude" && mode.value !== "clearExclusion";
  const refresh = () => {
    const on = service.get(target) !== null;
    layer.disabled = on || !needsLayer();
    mode.disabled = radius.disabled = on;
    button.disabled = !on && needsLayer() && !layer.value;
    button.textContent = on ? "Finish Brush" : "Start Brush";
    mode.title = tools.find(([id]) => id === mode.value)?.[2] ?? "";
  };
  const row = (caption: string, control: HTMLElement) => {
    const label = doc.createElement("label"), name = doc.createElement("span");
    label.className = "detail-row";
    name.textContent = caption;
    label.append(name, control);
    return label;
  };
  mode.addEventListener("change", refresh);
  layer.addEventListener("change", refresh);
  button.addEventListener("click", () => {
    if (service.get(target)) { service.stop(); refresh(); return; }
    const tool = tools.find(([id]) => id === mode.value);
    if (!tool) return;
    const metres = Math.min(30, Math.max(2, radius.valueAsNumber || 6));
    radius.value = String(metres);
    if (service.start({ ...target, profile, mode: tool[0], radius: metres, layer: layer.value, value: ctx.value,
      commit: (brushMask) => ctx.edit(tool[1], { brushMask }),
    })) refresh();
  });
  element.append(row("Brush Mode", mode), row("Brush Layer", layer), row("Brush Radius (m)", radius), button);
  let disposed = false;
  void service.layers(profile).then((ids) => {
    if (disposed) return;
    for (const id of ids) {
      const option = doc.createElement("option");
      option.value = option.textContent = id;
      layer.append(option);
    }
    if (active?.layer) layer.value = active.layer;
    refresh();
  }).catch((error: unknown) => {
    if (!disposed) ctx.status(`Lake Ecosystem profile: ${String(error)}`, "warning");
  });
  refresh();
  return { element, dispose: () => { disposed = true; } };
}
