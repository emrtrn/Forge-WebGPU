// The editor's context menu (Forge WebGL EditorUi.ts `openContextMenu` and
// its `.context-menu` styles @ forge-webgl-final): a list of actions at the
// pointer, kept on screen, closed by a click outside, Escape, the window
// losing focus or a pick. The main menu (step 5e), the Outliner's and the
// viewport's right click (5f) use it. Text is set with textContent.

export interface ContextMenuAction {
  readonly label: string;
  readonly run: () => void;
  /** False shows it disabled. */
  readonly enabled?: boolean;
  /** A destructive action (Delete): the hover is red. */
  readonly danger?: boolean;
  /** Its key, shown dim on the right (`Ctrl+D`). */
  readonly shortcut?: string;
  readonly testId?: string;
}

type ContextMenuSeparator = { readonly separator: true };

export interface ContextMenuSubmenu {
  readonly label: string;
  readonly items: readonly (ContextMenuAction | ContextMenuSeparator)[];
  readonly enabled?: boolean;
  readonly testId?: string;
}

export type ContextMenuItem = ContextMenuAction | ContextMenuSubmenu | ContextMenuSeparator;

let closeOpen: (() => void) | null = null;

/** Opens a menu at a page point; closes any other first. Returns the close. */
export function openContextMenu(document: Document, at: { readonly x: number; readonly y: number }, items: readonly ContextMenuItem[], testId = "context-menu"): () => void {
  closeOpen?.();
  const view = document.defaultView!;
  const previousFocus = document.activeElement as HTMLElement | null;
  const menu = document.createElement("div");
  menu.className = "context-menu";
  menu.dataset.testid = testId;
  menu.setAttribute("role", "menu");
  menu.tabIndex = -1;
  let submenu: { panel: HTMLElement; button: HTMLButtonElement } | null = null;
  const findButtons = (panel: HTMLElement): HTMLButtonElement[] => Array.from(panel.querySelectorAll(":scope > button:not(:disabled)"));
  const closeSubmenu = (): void => {
    if (!submenu) return;
    submenu.button.setAttribute("aria-expanded", "false");
    submenu.panel.remove();
    submenu = null;
  };
  const close = (): void => {
    if (closeOpen !== close) return;
    closeOpen = null;
    closeSubmenu();
    menu.remove();
    document.removeEventListener("pointerdown", onPointerDown, true);
    document.removeEventListener("keydown", onKeyDown, true);
    view.removeEventListener("blur", close);
  };
  const margin = 8;
  const position = (panel: HTMLElement, x: number, y: number): void => {
    const rect = panel.getBoundingClientRect();
    panel.style.left = `${Math.max(margin, Math.min(x, view.innerWidth - rect.width - margin))}px`;
    panel.style.top = `${Math.max(margin, Math.min(y, view.innerHeight - rect.height - margin))}px`;
  };
  const showSubmenu = (button: HTMLButtonElement, item: ContextMenuSubmenu, focus: boolean): void => {
    if (button.disabled) return;
    if (submenu?.button !== button) {
      closeSubmenu();
      const panel = document.createElement("div");
      panel.className = "context-menu context-submenu";
      panel.setAttribute("role", "menu");
      panel.setAttribute("aria-label", item.label);
      appendItems(panel, item.items);
      menu.append(panel);
      const anchor = menu.getBoundingClientRect();
      const width = panel.getBoundingClientRect().width;
      const x = anchor.right + width + margin <= view.innerWidth ? anchor.right - 1 : anchor.left - width + 1;
      position(panel, x, button.getBoundingClientRect().top);
      button.setAttribute("aria-expanded", "true");
      submenu = { panel, button };
    }
    if (focus) findButtons(submenu.panel)[0]?.focus();
  };

  function appendItems(panel: HTMLElement, entries: readonly ContextMenuItem[]): void {
    for (const item of entries) {
      if ("separator" in item) {
        const divider = document.createElement("div");
        divider.className = "context-menu-separator";
        divider.setAttribute("role", "separator");
        panel.append(divider);
        continue;
      }
      const button = document.createElement("button");
      button.type = "button";
      button.className = "context-menu-item";
      button.setAttribute("role", "menuitem");
      const label = document.createElement("span");
      label.textContent = item.label;
      button.append(label);
      button.disabled = item.enabled === false;
      if (item.testId) button.dataset.testid = item.testId;
      if ("items" in item) {
        button.setAttribute("aria-haspopup", "menu");
        button.setAttribute("aria-expanded", "false");
        const arrow = document.createElement("span");
        arrow.className = "context-menu-chevron";
        arrow.setAttribute("aria-hidden", "true");
        button.append(arrow);
        button.addEventListener("pointerenter", () => showSubmenu(button, item, false));
        button.addEventListener("click", () => showSubmenu(button, item, true));
        button.addEventListener("keydown", event => {
          if (event.key !== "ArrowRight") return;
          event.preventDefault();
          showSubmenu(button, item, true);
        });
      } else {
        if (item.danger) button.classList.add("danger");
        if (item.shortcut) {
          const key = document.createElement("small");
          key.className = "context-menu-shortcut";
          key.textContent = item.shortcut;
          button.append(key);
        }
        if (panel === menu) button.addEventListener("pointerenter", closeSubmenu);
        button.addEventListener("click", () => {
          close();
          item.run();
        });
      }
      panel.append(button);
    }
  }

  appendItems(menu, items);
  document.body.append(menu);
  position(menu, at.x, at.y);
  menu.focus({ preventScroll: true });

  const onPointerDown = (event: Event): void => {
    if (!menu.contains(event.target as Node)) close();
  };
  const onKeyDown = (event: KeyboardEvent): void => {
    if (event.key === "Escape" || (event.key === "ArrowLeft" && submenu?.panel.contains(document.activeElement))) {
      event.preventDefault();
      event.stopPropagation();
      if (submenu?.panel.contains(document.activeElement)) {
        const button = submenu.button;
        closeSubmenu();
        button.focus();
      } else {
        close();
        previousFocus?.focus({ preventScroll: true });
      }
      return;
    }
    if (event.key !== "ArrowDown" && event.key !== "ArrowUp") return;
    event.preventDefault();
    event.stopPropagation();
    const active = document.activeElement;
    const inSubmenu = submenu?.panel.contains(active);
    const buttons = findButtons(inSubmenu ? submenu!.panel : menu);
    const index = buttons.findIndex(button => button === active);
    const direction = event.key === "ArrowDown" ? 1 : -1;
    const next = index === -1 && direction === -1 ? buttons.length - 1 : (index + direction + buttons.length) % buttons.length;
    if (!inSubmenu) closeSubmenu();
    buttons[next]?.focus();
  };
  // After this event: the press that opened it must not close it.
  view.setTimeout(() => {
    if (closeOpen === close) document.addEventListener("pointerdown", onPointerDown, true);
  }, 0);
  document.addEventListener("keydown", onKeyDown, true);
  view.addEventListener("blur", close);
  closeOpen = close;
  return close;
}

/** Forge's `.context-menu` styles (inside or outside the shell: the menu sits on the body). */
export const CONTEXT_MENU_CSS = `
.context-menu {
  position: fixed;
  z-index: 1000;
  min-width: 168px;
  padding: 4px;
  border: 1px solid rgba(255, 255, 255, 0.16);
  border-radius: 8px;
  background: #1b1f24;
  box-shadow: 0 10px 30px rgba(0, 0, 0, 0.5);
  display: flex;
  flex-direction: column;
  gap: 2px;
  font: 13px/1.35 system-ui, -apple-system, "Segoe UI", sans-serif;
}

.context-menu:focus {
  outline: none;
}

.context-submenu {
  z-index: 1001;
}

.context-menu-item {
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  gap: 18px;
  text-align: left;
  padding: 7px 10px;
  border: none;
  border-radius: 6px;
  background: transparent;
  color: #e8edf0;
  font: inherit;
  cursor: pointer;
}

.context-menu-item:hover:not(:disabled),
.context-menu-item:focus-visible,
.context-menu-item[aria-expanded="true"] {
  background: rgba(255, 255, 255, 0.1);
}

.context-menu-item:disabled {
  opacity: 0.38;
  cursor: default;
}

.context-menu-item.danger:hover:not(:disabled) {
  background: rgba(225, 91, 91, 0.25);
}

.context-menu-shortcut {
  color: #8a949a;
  font-size: 11px;
}

.context-menu-chevron {
  width: 6px;
  height: 6px;
  align-self: center;
  border: solid currentColor;
  border-width: 0 1px 1px 0;
  transform: rotate(-45deg);
}

.context-menu-separator {
  height: 1px;
  margin: 4px 6px;
  background: rgba(255, 255, 255, 0.1);
}
`;

const STYLE_ID = "forge-editor-context-menu-style";

export function installContextMenuStyle(document: Document): void {
  if (document.getElementById(STYLE_ID)) return;
  const style = document.createElement("style");
  style.id = STYLE_ID;
  style.textContent = CONTEXT_MENU_CSS;
  document.head.appendChild(style);
}
