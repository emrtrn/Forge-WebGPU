import { foliageFullCellSize, foliageRingCellSize, type FoliageRingBounds } from "../world/foliageRing.ts";
import { foliageRuleDensity, type FoliageRuleParams } from "./proceduralFoliage.ts";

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
