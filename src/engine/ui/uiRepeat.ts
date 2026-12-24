// A widget node shown once for each entry of a list the game keeps in the
// ViewModel (the cards of a selection, a training queue). `repeat` names the
// field with the count; in the copies the first `#` of a bound path or a
// button's message is the entry's index, so `cards.#.name` reads `cards.0.name`.
// A repeat inside a repeat takes the next `#`.
import { isUiBinding, normalizeUiAction, readUiStaticString, type UiJsonValue, type UiNode } from "./uiWidget.ts";

/** The field with the number of copies, or undefined for a node shown once. */
export const uiRepeatPath = (node: UiNode): string | undefined => readUiStaticString(node, "repeat") || undefined;

/** The node as its copy `index` is built. */
export function uiRepeatItem(node: UiNode, index: number): UiNode {
  const { repeat: _, ...props } = node.props;
  return copy({ ...node, props }, index);
}

function copy(node: UiNode, index: number): UiNode {
  const at = (path: string): string => path.replace("#", String(index));
  const props = Object.fromEntries(Object.entries(node.props).map(([key, value]): [string, UiJsonValue] => {
    if (isUiBinding(value)) return [key, { bind: at(value.bind) }];
    const action = key === "onClick" ? normalizeUiAction(value) : null;
    if (action?.type === "message") return [key, { type: "message", message: at(action.message) }];
    return [key, key === "repeat" && typeof value === "string" ? at(value) : value];
  }));
  return { ...node, id: `${node.id}:${index}`, props, children: node.children.map((child) => copy(child, index)) };
}
