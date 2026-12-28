import { defineFeature } from "../../core/index.ts";
import { BuildingRecipeAssetType, BuildingStyleAssetType, PropRecipeAssetType } from "./schema.ts";

export default defineFeature({ id: "forge.building", assetTypes: [BuildingStyleAssetType, BuildingRecipeAssetType, PropRecipeAssetType] });
