import type { AssetEditorExtensionContext } from "../host/assetEditorTypes.ts";

export function createModelDamageTools(ctx: AssetEditorExtensionContext,
  pickRelated: (type: string) => Promise<string | null>,
  openAsset: (id: string) => Promise<void>,
  createSiblingAsset: (type: string, values: Readonly<Record<string, unknown>>) => Promise<string | null>,
): HTMLElement {
  const doc = ctx.document;
  const button = (label: string, id: string, run: () => void) => {
    const node = doc.createElement("button");
    node.type = "button";
    node.className = "detail-inline-button";
    node.textContent = label;
    node.dataset.testid = id;
    node.disabled = ctx.readOnly;
    node.addEventListener("click", run);
    return node;
  };
  const damage = doc.createElement("div");
  for (const [type, label] of [["forge.deformable", "Deformable"], ["forge.fracture", "Fracture"]] as const) {
    if (!ctx.registry.assetTypes().some((asset) => asset.name === type)) continue;
    const key = type.slice("forge.".length);
    const open = button(`Open ${label}…`, `asset-model-open-${key}`, () => {
      void pickRelated(type).then(async (id) => { if (id) await openAsset(id); }).catch((error: unknown) => ctx.status(String(error)));
    });
    open.disabled = false;
    const create = button(`New ${label}`, `asset-model-new-${key}`, () => {
      const model = ctx.value().id;
      if (typeof model !== "string") return;
      create.disabled = true;
      ctx.status(`Creating ${label}…`);
      void createSiblingAsset(type, { model }).then(async (id) => {
        if (id) await openAsset(id);
        else ctx.status("The asset was created. Reopen the Content Browser to find it.");
      })
        .catch((error: unknown) => ctx.status(String(error))).finally(() => { create.disabled = ctx.readOnly; });
    });
    damage.append(open, create);
  }
  return damage;
}
