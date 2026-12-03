import { openPicker } from "../details/pickerPopover.ts";

export type ModelClipNames = (guid: string) => Promise<readonly string[]>;

export async function pickModelClip(options: {
  document: Document;
  host: HTMLElement;
  model: () => unknown;
  clipNames: ModelClipNames;
  status: (message: string) => void;
}): Promise<string | null> {
  const { document, host, model, clipNames, status } = options;
  const guid = model();
  if (typeof guid !== "string") {
    status("Select one model for the Skeletal Mesh before choosing a clip.");
    return null;
  }
  try {
    const names = [...new Set((await clipNames(guid)).filter(Boolean))];
    if (!host.isConnected || model() !== guid) return null;
    if (names.length === 0) {
      status("This model has no named animation clips.");
      return null;
    }
    const picked = await openPicker({
      document, host, title: "Animation Clip", testId: "model-clip-picker",
      items: [{ id: "", label: "Default (first clip)" }, ...names.map((name) => ({ id: name, label: name }))],
    });
    return model() === guid ? picked : null;
  } catch (error) {
    status(`Could not load animation clips: ${String(error)}`);
    return null;
  }
}
