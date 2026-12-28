import { defineFeature } from "../../core/index.ts";
import { FenceStyleAssetType, Structure } from "./schema.ts";

export default defineFeature({
  id: "forge.structure",
  components: [Structure],
  assetTypes: [FenceStyleAssetType],
});
