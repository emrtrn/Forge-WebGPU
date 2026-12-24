// Ported from Forge WebGL engine/ui/{uiRenderer,uiBinding,uiTheme}.ts @ forge-webgl-final
// (04b5fb23): the part of the UI library that touches the DOM. The render tree,
// bindings and theme tokens it applies are built in src/engine/ui (DOM-free);
// docs/PORT_LOG.md §2.
import type { UiAction, UiNode, UiTextKey, UiWidgetDef } from "../../engine/ui/uiWidget.ts";
import { buildUiRenderTree, readUiPicture, type UiBuildOptions, type UiPicture, type UiRenderNode } from "../../engine/ui/uiRenderer.ts";
import {
  collectUiBindings, collectUiLocBindings, collectUiRepeats, isUiFieldOn, resolveUiBoundValue, type BindableUiProp,
} from "../../engine/ui/uiBinding.ts";
import { uiRepeatItem, uiRepeatPath } from "../../engine/ui/uiRepeat.ts";
import { themeToCssVariables, type UiThemeDef } from "../../engine/ui/uiTheme.ts";
import type { UiFieldValue, UiViewModelStore } from "../../engine/ui/uiViewModel.ts";
import type { LocaleRegistry } from "../../engine/ui/uiLocale.ts";

/** What inline styles cannot say; mount it once beside the widgets. */
export const UI_WIDGET_CSS = `
.forge-ui-node[hidden] { display: none !important; }
.forge-ui-button:not(:disabled) { cursor: pointer; }
.forge-ui-button:not(:disabled):hover { filter: brightness(1.15); }
.forge-ui-button:not(:disabled):active { filter: brightness(0.9); }
.forge-ui-button:disabled { opacity: 0.45; }
`;

/** The address of a texture asset's file, for a picture; null when it has none the page can show. */
export type UiImageUrl = (asset: string) => Promise<string | null>;

// --- Mount (from uiRenderer.ts) ------------------------------------------------
export interface UiMountContext {
  onAction?: ((action: UiAction, nodeId: string) => void) | undefined;
  /** Filled with authored-node id → element (synthetic nodes excluded). */
  byId: Map<string, HTMLElement>;
  image?: UiImageUrl | undefined;
  /** False leaves every press to what is under the widget. */
  clickable?: boolean | undefined;
}

/** The picture each element shows or waits for: a slow one must not replace a later one. */
const pictures = new WeakMap<HTMLElement, string>();

function showPicture(element: HTMLElement, { fit, slice, edge }: UiPicture, asset: string, image: UiImageUrl): void {
  if (pictures.get(element) === asset) return;
  pictures.set(element, asset);
  const show = (url: string | null): void => {
    if (pictures.get(element) !== asset) return;
    const source = url === null ? "none" : `url(${JSON.stringify(url)})`;
    if (slice) Object.assign(element.style, { border: "1px solid transparent", borderImage: `${source} ${slice} fill / ${edge}px stretch` });
    else Object.assign(element.style, { backgroundImage: source, backgroundSize: fit, backgroundPosition: "center", backgroundRepeat: "no-repeat" });
  };
  if (asset === "") show(null);
  else image(asset).then(show, (error: unknown) => {
    show(null);
    console.warn(`UI picture ${asset} could not be read.`, error);
  });
}

/** Thin DOM layer: materializes one {@link UiRenderNode} (and its subtree). */
export function mountUiRenderNode(node: UiRenderNode, ctx: UiMountContext): HTMLElement {
  const element = document.createElement(node.tag);
  element.className = node.className;
  if (node.widget === "Canvas") {
    element.style.position = "relative";
    element.style.width = "100%";
    element.style.height = "100%";
  } else if (node.widget === "Stack" || node.widget === "Panel") {
    element.style.position = "relative";
    element.style.display = "flex";
    element.style.flexDirection = node.className.includes("--row") ? "row" : "column";
  } else if (node.widget === "Button") {
    (element as HTMLButtonElement).type = "button";
    if (node.action && ctx.clickable !== false) element.style.pointerEvents = "auto";
    // One with a face of its own is not the browser's grey button.
    if (node.picture || node.children.length > 0) Object.assign(element.style, {
      position: "relative", display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center",
      font: "inherit", color: "inherit", background: "none", border: "0", padding: "0",
    });
  } else if (node.widget === "ProgressFill") {
    element.style.height = "100%";
    element.style.background = "currentColor";
  } else if (node.widget === "ProgressBar") {
    element.style.minHeight = "6px";
    element.style.background = "#ffffff24";
  }
  for (const [css, value] of Object.entries(node.style)) {
    element.style.setProperty(css, value);
  }
  if (node.picture?.asset && ctx.image) showPicture(element, node.picture, node.picture.asset, ctx.image);
  if (node.attrs) {
    for (const [name, value] of Object.entries(node.attrs)) element.setAttribute(name, value);
  }
  if (!node.synthetic && node.nodeId) element.dataset.uiId = node.nodeId;
  if (node.text !== undefined && node.children.length === 0) {
    element.textContent = node.text;
  }
  for (const child of node.children) {
    element.appendChild(mountUiRenderNode(child, ctx));
  }
  if (node.action && ctx.onAction) {
    const action = node.action;
    element.addEventListener("click", () => ctx.onAction?.(action, node.nodeId));
  }
  if (!node.synthetic && node.nodeId) ctx.byId.set(node.nodeId, element);
  return element;
}

export interface RenderedUiWidget {
  /** Root element (mount it under `#ui-overlay`). */
  element: HTMLElement;
  /** Authored-node id → element, for binding updates / inspection. */
  byId: Map<string, HTMLElement>;
  /** The pure render tree the element was built from. */
  tree: UiRenderNode;
  /** Removes the element from the DOM (listeners GC with it). */
  dispose(): void;
}

export interface RenderUiWidgetOptions {
  onAction?: (action: UiAction, nodeId: string) => void;
  /** Resolves Include widget `src` references to their definitions. */
  resolveWidget?: (src: string) => UiWidgetDef | null;
  /** Resolves localized `{ key, params }` text for the initial render. */
  resolveLoc?: (key: string, params?: Record<string, string>) => string;
  image?: UiImageUrl;
  clickable?: boolean;
  /** The widget as it is authored, with no game to fill it in. */
  preview?: boolean;
}

/** Builds + mounts a widget asset into a detached element ready to append to the overlay. */
export function renderUiWidget(
  def: UiWidgetDef,
  options: RenderUiWidgetOptions = {},
): RenderedUiWidget {
  const buildOpts: UiBuildOptions = {};
  if (options.resolveWidget) buildOpts.resolveWidget = options.resolveWidget;
  if (options.resolveLoc) buildOpts.resolveLoc = options.resolveLoc;
  if (options.preview) buildOpts.preview = true;
  const tree = buildUiRenderTree(def, buildOpts);
  const byId = new Map<string, HTMLElement>();
  const element = mountUiRenderNode(tree, { onAction: options.onAction, byId, image: options.image, clickable: options.clickable });
  return {
    element,
    byId,
    tree,
    dispose: () => element.remove(),
  };
}

// --- Bindings (from uiBinding.ts) ----------------------------------------------
function numberOr(value: UiFieldValue | undefined, fallback: number): number {
  return typeof value === "number" && Number.isFinite(value) ? value : fallback;
}

/** Applies the current values of a node's bound props to its element (DOM). */
export function applyBoundNode(
  element: HTMLElement,
  node: UiNode,
  store: UiViewModelStore,
  bound: ReadonlySet<BindableUiProp>,
  image?: UiImageUrl,
): void {
  if (bound.has("shown")) element.hidden = !isUiFieldOn(resolveUiBoundValue(node, "shown", store));
  if (bound.has("enabled")) (element as HTMLButtonElement).disabled = !isUiFieldOn(resolveUiBoundValue(node, "enabled", store));
  if (bound.has("image") && image) showPicture(element, readUiPicture(node)!, String(resolveUiBoundValue(node, "image", store) ?? ""), image);
  switch (node.widget) {
    case "Text":
    case "Button": {
      if (!bound.has("text") || node.children.length > 0) break;
      const value = resolveUiBoundValue(node, "text", store);
      element.textContent = value === undefined ? "" : String(value);
      break;
    }
    case "Image": {
      if (!bound.has("src")) break;
      const src = resolveUiBoundValue(node, "src", store);
      element.style.backgroundImage =
        typeof src === "string" && src ? `url(${JSON.stringify(src)})` : "";
      break;
    }
    case "ProgressBar": {
      if (!bound.has("value") && !bound.has("max")) break;
      const value = numberOr(resolveUiBoundValue(node, "value", store), 0);
      const max = numberOr(resolveUiBoundValue(node, "max", store), 1);
      const pct = max > 0 ? Math.max(0, Math.min(1, value / max)) : 0;
      const fill = element.querySelector<HTMLElement>(".forge-ui-progress__fill");
      if (fill) fill.style.width = `${(pct * 100).toFixed(2)}%`;
      // Keep the ARIA value in sync so a screen reader announces the live progress.
      element.setAttribute("aria-valuenow", String(value));
      element.setAttribute("aria-valuemax", String(max));
      break;
    }
    default:
      break;
  }
}

/**
 * Wires a rendered widget's bound nodes to the store: applies initial values,
 * then subscribes each node to its paths. The copies of a repeated node are
 * rendered with the same `options`, bound and localized here as their number
 * changes. Returns an unsubscribe handle the caller releases on unmount.
 */
export function bindUiWidget(
  rendered: RenderedUiWidget,
  def: UiWidgetDef,
  store: UiViewModelStore,
  options: RenderUiWidgetOptions & { locale?: LocaleRegistry } = {},
): () => void {
  const unsubscribes: (() => void)[] = [];
  for (const { node, binds } of collectUiBindings(def)) {
    const element = rendered.byId.get(node.id);
    if (!element) continue;
    const bound = new Set(binds.map(({ prop }) => prop));
    const apply = (): void => applyBoundNode(element, node, store, bound, options.image);
    apply();
    for (const { path } of binds) unsubscribes.push(store.subscribe(path, apply));
  }
  for (const node of collectUiRepeats(def)) {
    const place = rendered.byId.get(node.id);
    if (!place) continue;
    const path = uiRepeatPath(node)!;
    const copies: (() => void)[] = [];
    const apply = (): void => {
      const count = Math.max(0, Math.floor(numberOr(store.getField(path), 0)));
      while (copies.length > count) copies.pop()!();
      while (copies.length < count) {
        const item: UiWidgetDef = { ...def, root: uiRepeatItem(node, copies.length) };
        const view = renderUiWidget(item, options);
        const unbind = bindUiWidget(view, item, store, options);
        const unbindLocale = options.locale ? bindUiLocale(view, item, options.locale) : null;
        place.append(view.element);
        copies.push(() => {
          unbind();
          unbindLocale?.();
          view.dispose();
        });
      }
    };
    apply();
    unsubscribes.push(store.subscribe(path, apply), () => copies.splice(0).forEach((dispose) => dispose()));
  }
  return () => {
    for (const unsubscribe of unsubscribes) unsubscribe();
  };
}

/** Resolves a localized node's text against the active locale and applies it (DOM). */
export function applyLocNode(
  element: HTMLElement,
  textKey: UiTextKey,
  registry: LocaleRegistry,
): void {
  element.textContent = registry.resolve(textKey.key, textKey.params);
}

/**
 * Wires a rendered widget's localized text nodes to the registry: re-resolves
 * them whenever the active locale changes. Returns an unsubscribe handle the
 * caller releases on unmount. No-op when the widget has no localized text.
 */
export function bindUiLocale(
  rendered: RenderedUiWidget,
  def: UiWidgetDef,
  registry: LocaleRegistry,
): () => void {
  const locNodes = collectUiLocBindings(def);
  if (locNodes.length === 0) return () => {};
  const apply = (): void => {
    for (const { node, textKey } of locNodes) {
      const element = rendered.byId.get(node.id);
      if (element) applyLocNode(element, textKey, registry);
    }
  };
  apply();
  return registry.subscribe(apply);
}

// --- Theme (from uiTheme.ts) ---------------------------------------------------
/** Applies a theme's CSS variables onto an element (its subtree inherits them). */
export function applyUiTheme(element: HTMLElement, theme: UiThemeDef): void {
  for (const [name, value] of Object.entries(themeToCssVariables(theme))) {
    element.style.setProperty(name, value);
  }
}
