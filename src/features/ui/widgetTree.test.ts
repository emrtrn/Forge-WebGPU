import { expect, test } from "vitest";
import { normalizeJsonAsset } from "../../core/index.ts";
import { assetId } from "../../core/level/testKit.ts";
import { UiWidget } from "./schema.ts";
import { addNode, duplicateNode, idleFields, moveNode, removeNode, renameNode, stepNode, treeRows, type WidgetNode } from "./widgetTree.ts";

const nodes = (list: readonly object[]): readonly WidgetNode[] =>
  normalizeJsonAsset(UiWidget, { schema: "forge.uiWidget/1", id: assetId("1"), nodes: list }, { strict: true }).value!.nodes;
/** `panel(name row(a b)) free` */
const PANEL = nodes([
  { id: "panel", kind: "Panel" }, { id: "name", parent: "panel" }, { id: "row", kind: "Stack", parent: "panel" },
  { id: "a", parent: "row" }, { id: "b", parent: "row" }, { id: "free" },
]);
const shape = (list: readonly WidgetNode[] | null): string | null => {
  if (!list) return null;
  const write = (parent: string): string => list.filter((node) => node.parent === parent)
    .map(({ id }) => (list.some((node) => node.parent === id) ? `${id}(${write(id)})` : id)).join(" ");
  return write("");
};

test("a node moves with what stands in it, and never into itself", () => {
  expect(shape(moveNode(PANEL, "row", "name", "before"))).toBe("panel(row(a b) name) free");
  expect(shape(moveNode(PANEL, "row", "free", "after"))).toBe("panel(name) free row(a b)");
  expect(shape(moveNode(PANEL, "free", "panel", "inside"))).toBe("panel(name row(a b) free)");
  expect(shape(moveNode(PANEL, "free", "name", "after"))).toBe("panel(name free row(a b))");
  expect(moveNode(PANEL, "panel", "row", "inside")).toBeNull();
  expect(moveNode(PANEL, "free", "name", "inside")).toBeNull();
  expect(shape(stepNode(PANEL, "row", -1))).toBe("panel(row(a b) name) free");
  expect(shape(stepNode(PANEL, "panel", 1))).toBe("free panel(name row(a b))");
  expect(stepNode(PANEL, "b", 1)).toBeNull();
});

test("a new node goes into the selected one, or after it when that holds none", () => {
  const [text] = nodes([{ id: "text" }]);
  expect(shape(addNode(PANEL, text!, "row").nodes)).toBe("panel(name row(a b text)) free");
  expect(shape(addNode(PANEL, text!, "name").nodes)).toBe("panel(name text row(a b)) free");
  expect(shape(addNode(PANEL, text!, null).nodes)).toBe("panel(name row(a b)) free text");
});

test("a copy has its own names, and taking a node out takes its content", () => {
  const { id, nodes: copied } = duplicateNode(PANEL, "row");
  expect(id).toBe("row-2");
  expect(shape(copied)).toBe("panel(name row(a b) row-2(a-2 b-2)) free");
  expect(shape(removeNode(copied, "row"))).toBe("panel(name row-2(a-2 b-2)) free");
});

test("a new name goes to the children too; one that is taken is refused", () => {
  expect(shape(renameNode(PANEL, 2, "line"))).toBe("panel(name line(a b)) free");
  expect(renameNode(PANEL, 2, "name")).toBeNull();
  expect(renameNode(PANEL, 2, "")).toBeNull();
});

test("a node the widget cannot show is still in the tree, with the reason", () => {
  const rows = treeRows(nodes([{ id: "a" }, { id: "a" }, { id: "b", parent: "a" }, { id: "c", parent: "gone" }, { id: "x", kind: "Stack", parent: "y" }, { id: "y", kind: "Stack", parent: "x" }]));
  expect(rows.map(({ node: { id }, problem }) => [id, problem === null])).toEqual([["a", true], ["a", false], ["b", false], ["c", false], ["x", false], ["y", false]]);
  expect(treeRows(PANEL).map(({ node: { id }, depth }) => `${id}${depth}`)).toEqual(["panel0", "name1", "row1", "a2", "b2", "free0"]);
});

test("a node shows the fields that do something on it", () => {
  const [panel, name] = PANEL;
  expect([...idleFields(panel!)]).toEqual(expect.arrayContaining(["parent", "text", "repeat", "edge", "message"]));
  expect(idleFields(panel!).has("anchor")).toBe(false);
  expect(idleFields(name!).has("anchor")).toBe(true);
  expect(idleFields({ ...name!, overlay: true }).has("anchor")).toBe(false);
});
