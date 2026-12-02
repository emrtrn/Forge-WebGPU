import { terrainMaskBand } from "../../terrain/terrainMask.ts";

/** Weight 1 inside the band, with smooth falloff outside it. Use ±Infinity for open sides. */
export interface LakeBand {
  readonly min: number;
  readonly max: number;
  readonly falloff: number;
}

/** Each zone multiplies its bands. An absent band is open. */
export interface LakeZoneBands {
  readonly depth?: LakeBand;    // Metres below the surface (negative above water).
  readonly distance?: LakeBand; // Signed shore distance in metres.
  readonly slope?: LakeBand;    // Degrees.
  readonly shelter?: LakeBand;  // 0–1.
}

export type LakeZoneId = "shore" | "shallow" | "surface" | "submerged" | "open";
export const LAKE_ZONE_IDS: readonly LakeZoneId[] = ["shore", "shallow", "surface", "submerged", "open"];
export type LakeZones = Readonly<Record<LakeZoneId, LakeZoneBands>>;

export interface LakeZoneSample {
  readonly depth: number;
  readonly distance: number;
  readonly slope: number;
  readonly shelter: number;
}

/** Default bands for wet shore, shallow water, floating leaves, submerged plants, and open water. */
export function defaultLakeZones(shoreWidth: number): LakeZones {
  return {
    shore: { distance: { min: -shoreWidth, max: 0, falloff: 1.5 }, depth: { min: -Infinity, max: 0.15, falloff: 0.15 } },
    shallow: { depth: { min: 0, max: 1.2, falloff: 0.3 }, distance: { min: 0, max: Infinity, falloff: 0 } },
    surface: { depth: { min: 0.5, max: 2.5, falloff: 0.5 }, distance: { min: 0.5, max: Infinity, falloff: 0 } },
    // PLE-05: submerged plants keep 20 cm of water over their roots and end before the open water starts (3.4 m);
    // the lake's visible depth may end them sooner (lakeSubmerged.ts).
    submerged: { depth: { min: 0.6, max: 3, falloff: 0.4 }, distance: { min: 0, max: Infinity, falloff: 0 } },
    open: { depth: { min: 3.5, max: Infinity, falloff: 1 }, distance: { min: 0, max: Infinity, falloff: 0 } },
  };
}

function bandWeight(band: LakeBand | undefined, value: number): number {
  return band ? terrainMaskBand(value, band.min, band.max, band.falloff) : 1;
}

/** Weight from 0 to 1 of one zone. */
export function lakeZoneWeight(bands: LakeZoneBands, sample: LakeZoneSample): number {
  return bandWeight(bands.depth, sample.depth) * bandWeight(bands.distance, sample.distance)
    * bandWeight(bands.slope, sample.slope) * bandWeight(bands.shelter, sample.shelter);
}

/** Writes all five weights in LAKE_ZONE_IDS order and returns the output array. */
export function lakeZoneWeights(zones: LakeZones, sample: LakeZoneSample, out = new Float32Array(LAKE_ZONE_IDS.length)): Float32Array {
  for (let i = 0; i < LAKE_ZONE_IDS.length; i++) out[i] = lakeZoneWeight(zones[LAKE_ZONE_IDS[i]!], sample);
  return out;
}
