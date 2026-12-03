import type { FormField } from "../../core/index.ts";
import { getAtPath, pathKey } from "../../engine/edit/formPath.ts";
import { createFormView, type FormView, type FormViewOptions } from "../ui/formView.ts";
import { createAssetDataGrid } from "./assetDataGrid.ts";
import { arrayFields, tableColumns, type TableColumn, type TableRow } from "./assetTableModel.ts";
import type { AssetSession } from "./assetSession.ts";
import type { AssetTableHistory } from "./assetTableHistory.ts";

export { visibleTableRows } from "./assetDataGrid.ts";
export { arrayFields } from "./assetTableModel.ts";

export function createAssetTable(options: {
  readonly document: Document;
  readonly fields: readonly FormField[];
  readonly session: AssetSession;
  readonly formOptions: Pick<FormViewOptions, "assetLabel" | "pickAsset" | "warn">;
  readonly history?: AssetTableHistory;
}) {
  const { document: doc, session } = options;
  const root = doc.createElement("div"), choices = doc.createElement("div"), details = doc.createElement("div");
  root.className = "asset-table"; choices.className = "asset-table-choices"; details.className = "asset-table-details";
  const arrays = arrayFields(options.fields);
  let chosen = arrays[0], selected = 0, detailStamp = "";
  let rowView: FormView | null = null;
  const locked = () => !session.asset.writable || session.busy();
  const button = (label: string, run: () => void, disabled = false) => {
    const node = doc.createElement("button"); node.type = "button"; node.className = "detail-inline-button";
    node.textContent = label; node.disabled = disabled; node.addEventListener("click", run); return node;
  };
  const items = (): readonly unknown[] => {
    const value = chosen ? getAtPath(session.value(), chosen.path) : [];
    return Array.isArray(value) ? value : [];
  };
  const columns = (): readonly TableColumn[] => {
    const field = chosen?.field.item;
    if (!field) return [];
    return field.kind === "object" ? tableColumns(field.fields)
      : field.kind === "array" ? [] : [{ field, path: [], key: "value", label: "Value" }];
  };
  const updateDetails = () => {
    const list = items();
    if (!chosen || list.length === 0) { details.replaceChildren(); rowView = null; detailStamp = ""; return; }
    selected = Math.min(selected, list.length - 1);
    const stamp = `${pathKey(chosen.path)}:${selected}:${locked()}`;
    if (stamp === detailStamp) { rowView?.update({ row: list[selected] }); return; }
    detailStamp = stamp;
    rowView = createFormView({ document: doc, fields: [{ ...chosen.field.item, key: "row", label: `Row ${selected + 1}` }],
      value: { row: list[selected] }, disabled: locked(), testIdPrefix: "asset-row", ...options.formOptions,
      onChange: (change) => session.edit("Edit row", [...chosen!.path, selected, ...change.path.slice(1)], change.value, change.phase),
    });
    details.replaceChildren(rowView.element);
  };
  type ArrayRow = TableRow & { index: number };
  const grid = createAssetDataGrid<ArrayRow>({
    document: doc, columns, locked, formOptions: options.formOptions,
    rows: () => items().map((value, index) => ({ key: String(index), label: String(index + 1), value, index })),
    select: (row) => { selected = row.index; updateDetails(); },
    committed: (row, path) => options.history?.at(session, [...chosen!.path, row.index, ...path]),
    edit: (row, path, value, phase) => session.edit("Edit cell", [...chosen!.path, row.index, ...path], value, phase),
    actions: (row, canMove) => {
      const move = (to: number) => {
        const next = [...items()];
        [next[to], next[row.index]] = [next[row.index], next[to]];
        if (selected === row.index) selected = to;
        else if (selected === to) selected = row.index;
        session.edit("Move row", chosen!.path, next);
      };
      const remove = button("Remove", () => {
        if (selected > row.index) selected--;
        session.edit("Remove row", chosen!.path, items().filter((_, index) => index !== row.index));
      }, locked());
      remove.dataset.testid = `asset-row-${row.index}-remove`;
      return [
        button("↑", () => move(row.index - 1), locked() || !canMove || row.index === 0),
        button("↓", () => move(row.index + 1), locked() || !canMove || row.index === items().length - 1),
        remove,
      ];
    },
  });
  for (const entry of arrays) choices.append(button(pathKey(entry.path), () => { chosen = entry; selected = 0; grid.reset(); updateDetails(); }));
  const add = button("Add Row", () => { if (chosen) session.edit("Add row", chosen.path, [...items(), structuredClone(chosen.field.item.default)]); }, locked());
  add.dataset.testid = "asset-table-add"; choices.append(add);
  if (options.history) {
    const history = options.history;
    const refresh = (force = false) => void history.refresh(session, force).then(() => {
      grid.update();
      historyButton.title = history.has(session) ? "Git HEAD" : "No committed version";
      if (force && !history.has(session)) options.formOptions.warn?.("No committed version for this asset.");
    }, (error: unknown) => options.formOptions.warn?.(String(error)));
    const historyButton = button("Refresh Git Baseline", () => refresh(true));
    choices.append(historyButton); refresh();
  }
  root.append(choices, grid.element, details);
  updateDetails();
  return {
    element: root,
    update() { add.disabled = locked(); grid.update(); updateDetails(); },
    dispose: grid.dispose,
  };
}
