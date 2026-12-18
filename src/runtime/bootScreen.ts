// The boot screen on the page: plain DOM, no renderer, no stylesheet (F10).
// Text goes in through `textContent` only, so an error message cannot inject
// markup. The page needs nothing but a root element. When the GPU device was
// lost the screen offers a reload (phase 3 decision 10).

import type { BootErrorView, BootScreen } from "./boot.ts";

const BOX = "font: 14px/1.5 system-ui, sans-serif; color: #e6e6e6; background: #16181c; padding: 24px; min-height: 100vh; box-sizing: border-box;";
const BUTTON = "font: 14px system-ui, sans-serif; margin: 0 0 12px; padding: 6px 14px; cursor: pointer;";

export function createBootScreen(document: Document, root: HTMLElement): BootScreen {
  const loading = document.createElement("section");
  loading.setAttribute("data-testid", "boot-progress");
  loading.style.cssText = BOX + "display: grid; place-items: center; background: radial-gradient(ellipse at center, #1c2432, #111419 75%);";
  const text = (tag: string, content: string, css = ""): HTMLElement => {
    const element = document.createElement(tag);
    element.textContent = content;
    if (css !== "") element.style.cssText = css;
    return element;
  };
  const panel = text("div", "", "width: min(100%, 440px); min-width: 0; font-variant-numeric: tabular-nums;");
  const row = "display: flex; justify-content: space-between; align-items: baseline; gap: 12px;";
  const header = text("div", "", row + "font-size: 18px; font-weight: 600; color: #f1f5fc;");
  const stage = text("span", "");
  stage.setAttribute("role", "status");
  const percent = text("span", "", "color: #85b5ff;");
  header.append(stage, percent);
  const bar = document.createElement("progress");
  bar.max = 1;
  bar.setAttribute("aria-label", "Loading progress");
  bar.style.cssText = "display: block; width: 100%; height: 14px; margin: 12px 0; color-scheme: dark; accent-color: #5899ff;";
  const footer = text("div", "", row + "min-height: 1.5em; color: #b4c0d2; font-size: 13px;");
  const detail = text("span", "");
  const clock = text("span", "", "display: flex; align-items: center; gap: 7px; white-space: nowrap;");
  const spinner = text("span", "", "width: 10px; height: 10px; border: 2px solid #3a475c; border-top-color: #85b5ff; border-radius: 50%;");
  const elapsed = text("span", "");
  clock.append(spinner, elapsed);
  footer.append(detail, clock);
  panel.append(header, bar, footer);
  loading.append(panel);
  let timer: number | undefined;
  let spin: Animation | undefined;
  const stopTimer = () => {
    spin?.cancel();
    spin = undefined;
    if (timer !== undefined) document.defaultView?.clearInterval(timer);
    timer = undefined;
  };
  const show = (kind: "info" | "error", title: string, message: string, details: readonly string[], reload = false): void => {
    stopTimer();
    const box = document.createElement("section");
    box.setAttribute("data-testid", `boot-${kind}`);
    box.setAttribute("role", kind === "error" ? "alert" : "status");
    box.style.cssText = BOX;
    box.append(text("h1", title, `font-size: 18px; margin: 0 0 8px; color: ${kind === "error" ? "#ff8a80" : "#e6e6e6"};`));
    box.append(text("p", message, "margin: 0 0 12px;"));
    if (reload) {
      const button = text("button", "Reload", BUTTON);
      button.setAttribute("type", "button");
      button.setAttribute("data-testid", "boot-reload");
      button.addEventListener("click", () => document.defaultView?.location.reload());
      box.append(button);
    }
    if (details.length > 0) {
      box.append(text("pre", details.join("\n"), "margin: 0; white-space: pre-wrap; font: 12px/1.4 ui-monospace, monospace; color: #b0b0b0;"));
    }
    root.replaceChildren(box);
  };
  return {
    info: (title, message) => show("info", title, message, []),
    progress(message, fraction, description = "") {
      if (stage.textContent !== message) stage.textContent = message;
      if (detail.textContent !== description) detail.textContent = description;
      const label = `${(fraction * 100).toFixed(description ? 1 : 0)}%`;
      if (percent.textContent !== label) {
        bar.value = fraction;
        percent.textContent = label;
      }
      if (loading.parentElement !== root) {
        root.replaceChildren(loading);
        if (document.defaultView?.matchMedia("(prefers-reduced-motion: no-preference)").matches) {
          spin = spinner.animate([{ transform: "rotate(0deg)" }, { transform: "rotate(360deg)" }], { duration: 950, iterations: Infinity });
        }
        const start = performance.now();
        elapsed.textContent = "0:00";
        timer = document.defaultView?.setInterval(() => {
          const seconds = Math.floor((performance.now() - start) / 1000);
          elapsed.textContent = `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`;
        }, 1000);
      }
    },
    error: (view: BootErrorView) => show("error", view.title, view.message, view.details, view.reload === true),
    clear() {
      stopTimer();
      root.replaceChildren();
    },
  };
}
