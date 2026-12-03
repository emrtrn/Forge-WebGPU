import { defineFeatureEditor } from "../../editor-sdk/index.ts";
import { createModelTools } from "../../editor/assets/modelTools.ts";
export default defineFeatureEditor({ feature: "forge.model", assetEditors: [{ assetType: "forge.model", preview: "forge.model", handledFields: ["import.animationEvents", "import.materials", "import.sockets", "import.vertexColors"], tools: createModelTools }] });
