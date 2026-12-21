export type RoadDetailQuality = "low" | "medium" | "high" | "ultra";

export interface RoadRenderDetail {
  /** End of the geometry fade, in metres from the camera. */
  readonly geometryRange: number;
  /** Width of each camera-centred paint window, in metres. */
  readonly paintSpans: readonly number[];
  /** Quads per page, including shared samples at the page boundaries. */
  readonly paintQuads: number;
}

export const ROAD_RENDER_DETAIL: Readonly<Record<RoadDetailQuality, RoadRenderDetail>> = {
  ultra: { geometryRange: 48, paintSpans: [64, 128, 256], paintQuads: 64 },
  high: { geometryRange: 32, paintSpans: [32, 64, 128], paintQuads: 16 },
  medium: { geometryRange: 24, paintSpans: [32, 64], paintQuads: 16 },
  low: { geometryRange: 16, paintSpans: [16, 32], paintQuads: 8 },
};
