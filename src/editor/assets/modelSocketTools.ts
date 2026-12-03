import { enumOf, formFields, isJsonObject } from "../../core/index.ts";
import { ModelSocketFields, type ModelSocket } from "../../core/assets/modelSockets.ts";
import type { AssetEditorExtension, AssetEditorExtensionContext } from "../host/assetEditorTypes.ts";
import { createFormView, createSection, type FormView } from "../ui/formView.ts";

export function createModelSocketTools(ctx: AssetEditorExtensionContext): AssetEditorExtension {
  const doc = ctx.document;
  const { section: element, body } = createSection(doc, "Sockets", { testId: "model-sockets" });
  element.hidden = true;
  const row = doc.createElement("div");
  const list = doc.createElement("select");
  list.setAttribute("aria-label", "Model Socket");
  const add = doc.createElement("button"), remove = doc.createElement("button");
  for (const button of [add, remove]) {
    button.type = "button";
    button.className = "detail-inline-button";
  }
  add.textContent = "Add Socket";
  remove.textContent = "Remove Socket";
  row.append(list, add, remove);
  const formHost = doc.createElement("div");
  body.append(row, formHost);

  let selected: number | null = null, signature = "", formKey = "", form: FormView | null = null;
  const sockets = (): readonly ModelSocket[] => {
    const settings = ctx.value().import;
    return isJsonObject(settings) && Array.isArray(settings.sockets) ? settings.sockets as unknown as ModelSocket[] : [];
  };
  const bones = (): readonly string[] => ctx.preview()?.info().bones ?? [];
  const update = () => {
    const entries = sockets(), available = bones();
    element.hidden = entries.length === 0 && available.length === 0;
    if (selected !== null && selected >= entries.length) selected = entries.length ? entries.length - 1 : null;
    add.disabled = ctx.readOnly || available.length === 0;
    remove.disabled = ctx.readOnly || selected === null;
    const nextSignature = JSON.stringify(entries.map(({ name }) => name));
    if (signature !== nextSignature) {
      signature = nextSignature;
      const options = ["Select Socket", ...entries.map(({ name }) => name)];
      list.replaceChildren(...options.map((name, index) => {
        const option = doc.createElement("option");
        option.value = String(index - 1);
        option.textContent = name;
        return option;
      }));
    }
    list.value = String(selected ?? -1);
    ctx.preview()?.selectSocket?.(selected);
    const socket = selected === null ? undefined : entries[selected];
    const choices = socket ? [...new Set([...available, socket.bone])] : [];
    const nextFormKey = JSON.stringify([selected, choices]);
    if (nextFormKey !== formKey) {
      formKey = nextFormKey;
      formHost.replaceChildren();
      form = null;
      if (socket) {
        form = createFormView({
          document: doc, fields: formFields({ ...ModelSocketFields, bone: enumOf(choices, { default: socket.bone }) }),
          value: { ...socket }, disabled: ctx.readOnly, testIdPrefix: "model-socket",
          onChange(change) {
            if (selected === null) return;
            let value = change.value;
            if (change.path[0] === "name") {
              const name = String(value).trim();
              if (!name || sockets().some((entry, index) => index !== selected && entry.name === name)) {
                ctx.status("A socket needs a unique name.");
                update();
                return;
              }
              value = name;
            }
            ctx.edit("Edit socket", ["import", "sockets", selected, ...change.path], value, change.phase);
          },
        });
        formHost.append(form.element);
      }
    } else if (socket) form?.update({ ...socket });
  };
  list.addEventListener("change", () => { selected = list.value === "-1" ? null : Number(list.value); update(); });
  add.addEventListener("click", () => {
    const entries = sockets(), bone = bones()[0];
    if (!bone) return;
    let serial = entries.length + 1;
    while (entries.some(({ name }) => name === `Socket ${serial}`)) serial++;
    selected = entries.length;
    ctx.edit("Add socket", ["import", "sockets"], [...entries, {
      name: `Socket ${serial}`, bone, local: { p: [0, 0, 0], r: [0, 0, 0, 1], s: [1, 1, 1] },
    } satisfies ModelSocket]);
  });
  remove.addEventListener("click", () => {
    if (selected === null) return;
    ctx.edit("Remove socket", ["import", "sockets"], sockets().filter((_, index) => index !== selected));
  });
  return { element, update };
}
