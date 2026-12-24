// One schema-driven window for all asset documents. Specialisations add
// tools/preview, never another save path, history or hand-written field form.
import { isId, isJsonAssetType, type AssetPreviewController, type FormField, type SaveClient, type SchemaRegistry } from "../../core/index.ts";
import { createDataAssets, type DataAssets } from "../../engine/world/worldAssets.ts";
import { openPicker } from "../details/pickerPopover.ts";
import { openCompareWindow } from "../session/conflictUi.ts";
import type { AssetEditorExtension, AssetEditorExtensionContext, AssetEditorPresentation } from "../host/assetEditorTypes.ts";
import type { FeatureEditorDef } from "../host/featureEditor.ts";
import { isEditableTarget, shortcutOf } from "../input/shortcuts.ts";
import { createFormView, type FormView } from "../ui/formView.ts";
import { getAtPath, pathKey } from "../../engine/edit/formPath.ts";
import type { AssetCatalog } from "./assetCatalog.ts";
import { contentTypeLabel } from "../content/contentModel.ts";
import { assetDocumentAdapter, type EditableAsset } from "./assetDocument.ts";
import { installAssetEditorStyle } from "./assetEditorStyle.ts";
import { openAssetSession, type AssetSession } from "./assetSession.ts";
import { arrayFields, createAssetTable } from "./assetTable.ts";
import { createAssetTypeTable } from "./assetTypeTable.ts";
import { createAssetTableHistory } from "./assetTableHistory.ts";
import { createTreeSpeciesRow, treeHabitDraft } from "./treeRecipePresets.ts";
import { createModelDamageTools } from "./modelDamageTools.ts";
import { createClassTools } from "./classTools.ts";
import { fetchRecipeLinks } from "./recipeClient.ts";
import { createRelatedAssets } from "./relatedAssets.ts";
import { recipeGenerator } from "../../engine/procgen/recipeOutputs.ts";
import type { ModelClipNames } from "./modelClipPicker.ts";

export interface AssetEditorOptions {
  readonly document: Document;
  readonly registry: SchemaRegistry;
  readonly client: SaveClient;
  readonly catalog: AssetCatalog;
  readonly editors: readonly FeatureEditorDef[];
  readonly modelClipNames?: ModelClipNames;
  readonly validateData?: (assets: DataAssets) => readonly string[] | Promise<readonly string[]>;
  readonly source: () => EditableAsset | null;
  readonly lookup: (guid: string) => EditableAsset | null;
  readonly createSiblingAsset: (source: EditableAsset, type: string, values: Readonly<Record<string, unknown>>) => Promise<string | null>;
  readonly status: (message: string) => void;
  readonly imageUrl: AssetEditorExtensionContext["imageUrl"];
  readonly preview: (key: string, asset: EditableAsset, container: HTMLElement, edit: AssetEditorExtensionContext["edit"], status: (message: string) => void) => AssetPreviewController | null;
  readonly beforeSave?: (session: AssetSession) => string | null;
  readonly saved: (session: AssetSession) => Promise<void>;
}

export function filterAssetFields(fields: readonly FormField[], hidden: readonly string[], prefix = ""): readonly FormField[] {
  return fields.filter((field) => !hidden.includes(prefix + field.key)).map((field) => field.kind === "object"
    ? { ...field, fields: filterAssetFields(field.fields, hidden, `${prefix}${field.key}.`) } : field);
}

export function createAssetEditor(options: AssetEditorOptions) {
  const { document: doc } = options;
  installAssetEditorStyle(doc);
  let session: AssetSession | null = null, overlay: HTMLElement | null = null, preview: AssetPreviewController | null = null;
  let extension: AssetEditorExtension | null = null, table: ReturnType<typeof createAssetTable> | null = null, unsubscribe: (() => void) | null = null;
  let typeTable: ReturnType<typeof createAssetTypeTable> | null = null;
  const dirty = () => session?.dirty() || typeTable?.dirty() || false;
  const activeHistory = () => typeTable?.element.isConnected ? typeTable.active() : session;
  let generation = 0, saveNow: (() => Promise<boolean>) | null = null, status: ((message: string) => void) = options.status;
  const teardown = () => {
    unsubscribe?.(); unsubscribe = null;
    extension?.dispose?.(); extension = null; table?.dispose(); table = null;
    typeTable?.dispose(); typeTable = null;
    preview?.dispose(); preview = null;
    overlay?.remove(); overlay = null; session = null; saveNow = null;
  };
  const guard = async (): Promise<boolean> => {
    if (session?.busy() || typeTable?.busy()) return false;
    if (!dirty() || !overlay) return true;
    const decision = await new Promise<"save" | "discard" | "cancel">((resolve) => {
      const backdrop = doc.createElement("div"), box = doc.createElement("div"), text = doc.createElement("strong");
      backdrop.className = "asset-editor-confirm"; backdrop.dataset.testid = "asset-unsaved";
      text.textContent = typeTable?.dirty() ? "Save changes to the data assets?" : `Save changes to ${session!.asset.name}?`;
      box.append(text); backdrop.append(box);
      for (const answer of ["save", "discard", "cancel"] as const) {
        const button = doc.createElement("button"); button.type = "button"; button.textContent = answer[0]!.toUpperCase() + answer.slice(1); button.dataset.testid = `asset-unsaved-${answer}`;
        button.addEventListener("click", () => { backdrop.remove(); resolve(answer); }); box.append(button);
      }
      overlay!.append(backdrop);
      box.querySelector<HTMLButtonElement>("button:last-child")!.focus();
    });
    return decision === "discard" || (decision === "save" && await saveNow?.() === true);
  };
  const close = async () => { if (doc.querySelector("[data-testid=asset-unsaved]")) return; if (await guard()) { generation++; teardown(); } };
  const open = async (asset: EditableAsset) => {
    if (session?.asset.id === asset.id && overlay) { overlay.focus(); return; }
    if (doc.querySelector("[data-testid=asset-unsaved]")) return;
    const adapter = assetDocumentAdapter(asset, options.registry);
    if (!adapter) { options.status(`No asset editor for ${asset.type}.`); return; }
    if (!await guard()) return;
    const ticket = ++generation;
    teardown();
    const root = doc.createElement("div"), window = doc.createElement("div"), header = doc.createElement("header"), toolbar = doc.createElement("div"), body = doc.createElement("div"), pane = doc.createElement("div"), fields = doc.createElement("div"), footer = doc.createElement("footer"), title = doc.createElement("strong");
    root.className = "asset-editor-overlay forge-kit"; root.tabIndex = -1; root.dataset.testid = "asset-editor"; root.dataset.assetId = asset.id;
    root.addEventListener("keydown", (event) => event.stopPropagation());
    window.className = "asset-editor-window"; window.setAttribute("role", "dialog"); window.setAttribute("aria-modal", "true"); window.setAttribute("aria-label", `Edit ${asset.name}`);
    header.className = "asset-editor-header"; toolbar.className = "asset-editor-toolbar"; body.className = "asset-editor-body"; pane.className = "asset-editor-preview"; fields.className = "asset-editor-fields"; footer.className = "asset-editor-status"; title.className = "asset-editor-title";
    footer.dataset.testid = "asset-editor-status"; pane.dataset.testid = "asset-editor-preview";
    status = (message) => { if (ticket === generation) footer.textContent = message; };
    title.textContent = `Loading ${asset.name}…`; header.append(title);
    window.append(header, toolbar, body, footer); body.append(pane, fields); root.append(window); doc.body.append(root); overlay = root; root.focus();
    const button = (label: string, id: string, run: () => void, parent: HTMLElement = toolbar) => {
      const node = doc.createElement("button"); node.type = "button"; node.className = "detail-inline-button"; node.textContent = label; node.dataset.testid = id;
      node.addEventListener("click", run); parent.append(node); return node;
    };
    button("Close", "asset-editor-close", () => void close(), header);
    try {
      const opened = await openAssetSession(asset, adapter, options.client);
      if (ticket !== generation) return;
      session = opened;
      const presentation: AssetEditorPresentation | undefined = options.editors.flatMap((editor) => editor.assetEditors).find((editor) => editor.assetType === asset.type);
      const key = adapter.kind === "class" ? "forge.actorClass" : presentation?.preview;
      const edit: AssetEditorExtensionContext["edit"] = (label, path, value, phase) => { opened.edit(label, path, value, phase); };
      if (key) preview = options.preview(key, asset, pane, edit, status);
      if (!preview) window.classList.add("is-data");
      const pickAsset = (type: string | null) => openPicker({ document: doc, host: fields, title: "Select Asset", testId: "asset-editor-picker", items: options.catalog.ofType(type).map((item) => ({ id: item.guid, label: item.name, note: item.file })) });
      const formOptions = { assetLabel: (id: string) => options.catalog.label(id), pickAsset, warn: status };
      const history = createAssetTableHistory(options.client);
      const fieldsForEditor = filterAssetFields(adapter.fields, presentation?.handledFields ?? []);
      const treeFields = {
        tree: fieldsForEditor.filter(field => field.key !== "shrub"),
        shrub: fieldsForEditor.filter(field => field.key !== "collision" && field.key !== "impostor"),
      };
      const fieldsForDraft = () => {
        if (key !== "forge.treeRecipe") return fieldsForEditor;
        return opened.value().habit === "shrub" ? treeFields.shrub : treeFields.tree;
      };
      let visible = fieldsForDraft();
      const uiState = key === "forge.treeRecipe" ? {
        collapsed: new Map(fieldsForEditor.filter(field => field.kind === "array" || field.kind === "object")
          .map(field => [`asset-field-section-${field.key}`, !["variants", "growth", "shrub", "bark", "spray"].includes(field.key)])),
        linkedScales: new Set<string>(),
      } : undefined;
      let form: FormView | null = null;
      let mode: "form" | "table" | "type" = arrayFields(visible).some((entry) => { const list = getAtPath(opened.value(), entry.path); return Array.isArray(list) && list.length > 50; }) ? "table" : "form";
      const formHost = doc.createElement("div"), toolHost = doc.createElement("div"); fields.append(formHost, toolHost);
      const species = key !== "forge.treeRecipe" ? null : createTreeSpeciesRow({
        document: doc, adapter, catalog: options.catalog, disabled: !asset.writable, value: opened.value, status,
        apply: (name, value) => { edit(`Apply ${name} species`, [], value); status(`${name} applied. Generate & Save Family writes its output.`); },
      });
      if (species) fields.prepend(species.element);
      const ctx: AssetEditorExtensionContext = { document: doc, registry: options.registry, catalog: options.catalog, fields: adapter.fields, readOnly: !asset.writable,
        value: opened.value, edit, preview: () => preview, pickAsset, imageUrl: options.imageUrl, status,
        form: ({ fields: part, path, edit: hear }) => {
          const value = () => getAtPath(opened.value(), path) as Record<string, unknown>;
          const view = createFormView({ document: doc, fields: part, value: value(), disabled: !asset.writable, testIdPrefix: "asset-part", ...formOptions,
            onChange: (change) => {
              if (!hear?.(change.path, change.value)) edit(`Edit ${pathKey(change.path)}`, [...path, ...change.path], change.value, change.phase);
            },
          });
          return { element: view.element, update: () => view.update(value()) };
        },
      };
      extension = adapter.kind === "class" ? createClassTools(ctx, options.modelClipNames) : presentation?.tools?.(ctx) ?? null;
      if (extension) toolHost.append(extension.element);
      if (extension?.pane) { pane.append(extension.pane); window.classList.remove("is-data"); }
      if (asset.type === "forge.model") {
        const pickRelated = async (type: string) => {
          const candidates = await Promise.all(options.catalog.ofType(type).map(async item => {
            try {
              const file = await options.client.read(item.file);
              return file && JSON.parse(file.text)?.model === asset.id ? { id: item.guid, label: item.name, note: item.file } : null;
            } catch { return null; }
          }));
          if (ticket !== generation) return null;
          const items = candidates.filter(item => item !== null);
          if (!items.length) { status("No matching damage asset. Use New to create one for this model."); return null; }
          return openPicker({ document: doc, host: fields, title: "Select Damage Asset", testId: "asset-damage-picker", items });
        };
        toolHost.prepend(createModelDamageTools(ctx, pickRelated, async (id) => {
          const candidate = options.lookup(id);
          if (ticket === generation && candidate) await open(candidate);
        }, (type, values) => options.createSiblingAsset(asset, type, values)));
      }
      const related = recipeGenerator(asset.type) === null && asset.type !== "forge.plantFamily" ? null : createRelatedAssets({
        document: doc, asset: asset.id, links: fetchRecipeLinks, alive: () => ticket === generation,
        canOpen: (id) => { const candidate = options.lookup(id); return candidate !== null && assetDocumentAdapter(candidate, options.registry) !== null; },
        open: (id) => { const candidate = options.lookup(id); if (candidate) void open(candidate); },
      });
      if (related) { toolHost.append(related.element); void related.refresh(); }
      const drawForm = () => {
        table?.dispose(); table = null; form = null; formHost.replaceChildren();
        if (mode === "type") {
          if (!typeTable) {
            const sources = options.catalog.ofType(asset.type).flatMap(({ guid }) => {
              const source = options.lookup(guid);
              const sourceAdapter = source ? assetDocumentAdapter(source, options.registry) : null;
              return source && sourceAdapter ? [{ asset: source, adapter: sourceAdapter }] : [];
            });
            if (!sources.some((source) => source.asset.id === asset.id)) sources.push({ asset, adapter });
            typeTable = createAssetTypeTable({
              document: doc, fields: visible, current: opened, sources, client: options.client,
              status, formOptions, history, changed: update, save: (current) => saveSession(current, false),
            });
          }
          formHost.append(typeTable.element);
        } else if (mode === "table") {
          table = createAssetTable({ document: doc, session: opened, fields: visible, formOptions, ...(adapter.kind === "json" ? { history } : {}) }); formHost.append(table.element);
        } else {
          form = createFormView({ document: doc, fields: visible, value: opened.value(), disabled: !asset.writable, testIdPrefix: "asset-field", ...formOptions,
            ...(uiState ? { uiState } : {}),
            onChange: (change) => {
              if (key === "forge.treeRecipe" && change.path.length === 1 && change.path[0] === "habit") {
                const draft = treeHabitDraft(opened.value(), change.value, options.catalog);
                if (draft) {
                  const checked = adapter.normalize(draft);
                  if (checked.ok && checked.value) edit("Change plant habit", [], checked.value);
                  else status(checked.issues.map(issue => issue.message).join("\n"));
                  return;
                }
              }
              edit(`Edit ${pathKey(change.path)}`, change.path, change.value, change.phase);
            },
          }); formHost.append(form.element);
        }
      };
      drawForm();
      const save = button("Save", "asset-editor-save", () => void saveNow?.());
      const publish = presentation?.publish;
      const generate = publish ? button(publish.label, "asset-editor-generate", async () => {
        status("Generating and saving…");
        const result = await opened.save(publish.run);
        if (ticket !== generation) return;
        if (!result.ok) { status(result.message); return; }
        try {
          await options.saved(opened);
          void related?.refresh();
          const saved = opened.result();
          status([`Generated and saved output for ${asset.name}.`, ...(saved?.status === "saved" ? saved.warnings.map(w => w.message) : [])].join("\n"));
        } catch (error) { status(`Saved. Content refresh failed: ${String(error)}`); }
      }) : null;
      const undo = button("Undo", "asset-editor-undo", () => activeHistory()?.undo());
      const redo = button("Redo", "asset-editor-redo", () => activeHistory()?.redo());
      const reload = button("Reload", "asset-editor-reload", () => {
        const active = activeHistory();
        if (!active || (active.dirty() && !doc.defaultView!.confirm("Reload from disk? Your unsaved asset changes will be discarded."))) return;
        void active.reload().then(() => status("Reloaded from disk."), (error: unknown) => status(String(error)));
      });
      // After a 409 (step 8): the draft against the disk's version, merged field by field.
      const compare = button("Compare…", "asset-editor-compare", () => {
        const active = activeHistory();
        if (!active) return;
        void active.compare().then((disk) => {
          if (ticket !== generation || root.querySelector("[data-testid=asset-compare]")) return;
          const count = disk.conflicts.length;
          openCompareWindow({
            document: doc,
            host: root,
            testId: "asset-compare",
            summary: disk.unchanged
              ? "The disk's version is the one this draft started from; nothing to merge."
              : `${count} conflict${count === 1 ? "" : "s"}. Apply merges your draft with the disk's version; it stays unsaved until you save.`,
            rows: disk.conflicts.map((conflict) => ({ key: conflict.path.join("."), label: conflict.path.length === 0 ? asset.name : conflict.path.join("."), fields: [conflict] })),
            apply: (picks) => {
              const result = active.merge(disk, (path) => picks.get(path.join(".")) ?? "mine");
              status(result.message);
              return result.ok;
            },
          });
        }, (error: unknown) => status(String(error)));
      });
      button("Open Asset…", "asset-editor-open", () => {
        const items = options.catalog.ofType(null).filter((item) => { const candidate = options.lookup(item.guid); return candidate && assetDocumentAdapter(candidate, options.registry); });
        void openPicker({ document: doc, host: fields, title: "Open Asset", testId: "asset-open-picker", items: items.map((item) => ({ id: item.guid, label: item.name, note: item.type })) }).then((id) => {
          const candidate = id ? options.lookup(id) : null; if (candidate) void open(candidate);
        });
      });
      const hasArrays = arrayFields(visible).length > 0;
      const hasTypeTable = adapter.kind === "json" && !presentation;
      if (hasArrays || hasTypeTable) button("Form", "asset-editor-form", () => { mode = "form"; drawForm(); update(); });
      if (hasArrays) button("Table", "asset-editor-table", () => { mode = "table"; drawForm(); update(); });
      if (hasTypeTable) button("Type Table", "asset-editor-type-table", () => { mode = "type"; drawForm(); update(); });
      if (adapter.kind === "json" && options.validateData) {
        const validateData = options.validateData;
        const validate = button("Validate Data", "asset-editor-validate-data", () => {
          validate.disabled = true;
          const snapshot = new Map(options.catalog.ofType(null).map((item) => [item.guid, {
            ...item, draft: typeTable?.draft(item.guid) ?? (item.guid === opened.asset.id ? opened.value() : undefined),
          }]));
          const assets = createDataAssets(options.registry, {
            type: (id) => snapshot.get(id)?.type ?? null,
            idsOfType: (type) => [...snapshot.values()].flatMap(({ guid, type: found }) => found === type && isId(guid, "asset") ? [guid] : []),
          }, async (id) => {
            const item = snapshot.get(id);
            if (!item) throw new Error(`Unknown data asset: ${id}`);
            if (item.draft) return item.draft;
            const file = await options.client.read(item.file);
            if (!file) throw new Error(`Missing data asset: ${item.file}`);
            return JSON.parse(file.text);
          });
          void Promise.resolve().then(() => validateData(assets)).then((issues) => {
            status(issues.length ? issues.join("\n") : "Data validation passed.");
          }, (error: unknown) => status(String(error))).finally(() => { validate.disabled = false; });
        });
      }
      if (preview) button("Focus", "asset-editor-focus", () => preview?.focus());
      const presets = options.editors.flatMap((editor) => editor.newAssets).filter((template) => template.type === asset.type);
      if (presets.length) button("Preset…", "asset-editor-preset", () => {
        void openPicker({ document: doc, host: fields, title: "Asset Preset", testId: "asset-preset", items: presets.map((template, i) => ({ id: String(i), label: template.label })) }).then((index) => {
          if (index === null) return;
          const def = options.registry.getAssetType(asset.type);
          if (def && isJsonAssetType(def)) {
            const defaults = Object.fromEntries(adapter.fields.map((field) => [field.key, structuredClone(field.default)]));
            edit("Apply preset", [], { ...opened.value(), ...defaults, ...presets[Number(index)]!.values });
          }
        });
      }, toolbar).disabled = !asset.writable;
      const saveSession = async (current: AssetSession, report = true) => {
        const problem = options.beforeSave?.(current);
        if (problem) { status(problem); return false; }
        const result = await current.save();
        if (report) status(result.message);
        if (result.ok && current.result()?.status === "saved") {
          try { await options.saved(current); } catch (error) { status(`Saved, but scene refresh failed: ${String(error)}`); }
        }
        return result.ok;
      };
      saveNow = async () => typeTable?.dirty() ? typeTable.save() : saveSession(opened);
      let lastPreviewValue: Readonly<Record<string, unknown>> | null = null;
      const update = () => {
        const nextFields = fieldsForDraft();
        if (visible !== nextFields) { visible = nextFields; drawForm(); }
        const active = activeHistory() ?? opened;
        const busy = opened.busy() || typeTable?.busy() || active.busy();
        title.textContent = `${asset.name}${dirty() ? " *" : ""} · ${contentTypeLabel(asset.type)}${asset.writable ? "" : " · Read Only"}`;
        if (generate) generate.disabled = !asset.writable || opened.busy();
        save.disabled = !dirty() || busy; undo.disabled = busy || !active.canUndo(); redo.disabled = busy || !active.canRedo(); reload.disabled = busy; compare.disabled = busy || !active.asset.writable; fields.inert = busy;
        form?.update(opened.value()); table?.update(); typeTable?.update(); species?.update(); extension?.update?.();
        if (preview && lastPreviewValue !== opened.value()) {
          lastPreviewValue = opened.value();
          const active = preview;
          void active.update(lastPreviewValue).then(() => { if (ticket === generation && active === preview) extension?.update?.(); }).catch((error: unknown) => status(String(error)));
        }
      };
      unsubscribe = opened.onChange(update); update(); status(asset.writable ? "Ready" : "Read-only asset. Copy it into your project to edit it."); root.dataset.assetReady = "1";
    } catch (error) { if (ticket === generation) status(`Cannot open asset: ${String(error)}`); }
  };
  const keydown = (event: KeyboardEvent) => {
    const action = shortcutOf(event);
    if (!overlay) {
      if (action === "editAsset" && !isEditableTarget(event.target)) {
        event.preventDefault(); event.stopImmediatePropagation(); const source = options.source(); if (source) void open(source); else options.status("Edit: select an actor with a source asset.");
      }
      return;
    }
    // Picker Escape belongs to its own dialog; all other shortcuts stay here.
    if (event.key === "Escape" && overlay.querySelector(".details-picker")) return;
    // The Compare window takes its own keys (Escape closes it, not the asset).
    if (overlay.querySelector("[data-testid=asset-compare]")) return;
    if (overlay.querySelector(".asset-editor-confirm")) {
      if (event.key === "Escape") { event.preventDefault(); event.stopImmediatePropagation(); overlay.querySelector<HTMLButtonElement>("[data-testid=asset-unsaved-cancel]")?.click(); }
      return;
    }
    if (action === "save") { event.preventDefault(); event.stopImmediatePropagation(); void saveNow?.(); }
    else if (action === "undo") { event.preventDefault(); event.stopImmediatePropagation(); activeHistory()?.undo(); }
    else if (action === "redo") { event.preventDefault(); event.stopImmediatePropagation(); activeHistory()?.redo(); }
    else if (action === "editAsset") { event.preventDefault(); event.stopImmediatePropagation(); }
    else if (event.key === "Escape") { event.preventDefault(); event.stopImmediatePropagation(); void close(); }
  };
  const unload = (event: BeforeUnloadEvent) => { if (dirty()) { event.preventDefault(); event.returnValue = ""; } };
  doc.addEventListener("keydown", keydown, true); doc.defaultView?.addEventListener("beforeunload", unload);
  /**
   * Files changed on disk (step 9f): the open asset's file at a revision the draft did not start from is read
   * again when the draft is clean; a dirty draft is told so (Compare… / Reload stay its choice).
   */
  const diskChanged = (files: readonly { readonly path: string; readonly revision: string | null }[]): void => {
    typeTable?.diskChanged(new Set(files.map(({ path }) => path)));
    const opened = session;
    if (!opened || !overlay || opened.busy()) return;
    const change = files.find((file) => file.path === opened.adapter.path);
    if (!change || change.revision === opened.revision()) return;
    void opened.refresh().then((outcome) => {
      if (session !== opened) return;
      if (outcome === "updated") status("Updated from disk.");
      // A save the disk refused (409) already says so.
      else if (outcome === "dirty" && opened.result()?.status !== "conflict") status("Changed on disk while you edit: Compare… or Reload.");
    }, (error: unknown) => { if (session === opened) status(`Changed on disk; reading it failed: ${String(error)}`); });
  };
  return { open, close, diskChanged, isOpen: () => overlay !== null, active: () => session,
    dispose() { generation++; teardown(); doc.removeEventListener("keydown", keydown, true); doc.defaultView?.removeEventListener("beforeunload", unload); },
  };
}
