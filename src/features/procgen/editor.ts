import { defineFeatureEditor } from "../../editor-sdk/index.ts";
import { publishRecipe } from "../plant/publish.ts";
import { createTreeGenTools } from "./treegenEditorTools.ts";

export default defineFeatureEditor({
  feature: "forge.procgen",
  assetEditors: [...["forge.rockRecipe", "forge.deadwoodRecipe", "forge.litterRecipe", "forge.roadRecipe"].map((assetType) => ({
    assetType,
    preview: assetType,
    handledFields: ["generatorVersion"],
    publish: { label: "Generate & Save Models", run: publishRecipe },
  })), {
    assetType: "forge.treeGenRecipe",
    tools: createTreeGenTools,
    publish: { label: "Generate & Save Models", run: publishRecipe },
  }],
});
