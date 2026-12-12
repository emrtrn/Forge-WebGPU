// The editor shell (plan phase 4 step 2): Forge WebGL's editor layout
// (src/editor/EditorUi.ts @ forge-webgl-final: the top bar with the level
// name and Save / Undo / Redo, the Outliner on the left, Details on the right,
// the viewport panel between them, the hidden status line and the toast) with
// the `data-testid`s Forge's smokes use (`forge-editor`, `editor-save`,
// `editor-undo`, `editor-redo`, `editor-status`, `outliner-row`).
//
// What it draws comes from the editor session: the Outliner
// (outliner/outlinerPanel.ts, step 5a: virtualised, hierarchy, search, eye
// and lock) selects; Details (details/detailsPanel.ts, step 5b) shows the
// selection's name, transform, pivot / placement and every component's form
// from its schema, one undo step per edit.
// The keys are Forge's table (input/shortcuts.ts, step 5f) in one handler:
// each part of the shell adds its actions as it is attached; no shortcut runs
// while the camera flies (WASD / QE are the camera's then).
// The viewport's view controls (step 3) sit in the work bar as Forge's hover
// menus: View Mode (Lit / Wireframe), Quality (Auto and the profiles), Show
// (toggles: Grid, Stats) and Camera (Perspective / Top / Left / Front; keys 1 Top, 2 Front,
// 3 Left, 4 Perspective), F focuses the selection, Escape clears it. The
// shell holds no viewport state: it asks the viewport and follows its changes.
// The transform tools (step 4) put their toolbar in the work bar before the
// view menus (transformToolbar.ts); Details takes their pivot / placement
// actions and live drag preview. The Content Browser (step 6a,
// content/contentPanel.ts) is Forge's drawer under the viewport (Ctrl + Space).
// Text is set with textContent; the only markup is the kit's static icons.

import type { ClassResolver, SchemaRegistry } from "../../core/index.ts";
import type { AssetCatalog } from "../assets/assetCatalog.ts";
import type { ModelClipNames } from "../assets/modelClipPicker.ts";
import type { ContentPanel } from "../content/contentPanel.ts";
import { createDetailsPanel, type DetailsPanel } from "../details/detailsPanel.ts";
import type { EditCommands } from "../edit/editCommands.ts";
import type { EditorCatalog } from "../host/editorCatalog.ts";
import { IN_FIELDS, isEditableTarget, shortcutOf, type ShortcutId } from "../input/shortcuts.ts";
import type { ActorPlacer } from "../place/actorPlacer.ts";
import { createAddActorMenu, type AddActorAction } from "../place/addActorMenu.ts";
import { openContextMenu } from "../ui/contextMenu.ts";
import { UI_ICONS } from "../ui/icons.ts";
import { createWorldSettings } from "../world/worldSettingsPanel.ts";
import type { ModelBounds } from "../world/zones.ts";
import { createOutlinerPanel } from "../outliner/outlinerPanel.ts";
import { createConflictStrip } from "../session/conflictUi.ts";
import { createLiveRefresh, type ChangedFile, type LiveRefresh } from "../session/liveRefresh.ts";
import type { EditorSession } from "../session/editorSession.ts";
import type { TransformTools } from "../transformTools.ts";
import { createTransformToolbar } from "./transformToolbar.ts";

/** Forge's toolbar glyphs (EditorUi TOOLBAR_ICONS). */
const TOOLBAR_ICONS = {
  save: '<svg viewBox="0 0 16 16" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.3" stroke-linecap="round" stroke-linejoin="round"><path d="M3.5 3.5h7.4l1.6 1.6v6.9a.5.5 0 0 1-.5.5h-8a.5.5 0 0 1-.5-.5v-8a.5.5 0 0 1 .5-.5z"/><path d="M5.5 3.5v3h4v-3"/><rect x="5.5" y="9" width="5" height="3.5"/></svg>',
  undo: '<svg viewBox="0 0 16 16" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round"><path d="M6 4L3 7l3 3"/><path d="M3 7h5.5a3.5 3.5 0 0 1 0 7H7"/></svg>',
  redo: '<svg viewBox="0 0 16 16" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round"><path d="M10 4l3 3-3 3"/><path d="M13 7H7.5a3.5 3.5 0 0 0 0 7H9"/></svg>',
  viewmode: '<svg viewBox="0 0 16 16" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.3" stroke-linecap="round" stroke-linejoin="round"><circle cx="8" cy="8" r="6"/><path d="M8 2a6 6 0 0 0 0 12z" fill="currentColor" stroke="none"/></svg>',
  camera: '<svg viewBox="0 0 16 16" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.3" stroke-linecap="round" stroke-linejoin="round"><path d="M2 5.5h6.5L10 3.5h3.5v9H2z"/><circle cx="6.5" cy="9" r="2.4"/></svg>',
  play: '<svg viewBox="0 0 16 16" width="16" height="16" fill="currentColor" stroke="currentColor" stroke-width="1.2" stroke-linejoin="round"><path d="M5 3.4l7.2 4.6L5 12.6z"/></svg>',
} as const;

const MENU_CHEVRON =
  '<svg class="menu-chevron" viewBox="0 0 12 12" width="10" height="10" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round"><path d="M3 4.5L6 7.5 9 4.5"/></svg>';


/** One choice of a view menu: its id and its label; neighbouring choices that share a `group` sit under its heading. */
export type MenuChoice = readonly [id: string, label: string, group?: string];

/** The viewport's view state as the shell's menus read and set it (three-free). */
export interface ViewportMenus {
  /** Camera presets, in menu order. */
  readonly views: readonly MenuChoice[];
  view(): string;
  setView(view: string): void;
  onViewChange(listener: (view: string) => void): void;
  /** Frames the selection (key F). */
  focusSelection(): void;
  readonly viewModes: readonly MenuChoice[];
  viewMode(): string;
  setViewMode(mode: string): void;
  onViewModeChange(listener: (mode: string) => void): void;
  /** Quality choices ("auto" and the profiles). */
  readonly qualities: readonly MenuChoice[];
  quality(): string;
  setQuality(choice: string): void;
  /** Show flags: each a toggle. */
  readonly flags: readonly MenuChoice[];
  flag(id: string): boolean;
  setFlag(id: string, on: boolean): void;
}

export interface ShellOptions {
  readonly document: Document;
  /** The top bar shows its last segment, the level's name. */
  readonly levelFolder: string;
  /** The project cannot be written (an engine sample): Save stays off. */
  readonly readOnly: boolean;
}

/** What the panels need besides the session. */
export interface ShellContext {
  readonly catalog: EditorCatalog;
  /** Game Mode assets and the game module's modes, read when World Settings draws. */
  readonly gameModes?: () => readonly { readonly id: string; readonly label: string }[];
  readonly registry: SchemaRegistry;
  readonly resolveClass: ClassResolver;
  readonly assets: AssetCatalog;
  readonly modelClipNames?: ModelClipNames;
  /** Duplicate, delete, copy / paste, group (step 5c). */
  readonly commands: EditCommands;
  /** Each editor frame with its seconds (a Details preview that plays); returns the unsubscribe. */
  readonly onFrame: (listener: (dt: number) => void) => () => void;
  /** Files changed on disk, after the level followed them (step 9f): the Content Browser, the classes, the asset window. */
  readonly followDisk?: (files: readonly ChangedFile[]) => void | Promise<void>;
}

export interface EditorShell {
  readonly root: HTMLElement;
  /** Where the renderer's canvas goes. */
  readonly viewport: HTMLElement;
  /** Binds the shell to an opened level. */
  attach(editor: EditorSession, context: ShellContext): void;
  /** Binds the view controls to the viewport. */
  attachViewport(menus: ViewportMenus): void;
  /** Adds Forge's "+ Add Actor" menu at the start of the work bar; its drags end in the viewport (step 5d). */
  attachPlacer(placer: ActorPlacer, actions?: readonly AddActorAction[]): void;
  /** Static meshes' model bounds for World Settings' Generate Zones (plan 5c R9b). */
  attachModelBounds(read: ModelBounds): void;
  /** Adds the transform toolbar and Details' pivot and placement actions; `navigating` is true while the camera flies. */
  attachTools(tools: TransformTools, navigating: () => boolean): void;
  /** Adds the Content Browser's drawer (step 6a). */
  attachContent(panel: ContentPanel): void;
  attachVegetationStudio(open: () => void): void;
  attachWorldPartition(panel: HTMLElement): void;
  /** Adds a tab beside Details (the Foliage tab, plan 5c F5); the first one turns Details' heading into tabs. */
  attachDetailsTab(label: string, testId: string, panel: HTMLElement, onVisible?: (visible: boolean) => void): void;
  /** Adds Forge's Play button after the view menus, and its key P (step 8); `play` reports for the status line. */
  attachPlay(play: () => Promise<{ readonly ok: boolean; readonly message: string }>): void;
  /** Saves the level, as the Save button does (the drawer's Save All). */
  save(): void;
  /** Files changed on disk (the dev server's `forge:files`, step 9f): a clean level follows, a dirty one shows the strip. */
  diskChanged(files: readonly ChangedFile[]): Promise<void>;
  /** The status line; errors and warnings also show as a toast. */
  status(message: string, tone?: "info" | "warning" | "error"): void;
}

export function createShell(options: ShellOptions): EditorShell {
  let openVegetationStudio: (() => void) | null = null;
  const doc = options.document;
  const el = <K extends keyof HTMLElementTagNameMap>(tag: K, className = "", text?: string): HTMLElementTagNameMap[K] => {
    const node = doc.createElement(tag);
    if (className) node.className = className;
    if (text !== undefined) node.textContent = text;
    return node;
  };
  const iconButton = (icon: string, label: string, testId: string, hint: string): HTMLButtonElement => {
    const button = el("button", "tool-button");
    button.type = "button";
    button.innerHTML = icon; // The shell's own static SVG.
    button.setAttribute("aria-label", label);
    button.dataset.testid = testId;
    button.title = hint;
    return button;
  };

  const root = el("div", "editor-shell forge-kit");
  root.id = "editor-ui";
  root.dataset.testid = "forge-editor";
  root.addEventListener("contextmenu", (event) => event.preventDefault());

  const viewport = el("div", "editor-viewport-host");
  viewport.dataset.viewportHost = "";

  const topbar = el("header", "editor-topbar");
  const lead = el("div", "editor-lead");
  const brand = el("div", "editor-brand");
  const logo = el("span", "editor-logo", "F");
  logo.setAttribute("aria-hidden", "true");
  const brandText = el("span", "editor-brand-text");
  brandText.append(el("strong", "", options.levelFolder.slice(options.levelFolder.lastIndexOf("/") + 1)));
  brandText.title = options.readOnly ? `${options.levelFolder} (read only)` : options.levelFolder;
  brand.append(logo, brandText);
  const history = el("div", "editor-history-actions");
  const save = iconButton(TOOLBAR_ICONS.save, "Save Level", "editor-save", options.readOnly ? "Bu proje salt okunur (motor örneği); kaydedilmez." : "Değişiklikleri kaydet (Ctrl+S)");
  const undo = iconButton(TOOLBAR_ICONS.undo, "Undo", "editor-undo", "Geri al (Ctrl+Z)");
  const redo = iconButton(TOOLBAR_ICONS.redo, "Redo", "editor-redo", "Yinele (Ctrl+Y)");
  history.append(save, undo, redo);
  // Forge's main menu (hamburger): Save, World Settings (step 5e); Open Level comes with the Content Browser (step 6).
  const mainMenu = iconButton(UI_ICONS.hamburger, "Menu", "editor-main-menu", "Menü");
  mainMenu.classList.add("editor-main-menu-button");
  lead.append(mainMenu, brand, history);
  const workbar = el("div", "editor-workbar");
  const viewControls = el("div", "editor-view-controls");
  let tools: TransformTools | null = null;
  /** Details, once a level is attached. */
  let detailsPanel: DetailsPanel | null = null;
  /** What each shortcut does, filled as the parts are attached. */
  const actions: Partial<Record<ShortcutId, () => void>> = {};
  let navigating = (): boolean => false;
  let focusSelection = (): void => {};
  doc.defaultView?.addEventListener("keydown", (event) => {
    const id = shortcutOf(event);
    if (id === null || navigating()) return;
    if (isEditableTarget(event.target) && !IN_FIELDS.has(id)) return;
    const run = actions[id];
    if (!run) return;
    event.preventDefault();
    run();
  });
  let placerNow: ActorPlacer | null = null;
  let modelBoundsNow: ModelBounds | null = null;
  let saveNow = (): void => {};
  let live: LiveRefresh | null = null;
  /** The Content Browser, once attached (step 6). */
  let contentPanel: ContentPanel | null = null;
  workbar.append(viewControls);
  topbar.append(lead, workbar);

  /** A Forge hover menu: icon + current label + chevron, a popover of choices. */
  const topbarMenu = (kind: string, icon: string, ariaLabel: string, choices: readonly MenuChoice[], pick: (id: string) => void, fixedLabel?: string) => {
    const menu = el("div", `${kind}-menu topbar-menu`);
    const button = el("button", "topbar-menu-button");
    button.type = "button";
    button.setAttribute("aria-label", ariaLabel);
    button.dataset.testid = `${kind}-button`;
    const label = el("span", "", fixedLabel ?? "");
    button.innerHTML = icon; // The shell's own static SVG.
    button.append(label);
    button.insertAdjacentHTML("beforeend", MENU_CHEVRON);
    // A hover menu: a click must not take focus and pin it open (Forge).
    button.addEventListener("mousedown", (event) => event.preventDefault());
    const popover = el("div", "topbar-popover");
    const options = choices.map(([id, text]) => {
      const option = el("button", "", text);
      option.type = "button";
      option.dataset[`${kind}Choice`] = id;
      option.addEventListener("click", () => pick(id));
      return option;
    });
    let group: string | undefined;
    for (const [index, option] of options.entries()) {
      const next = choices[index]![2];
      if (next !== undefined && next !== group) popover.append(el("div", "topbar-popover-heading", next));
      group = next;
      popover.append(option);
    }
    menu.append(button, popover);
    // Entering one menu closes the others at once (Forge's hover intent).
    menu.addEventListener("pointerenter", () => {
      for (const other of viewControls.querySelectorAll(".topbar-menu")) other.classList.toggle("force-closed", other !== menu);
    });
    viewControls.append(menu);
    return {
      /** One choice is current: the label names it. */
      show(id: string) {
        label.textContent = choices.find(([choice]) => choice === id)?.[1] ?? id;
        for (const option of options) option.classList.toggle("active", option.dataset[`${kind}Choice`] === id);
      },
      /** Toggles: each choice on or off, the label stays. */
      mark(isOn: (id: string) => boolean) {
        for (const option of options) {
          const on = isOn(option.dataset[`${kind}Choice`]!);
          option.classList.toggle("active", on);
          option.setAttribute("aria-pressed", String(on));
        }
      },
    };
  };

  const outliner = el("aside", "editor-panel editor-outliner");
  const outlinerHeading = el("div", "editor-panel-heading");
  // Forge's panel names (user decision 2026-11-20): Scene Outliner / World Partition, Details / Foliage.
  outlinerHeading.append(el("span", "", "Scene Outliner"));
  outliner.append(outlinerHeading);
  const partitionHost = el("div", "outliner-pane");
  partitionHost.hidden = true;

  const details = el("aside", "editor-panel editor-details");
  const detailsHeading = el("div", "editor-panel-heading");
  detailsHeading.append(el("span", "", "Details"));
  const detailsBody = el("div", "details-scroll");
  details.append(detailsHeading, detailsBody);
  // Tabs beside Details (attachDetailsTab): one pane shows at a time.
  let detailsTabs: { readonly list: HTMLElement; readonly tabs: { readonly button: HTMLButtonElement; readonly pane: HTMLElement; readonly onVisible: ((visible: boolean) => void) | undefined }[] } | null = null;
  const showDetailsTab = (pane: HTMLElement): void => {
    for (const tab of detailsTabs?.tabs ?? []) {
      tab.pane.hidden = tab.pane !== pane;
      tab.button.setAttribute("aria-selected", String(tab.pane === pane));
    }
    for (const tab of detailsTabs?.tabs ?? []) tab.onVisible?.(tab.pane === pane);
  };
  const addDetailsTab = (label: string, testId: string, pane: HTMLElement, onVisible?: (visible: boolean) => void): void => {
    const button = el("button", "forge-btn-ghost inspector-tab", label);
    button.type = "button";
    button.setAttribute("role", "tab");
    button.dataset.testid = testId;
    button.onclick = () => showDetailsTab(pane);
    detailsTabs!.list.append(button);
    detailsTabs!.tabs.push({ button, pane, onVisible });
  };

  const statusLine = el("footer", "editor-status");
  const statusText = el("span", "", "Loading level");
  statusText.dataset.testid = "editor-status";
  statusLine.append(statusText);
  const toast = el("div", "editor-toast");
  toast.setAttribute("role", "alert");
  toast.hidden = true;
  const toastText = el("span", "editor-toast-text");
  toastText.dataset.testid = "editor-toast";
  const toastClose = el("button", "editor-toast-close", "✕");
  toastClose.type = "button";
  toastClose.setAttribute("aria-label", "Dismiss");
  toastClose.addEventListener("click", () => (toast.hidden = true));
  toast.append(toastText, toastClose);

  root.append(viewport, topbar, outliner, details, statusLine, toast);
  save.disabled = true;
  undo.disabled = true;
  redo.disabled = true;

  const status = (message: string, tone: "info" | "warning" | "error" = "info"): void => {
    statusText.textContent = message;
    statusLine.dataset.tone = tone;
    if (tone === "info") return;
    toastText.textContent = message;
    toast.dataset.tone = tone;
    toast.hidden = false;
  };

  return {
    root,
    viewport,
    status,
    attachWorldPartition(panel) { partitionHost.replaceChildren(panel); },
    attachVegetationStudio(open) { openVegetationStudio = open; },
    attachViewport(menus) {
      const camera = topbarMenu("camera", TOOLBAR_ICONS.camera, "Camera view", menus.views, (id) => menus.setView(id));
      camera.show(menus.view());
      menus.onViewChange((view) => camera.show(view));
      const viewMode = topbarMenu("viewmode", TOOLBAR_ICONS.viewmode, "View mode", menus.viewModes, (id) => menus.setViewMode(id));
      viewMode.show(menus.viewMode());
      menus.onViewModeChange((mode) => viewMode.show(mode));
      const quality = topbarMenu("quality", "Quality: ", "Graphics quality", menus.qualities, (id) => {
        menus.setQuality(id);
        quality.show(menus.quality());
      });
      quality.show(menus.quality());
      const show = topbarMenu(
        "show",
        "",
        "Show flags",
        menus.flags,
        (id) => {
          menus.setFlag(id, !menus.flag(id));
          show.mark((flag) => menus.flag(flag));
        },
        "Show",
      );
      show.mark((flag) => menus.flag(flag));
      focusSelection = () => menus.focusSelection();
      Object.assign(actions, {
        focus: focusSelection,
        viewTop: () => menus.setView("top"),
        viewFront: () => menus.setView("front"),
        viewLeft: () => menus.setView("left"),
        viewPerspective: () => menus.setView("perspective"),
      } satisfies Partial<Record<ShortcutId, () => void>>);
    },
    attachModelBounds(read) {
      modelBoundsNow = read;
    },
    attachPlacer(placer, actions = []) {
      placerNow = placer;
      workbar.prepend(createAddActorMenu({ document: doc, placer, viewport, status, actions }));
    },
    save: () => saveNow(),
    diskChanged: (files) => live?.handle(files) ?? Promise.resolve(),
    attachPlay(play) {
      const split = el("div", "editor-play-split");
      const button = el("button", "editor-play-button primary");
      button.type = "button";
      button.innerHTML = TOOLBAR_ICONS.play; // The shell's own static SVG.
      button.append(el("span", "", "Play"));
      button.setAttribute("aria-label", "Play");
      button.dataset.testid = "editor-play";
      button.title = "Oyunu yeni sekmede aç; kaydedilmemiş değişiklikler de oynar, kaydedilmez (P)";
      const run = async (): Promise<void> => {
        if (button.disabled) return;
        button.disabled = true;
        status("Starting Play");
        try {
          const report = await play();
          status(report.message, report.ok ? "info" : "error");
        } finally {
          button.disabled = false;
        }
      };
      button.addEventListener("click", () => void run());
      split.append(button);
      viewControls.append(split);
      actions.play = () => void run();
    },
    attachDetailsTab(label, testId, panel, onVisible) {
      if (!detailsTabs) {
        const list = el("div", "forge-tab-list");
        list.setAttribute("role", "tablist");
        detailsTabs = { list, tabs: [] };
        detailsHeading.replaceChildren(list);
        detailsHeading.classList.add("inspector-tabs");
        addDetailsTab("Details", "details-tab", detailsBody);
      }
      const pane = el("div", "details-scroll");
      pane.append(panel);
      details.append(pane);
      addDetailsTab(label, testId, pane, onVisible);
      showDetailsTab(detailsBody);
    },
    attachContent(panel) {
      contentPanel = panel;
      root.append(panel.element);
      actions.contentDrawer = () => panel.setOpen(!panel.isOpen());
    },
    attachTools(next, flying) {
      tools = next;
      for (const part of createTransformToolbar({ document: doc, tools: next })) workbar.insertBefore(part, viewControls);
      navigating = flying;
      Object.assign(actions, {
        toolSelect: () => next.setTool("select"),
        toolMove: () => next.setTool("move"),
        toolRotate: () => next.setTool("rotate"),
        toolScale: () => next.setTool("scale"),
        cycleTool: () => next.cycleTool(),
        toggleSpace: () => next.toggleSpace(),
        snapToFloor: () => next.snapToFloor(),
      } satisfies Partial<Record<ShortcutId, () => void>>);
      detailsPanel?.setTools(next);
    },
    attach(editor, context) {
      const actors = createOutlinerPanel({ document: doc, editor, catalog: context.catalog, registry: context.registry, resolveClass: context.resolveClass, commands: context.commands, focus: () => focusSelection(), status }).element;
      outliner.append(actors, partitionHost);
      if (editor.streaming) {
        const tabs = el("div", "forge-tab-list");
        tabs.setAttribute("role", "tablist");
        const actorTab = el("button", "forge-btn-ghost inspector-tab", "Scene Outliner");
        const worldTab = el("button", "forge-btn-ghost inspector-tab", "World Partition");
        actorTab.dataset.testid = "outliner-actors-tab"; worldTab.dataset.testid = "outliner-wp-tab";
        for (const tab of [actorTab, worldTab]) { tab.type = "button"; tab.setAttribute("role", "tab"); }
        const show = (partition: boolean): void => {
          actors.hidden = partition; partitionHost.hidden = !partition;
          actorTab.setAttribute("aria-selected", String(!partition)); worldTab.setAttribute("aria-selected", String(partition));
        };
        actorTab.onclick = () => show(false); worldTab.onclick = () => show(true);
        tabs.append(actorTab, worldTab); outlinerHeading.replaceChildren(tabs); outlinerHeading.classList.add("inspector-tabs"); show(false);
      }
      detailsPanel = createDetailsPanel({
        document: doc,
        editor,
        registry: context.registry,
        resolveClass: context.resolveClass,
        assets: context.assets,
        ...(context.modelClipNames ? { modelClipNames: context.modelClipNames } : {}),
        catalog: context.catalog,
        onFrame: context.onFrame,
        host: details,
        status,
        content: {
          selected: () => {
            const item = contentPanel?.selected();
            return item && item.id !== null && item.type !== null ? { id: item.id, type: item.type } : null;
          },
          reveal: (guid) => {
            if (!contentPanel?.revealAsset([guid])) status(`Not in the Content Browser: ${guid}`, "warning");
          },
        },
      });
      if (tools) detailsPanel.setTools(tools);
      detailsBody.replaceChildren(detailsPanel.element);

      // Save stays busy until its response comes back (Forge's toolbar-layout smoke): an edit
      // or another Ctrl+S meanwhile neither enables it nor starts a second save.
      let saving = false;
      const renderToolbar = (): void => {
        undo.disabled = !editor.canUndo();
        redo.disabled = !editor.canRedo();
        save.disabled = options.readOnly || saving || editor.dirty() === 0;
        save.setAttribute("aria-busy", String(saving));
      };

      // A save the disk refused (409, step 8): the strip offers Compare / Reload and carries the warning.
      const conflict = createConflictStrip({ document: doc, host: root, editor, status });
      // A file changed on disk (an agent's command, another tool; step 9f): the same strip when the level is dirty.
      live = createLiveRefresh({ editor, strip: conflict, status, ...(context.followDisk ? { others: context.followDisk } : {}) });
      const runSave = async (): Promise<void> => {
        if (options.readOnly || saving) return;
        saving = true;
        renderToolbar();
        status("Saving");
        let report: Awaited<ReturnType<typeof editor.save>>;
        try {
          report = await editor.save();
        } finally {
          saving = false;
        }
        if (report.conflict) {
          conflict.show(report.message);
          status(report.message);
        } else {
          status(report.message, report.ok ? "info" : "error");
          if (report.ok) conflict.hide();
        }
        renderToolbar();
      };
      const runUndo = (): void => {
        if (editor.undo()) status("Undo");
      };
      const runRedo = (): void => {
        if (editor.redo()) status("Redo");
      };
      save.addEventListener("click", () => void runSave());
      saveNow = () => void runSave();
      const worldSettings = createWorldSettings({
        document: doc, host: root, editor, registry: context.registry, resolveClass: context.resolveClass,
        gameModes: context.gameModes ?? (() => []), placer: () => placerNow, modelBounds: () => modelBoundsNow,
      });
      mainMenu.addEventListener("click", () => {
        const rect = mainMenu.getBoundingClientRect();
        openContextMenu(
          doc,
          { x: rect.left, y: rect.bottom + 4 },
          [
            { label: "Save Level", shortcut: "Ctrl+S", enabled: !options.readOnly, run: () => void runSave(), testId: "main-menu-save" },
            { label: "Open Level…", enabled: contentPanel !== null, run: () => contentPanel?.openLevelDialog(), testId: "main-menu-open-level" },
            { separator: true },
            { label: "World Settings…", run: () => worldSettings.open(), testId: "main-menu-world-settings" },
            { label: "Vegetation Studio…", enabled: openVegetationStudio !== null, run: () => openVegetationStudio?.(), testId: "main-menu-vegetation-studio" },
          ],
          "main-menu",
        );
      });
      undo.addEventListener("click", runUndo);
      redo.addEventListener("click", runRedo);
      Object.assign(actions, {
        save: () => void runSave(),
        undo: runUndo,
        redo: runRedo,
        clearSelection: () => editor.selection.set([]),
        // Forge's Ctrl + A: every actor in view (a hidden one stays out).
        selectAll: () => editor.selection.set(editor.level.level.actors.filter((actor) => !editor.visibility.hidden(actor.id)).map((actor) => actor.id)),
        hide: () => {
          const ids = editor.selection.ids();
          if (ids.length === 0) status("No selected object to hide.", "warning");
          else editor.visibility.set(ids, true);
        },
        showHidden: () => editor.visibility.showAll(),
        duplicate: () => void context.commands.duplicate(),
        delete: () => context.commands.remove(),
        copy: () => void context.commands.copy(),
        cut: () => void context.commands.cut(),
        paste: () => void context.commands.paste(),
        group: () => context.commands.group(),
        // Forge's Browse To (Ctrl + B): the selected actor's class, else the first asset its components use.
        browseTo: () => {
          const id = editor.selection.primary();
          const doc = id === null ? undefined : editor.level.actor(id);
          if (!doc) {
            status("Browse To: select an actor that uses an asset.", "warning");
            return;
          }
          const guids = [...(doc.class !== null ? [doc.class] : []), ...(JSON.stringify(doc.class !== null ? doc.overrides : doc.components).match(/ast_[0-9a-f]{32}/g) ?? [])];
          if (!contentPanel?.revealAsset(guids)) status("Browse To: select a placed asset that maps to a Content Browser file.", "warning");
        },
        ungroup: () => context.commands.ungroup(),
      } satisfies Partial<Record<ShortcutId, () => void>>);

      editor.onChange(renderToolbar);
      renderToolbar();
      status("Ready");
      root.dataset.editorReady = "1";
    },
  };
}
