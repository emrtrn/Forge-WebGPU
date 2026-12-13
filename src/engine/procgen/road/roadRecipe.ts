// A `forge.roadRecipe` document as the road generators read it (roads plan PRI.2): the cross-section input, its
// widths for World Builder, and the GUID of the straight module `forge generate` writes for it.

import { generatedOutputId } from "../recipeOutput.ts";
import { roadSection, type RoadRecipeInput, type RoadStripInput } from "./roadSection.ts";

/** The fields of a normalised `forge.roadRecipe` document this reads (features/procgen/schema.ts owns them). */
export interface RoadRecipeDocument {
  readonly carriageway: { readonly lanes: number; readonly laneWidth: number; readonly crown: number; readonly material: string | null; readonly physicalMaterial: string };
  readonly left: readonly Partial<RoadStripInput>[];
  readonly right: readonly Partial<RoadStripInput>[];
  readonly mirror: boolean;
  readonly edge: { readonly width: number; readonly embed: number; readonly lift: number };
  readonly module: { readonly length: number; readonly ringSpacing: number };
  readonly paintMargin: number;
}

/** The output role of a road recipe's straight module (its GLB). */
export const ROAD_MODULE_ROLE = "road/module";

export const roadModuleId = (recipe: string): string => generatedOutputId(recipe, ROAD_MODULE_ROLE);

const material = (value: unknown): string | null => (typeof value === "string" && value.trim() ? value : null);

function strips(value: unknown): RoadStripInput[] {
  if (!Array.isArray(value)) return [];
  return value.map((raw) => {
    const strip = (raw ?? {}) as Partial<RoadStripInput>;
    return { kind: strip.kind ?? "shoulder", width: strip.width ?? 0.5, height: strip.height ?? 0, material: material(strip.material) };
  });
}

/** The section input of a recipe document (normalised: every field present). */
export function roadRecipeInput(data: RoadRecipeDocument): RoadRecipeInput {
  const { carriageway, edge, module } = data;
  return {
    carriageway: { lanes: carriageway.lanes, laneWidth: carriageway.laneWidth, crown: carriageway.crown, material: material(carriageway.material) },
    left: strips(data.left),
    right: strips(data.right),
    mirror: data.mirror,
    edge: { width: edge.width, embed: edge.embed, lift: edge.lift },
    module: { length: module.length, ringSpacing: module.ringSpacing },
    paintMargin: data.paintMargin,
  };
}

/** What a region profile's road class reads from its recipe; null when the section is invalid. */
export function roadRecipeSummary(recipe: string, data: RoadRecipeDocument): { corridorWidth: number; paintWidth: number; meshAsset: string } | null {
  try {
    const section = roadSection(roadRecipeInput(data));
    return { corridorWidth: section.corridorWidth, paintWidth: section.paintWidth, meshAsset: roadModuleId(recipe) };
  } catch {
    return null;
  }
}
