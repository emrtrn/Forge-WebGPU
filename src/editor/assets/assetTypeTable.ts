import type { FormField, SaveClient } from "../../core/index.ts";
import { getAtPath, pathKey, type FormPath } from "../../engine/edit/formPath.ts";
import { createFormView, type FormViewOptions } from "../ui/formView.ts";
import { createAssetDataGrid } from "./assetDataGrid.ts";
import { arrayFields, tableColumns, type TableColumn, type TableRow } from "./assetTableModel.ts";
import type { AssetDocumentAdapter, EditableAsset } from "./assetDocument.ts";
import { openAssetSession, type AssetSession } from "./assetSession.ts";
import type { AssetTableHistory } from "./assetTableHistory.ts";

interface SourceRow extends TableRow {
  readonly session: AssetSession;
  readonly path: FormPath;
}

export function createAssetTypeTable(options: {
  document: Document;
  fields: readonly FormField[];
  current: AssetSession;
  sources: readonly { asset: EditableAsset; adapter: AssetDocumentAdapter }[];
  client: SaveClient;
  formOptions: Pick<FormViewOptions, "assetLabel" | "pickAsset" | "warn">;
  history: AssetTableHistory;
  status(message: string): void;
  changed(): void;
  save(session: AssetSession): Promise<boolean>;
}) {
  const { document: doc } = options;
  const element = doc.createElement("section"), choices = doc.createElement("div"), details = doc.createElement("div");
  element.dataset.testid = "asset-type-table"; choices.className = "asset-table-choices";
  const button = (label: string, run: () => void) => {
    const node = doc.createElement("button"); node.className = "detail-inline-button"; node.type = "button";
    node.textContent = label; node.onclick = run; return node;
  };
  const sessions = new Map([[options.current.asset.id, options.current]]);
  const ordered = options.sources.map(({ asset }) => asset.id);
  const subscriptions: (() => void)[] = [];
  let selected = options.current, selectedPath: FormPath = [], selectedKey = selected.asset.id;
  let view: ReturnType<typeof createFormView> | null = null, detailStamp = "";
  let array: ReturnType<typeof arrayFields>[number] | null = null, disposed = false, loading = true, busy = false;
  const currentRows = (): SourceRow[] => ordered.flatMap((id) => {
    const session = sessions.get(id);
    if (!session) return [];
    if (!array) return [{ key: id, label: session.asset.name, value: session.value(), session, path: [] }];
    const path = array.path, values = getAtPath(session.value(), path);
    return Array.isArray(values) ? values.map((value, index) => ({
      key: `${id}-${index}`, label: `${session.asset.name} / ${index + 1}`, value, session, path: [...path, index],
    })) : [];
  });
  const columns = (): readonly TableColumn[] => {
    if (!array) return tableColumns(options.fields);
    const field = array.field.item;
    return field.kind === "object" ? tableColumns(field.fields) : field.kind === "array" ? [] : [
      { key: "value", label: "Value", field, path: [] },
    ];
  };
  const locked = (session: AssetSession) => loading || busy || !session.asset.writable || session.busy();
  const edit = (row: SourceRow, path: FormPath, value: unknown, phase: "input" | "commit") => {
    if (locked(row.session)) return;
    selected = row.session; selectedPath = row.path; selectedKey = row.key;
    row.session.edit("Edit table cell", [...row.path, ...path], value, phase);
  };
  const grid = createAssetDataGrid<SourceRow>({
    document: doc, rows: currentRows, columns, locked: (row) => locked(row.session), formOptions: options.formOptions, edit,
    committed: (row, path) => options.history.at(row.session, [...row.path, ...path]),
    select(row) { selected = row.session; selectedPath = row.path; selectedKey = row.key; updateDetails(); options.changed(); },
  });
  function updateDetails(): void {
    const wrap = array !== null && selectedPath.length > 0;
    const value = wrap ? { row: getAtPath(selected.value(), selectedPath) } : selected.value();
    const stamp = `${selectedKey}:${locked(selected)}:${wrap ? pathKey(selectedPath) : ""}`;
    if (stamp === detailStamp) { view?.update(value); return; }
    detailStamp = stamp;
    const title = doc.createElement("p"); title.textContent = selected.asset.file;
    view = createFormView({
      document: doc, fields: wrap ? [{ ...array!.field.item, key: "row", label: "Row" }] : options.fields,
      value, disabled: locked(selected), ...options.formOptions,
      testIdPrefix: "asset-type-details",
      onChange: (change) => selected.edit("Edit table record", [...selectedPath, ...(wrap ? change.path.slice(1) : change.path)], change.value, change.phase),
    });
    details.replaceChildren(title, view.element);
  }
  const update = () => { grid.update(); updateDetails(); };
  const refresh = (force = false) => {
    const snapshot = [...sessions.values()];
    void Promise.allSettled(snapshot.map((session) => options.history.refresh(session, force))).then((results) => {
      if (disposed) return;
      const missing = snapshot.filter((session) => !options.history.has(session)).length;
      const error = results.find((result) => result.status === "rejected");
      if (error?.status === "rejected") options.status(String(error.reason));
      else if (force) options.status(missing ? `${missing} records have no committed version.` : "Git baseline refreshed.");
      update();
    });
  };
  const show = (next: typeof array) => { array = next; selectedPath = []; selectedKey = selected.asset.id; detailStamp = ""; grid.reset(); updateDetails(); };
  choices.append(button("Records", () => show(null)), ...arrayFields(options.fields).map((entry) => button(pathKey(entry.path), () => show(entry))));
  choices.append(button("Refresh Git Baseline", () => refresh(true)));
  element.append(choices, grid.element, details);
  options.status("Loading records…");
  void Promise.allSettled(options.sources.filter(({ asset }) => asset.id !== options.current.asset.id)
    .map(({ asset, adapter }) => openAssetSession(asset, adapter, options.client))).then((results) => {
    if (disposed) return;
    const errors: string[] = [];
    for (const result of results) {
      if (result.status === "fulfilled") {
        const session = result.value;
        sessions.set(session.asset.id, session);
        subscriptions.push(session.onChange(() => { update(); options.changed(); }));
      } else errors.push(String(result.reason));
    }
    loading = false;
    options.status(errors.length ? errors.join("\n") : `Loaded ${sessions.size} records.`);
    update(); options.changed(); refresh();
  });
  return {
    element, update,
    draft: (id: string) => sessions.get(id)?.value(),
    active: () => selected,
    busy: () => busy,
    dirty: () => [...sessions.values()].some((session) => session.dirty()),
    async save() {
      if (busy || loading) return false;
      busy = true; update(); options.changed();
      const failed: string[] = [];
      let saved = 0;
      options.status("Saving records…");
      try {
        for (const session of sessions.values()) {
          if (!session.dirty()) continue;
          if (await options.save(session)) saved++;
          else failed.push(session.asset.name);
        }
        if (failed.length) options.status(`Drafts still to save: ${failed.join(", ")}. Select the record to compare or reload its file.`);
        else options.status(`Saved ${saved} records.`);
        return failed.length === 0;
      } finally {
        busy = false; update(); options.changed();
      }
    },
    diskChanged(files: ReadonlySet<string>) {
      for (const session of sessions.values()) if (session !== options.current && files.has(session.adapter.path)) {
        void session.refresh().then((result) => {
          if (!disposed && result === "dirty") options.status(`${session.asset.name}: file changed on disk. Your draft is kept.`);
        }, (error: unknown) => { if (!disposed) options.status(String(error)); });
      }
    },
    dispose() { disposed = true; grid.dispose(); for (const stop of subscriptions) stop(); },
  };
}
