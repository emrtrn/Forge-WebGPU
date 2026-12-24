// What the widget editor does to a widget's nodes. The asset keeps them in one
// list with their parents' names; siblings stand in the list's order, so moving
// a node is moving it in the list.
import type { WidgetData } from "./schema.ts";
import { holdsNodes } from "./widgetData.ts";

export type WidgetNode = WidgetData["nodes"][number];
type Nodes = readonly WidgetNode[];
export type DropPlace = "before" | "inside" | "after";

export interface TreeRow {
  readonly node: WidgetNode;
  /** In the asset's list. */
  readonly index: number;
  readonly depth: number;
  /** Why the widget does not show it; null when it does. */
  readonly problem: string | null;
}

/** The nodes as they stand in one another; those the widget cannot show come last. */
export function treeRows(nodes: Nodes): readonly TreeRow[] {
  const rows: TreeRow[] = [], seen = new Set<string>();
  const walk = (parent: string, depth: number): void => nodes.forEach((node, index) => {
    if (node.parent !== parent || !node.id || seen.has(node.id)) return;
    seen.add(node.id);
    rows.push({ node, index, depth, problem: null });
    if (holdsNodes(node.kind)) walk(node.id, depth + 1);
  });
  walk("", 0);
  const shown = new Set(rows.map(({ index }) => index));
  nodes.forEach((node, index) => {
    if (shown.has(index)) return;
    const parent = nodes.find(({ id }) => id === node.parent);
    const problem = !node.id ? "It has no Id."
      : seen.has(node.id) ? `Another node is named "${node.id}".`
      : !parent ? `Its parent "${node.parent}" is not in the widget.`
      : !holdsNodes(parent.kind) ? `Its parent "${node.parent}" is a ${parent.kind}, which holds no nodes.`
      : "What it stands in is not shown.";
    rows.push({ node, index, depth: 0, problem });
  });
  return rows;
}

/** The node and everything in it. */
function subtree(nodes: Nodes, id: string): ReadonlySet<string> {
  const ids = new Set([id]);
  // A set grows while it is walked.
  for (const parent of ids) for (const node of nodes) if (node.parent === parent && node.id) ids.add(node.id);
  return ids;
}

export function freeId(nodes: Nodes, wanted: string): string {
  const taken = new Set(nodes.map(({ id }) => id));
  if (!taken.has(wanted)) return wanted;
  const stem = wanted.replace(/-\d+$/, "");
  let count = 2;
  while (taken.has(`${stem}-${count}`)) count++;
  return `${stem}-${count}`;
}

/** Puts `added` beside or into `target`, or last at the top without one. */
function insert(nodes: Nodes, added: Nodes, target: string | null, place: DropPlace): WidgetNode[] {
  const at = nodes.findIndex(({ id }) => id === target);
  const parent = at < 0 ? "" : place === "inside" ? target! : nodes[at]!.parent;
  const [first, ...rest] = added;
  let to = nodes.length;
  if (at >= 0 && place === "before") to = at;
  else if (at >= 0) {
    const next = place === "after" ? nodes.findIndex((node, index) => index > at && node.parent === parent) : -1;
    const within = subtree(nodes, target!);
    to = next >= 0 ? next : Math.max(...nodes.map(({ id }, index) => (within.has(id) ? index : -1))) + 1;
  }
  return [...nodes.slice(0, to), { ...first!, parent }, ...rest, ...nodes.slice(to)];
}

/** A new node goes into the selected one, or after it when that holds none. */
export function addNode(nodes: Nodes, node: WidgetNode, selected: string | null): { readonly nodes: WidgetNode[]; readonly id: string } {
  const id = freeId(nodes, node.id);
  const target = nodes.find((other) => other.id === selected);
  return { id, nodes: insert(nodes, [{ ...node, id }], target?.id ?? null, target && holdsNodes(target.kind) ? "inside" : "after") };
}

export function duplicateNode(nodes: Nodes, id: string): { readonly nodes: WidgetNode[]; readonly id: string } {
  const names = new Map<string, string>(), taken = [...nodes];
  const inside = subtree(nodes, id);
  const originals = [...nodes.filter((node) => node.id === id), ...nodes.filter((node) => node.id !== id && inside.has(node.id))];
  for (const node of originals) {
    const name = freeId(taken, node.id);
    names.set(node.id, name);
    taken.push({ ...node, id: name });
  }
  const copies = originals.map((node) => ({ ...node, id: names.get(node.id)!, parent: names.get(node.parent) ?? node.parent }));
  return { id: names.get(id)!, nodes: insert(nodes, copies, id, "after") };
}

export function removeNode(nodes: Nodes, id: string): WidgetNode[] {
  const gone = subtree(nodes, id);
  return nodes.filter((node) => !gone.has(node.id));
}

/** Null where it cannot go: into itself, or into a node that holds none. */
export function moveNode(nodes: Nodes, id: string, target: string, place: DropPlace): WidgetNode[] | null {
  const moving = subtree(nodes, id), over = nodes.find((node) => node.id === target);
  if (!over || moving.has(target) || (place === "inside" && !holdsNodes(over.kind))) return null;
  const taken = nodes.filter((node) => moving.has(node.id));
  taken.sort((a, b) => Number(b.id === id) - Number(a.id === id));
  return insert(nodes.filter((node) => !moving.has(node.id)), taken, target, place);
}

/** One place up or down among its siblings; null at the end. */
export function stepNode(nodes: Nodes, id: string, step: -1 | 1): WidgetNode[] | null {
  const parent = nodes.find((node) => node.id === id)?.parent;
  const siblings = nodes.filter((node) => node.parent === parent);
  const next = siblings[siblings.findIndex((node) => node.id === id) + step];
  return next ? moveNode(nodes, id, next.id, step < 0 ? "before" : "after") : null;
}

/** What stands in it follows its new name; null for a name that is empty or taken. */
export function renameNode(nodes: Nodes, index: number, name: string): WidgetNode[] | null {
  const old = nodes[index]!.id;
  if (!name || nodes.some((node, other) => other !== index && node.id === name)) return null;
  // Of two nodes with one name, the first has the children.
  const owner = old !== "" && nodes.findIndex(({ id }) => id === old) === index;
  return nodes.map((node, other) => (other === index ? { ...node, id: name } : owner && node.parent === old ? { ...node, parent: name } : node));
}

/** The fields that do nothing on this node; its parent is where it stands in the tree. */
export function idleFields(node: WidgetNode): ReadonlySet<string> {
  const { kind } = node, writes = kind === "Text" || kind === "Button", holds = holdsNodes(kind);
  const pictured = kind === "Image" || holds;
  const placed = node.parent === "" || node.overlay;
  const works: Partial<Record<keyof WidgetNode, boolean>> = {
    parent: false,
    text: writes, localeKey: writes && !node.bind, fontSize: writes, bold: writes, bind: writes || kind === "Image" || kind === "ProgressBar",
    message: kind === "Button", enableWhen: kind === "Button", max: kind === "ProgressBar", direction: kind === "Stack",
    repeat: node.parent !== "", overlay: node.parent !== "", grow: node.parent !== "" && !node.overlay,
    anchor: placed, offset: placed, gap: holds, align: holds, justify: holds,
    image: pictured, slice: pictured, fit: pictured && node.slice === 0, edge: pictured && node.slice > 0,
    foreground: kind !== "Image", foregroundToken: kind !== "Image",
  };
  return new Set(Object.entries(works).filter(([, does]) => !does).map(([key]) => key));
}
