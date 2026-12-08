import { defineFeatureEditor } from "../../editor-sdk/index.ts";
import { publishRecipe } from "../plant/publish.ts";

export default defineFeatureEditor({
  feature: "forge.procgen",
  assetEditors: ["forge.rockRecipe", "forge.deadwoodRecipe", "forge.litterRecipe"].map((assetType) => ({
    assetType,
    preview: assetType,
    handledFields: ["generatorVersion"],
    publish: { label: "Generate & Save Models", run: publishRecipe },
  })),
});
