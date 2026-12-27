import { defineFeature } from "../../core/index.ts";
import { BuildingRecipeAssetType, BuildingStyleAssetType } from "./schema.ts";

export default defineFeature({ id: "forge.building", assetTypes: [BuildingStyleAssetType, BuildingRecipeAssetType] });
