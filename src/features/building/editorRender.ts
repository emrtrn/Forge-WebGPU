import type { AssetPreviewRegistration } from "../../render/editor/assetPreview.ts";
import { createBuildingPreview } from "../../render/editor/buildingPreview.ts";

export const assetPreviews: readonly AssetPreviewRegistration[] = [{ key: "forge.buildingRecipe", create: createBuildingPreview }];
