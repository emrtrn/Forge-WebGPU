import type { WorldPoint } from "./normalize.ts";
import type { Landform } from "./randomWorld.ts";
import { CONTOUR_MIN_SLOPE_DEG, sampleLocalTopography, type TerrainHeight } from "./settlementTopography.ts";
import type { WorldBrief } from "./worldBrief.ts";

export const IMPLEMENTED_SETTLEMENT_LAYOUTS = ["auto", "organic", "linear", "contourFollow"] as const;
export const SETTLEMENT_LAYOUTS = [...IMPLEMENTED_SETTLEMENT_LAYOUTS, "grid", "radial", "hybrid"] as const;
export type SettlementLayout = (typeof SETTLEMENT_LAYOUTS)[number];
export type LocalSettlementLayout = Exclude<(typeof IMPLEMENTED_SETTLEMENT_LAYOUTS)[number], "auto">;

export function settlementLandform(brief: WorldBrief): Landform {
  if (brief.terrain.island) return "island";
  if (brief.terrain.coast) return "coast";
  if (brief.valleys.length) return "valley";
  if (brief.terrain.relief?.mountains) return "mountains";
  return (brief.terrain.relief?.hills?.height ?? 0) > 3 ? "hills" : "plain";
}

export function availableSettlementLayouts(landform: Landform) {
  return IMPLEMENTED_SETTLEMENT_LAYOUTS.filter(layout =>
    (layout !== "linear" || landform !== "hills")
    && (layout !== "contourFollow" || (landform !== "plain" && landform !== "coast")));
}

export function chooseSettlementLayout(requested: SettlementLayout, landform: Landform, ground: ReturnType<typeof sampleLocalTopography>, broadValley = false) {
  const unavailable = requested === "grid" || requested === "radial" || requested === "hybrid";
  const restriction = unavailable
    ? (landform === "mountains" && (requested === "grid" || requested === "radial")
      ? "grid and radial are forbidden in mountains" : `${requested} is unavailable until its street generator is implemented`)
    : undefined;
  const auto: LocalSettlementLayout = landform === "valley" && !broadValley ? "linear" : "organic";
  const hillside = ground !== null && ground.slopeDeg >= CONTOUR_MIN_SLOPE_DEG;
  if (hillside) return {
    layout: "contourFollow" as const,
    reason: restriction ?? (requested !== "auto" && requested !== "contourFollow"
      ? "sloping ground requires contour streets" : undefined),
  };
  if (requested === "organic") return { layout: requested };
  if (requested === "linear") return landform === "hills"
    ? { layout: auto, reason: "linear is unavailable in hills" } : { layout: requested };
  return {
    layout: auto,
    reason: restriction ?? (requested === "contourFollow" ? "ground is too gentle for contour streets" : undefined),
  };
}

/** Auto grows beyond linear frontage when a valley floor has room for a
 * street block and the existing frontage falls short. */
export function layoutAt(point: WorldPoint, requested: SettlementLayout, landform: Landform, height: TerrainHeight,
  expandValley = false, ground = sampleLocalTopography(point, height)) {
  const broadValley = expandValley && landform === "valley" && ground !== null
    && ground.slopeDeg < CONTOUR_MIN_SLOPE_DEG && broadValleyFloor(point, height);
  return chooseSettlementLayout(requested, landform, ground, broadValley);
}

function broadValleyFloor([x, z]: WorldPoint, height: TerrainHeight): boolean {
  const reach = 28;
  const around: WorldPoint[] = [[x - reach, z], [x + reach, z], [x, z - reach], [x, z + reach]];
  return around.every(point => {
    const ground = sampleLocalTopography(point, height);
    return ground !== null && ground.slopeDeg < CONTOUR_MIN_SLOPE_DEG;
  });
}
