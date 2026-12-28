import { defineFeatureEditor } from "../../editor-sdk/index.ts";
import { publishRecipe } from "../plant/publish.ts";

export default defineFeatureEditor({
  feature: "forge.building",
  assetEditors: (["forge.buildingRecipe", "forge.propRecipe"] as const).map((assetType) => ({
    assetType, preview: assetType, handledFields: ["generatorVersion"],
    publish: { label: assetType === "forge.propRecipe" ? "Generate & Save Model" : "Generate & Save Models", run: publishRecipe },
  })),
});
