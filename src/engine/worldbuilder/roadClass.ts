// Ported from Forge WebGL engine/worldbuilder/roadClass.ts @ forge-webgl-final (04b5fb23); docs/PORT_LOG.md §2.
/**
 * One road class as generators see it: the region profile's spec, or a
 * class default when the profile has none (World Builder plan v0.4 §5.2).
 * Dependency-free.
 */
import type { RegionProfile } from "./regionProfile.ts";
import type { RoadClass } from "./vocabulary.ts";

export const ROAD_SMOOTH_M: Record<RoadClass, number> = {
  highway: 45, arterial: 40, collector: 32, local: 20, track: 11, path: 0,
};

export interface ResolvedRoadClass {
  roadClass: RoadClass;
  /** Full width: carriageway + both shoulders, or a recipe's corridor, metres. */
  width: number;
  /** The spline's paint and deform width: a recipe's mesh plus its paint margin, else `width`. */
  paintWidth: number;
  maxSlopeDeg: number;
  minTurnRadius: number;
  meshAsset?: string;
  /** false: the region profile has no spec for the class; the values are defaults. */
  specified: boolean;
}

const DEFAULTS: Record<RoadClass, { width: number; maxSlopeDeg: number; minTurnRadius: number }> = {
  highway: { width: 12, maxSlopeDeg: 6, minTurnRadius: 200 },
  arterial: { width: 9, maxSlopeDeg: 8, minTurnRadius: 100 },
  collector: { width: 7, maxSlopeDeg: 10, minTurnRadius: 30 },
  local: { width: 5, maxSlopeDeg: 14, minTurnRadius: 12 },
  track: { width: 3.5, maxSlopeDeg: 20, minTurnRadius: 8 },
  path: { width: 1.5, maxSlopeDeg: 30, minTurnRadius: 2 },
};

export function resolveRoadClass(profile: RegionProfile | null, roadClass: RoadClass): ResolvedRoadClass {
  const spec = profile?.roads[roadClass];
  if (!spec) return { roadClass, ...DEFAULTS[roadClass], paintWidth: DEFAULTS[roadClass].width, specified: false };
  if (spec.recipe && spec.paintWidth === undefined) {
    throw new Error(`region profile road class ${roadClass}: its recipe is not resolved (resolveRegionProfileRoads)`);
  }
  const width = spec.width + 2 * spec.shoulder;
  return {
    roadClass,
    width,
    paintWidth: spec.paintWidth ?? width,
    maxSlopeDeg: spec.maxSlopeDeg,
    minTurnRadius: spec.minTurnRadius,
    ...(spec.meshAsset ? { meshAsset: spec.meshAsset } : {}),
    specified: true,
  };
}

/** Full road width of a class. */
export function roadClassWidth(profile: RegionProfile | null, roadClass: RoadClass): number {
  return resolveRoadClass(profile, roadClass).width;
}
