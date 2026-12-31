// Ported from Forge WebGL engine/worldbuilder/roadClass.ts @ forge-webgl-final (04b5fb23); docs/PORT_LOG.md §2.
/**
 * One road class as generators see it: the region profile's spec, or a
 * class default when the profile has none (World Builder plan v0.4 §5.2).
 * Dependency-free.
 */
import type { QuarterSpec, RegionProfile, RoadGround, RoadSpec } from "./regionProfile.ts";
import type { BridgeStyle } from "../terrain/roadStructureSet.ts";
import type { RoadClass } from "./vocabulary.ts";

export const ROAD_SMOOTH_M: Record<RoadClass, number> = {
  highway: 45, arterial: 40, collector: 32, local: 20, track: 11, path: 0,
};

/** The bridge that carries a class of road (PRI.10f). */
export const BRIDGE_STYLE: Record<RoadClass, BridgeStyle> = {
  highway: "concrete", arterial: "concrete", collector: "concrete", local: "stone", track: "timber", path: "timber",
};

export interface ResolvedRoadClass {
  roadClass: RoadClass;
  /** Full width: carriageway + both shoulders, or a recipe's corridor, metres. */
  width: number;
  /** The spline's width, that of the levelled ground: a recipe's, else `width`. The paint too, without `paint`. */
  groundWidth: number;
  /** Full width of what a road's mesh covers, so of a bridge's deck: a recipe's module, else `width`. */
  meshWidth: number;
  paint?: RoadSpec["paint"];
  paintStrength?: number;
  clear?: RoadSpec["clear"];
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

/** `settlement`: the type of the settlement the road runs through, for its section there. */
export function resolveRoadClass(profile: RegionProfile | null, roadClass: RoadClass, settlement?: string): ResolvedRoadClass {
  const inside = settlement === undefined ? undefined : profile?.settlementRoads?.[settlement]?.roads?.[roadClass];
  return resolveSpec(roadClass, inside ?? profile?.roads[roadClass], `road class ${roadClass}`);
}

/** The class's section on ground of a kind; null when the profile names none. */
export function resolveGroundRoad(profile: RegionProfile | null, roadClass: RoadClass, ground: RoadGround): ResolvedRoadClass | null {
  const spec = profile?.groundRoads?.[roadClass]?.[ground];
  return spec ? resolveSpec(roadClass, spec, `groundRoads.${roadClass}.${ground}`) : null;
}

/** The class's section on a road that leads to a settlement of `settlement`'s type; null when the profile names none. */
export function resolveAccessRoad(profile: RegionProfile | null, roadClass: RoadClass, settlement: string): ResolvedRoadClass | null {
  const spec = profile?.accessRoads?.[settlement]?.[roadClass];
  return spec ? resolveSpec(roadClass, spec, `accessRoads.${settlement}.${roadClass}`) : null;
}

export function resolveStreetClass(profile: RegionProfile | null, settlement?: string): ResolvedRoadClass {
  const streets = (settlement === undefined ? undefined : profile?.settlementRoads?.[settlement]?.streets) ?? profile?.streets;
  return streets ? resolveSpec("local", streets, "streets") : resolveRoadClass(profile, "local");
}

/** The two street sections of an old quarter (`QuarterSpec`). */
export function resolveQuarterStreets({ street, lane }: QuarterSpec): { street: ResolvedRoadClass; lane?: ResolvedRoadClass } {
  return { street: resolveSpec("local", street, "quarter.street"), ...(lane ? { lane: resolveSpec("local", lane, "quarter.lane") } : {}) };
}

function resolveSpec(roadClass: RoadClass, spec: RoadSpec | undefined, label: string): ResolvedRoadClass {
  if (!spec) return { roadClass, ...DEFAULTS[roadClass], groundWidth: DEFAULTS[roadClass].width, meshWidth: DEFAULTS[roadClass].width, specified: false };
  if (spec.recipe && spec.groundWidth === undefined) {
    throw new Error(`region profile ${label}: its recipe is not resolved (resolveRegionProfileRoads)`);
  }
  const width = spec.width + 2 * spec.shoulder;
  return {
    roadClass,
    width,
    groundWidth: spec.groundWidth ?? width,
    meshWidth: spec.meshWidth ?? width,
    maxSlopeDeg: spec.maxSlopeDeg,
    minTurnRadius: spec.minTurnRadius,
    ...(spec.meshAsset ? { meshAsset: spec.meshAsset } : {}),
    ...(spec.paint === undefined ? {} : { paint: spec.paint }),
    ...(spec.paintStrength === undefined ? {} : { paintStrength: spec.paintStrength }),
    ...(spec.clear === undefined ? {} : { clear: spec.clear }),
    specified: true,
  };
}

/** Full road width of a class. */
export function roadClassWidth(profile: RegionProfile | null, roadClass: RoadClass): number {
  return resolveRoadClass(profile, roadClass).width;
}
