/**
 * Submerged plants and bed detail (docs/planned/PLE_PROCEDURAL_LAKE_ECOSYSTEM_PLAN.md, PLE-05; user decision
 * 2026-12-02). Two things the lake's water decides:
 *
 * - **How deep anything on the bed can be seen.** The lake's material shows the bed through the water at
 *   `bedVisibility × e^(−path × extinction)`, its least absorbed channel's extinction being 1 / absorptionDistance
 *   (render/water/lakeMaterial.ts `lakeWaterColumn`, read only). Looking straight down, the path is the depth, so
 *   the bed fades below `cutoff` at absorptionDistance × ln(bedVisibility / cutoff): the visible depth. Any other
 *   view looks through more water, so nothing deeper can be seen from anywhere. The submerged zone's (Z4) layers
 *   grow no deeper: their depth band ends there (weight 0 at the visible depth), and a layer whose band starts
 *   below it places nothing. The zone's own band (to 4 m) keeps the open water (Z5) of a clear lake.
 * - **How much water stands over a plant.** A submerged instance carries the water's depth at its origin in its
 *   seed, which foliage does not otherwise use: bit 23 says the depth is known, the low 16 bits are the depth in
 *   SUBMERGED_DEPTH_STEP steps. The render presses a plant taller than its water down under the surface
 *   (render/foliage/submergedFoliage.ts); an instance without the bit (painted, off the lake) keeps its height.
 *
 * Pure and deterministic; Node-loadable.
 */
import type { LakeBand } from "./lakeZones.ts";
import type { LakeEcosystemRule } from "./lakeEcosystemRules.ts";
import { lakeDepthAt } from "./lakeFloating.ts";
import type { LakeWaterFieldInput } from "./lakeWaterField.ts";

/** The share of the bed's light left at the visible depth (the profile's Submerged Visibility default). */
export const SUBMERGED_VISIBILITY = 0.05;
export const SUBMERGED_DEPTH_STEP = 0.01;
export const SUBMERGED_HAS_DEPTH = 1 << 23;
const DEPTH_LEVELS = 0xffff;
/** Metres a pressed plant's top stays under the surface. */
export const SUBMERGED_TOP_MARGIN = 0.05;
/** The least share of its height a pressed plant keeps. */
export const SUBMERGED_PRESS_MIN = 0.15;

/** The lake's water as the bed is seen through it (the lake's `absorptionDistance` and `bedVisibility`). */
export interface LakeClarity {
  readonly absorptionDistance: number;
  readonly bedVisibility: number;
}

/** The depth (m) below which the bed shows less than `cutoff` of itself from straight above; 0 when nothing shows. */
export function lakeVisibleDepth(clarity: LakeClarity, cutoff = SUBMERGED_VISIBILITY): number {
  const visibility = Math.min(1, Math.max(0, clarity.bedVisibility));
  const floor = Math.max(1e-4, cutoff);
  if (!(visibility > floor) || !(clarity.absorptionDistance > 0)) return 0;
  return clarity.absorptionDistance * Math.log(visibility / floor);
}

/** The band ending at `limit` (weight 0 there and deeper); null when it starts at or below the limit. */
export function capDepthBand(band: LakeBand, limit: number): LakeBand | null {
  if (!(band.min < limit)) return null;
  if (band.max + band.falloff <= limit) return band;
  // Keep the falloff where it fits; otherwise half the room for the band, half for its falloff.
  const falloff = band.falloff <= limit - band.min ? band.falloff : (limit - band.min) / 2;
  return { min: band.min, max: Math.min(band.max, limit - falloff), falloff };
}

/**
 * The lake's rules with its submerged zone's depth bands ending at the visible depth. A submerged layer whose band
 * lies wholly deeper is dropped and reported.
 */
export function capSubmergedRules(rules: readonly LakeEcosystemRule[], visibleDepth: number): { rules: LakeEcosystemRule[]; dropped: string[] } {
  const kept: LakeEcosystemRule[] = [], dropped: string[] = [];
  for (const rule of rules) {
    const depth = rule.rule.water?.depth;
    if (rule.zone !== "submerged" || !depth) { kept.push(rule); continue; }
    const capped = capDepthBand(depth, visibleDepth);
    if (!capped) { dropped.push(rule.layer); continue; }
    kept.push(capped === depth ? rule : { ...rule, rule: { ...rule.rule, water: { ...rule.rule.water!, depth: capped } } });
  }
  return { rules: kept, dropped };
}

/** The seed of a submerged instance with water `depth` over its origin. */
export function encodeSubmergedSeed(depth: number): number {
  return (SUBMERGED_HAS_DEPTH | Math.max(0, Math.min(DEPTH_LEVELS, Math.round(depth / SUBMERGED_DEPTH_STEP)))) >>> 0;
}

/** The depth a submerged instance's seed carries, metres; null when it carries none. */
export function submergedSeedDepth(seed: number): number | null {
  return seed & SUBMERGED_HAS_DEPTH ? (seed & DEPTH_LEVELS) * SUBMERGED_DEPTH_STEP : null;
}

/** The seeds of `count` submerged instances (16 column-major floats each) on a lake; 0 off its grid. */
export function submergedSeeds(input: Pick<LakeWaterFieldInput, "min" | "nx" | "nz" | "spacing" | "heights" | "level">, matrices: ArrayLike<number>, count: number): Uint32Array {
  const seeds = new Uint32Array(count);
  for (let index = 0; index < count; index++) {
    const depth = lakeDepthAt(input, matrices[index * 16 + 12]!, matrices[index * 16 + 14]!);
    seeds[index] = depth === null ? 0 : encodeSubmergedSeed(depth);
  }
  return seeds;
}

/** The same on a river, whose level changes along the way: `levelAt` reads the water's height, null off it. */
export function riverSubmergedSeeds(levelAt: (x: number, z: number) => number | null, matrices: ArrayLike<number>, count: number): Uint32Array {
  const seeds = new Uint32Array(count);
  for (let index = 0; index < count; index++) {
    const at = index * 16, level = levelAt(matrices[at + 12]!, matrices[at + 14]!);
    if (level !== null) seeds[index] = encodeSubmergedSeed(Math.max(0, level - matrices[at + 13]!));
  }
  return seeds;
}

/** CPU twin of the render's press: the share of its height a plant `height` tall keeps under `depth` of water. */
export function submergedPress(depth: number | null, height: number): number {
  if (depth === null || !(height > 0)) return 1;
  return Math.min(1, Math.max(SUBMERGED_PRESS_MIN, (depth - SUBMERGED_TOP_MARGIN) / height));
}
