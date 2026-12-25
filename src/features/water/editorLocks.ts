import { createServiceKey } from "../../core/index.ts";
import type { DetailsExtensionContext } from "../../editor-sdk/index.ts";
import type { RiverLock } from "../../engine/water/ecosystem/riverLocks.ts";
import type { ReachTarget } from "./editorReaches.ts";
import { RiverLockProblemsKey } from "./schema.ts";

export interface LockTarget extends Omit<ReachTarget, "commit"> {
  commit(label: string, locks: readonly RiverLock[]): void;
}

export const RiverLockToolKey = createServiceKey<{
  bind(target: LockTarget): boolean;
  readonly active: boolean;
  readonly index: number;
  name(type: string): string;
  pick(index: number): void;
  toggle(): void;
  unlock(): void;
}>("forge.editor.riverLockTool");

export function lockMessage(reason: string) {
  switch (reason) {
    case "excluded": return "Bu alan tüm katmanlara kapalı. Dışlamayı kaldırınca örnek geri gelir.";
    case "outside habitat": return "Kilit artık bu nehrin yaşam alanında değil. Konumu korunuyor.";
    case "missing foliage type": return "Bitki veya nesne türü bulunamadı ya da okunamadı.";
    default: return "Kilit kimliği boş veya başka bir kilitte kullanılıyor.";
  }
}

export function createLockDetails(ctx: DetailsExtensionContext) {
  const doc = ctx.document, element = doc.createElement("div");
  const tool = ctx.service(RiverLockToolKey), target = ctx.target(), { enabled, profile, locks } = ctx.value();
  if (!tool || !target || enabled !== true || !tool.bind({
    ...target, profile, value: ctx.value, commit: (label, locks) => ctx.edit(label, { locks }),
  })) return element;

  const entries = (locks ?? []) as readonly RiverLock[];
  const title = doc.createElement("strong");
  title.textContent = "Locks";
  const toggle = doc.createElement("button"), unlock = doc.createElement("button");
  for (const node of [toggle, unlock]) {
    node.type = "button";
    node.className = "detail-inline-button";
  }
  toggle.dataset.testid = "river-lock-toggle";
  toggle.textContent = "Lock Instance";
  toggle.title = "Örneği kilitlemek veya kilidini açmak için sahnede tıklayın. Esc ile çıkın.";
  toggle.addEventListener("click", tool.toggle);
  element.append(title, toggle);
  const picker = doc.createElement("select"), problem = doc.createElement("div");
  if (entries.length) {
    picker.dataset.testid = "river-lock-picker";
    picker.setAttribute("aria-label", "Lock");
    picker.addEventListener("change", () => { tool.pick(picker.selectedIndex); refresh(); });
    problem.dataset.testid = "river-lock-problem";
    problem.className = "detail-hint";
    unlock.dataset.testid = "river-lock-unlock";
    unlock.textContent = "Unlock";
    unlock.addEventListener("click", tool.unlock);
    element.append(picker, unlock, problem);
  }
  let shown: readonly { id: string; reason: string }[] | undefined, index = -1, active: boolean | undefined;
  const refresh = () => {
    if (active !== tool.active) {
      active = tool.active;
      toggle.setAttribute("aria-pressed", String(active));
      toggle.textContent = active ? "Finish Locking" : "Lock Instance";
    }
    const issues = ctx.service(RiverLockProblemsKey)?.get(target.actor);
    if (!entries.length || (shown === issues && index === tool.index)) return;
    if (shown !== issues || !picker.options.length) {
      picker.replaceChildren(...entries.map(({ id, layer, foliageType }) => {
        const option = doc.createElement("option");
        option.value = id;
        const name = foliageType ? tool.name(foliageType) : "Eksik tür";
        option.textContent = (issues?.some(p => p.id === id) ? "⚠ " : "") + layer + " · " + name;
        return option;
      }));
    }
    shown = issues;
    index = picker.selectedIndex = tool.index;
    const issue = issues?.find(p => p.id === entries[index]?.id);
    problem.textContent = issue ? lockMessage(issue.reason) : "";
    problem.hidden = !issue;
  };
  refresh();
  ctx.onFrame(refresh);
  return element;
}
