import { FORGE_REQUEST_HEADER, isJsonObject, type JsonObject } from "../../core/index.ts";
import type { AssetEditorExtensionContext } from "../../editor-sdk/index.ts";

const headers = { [FORGE_REQUEST_HEADER]: "1" };

export function toTreeGenStudio(data: JsonObject): JsonObject {
  return { ...data.recipe as JsonObject, kind: "treegen-plant", version: 1,
    lod: { ...data.studioLod as JsonObject, profile: data.profile === "full" ? "full" : "game" } };
}

export function fromTreeGenStudio(input: unknown, data: JsonObject): JsonObject {
  if (!isJsonObject(input) || (input.kind !== undefined && input.kind !== "treegen-plant") ||
      (input.version !== undefined && input.version !== 1) || typeof input.species !== "string" ||
      !Number.isInteger(input.seed)) throw new Error("Expected a TreeGen plant recipe with a species and seed.");
  const { kind: _kind, version: _version, lod, ...recipe } = input;
  return { ...data, recipe, ...(isJsonObject(lod) ? { studioLod: lod } : {}) };
}

export function createTreeGenTools(ctx: AssetEditorExtensionContext) {
  const doc = ctx.document;
  const root = doc.createElement("section");
  const release = doc.createElement("p"), identity = doc.createElement("p");
  const data = () => ctx.value().data as JsonObject;
  const browser = doc.defaultView!;
  const profile = doc.createElement("select");
  profile.setAttribute("aria-label", "Forge LOD profile");
  for (const name of ["game", "full", "forest"]) profile.add(new Option(name, name));
  profile.disabled = ctx.readOnly;
  profile.addEventListener("change", () => {
    const { lodFactors: _factors, ...current } = data();
    ctx.edit("Change TreeGen profile", ["data"], { ...current, profile: profile.value,
      adapterVersion: profile.value === "forest" || current.environment || current.condition ? 2 : 1 });
  });
  const environment = doc.createElement("input");
  environment.type = "checkbox"; environment.disabled = ctx.readOnly;
  environment.addEventListener("change", () => {
    ctx.edit("Change TreeGen environment", ["data"], { ...data(), environment: environment.checked, adapterVersion: 2 });
  });
  const envLabel = doc.createElement("label");
  envLabel.append(environment, " WES and impostor");
  const condition = doc.createElement("select");
  condition.setAttribute("aria-label", "Tree condition preset");
  for (const [value, label] of [["", "Original shape"], ["dry", "Dry"], ["charred", "Charred"], ["defoliated", "Defoliated"]]) {
    condition.add(new Option(label, value));
  }
  condition.disabled = ctx.readOnly;
  condition.addEventListener("change", () => {
    const { condition: _previous, ...current } = data();
    ctx.edit("Change TreeGen condition", ["data"], { ...current, adapterVersion: 2,
      ...(condition.value ? { condition: condition.value, profile: current.profile === "forest" ? "game" : current.profile } : {}) });
  });
  const button = (label: string, testId: string, action: () => void) => {
    const node = doc.createElement("button");
    node.type = "button"; node.textContent = label; node.dataset.testid = testId; node.addEventListener("click", action);
    root.append(node);
    return node;
  };
  function download(blob: Blob, filename: string): void {
    const url = URL.createObjectURL(blob);
    const link = doc.createElement("a");
    link.href = url; link.download = filename; link.click();
    browser.setTimeout(() => URL.revokeObjectURL(url), 30_000);
  }
  root.append(identity, release, profile, envLabel, condition);
  button("Open TreeGen Studio", "treegen-studio", () => {
    const popup = browser.open("about:blank", "_blank");
    if (!popup) { ctx.status("Allow a new tab to open TreeGen Studio."); return; }
    popup.opener = null;
    const pin = new URLSearchParams(data().source as Record<string, string>);
    const raw = new TextEncoder().encode(JSON.stringify(toTreeGenStudio(data())));
    const hash = browser.btoa(Array.from(raw, byte => String.fromCharCode(byte)).join("")).replaceAll("+", "-").replaceAll("/", "_").replace(/=+$/, "");
    void fetch(`/__forge/treegen-studio?${pin}`, { headers }).then(async response => {
      if (!response.ok) throw new Error((await response.json()).message ?? "TreeGen Studio is unavailable");
      const url = URL.createObjectURL(await response.blob());
      popup.location.replace(`${url}#project=${hash}`);
      browser.setTimeout(() => URL.revokeObjectURL(url), 120_000);
    }).catch(error => { popup.close(); ctx.status(String(error)); });
  });
  button("Export Studio JSON", "treegen-export", () => download(
    new Blob([JSON.stringify(toTreeGenStudio(data()), null, 2)], { type: "application/json" }), "treegen-plant.json"));
  const input = doc.createElement("input");
  input.type = "file"; input.accept = ".json,application/json"; input.hidden = true;
  root.append(input);
  button("Import Studio JSON", "treegen-import", () => input.click()).disabled = ctx.readOnly;
  input.addEventListener("change", () => {
    const file = input.files?.[0];
    input.value = "";
    if (!file) return;
    if (file.size > 65_536) { ctx.status("The TreeGen plant recipe is too large."); return; }
    void file.text().then(text => {
      ctx.edit("Import TreeGen Studio recipe", ["data"], fromTreeGenStudio(JSON.parse(text), data()));
      ctx.status("Studio recipe loaded into the draft.");
    }).catch(error => ctx.status(String(error)));
  });
  void fetch("/__forge/treegen-release", { headers }).then(async response => {
    const status = await response.json();
    if (!response.ok) throw new Error(status.message);
    release.textContent = status.updateAvailable ? `TreeGen ${status.latest.version} is available to stage for review.`
      : `TreeGen ${status.pinned.version} is the latest release.`;
  }).catch(() => { release.textContent = "TreeGen release check unavailable."; });
  const update = () => {
    const recipe = data().recipe as JsonObject, source = data().source as JsonObject;
    identity.textContent = `${recipe.species} · seed ${recipe.seed} · TreeGen ${source.version}`;
    profile.value = String(data().profile ?? "game");
    environment.checked = data().environment === true;
    condition.value = String(data().condition ?? "");
  };
  update();
  return { element: root, update };
}
