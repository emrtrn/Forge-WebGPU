/**
 * The open water a lake keeps (docs/planned/PLE_PROCEDURAL_LAKE_ECOSYSTEM_PLAN.md, PLE-04, user decision
 * 2026-12-02): the profile's Open Water is the share of the lake's surface its floating layers leave free. From
 * the lake's field, the floating rules' expected cover is the share of the water each would cover at full
 * quality: per field vertex in the water, each rule's instances per m² there (its density times its water band's
 * mask) times one instance's area (its type's footprint, the circle of the area its pads cover, at the mean of
 * its scale²), summed over the rules with no overlap counted. That overstates the cover (overlapping pads,
 * capped cluster boost, noise), so the open water the plants leave is at least the profile's. When the cover
 * passes 1 − Open Water, every floating rule's density, with the rest of its stand, is scaled down to it.
 * Pure and deterministic; Node-loadable.
 */
import { foliageRuleDensity, foliageWaterMask, type FoliageRuleParams } from "../../foliage/proceduralFoliage.ts";
import type { LakeWaterField } from "./lakeWaterField.ts";
import type { LakeEcosystemRule } from "./lakeEcosystemRules.ts";
import { applyLakePlacementMask } from "./lakeBrushMask.ts";

export interface FloatingCoverRule {
  readonly rule: FoliageRuleParams;
  /** The type's footprint radius at scale 1, metres. */
  readonly radius: number;
  readonly scaleMin: number;
  readonly scaleMax: number;
}

/** Mean of s² for s uniform in [min, max]. */
function meanSquare(min: number, max: number): number {
  return max > min ? (max ** 3 - min ** 3) / (3 * (max - min)) : min * min;
}

export const isFloatingRule = (rule: Pick<FoliageRuleParams, "water">): boolean => rule.water?.anchor === "surface";

export function floatingArea(radius: number, min: number, max: number): number {
  return Math.PI * radius * radius * meanSquare(min, max);
}

/** The share (0..) of the lake's water the floating rules would cover; 0 for a lake without water vertices. */
export function lakeFloatingCover(field: LakeWaterField, heights: ArrayLike<number>, rules: readonly FloatingCoverRule[]): number {
  let water = 0, cover = 0;
  const stride = field.nx + 1;
  const areas = rules.map(({ radius, scaleMin, scaleMax }) => floatingArea(radius, scaleMin, scaleMax));
  for (let v = 0; v < field.distance.length; v++) {
    const distance = field.distance[v]!;
    if (!(distance > 0)) continue;
    water += 1;
    const sample = { level: field.level, distance, shelter: field.shelter[v]! };
    const x = field.min[0] + (v % stride) * field.spacing;
    const z = field.min[1] + Math.floor(v / stride) * field.spacing;
    rules.forEach(({ rule }, index) => {
      if (!rule.water) return;
      const habitat = foliageWaterMask(rule.water, sample, heights[v]!);
      cover += foliageRuleDensity(rule) * applyLakePlacementMask(rule.lakeMask, x, z, habitat) * areas[index]!;
    });
  }
  return water > 0 ? cover / water : 0;
}

/** The density factor that keeps `openWater` (0..1) of the lake free of the floating cover; 1 when it already is. */
export function lakeOpenWaterScale(cover: number, openWater: number): number {
  const allowed = Math.max(0, Math.min(1, 1 - openWater));
  return cover > allowed ? allowed / cover : 1;
}

/** The floating rules, and every rule of a stand one of them is in, with their density times `scale`. */
export function scaleFloatingRules<T extends LakeEcosystemRule>(rules: readonly T[], scale: number): T[] {
  if (scale >= 1) return [...rules];
  // A stand's members share one grid of its total density (lakeEcosystemRules.ts): they scale together.
  const stands = new Set(rules.flatMap(({ rule }) => (isFloatingRule(rule) && rule.stand ? [rule.seed] : [])));
  return rules.map((entry) => (isFloatingRule(entry.rule) || (entry.rule.stand && stands.has(entry.rule.seed))
    ? { ...entry, rule: { ...entry.rule, density: entry.rule.density * scale } } : entry));
}
