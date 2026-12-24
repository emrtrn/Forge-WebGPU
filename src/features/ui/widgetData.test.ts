import { expect, test } from "vitest";
import { normalizeJsonAsset } from "../../core/index.ts";
import { assetId } from "../../core/level/testKit.ts";
import { collectUiBindings, collectUiRepeats } from "../../engine/ui/uiBinding.ts";
import { buildUiRenderTree, type UiRenderNode } from "../../engine/ui/uiRenderer.ts";
import { uiRepeatItem } from "../../engine/ui/uiRepeat.ts";
import { UiWidget } from "./schema.ts";
import { hudPlacement, widgetFromData } from "./widgetData.ts";

const data = (nodes: readonly object[]) => {
  const { value, issues } = normalizeJsonAsset(UiWidget, { schema: "forge.uiWidget/1", id: assetId("1"), nodes }, { strict: true });
  expect(issues).toEqual([]);
  return value!;
};
const widget = (nodes: readonly object[]) => widgetFromData(data(nodes));
const all = (node: UiRenderNode): UiRenderNode[] => [node, ...node.children.flatMap(all)];

const CARDS = [
  { id: "row", kind: "Stack", direction: "row" },
  { id: "card", parent: "row", kind: "Button", repeat: "cards", message: "pick:#", background: "#101010" },
  { id: "face", parent: "card", kind: "Image", bind: "cards.#.icon", showWhen: "cards.#.known" },
  { id: "order", parent: "card", kind: "Text", repeat: "cards.#.orders", bind: "cards.#.orders.#.name" },
];

test("a repeated node leaves its place to copies, each bound to its own entry", () => {
  const def = widget(CARDS);
  // Nothing of the template is bound or drawn by itself.
  expect(collectUiBindings(def)).toEqual([]);
  expect(all(buildUiRenderTree(def)).map(({ nodeId }) => nodeId)).toEqual(["root", "row", "card"]);
  const [card] = collectUiRepeats(def);
  const second = { ...def, root: uiRepeatItem(card!, 1) };
  expect(collectUiBindings(second)).toMatchObject([{ node: { id: "face:1" }, binds: [{ prop: "image", path: "cards.1.icon" }, { prop: "shown", path: "cards.1.known" }] }]);
  // The colour keeps its `#`.
  expect(buildUiRenderTree(second)).toMatchObject({ tag: "button", action: { message: "pick:1" }, style: { background: "#101010" } });
  // The inner list is the outer entry's.
  const [order] = collectUiRepeats(second);
  expect(collectUiBindings({ ...def, root: uiRepeatItem(order!, 2) })).toMatchObject([{ binds: [{ prop: "text", path: "cards.1.orders.2.name" }] }]);
});

test("the authoring preview shows a repeated node once, with its content", () => {
  const nodes = all(buildUiRenderTree(widgetFromData(data(CARDS), true), { preview: true }));
  expect(nodes.map(({ nodeId }) => nodeId)).toEqual(["root", "row", "card", "face", "order"]);
  expect(nodes.at(-1)!.text).toBe("cards.#.orders.#.name");
  expect(collectUiBindings(widgetFromData(data([{ id: "name", bind: "chosen.name", text: "Guard", showWhen: "chosen.any" }]), true))).toEqual([]);
});

test("a node with a picture carries it, a frame with its slices, and an overlay its place in the parent", () => {
  const [panel, badge] = all(buildUiRenderTree(widget([
    { id: "panel", kind: "Panel", image: assetId("2"), slice: 150, edge: 16 },
    { id: "badge", parent: "panel", overlay: true, anchor: "bottomRight", offset: [4, 2] },
  ]))).slice(1);
  expect(panel!.picture).toEqual({ asset: assetId("2"), slice: 150, edge: 16, fit: "contain" });
  expect(badge!.picture).toBeUndefined();
  expect(badge!.style).toMatchObject({ position: "absolute", right: "4px", bottom: "2px" });
  expect(hudPlacement({ anchor: "bottomCenter", offset: [0, 12], size: [0, 0] })).toMatchObject({ left: "calc(50% + 0px)", bottom: "12px", transform: "translateX(-50%)" });
});
