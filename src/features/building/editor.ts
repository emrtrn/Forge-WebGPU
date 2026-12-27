import { defineFeatureEditor } from "../../editor-sdk/index.ts";
import { publishRecipe } from "../plant/publish.ts";

export default defineFeatureEditor({
  feature: "forge.building",
  assetEditors: [{
    assetType: "forge.buildingRecipe",
    preview: "forge.buildingRecipe",
    handledFields: ["generatorVersion"],
    publish: { label: "Generate & Save Models", run: publishRecipe },
  }],
});
