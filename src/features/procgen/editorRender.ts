import type { AssetPreviewRegistration } from "../../render/editor/assetPreview.ts";
import { createRecipePreview } from "../../render/editor/recipePreview.ts";

export const assetPreviews: readonly AssetPreviewRegistration[] = [
  { key: "forge.rockRecipe", create: (ctx) => createRecipePreview(ctx, "rock") },
  { key: "forge.deadwoodRecipe", create: (ctx) => createRecipePreview(ctx, "deadwood") },
  { key: "forge.litterRecipe", create: (ctx) => createRecipePreview(ctx, "litter") },
  { key: "forge.roadRecipe", create: (ctx) => createRecipePreview(ctx, "road") },
];
