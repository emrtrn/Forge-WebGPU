import { defineFeatureEditor } from "../../editor-sdk/index.ts";
import { FORGE_REQUEST_HEADER, type SaveResponseBody } from "../../core/index.ts";

export default defineFeatureEditor({
  feature: "forge.damage",
  assetEditors: [
    {
      assetType: "forge.fracture", preview: "forge.fracture", handledFields: ["bake"],
      publish: {
        label: "Bake & Save",
        async run(path, base, document): Promise<SaveResponseBody> {
          const response = await fetch("/__forge/fracture-bake", {
            method: "POST", headers: { [FORGE_REQUEST_HEADER]: "1", "Content-Type": "application/json" },
            body: JSON.stringify({ path, base, document }),
          });
          return response.json() as Promise<SaveResponseBody>;
        },
      },
    },
    { assetType: "forge.deformable", preview: "forge.deformable" },
  ],
});
