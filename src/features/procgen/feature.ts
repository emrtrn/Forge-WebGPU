import { defineFeature } from "../../core/index.ts";
import { DeadwoodRecipeAssetType, LitterRecipeAssetType, RockRecipeAssetType, SurfaceTextureRecipeAssetType, TreeGenRecipeAssetType } from "./schema.ts";

export default defineFeature({
  id: "forge.procgen",
  assetTypes: [RockRecipeAssetType, SurfaceTextureRecipeAssetType, DeadwoodRecipeAssetType, LitterRecipeAssetType, TreeGenRecipeAssetType],
});
