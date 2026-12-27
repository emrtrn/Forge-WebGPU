import { createServiceKey, type ActorId } from "../../core/index.ts";
import type { DetailsExtensionContext } from "../../editor-sdk/index.ts";
import type { RiverReach, RiverReachProblem } from "../../engine/water/ecosystem/riverReaches.ts";
import { NO_RIVER_ISLAND, RiverReachProblemsKey } from "./schema.ts";

export interface ReachTarget {
  readonly actor: ActorId;
  readonly key: string;
  readonly profile: unknown;
  value(): Readonly<Record<string, unknown>>;
  commit(label: string, reaches: readonly RiverReach[]): void;
}

export const RiverReachToolKey = createServiceKey<{
  bind(target: ReachTarget): boolean;
  readonly mode: "add" | "move" | null;
  readonly index: number;
  pick(index: number): void;
  start(mode: "add" | "move"): void;
  stop(): void;
  regenerate(): void;
  remove(): void;
}>("forge.editor.riverReachTool");

export function reachMessage(reason: string) {
  switch (reason) {
    case "no river island": return NO_RIVER_ISLAND;
    case "missing or duplicate reach id": return "Kesim kimliği boş veya başka bir kesimde kullanılıyor.";
    case "ends on different chains": return "İki ucu nehrin aynı kolunda seçin.";
    case "shorter than 1 m": return "İki uç arasında en az 1 metre olmalı.";
    case "no unambiguous river chain within 16 m": return "Nehir kolu belirlenemedi. Suya daha yakın bir nokta seçin.";
    default: return reason.startsWith("missing profile") ? "Kesimin profili bulunamadı." : "Kesim uygulanamadı.";
  }
}

export function createReachDetails(ctx: DetailsExtensionContext) {
  const doc = ctx.document, element = doc.createElement("div");
  const tool = ctx.service(RiverReachToolKey), target = ctx.target(), { profile, enabled, reaches } = ctx.value();
  if (!tool || !target || enabled !== true || !tool.bind({
    ...target, profile, value: ctx.value, commit: (label, reaches) => ctx.edit(label, { reaches }),
  })) return element;

  const entries = (reaches ?? []) as readonly RiverReach[];
  const title = doc.createElement("strong");
  title.textContent = "Reaches";
  const picker = doc.createElement("select");
  picker.dataset.testid = "river-reach-picker";
  picker.setAttribute("aria-label", "Reach");
  const problem = doc.createElement("div");
  problem.className = "detail-hint";
  problem.dataset.testid = "river-reach-problem";
  const button = (id: string, label: string, action: () => void) => {
    const node = doc.createElement("button");
    node.type = "button";
    node.className = "detail-inline-button";
    node.dataset.testid = "river-reach-" + id;
    node.textContent = label;
    node.addEventListener("click", action);
    return node;
  };
  const add = button("add", "Add Reach", () => tool.mode === "add" ? tool.stop() : tool.start("add"));
  const move = button("move", "Move Ends", () => tool.mode === "move" ? tool.stop() : tool.start("move"));
  element.append(title, add);
  if (entries.length) {
    element.append(picker, problem, move, button("regenerate", "Regenerate", tool.regenerate), button("remove", "Remove Reach", tool.remove));
    picker.addEventListener("change", () => { tool.pick(picker.selectedIndex); refresh(); });
  }

  let shown: readonly RiverReachProblem[] | undefined, index = -1, mode: typeof tool.mode = null;
  const refresh = () => {
    const problems = ctx.service(RiverReachProblemsKey)?.get(target.actor);
    if (shown !== problems || index !== tool.index) {
      if (shown !== problems || !picker.options.length) {
        picker.replaceChildren(...entries.map(({ id, name }) => {
          const option = doc.createElement("option");
          option.value = id;
          option.textContent = (problems?.some(p => p.id === id) ? "⚠ " : "") + (name?.trim() || id);
          return option;
        }));
      }
      shown = problems;
      index = picker.selectedIndex = tool.index;
      const issue = problems?.find(p => p.id === entries[index]?.id);
      problem.textContent = issue ? reachMessage(issue.reason) : "";
      problem.hidden = !issue;
    }
    if (mode !== tool.mode) {
      mode = tool.mode;
      add.textContent = mode === "add" ? "Cancel Reach" : "Add Reach";
      move.textContent = mode === "move" ? "Finish Moving" : "Move Ends";
    }
  };
  refresh();
  ctx.onFrame(refresh);
  return element;
}
