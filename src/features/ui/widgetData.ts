import { defaultUiWidgetDef, isUiContainerKind, type UiNode, type UiWidgetDef } from "../../engine/ui/uiWidget.ts";
import type { Vec4 } from "../../core/index.ts";
import type { WidgetData } from "./schema.ts";

type WidgetNode = WidgetData["nodes"][number];

/** CSS of a widget fitted to left, top, right, bottom (0..1) of the view, in either corner order. */
export function areaPlacement([x0, y0, x1, y1]: Readonly<Vec4>): Record<"left" | "top" | "width" | "height", string> {
  const percent = (value: number) => `${value * 100}%`;
  return {
    left: percent(Math.min(x0, x1)), top: percent(Math.min(y0, y1)),
    width: percent(Math.abs(x1 - x0)), height: percent(Math.abs(y1 - y0)),
  };
}

/** Whether other nodes stand in one of this kind. */
export const holdsNodes = (kind: WidgetNode["kind"]): boolean => isUiContainerKind(kind) || kind === "Button";

/** `preview`: as it is authored, with no game to fill it in: a bound node shows its own text or picture, or its path. */
export function widgetFromData(data: WidgetData, preview = false): UiWidgetDef {
  const widget = defaultUiWidgetDef(data.name);
  widget.preview = { width: data.preview[0], height: data.preview[1] };
  const build = (parent: string, visited: ReadonlySet<string>): UiNode[] => {
    const nodes: UiNode[] = [];
    const seen = new Set(visited);
    for (const node of data.nodes) {
      if (!node.id || node.parent !== parent || seen.has(node.id)) continue;
      seen.add(node.id);
      const text: UiNode["props"][string] = preview && node.bind ? node.text || node.bind : node.bind && node.kind !== "ProgressBar" && node.kind !== "Image" ? { bind: node.bind } :
        node.localeKey ? { key: node.localeKey } : node.text;
      const props: UiNode["props"] = {
        text, fontSize: node.fontSize, gap: node.gap,
        ...(node.kind === "Stack" ? { direction: node.direction } : {}),
        ...(node.padding ? { padding: node.padding } : {}),
        ...(node.align !== "stretch" ? { align: node.align } : {}),
        ...(node.justify !== "start" ? { justify: node.justify } : {}),
        ...(node.grow ? { grow: node.grow } : {}),
        ...(node.radius ? { radius: node.radius } : {}),
        ...(node.bold ? { fontWeight: "700" } : {}),
        ...(node.kind === "Image" && node.bind && !preview ? { image: { bind: node.bind } } : node.image ? { image: node.image } : {}),
        ...(node.kind === "Image" || node.image ? { fit: node.fit, slice: node.slice, edge: node.edge } : {}),
        ...(node.showWhen && !preview ? { shown: { bind: node.showWhen } } : {}),
        ...(node.enableWhen && !preview && node.kind === "Button" ? { enabled: { bind: node.enableWhen } } : {}),
        ...(node.repeat && node.parent ? { repeat: node.repeat } : {}),
        ...(node.overlay && node.parent ? { place: hudPlacement(node) } : {}),
        ...(node.opacity < 1 ? { opacity: node.opacity } : {}),
        ...(node.size[0] ? { width: node.size[0] } : {}),
        ...(node.size[1] ? { height: node.size[1] } : {}),
        ...(node.backgroundToken || node.background ? { background: node.backgroundToken ? `$${node.backgroundToken}` : node.background } : {}),
        ...(node.foregroundToken || node.foreground ? { color: node.foregroundToken ? `$${node.foregroundToken}` : node.foreground } : {}),
        ...(node.message && node.kind === "Button" ? { onClick: { type: "message", message: node.message } } : {}),
      };
      if (node.kind === "ProgressBar") {
        props.value = preview ? node.max : node.bind ? { bind: node.bind } : 0;
        props.max = node.max;
      }
      nodes.push({
        id: node.id, widget: node.kind, props,
        children: holdsNodes(node.kind) ? build(node.id, seen) : [],
      });
    }
    return nodes;
  };
  widget.root.children = build("", new Set([widget.root.id]));
  return widget;
}

export function hudPlacement(node: Pick<WidgetNode, "anchor" | "offset" | "size">): Record<string, string> {
  const [x, y] = node.offset;
  if (node.anchor === "stretch") return { position: "absolute", inset: `${y}px ${x}px` };
  if (node.anchor === "center") return {
    position: "absolute", left: `calc(50% + ${x}px)`, top: `calc(50% + ${y}px)`, transform: "translate(-50%, -50%)",
  };
  const vertical = node.anchor.startsWith("bottom") ? "bottom" : "top";
  // From the middle there is only half the width left to fit into; it may take all of it.
  if (node.anchor.endsWith("Center")) return {
    width: node.size[0] ? `${node.size[0]}px` : "max-content", "max-width": "100%",
    position: "absolute", left: `calc(50% + ${x}px)`, [vertical]: `${y}px`, transform: "translateX(-50%)",
  };
  const horizontal = node.anchor.endsWith("Right") ? "right" : "left";
  return { position: "absolute", [horizontal]: `${x}px`, [vertical]: `${y}px` };
}
