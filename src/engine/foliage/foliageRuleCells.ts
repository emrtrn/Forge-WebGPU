import { foliageFullCellSize, foliageRingCellSize, type FoliageRingBounds } from "../world/foliageRing.ts";
import { reachTouches } from "../water/ecosystem/riverReaches.ts";
import { foliageRuleDensity, foliageWaterTouches, type FoliageRuleParams, type FoliageWaterSource } from "./proceduralFoliage.ts";

/** Locks and colliding layers keep full density. One per Cluster already ignores thinning. */
export function waterRuleIsFull(rule: FoliageRuleParams, collision: boolean): boolean {
  return !!rule.fixed || (collision && !rule.cluster?.centre);
}

export function foliageRuleCellSize(rule: FoliageRuleParams, cullEnd: number, full = false): number {
  return full ? foliageFullCellSize(cullEnd) : foliageRingCellSize(cullEnd, foliageRuleDensity(rule));
}

export function waterRuleArea(rule: FoliageRuleParams, bodyArea?: FoliageRingBounds) {
  const point = rule.fixed?.position, reach = rule.water?.reach;
  return point ? { minX: point[0], minZ: point[2], maxX: point[0] + 0.001, maxZ: point[2] + 0.001 }
    : reach?.spans[reach.own]?.bounds ?? bodyArea;
}

/** The cells of a river's rule its generator would not send back empty at once; undefined: ask it for every cell. */
export function waterRuleTouches(rule: FoliageRuleParams, field: FoliageWaterSource | undefined) {
  const { water } = rule;
  // A lock grows from its own position, wherever the river is.
  if (!water || !field || !("kind" in field) || rule.fixed) return undefined;
  return (minX: number, minZ: number, maxX: number, maxZ: number): boolean =>
    (!water.reach || reachTouches(water.reach, minX, minZ, maxX, maxZ)) && foliageWaterTouches(field, minX, minZ, maxX, maxZ, water.landform === "island");
}

/** The part of `bounds` inside `area`; empty (min past max) when they do not meet. */
export function foliageRuleBounds(bounds: FoliageRingBounds, area: FoliageRingBounds | undefined): FoliageRingBounds {
  if (!area) return bounds;
  return {
    minX: Math.max(bounds.minX, area.minX),
    maxX: Math.min(bounds.maxX, area.maxX),
    minZ: Math.max(bounds.minZ, area.minZ),
    maxZ: Math.min(bounds.maxZ, area.maxZ),
  };
}
