// A region profile as World Builder builds with it, for checks that read a pack's profile from disk: normalised,
// its road recipes resolved from the given recipe documents (tools/world/worldBriefRun.ts does the same from the
// asset index). The caller reads the files, which carry every field; this stays free of Node modules.

import { roadRecipeSummary, type RoadRecipeDocument } from "../procgen/road/roadRecipe.ts";
import { applyRoadVariant, normalizeRegionProfile, resolveRegionProfileRoads, type RegionProfile } from "./regionProfile.ts";

/** The worldbuilder pack's road recipes, relative to the engine repo (the caller lists their files). */
export const PACK_ROAD_RECIPES = "content/packs/worldbuilder/roads";

/** Null when the profile does not normalise; throws when a road recipe does not resolve. */
export function resolvedRegionProfile(data: unknown, recipeDocuments: readonly unknown[], cover: string | null = null): RegionProfile | null {
  const { profile } = normalizeRegionProfile(data);
  if (!profile) return null;
  applyRoadVariant(profile, cover);
  const recipes = new Map<string, RoadRecipeDocument>();
  for (const raw of recipeDocuments) {
    const doc = raw as { schema?: unknown; id?: unknown };
    if (typeof doc.id === "string" && String(doc.schema).startsWith("forge.roadRecipe/")) recipes.set(doc.id, raw as RoadRecipeDocument);
  }
  const problems = resolveRegionProfileRoads(profile, (id) => {
    const recipe = recipes.get(id);
    return recipe ? roadRecipeSummary(id, recipe) : null;
  });
  if (problems.length) throw new Error(problems.join("; "));
  return profile;
}
