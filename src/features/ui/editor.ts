// The widget editor: the tree of a widget's nodes, the widget as it looks, and
// the fields of the selected node. What the tree does to the nodes is in
// widgetTree.ts.
import { defineFeatureEditor, type AssetEditorExtension, type AssetEditorExtensionContext, type AssetEditorForm } from "../../editor-sdk/index.ts";
import { renderUiWidget } from "../../runtime/ui/uiDom.ts";
import { UiWidget, type WidgetData } from "./schema.ts";
import { hudPlacement, widgetFromData } from "./widgetData.ts";
import {
  addNode, duplicateNode, idleFields, moveNode, removeNode, renameNode, stepNode, treeRows, type DropPlace, type WidgetNode,
} from "./widgetTree.ts";

const CSS = `
.widget-editor{display:flex;height:100%}
.widget-tree-side{width:270px;min-width:180px;max-width:60%;resize:horizontal;overflow:hidden;display:flex;flex-direction:column;border-right:1px solid var(--forge-border);background:var(--forge-bg-2)}
.widget-tree-bar{display:flex;gap:6px;padding:8px;border-bottom:1px solid var(--forge-border)}
.widget-tree-bar select{flex:1;min-width:0;font:inherit;color:inherit;background:var(--forge-bg-1);border:1px solid var(--forge-border-strong);border-radius:4px;padding:3px 5px}
.widget-tree{flex:1;overflow:auto;padding:4px 0;outline:none}
.widget-tree-row{display:flex;align-items:center;gap:6px;height:26px;padding-right:4px;cursor:default;white-space:nowrap;border:1px solid transparent}
.widget-tree-row:hover{background:var(--forge-bg-3)}
.widget-tree-row[aria-selected=true]{background:#24456e}
.widget-tree:focus-visible .widget-tree-row[aria-selected=true]{border-color:var(--forge-accent)}
.widget-tree-row>span{flex:1;overflow:hidden;text-overflow:ellipsis}
.widget-tree-row>small{opacity:.6}
.widget-tree-row.has-problem>span{color:var(--forge-error);text-decoration:line-through}
.widget-tree-row.is-hidden>span{opacity:.45}
.widget-tree-row>button{border:0;background:none;color:inherit;cursor:pointer;opacity:.55;width:22px}
.widget-tree-row>button:hover{opacity:1}
.widget-tree-row[data-drop=inside]{background:#2f5f45}
.widget-tree-row[data-drop=before]{border-top-color:#7fd49b}
.widget-tree-row[data-drop=after]{border-bottom-color:#7fd49b}
.widget-stage{position:relative;flex:1;min-width:0;overflow:hidden;background:#191b1f;color:#fff;touch-action:none}
.widget-board{position:absolute;transform-origin:top left;background:#262930;outline:1px solid #535862;font:16px system-ui,sans-serif}
.widget-node-form{margin-top:12px;padding-top:10px;border-top:1px solid var(--forge-border)}
`;
const KINDS = ["Panel", "Stack", "Text", "Image", "Button", "ProgressBar"] as const satisfies readonly WidgetNode["kind"][];

export default defineFeatureEditor({
  feature: "forge.ui",
  newAssets: [{ type: UiWidget.name, label: "UI Widget", values: {} }],
  assetEditors: [{ assetType: UiWidget.name, handledFields: ["nodes"], tools: createWidgetEditor }],
});

function createWidgetEditor(context: AssetEditorExtensionContext): AssetEditorExtension {
  const { document: doc, readOnly } = context;
  const make = <K extends keyof HTMLElementTagNameMap>(tag: K, className: string, parent?: HTMLElement, text = ""): HTMLElementTagNameMap[K] => {
    const node = doc.createElement(tag);
    node.className = className;
    node.textContent = text;
    parent?.append(node);
    return node;
  };
  const list = context.fields.find(({ key }) => key === "nodes");
  if (list?.kind !== "array" || list.item.kind !== "object") throw new Error("A widget has a list of nodes.");
  const nodeFields = list.item.fields;
  const data = () => context.value() as unknown as WidgetData;

  /** The selected node by its place and name: an undo moves the one, a rename changes the other. */
  let selected: { readonly index: number; readonly id: string } | null = null;
  const current = (): { readonly index: number; readonly node: WidgetNode } | null => {
    if (!selected) return null;
    const { nodes } = data(), { id } = selected;
    const index = nodes[selected.index]?.id === id ? selected.index : nodes.findIndex((node) => node.id === id);
    return index < 0 ? null : { index, node: nodes[index]! };
  };
  const change = (label: string, nodes: readonly WidgetNode[], id: string | null): void => {
    selected = id === null ? null : { id, index: nodes.findIndex((node) => node.id === id) };
    context.edit(label, ["nodes"], nodes);
  };
  const select = (index: number | null): void => {
    selected = index === null ? null : { index, id: data().nodes[index]!.id };
    drawTree();
    drawForm();
    outline();
  };

  // ---------------------------------------------------------------- the tree
  const pane = make("div", "widget-editor");
  pane.append(Object.assign(doc.createElement("style"), { textContent: CSS }));
  const side = make("div", "widget-tree-side", pane), bar = make("div", "widget-tree-bar", side);
  const add = make("select", "", bar);
  add.setAttribute("aria-label", "Add Node");
  add.title = "Seçili düğümün içine, içine düğüm almıyorsa arkasına ekler.";
  add.append(new Option("+ Add", ""), ...KINDS.map((kind) => new Option(kind, kind)));
  add.disabled = readOnly;
  add.addEventListener("change", () => {
    const kind = add.value as WidgetNode["kind"];
    add.value = "";
    const defaults = Object.fromEntries(nodeFields.map((field) => [field.key, structuredClone(field.default)])) as WidgetNode;
    const writes = kind === "Text" || kind === "Button";
    const { nodes, id } = addNode(data().nodes, { ...defaults, kind, id: kind.toLowerCase(), text: writes ? kind : "" }, current()?.node.id ?? null);
    change(`Add ${kind}`, nodes, id);
  });
  const duplicate = make("button", "detail-inline-button", bar, "Duplicate"), remove = make("button", "detail-inline-button", bar, "Delete");
  duplicate.type = remove.type = "button";
  duplicate.title = "Ctrl+D";
  remove.title = "Delete tuşu. İçindekiler de silinir.";
  const act = (action: "duplicate" | "remove" | -1 | 1): void => {
    const found = current();
    if (!found || readOnly) return;
    const { nodes } = data(), { node: { id, parent }, index } = found;
    // One that shares its name or has none is taken out alone.
    const broken = !id || nodes.findIndex((node) => node.id === id) !== index;
    if (action === "remove") change("Delete node", broken ? nodes.filter((_, other) => other !== index) : removeNode(nodes, id), parent || null);
    else if (broken) context.status("Give the node an Id of its own first.");
    else if (action === "duplicate") {
      const copy = duplicateNode(nodes, id);
      change("Duplicate node", copy.nodes, copy.id);
    } else {
      const moved = stepNode(nodes, id, action);
      if (moved) change("Move node", moved, id);
    }
  };
  duplicate.addEventListener("click", () => act("duplicate"));
  remove.addEventListener("click", () => act("remove"));

  const tree = make("div", "widget-tree", side);
  tree.tabIndex = 0;
  tree.setAttribute("role", "tree");
  tree.setAttribute("aria-label", "Widget Nodes");
  /** Nodes the author hid to see what stands behind them; never saved. */
  const hidden = new Set<string>();
  let rows = treeRows(data().nodes);
  function drawTree(): void {
    rows = treeRows(data().nodes);
    const chosen = current();
    duplicate.disabled = remove.disabled = readOnly || !chosen;
    tree.replaceChildren(...rows.map(({ node, index, depth, problem }) => {
      const row = make("div", "widget-tree-row");
      row.dataset.index = String(index);
      row.style.paddingLeft = `${8 + depth * 14}px`;
      row.draggable = !readOnly && problem === null;
      row.setAttribute("role", "treeitem");
      row.setAttribute("aria-level", String(depth + 1));
      row.setAttribute("aria-selected", String(index === chosen?.index));
      row.classList.toggle("has-problem", problem !== null);
      row.classList.toggle("is-hidden", hidden.has(node.id));
      row.title = problem ?? (node.repeat ? `Repeats ${node.repeat}` : "");
      make("span", "", row, node.id || "(no Id)");
      make("small", "", row, node.repeat ? `${node.kind} ×#` : node.kind);
      const eye = make("button", "", row, hidden.has(node.id) ? "○" : "●");
      eye.type = "button";
      eye.tabIndex = -1;
      eye.title = "Önizlemede göster / gizle. Kaydedilmez.";
      eye.setAttribute("aria-label", `Preview ${node.id}`);
      eye.addEventListener("click", (event) => {
        event.stopPropagation();
        if (!hidden.delete(node.id)) hidden.add(node.id);
        drawTree();
        drawPreview();
      });
      return row;
    }));
    tree.querySelector("[aria-selected=true]")?.scrollIntoView({ block: "nearest" });
  }
  const rowAt = (event: Event) => (event.target as HTMLElement).closest<HTMLElement>(".widget-tree-row");
  tree.addEventListener("click", (event) => {
    const row = rowAt(event);
    select(row ? Number(row.dataset.index) : null);
  });
  let dragged: string | null = null;
  const dropOn = (event: DragEvent): { readonly row: HTMLElement; readonly place: DropPlace; readonly nodes: readonly WidgetNode[] } | null => {
    const row = rowAt(event);
    if (!row || dragged === null) return null;
    const { top, height } = row.getBoundingClientRect(), y = (event.clientY - top) / height;
    const { nodes } = data(), target = nodes[Number(row.dataset.index)]!.id;
    const into = moveNode(nodes, dragged, target, "inside");
    // A node that holds none is split in two; one that does has its middle for itself.
    const place: DropPlace = into && y > 0.25 && y < 0.75 ? "inside" : y < 0.5 ? "before" : "after";
    const moved = place === "inside" ? into : moveNode(nodes, dragged, target, place);
    return moved && { row, place, nodes: moved };
  };
  const clearDrop = (): void => tree.querySelectorAll<HTMLElement>("[data-drop]").forEach((row) => delete row.dataset.drop);
  tree.addEventListener("dragstart", (event) => {
    const row = rowAt(event);
    dragged = row ? data().nodes[Number(row.dataset.index)]!.id : null;
    event.dataTransfer?.setData("text/plain", dragged ?? "");
  });
  tree.addEventListener("dragover", (event) => {
    clearDrop();
    const drop = dropOn(event);
    if (!drop) return;
    event.preventDefault();
    drop.row.dataset.drop = drop.place;
  });
  tree.addEventListener("dragleave", clearDrop);
  tree.addEventListener("dragend", () => { dragged = null; clearDrop(); });
  tree.addEventListener("drop", (event) => {
    const drop = dropOn(event), id = dragged;
    dragged = null;
    if (!drop) return;
    event.preventDefault();
    change("Move node", drop.nodes, id);
  });
  pane.addEventListener("keydown", (event) => {
    if ((event.target as HTMLElement).tagName === "SELECT") return;
    const at = rows.findIndex(({ index }) => index === current()?.index), step = event.key === "ArrowUp" ? -1 : event.key === "ArrowDown" ? 1 : 0;
    if (step && event.altKey) act(step);
    else if (step) {
      const next = rows[at < 0 ? 0 : at + step];
      if (next) select(next.index);
    } else if (event.key === "Delete") act("remove");
    else if (event.key.toLowerCase() === "d" && (event.ctrlKey || event.metaKey)) act("duplicate");
    else return;
    event.preventDefault();
  });

  // ---------------------------------------------------------------- the widget
  const stage = make("div", "widget-stage", pane), board = make("div", "widget-board", stage);
  stage.setAttribute("aria-label", "HUD layout preview");
  let view: ReturnType<typeof renderUiWidget> | null = null, scale = 1;
  const fit = (): void => {
    const [width, height] = data().preview, room = 24;
    scale = Math.max(0.05, Math.min((stage.clientWidth - room) / width, (stage.clientHeight - room) / height));
    Object.assign(board.style, {
      width: `${width}px`, height: `${height}px`, transform: `scale(${scale})`,
      left: `${(stage.clientWidth - width * scale) / 2}px`, top: `${(stage.clientHeight - height * scale) / 2}px`,
    });
  };
  const resized = new ResizeObserver(fit);
  resized.observe(stage);
  function outline(): void {
    const id = current()?.node.id;
    for (const [node, element] of view?.byId ?? []) {
      element.style.outline = node === id ? `${Math.ceil(2 / scale)}px solid #4aa3ff` : "";
      element.style.outlineOffset = node === id ? "1px" : "";
    }
  }
  function drawPreview(): void {
    view?.dispose();
    const draft = data();
    view = renderUiWidget(widgetFromData(draft, true), { preview: true, image: (asset) => context.imageUrl(asset) });
    for (const node of draft.nodes) {
      const element = view.byId.get(node.id);
      if (!element) continue;
      if (node.parent === "") Object.assign(element.style, hudPlacement(node));
      if (hidden.has(node.id)) element.style.display = "none";
      element.style.cursor = "default";
    }
    board.append(view.element);
    fit();
    outline();
  }
  const placed = (node: WidgetNode): boolean => node.parent === "" || node.overlay;
  let drag: {
    readonly pointer: number; readonly x: number; readonly y: number; readonly index: number; readonly node: WidgetNode;
    readonly element: HTMLElement; offset: [number, number];
  } | null = null;
  stage.addEventListener("pointerdown", (event) => {
    if (event.button !== 0) return;
    const { nodes } = data();
    // The nodes under the pointer, the innermost first.
    const under: { readonly element: HTMLElement; readonly index: number }[] = [];
    for (let element = event.target as HTMLElement | null; element && element !== stage; element = element.parentElement) {
      const index = nodes.findIndex(({ id }) => id !== "" && id === element!.dataset.uiId);
      if (index >= 0) under.push({ element, index });
    }
    select(under[0]?.index ?? null);
    tree.focus();
    event.preventDefault();
    // What has a place of its own moves; the rest is laid out by what it stands in.
    const grip = under.find(({ index }) => placed(nodes[index]!));
    if (!grip || readOnly) return;
    const node = nodes[grip.index]!;
    drag = { pointer: event.pointerId, x: event.clientX, y: event.clientY, ...grip, node, offset: [...node.offset] };
    stage.setPointerCapture(event.pointerId);
  });
  stage.addEventListener("pointermove", (event) => {
    if (drag?.pointer !== event.pointerId) return;
    const { node: { anchor, offset }, x, y } = drag;
    drag.offset = [
      Math.round(offset[0] + (event.clientX - x) / scale * (anchor.endsWith("Right") ? -1 : 1)),
      Math.round(offset[1] + (event.clientY - y) / scale * (anchor.startsWith("bottom") ? -1 : 1)),
    ];
    Object.assign(drag.element.style, hudPlacement({ ...drag.node, offset: drag.offset }));
  });
  stage.addEventListener("pointerup", (event) => {
    if (drag?.pointer !== event.pointerId) return;
    const { index, offset, node } = drag;
    drag = null;
    if (offset[0] !== node.offset[0] || offset[1] !== node.offset[1]) context.edit("Move HUD widget", ["nodes", index, "offset"], offset);
  });
  stage.addEventListener("pointercancel", () => { drag = null; drawPreview(); });

  // ---------------------------------------------------------------- the selected node
  const element = make("div", "widget-node-form");
  let form: AssetEditorForm | null = null, shown = "";
  function drawForm(): void {
    const found = current();
    const idle = found && idleFields(found.node);
    const fields = idle ? nodeFields.filter(({ key }) => !idle.has(key)) : [];
    const next = found ? [found.index, ...fields.map(({ key }) => key)].join() : "none";
    if (next === shown) return form?.update();
    shown = next;
    form = null;
    if (!found) return element.replaceChildren(make("p", "", undefined, "Bir düğüm seç: ağaçtan ya da önizlemeden."));
    const { index } = found;
    form = context.form({
      fields, path: ["nodes", index],
      edit(path, value) {
        if (path[0] !== "id") return false;
        const renamed = renameNode(data().nodes, index, String(value).trim());
        if (renamed) change("Rename node", renamed, renamed[index]!.id);
        else {
          context.status("An Id is needed, and no other node may have it.");
          form?.update();
        }
        return true;
      },
    });
    element.replaceChildren(form.element);
  }

  const update = (): void => {
    drawTree();
    drawPreview();
    drawForm();
  };
  update();
  return { element, pane, update, dispose() { resized.disconnect(); view?.dispose(); } };
}
