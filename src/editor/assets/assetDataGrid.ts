import { getAtPath, type FormPath } from "../../engine/edit/formPath.ts";
import { jsonEquals } from "../../core/index.ts";
import { createFormView, type FormView, type FormViewOptions } from "../ui/formView.ts";
import { matchTableRows, type TableColumn, type TableRow } from "./assetTableModel.ts";

const ROW_HEIGHT = 72;

export function visibleTableRows(count: number, top: number, height: number): { start: number; end: number } {
  const start = Math.min(count, Math.max(0, Math.floor(top / ROW_HEIGHT) - 3));
  return { start, end: Math.min(count, start + Math.ceil(height / ROW_HEIGHT) + 6) };
}

export function createAssetDataGrid<Row extends TableRow>(options: {
  document: Document;
  columns: () => readonly TableColumn[];
  rows: () => readonly Row[];
  locked: (row: Row) => boolean;
  select: (row: Row) => void;
  edit: (row: Row, path: FormPath, value: unknown, phase: "input" | "commit") => void;
  actions?: (row: Row, canMove: boolean) => readonly HTMLElement[];
  committed?: (row: Row, path: FormPath) => unknown;
  formOptions: Pick<FormViewOptions, "assetLabel" | "pickAsset" | "warn">;
}) {
  const { document: doc } = options;
  const root = doc.createElement("div"), controls = doc.createElement("div"), heading = doc.createElement("div");
  const viewport = doc.createElement("div"), canvas = doc.createElement("div"), empty = doc.createElement("output");
  root.className = "asset-grid"; controls.className = "asset-table-choices";
  viewport.className = "asset-table-viewport"; canvas.className = "asset-table-canvas";
  viewport.dataset.testid = "asset-table-viewport"; heading.className = "asset-table-head";
  viewport.tabIndex = 0; viewport.setAttribute("aria-label", "Asset Table");
  empty.className = "asset-table-empty"; empty.value = "No matching rows";
  const search = doc.createElement("input"), filter = doc.createElement("input"), filterColumn = doc.createElement("select");
  search.type = filter.type = "search";
  search.placeholder = "Search rows"; filter.placeholder = "Filter value";
  search.setAttribute("aria-label", "Search rows");
  filter.setAttribute("aria-label", "Filter value");
  filterColumn.setAttribute("aria-label", "Filter column");
  controls.append(search, filterColumn, filter);
  viewport.append(heading, canvas);
  root.append(controls, viewport, empty);
  let sort: { key: string; direction: number } | null = null, stamp = "", columnStamp = "";
  let views: { view: FormView; key: string; column: TableColumn }[] = [];
  const button = (text: string, run: () => void) => {
    const node = doc.createElement("button"); node.type = "button"; node.textContent = text; node.className = "detail-inline-button";
    node.addEventListener("click", run); return node;
  };
  const reset = () => { viewport.scrollTop = 0; stamp = ""; draw(); };
  const change = (row: Row, column: TableColumn) => {
    const previous = options.committed?.(row, column.path);
    return previous !== undefined && !jsonEquals(previous, getAtPath(row.value, column.path)) ? { previous } : null;
  };
  function draw(): void {
    const cols = options.columns();
    const nextColumns = JSON.stringify(cols.map(({ key, label }) => [key, label]));
    if (columnStamp !== nextColumns) {
      columnStamp = nextColumns; sort = null;
      filterColumn.replaceChildren(new Option("Filter column", ""), ...cols.map(({ key, label }) => new Option(label, key)));
      filter.value = "";
    }
    const filterBy = cols.find((column) => column.key === filterColumn.value);
    const sortBy = cols.find((column) => column.key === sort?.key);
    filter.disabled = !filterBy;
    const rows = matchTableRows(options.rows(), cols, search.value, filterBy ? { column: filterBy, query: filter.value } : null,
      sortBy && sort ? { column: sortBy, direction: sort.direction } : null, options.formOptions.assetLabel);
    const range = visibleTableRows(rows.length, viewport.scrollTop, viewport.clientHeight || 400);
    const visible = rows.slice(range.start, range.end), canMove = !search.value.trim() && !(filterBy && filter.value.trim()) && !sort;
    const nextStamp = JSON.stringify([nextColumns, sort, range.start, rows.length, canMove, visible.map((row) =>
      [row.key, row.label, options.locked(row), options.committed ? cols.map((column) => change(row, column)) : null])]);
    if (stamp === nextStamp) {
      const byKey = new Map(visible.map((row) => [row.key, row]));
      for (const { view, key, column } of views) view.update({ value: getAtPath(byKey.get(key)?.value, column.path) });
      return;
    }
    stamp = nextStamp; views = []; canvas.replaceChildren();
    canvas.style.height = `${rows.length * ROW_HEIGHT}px`;
    empty.hidden = rows.length > 0;
    viewport.style.setProperty("--asset-columns", `100px repeat(${Math.max(1, cols.length)}, minmax(154px, 1fr)) ${options.actions ? "155px" : "0px"}`);
    viewport.style.setProperty("--asset-min-width", `${100 + Math.max(1, cols.length) * 154 + (options.actions ? 155 : 0)}px`);
    heading.replaceChildren("Row", ...cols.map((column) => button(`${column.label}${sortBy === column ? sort!.direction === 1 ? " ↑" : " ↓" : ""}`, () => {
      sort = sort?.key === column.key ? sort.direction === 1 ? { key: column.key, direction: -1 } : null : { key: column.key, direction: 1 };
      reset();
    })));
    for (const [position, row] of visible.entries()) {
      const node = doc.createElement("div");
      node.className = "asset-table-row"; node.dataset.testid = "asset-table-row"; node.dataset.row = row.key;
      node.style.top = `${(range.start + position) * ROW_HEIGHT}px`;
      node.append(button(row.label, () => options.select(row)));
      for (const column of cols) {
        const view = createFormView({ document: doc, fields: [{ ...column.field, key: "value", label: column.label }],
          value: { value: getAtPath(row.value, column.path) }, disabled: options.locked(row), ...options.formOptions,
          testIdPrefix: `asset-cell-${row.key}-${column.key}`,
          onChange: (change) => options.edit(row, [...column.path, ...change.path.slice(1)], change.value, change.phase),
        });
        views.push({ view, key: row.key, column });
        const edited = change(row, column);
        const cell = doc.createElement("div"); cell.className = "asset-table-cell"; cell.append(view.element);
        if (edited) {
          cell.dataset.changed = "true";
          const restore = button("↶", () => options.edit(row, column.path, edited.previous, "commit"));
          restore.setAttribute("aria-label", `Restore committed ${column.label} in ${row.label}`);
          restore.title = "Restore committed value";
          restore.disabled = options.locked(row);
          cell.append(restore);
        }
        node.append(cell);
      }
      if (options.actions) {
        const actions = doc.createElement("div"); actions.className = "asset-table-actions";
        if (cols.length === 0) actions.style.gridColumn = "3";
        actions.append(...options.actions(row, canMove)); node.append(actions);
      }
      canvas.append(node);
    }
  }
  search.addEventListener("input", reset);
  filter.addEventListener("input", reset);
  filterColumn.addEventListener("change", reset);
  viewport.addEventListener("scroll", draw);
  const observer = new ResizeObserver(draw); observer.observe(viewport);
  draw();
  return {
    element: root, update: draw,
    reset() { sort = null; search.value = filterColumn.value = filter.value = ""; reset(); },
    dispose: () => observer.disconnect(),
  };
}
