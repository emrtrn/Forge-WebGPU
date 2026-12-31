// A `forge.roadRecipe` document as the road generators read it (roads plan PRI.2): the cross-section input, its
// widths for World Builder, and the GUID of the straight module `forge generate` writes for it.

import { generatedOutputId } from "../recipeOutput.ts";
import { roadSection, type RoadRecipeInput, type RoadCondition, type RoadMarkingStyle, type RoadReliefInput, type RoadSlabs, type RoadStripInput } from "./roadSection.ts";

/** The fields of a normalised `forge.roadRecipe` document this reads (features/procgen/schema.ts owns them). */
export interface RoadRecipeDocument {
  readonly condition?: RoadCondition;
  readonly carriageway: {
    readonly lanes: number;
    readonly laneWidth: number;
    readonly centre?: number;
    readonly crown: number;
    readonly material: string | null;
    readonly weathered?: string | null;
    readonly neglected?: string | null;
    readonly physicalMaterial: string;
    readonly wetMaterial?: string;
    readonly softDepth?: number;
    readonly relief?: RoadReliefInput;
  };
  readonly markings?: RoadMarkingStyle;
  readonly slabs?: RoadSlabs;
  readonly left: readonly Partial<RoadStripInput>[];
  readonly right: readonly Partial<RoadStripInput>[];
  readonly mirror: boolean;
  readonly edge: { readonly width: number; readonly embed: number; readonly lift: number; readonly crumble?: number; readonly crumbleColor?: string };
  readonly module: { readonly length: number; readonly ringSpacing: number };
  readonly paintMargin: number;
  readonly groundMargin?: number;
  readonly paintFalloff?: number;
  readonly paintStrength?: number;
}

/** Metres over which a road's levelled ground and, unless its recipe says otherwise, its paint fade out. */
export const ROAD_FALLOFF = 3;

/** Physical materials of loose surfaces. */
const LOOSE_MATERIALS: ReadonlySet<string> = new Set(["gravel", "mud", "sand", "snow"]);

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

/** The section input of a recipe document, with defaults for older recipes. */
export function roadRecipeInput(data: RoadRecipeDocument): RoadRecipeInput {
  const { carriageway, condition = "new", edge, markings, module, slabs } = data;
  const { relief, softDepth = 0 } = carriageway;
  const wet = material(carriageway.wetMaterial);
  const fresh = material(carriageway.material), weathered = material(carriageway.weathered) ?? fresh;
  const surfaces = { new: fresh, weathered, neglected: material(carriageway.neglected) ?? weathered };
  return {
    carriageway: {
      lanes: carriageway.lanes, laneWidth: carriageway.laneWidth, centre: carriageway.centre ?? 0, crown: carriageway.crown,
      material: surfaces[condition],
      ...(LOOSE_MATERIALS.has(carriageway.physicalMaterial) ? { loose: true } : {}),
      ...(relief && (relief.depth !== 0 || relief.bumps !== 0) ? { relief } : {}),
      ...(wet || softDepth > 0 ? { soil: { wet, softDepth } } : {}),
      ...(markings && (markings.centre !== "none" || markings.edges) ? { markings } : {}),
      ...(slabs && slabs.length > 0 ? { slabs } : {}),
      ...(edge.crumble && edge.crumbleColor ? { crumble: { width: edge.crumble, color: edge.crumbleColor } } : {}),
      ...(condition === "new" ? {} : { condition }),
      ...(surfaces.weathered !== fresh || surfaces.neglected !== fresh ? { surfaces } : {}),
    },
    left: strips(data.left),
    right: strips(data.right),
    mirror: data.mirror,
    edge: { width: edge.width, embed: edge.embed, lift: edge.lift },
    module: { length: module.length, ringSpacing: module.ringSpacing },
    paintMargin: data.paintMargin,
    groundMargin: data.groundMargin ?? 0,
  };
}

/** What a region profile's road class reads from its recipe; null when the section is invalid. */
export function roadRecipeSummary(recipe: string, data: RoadRecipeDocument): {
  corridorWidth: number;
  groundWidth: number;
  meshAsset: string;
  meshWidth?: number;
  paint?: { width: number; falloff: number };
  paintStrength?: number;
  clear?: readonly (readonly [number, number])[];
  ditch?: { readonly width: number; readonly depth: number };
  walk?: { readonly from: number; readonly to: number; readonly height: number };
  wears?: true;
} | null {
  try {
    const section = roadSection(roadRecipeInput(data));
    const paintStrength = data.paintStrength ?? 1;
    const falloff = data.paintFalloff ?? ROAD_FALLOFF;
    const meshWidth = 2 * Math.max(-section.meshExtent[0], section.meshExtent[1]);
    return {
      corridorWidth: section.corridorWidth, groundWidth: section.groundWidth, meshAsset: roadModuleId(recipe),
      ...(Math.abs(meshWidth - section.corridorWidth) > 1e-6 ? { meshWidth } : {}),
      // Only a road whose paint differs from its levelled ground says so.
      ...(section.paintWidth < section.groundWidth || falloff !== ROAD_FALLOFF ? { paint: { width: section.paintWidth, falloff } } : {}),
      ...(paintStrength < 1 ? { paintStrength } : {}),
      ...(section.tracks.length ? { clear: section.tracks } : {}),
      ...(section.ditch ? { ditch: section.ditch } : {}),
      ...(section.sidewalk ? { walk: section.sidewalk } : {}),
      ...(section.surfaces ? { wears: true as const } : {}),
    };
  } catch {
    return null;
  }
}
