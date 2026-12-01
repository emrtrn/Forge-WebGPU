/**
 * A lake ecosystem's layers compiled to foliage rules (docs/planned/PLE_PROCEDURAL_LAKE_ECOSYSTEM_PLAN.md,
 * PLE-01; K-PLE-1: nothing generated is saved). Each profile layer becomes one rule without a paint gate and
 * with a water band read from the lake's field (`FoliageRuleParams.water`): the layer's zone gives the depth,
 * shore distance and shelter bands unless the layer overrides one. The lake's category densities multiply
 * the layer's. Seeds come from the component's seed, the lake and the layer id, so a layer keeps its plants
 * when another layer changes.
 *
 * Layers naming the same `stand` (PLE-02) become one foliage stand: one slot grid (seeded by the stand's
 * name), the first layer's clusters, and each layer the share of the slots its density is of the stand's
 * total, so the layers' densities keep their meaning. A clustered stand grows one species per cluster
 * (PG8.5f `oneSpecies`): reed beds of one kind with gaps, not one mixed ring round the lake. Changing one
 * layer of a stand re-deals the stand's slots.
 *
 * The inputs are the shapes of `forge.lakeEcosystem` and `forge.lakeEcosystemProfile`
 * (features/water/schema.ts); this module does not import the feature. Pure and deterministic.
 */
import type { FoliageClusterParams } from "../../foliage/foliageCluster.ts";
import type { FoliageRuleParams, FoliageWaterBand } from "../../foliage/proceduralFoliage.ts";
import { defaultLakeZones, type LakeBand, type LakeZoneBands, type LakeZoneId } from "./lakeZones.ts";

export interface LakeEcosystemBandInput {
  readonly enabled: boolean;
  readonly min: number;
  readonly max: number;
  readonly falloff: number;
}

export interface LakeEcosystemLayerInput {
  readonly id: string;
  readonly category: string;
  readonly zone: LakeZoneId;
  readonly foliageType: string | null;
  readonly density: number;
  readonly anchor: "ground" | "surface";
  readonly depth: LakeEcosystemBandInput;
  readonly distance: LakeEcosystemBandInput;
  readonly shelter: LakeEcosystemBandInput;
  readonly slope: { readonly min: number; readonly max: number; readonly falloff: number };
  readonly cluster: { readonly enabled: boolean; readonly spacing: number; readonly radius: number };
  readonly noise: { readonly amount: number; readonly scale: number };
  readonly edgeScale: number;
  /** Stand name; layers with the same one share a grid and clusters. Empty or absent: on its own. */
  readonly stand?: string;
}

export interface LakeEcosystemInput {
  readonly enabled: boolean;
  readonly seed: number;
  readonly shoreWidth: number;
  /** Density multiplier per category; a category without one keeps the profile's density. */
  readonly density: Readonly<Record<string, number>>;
}

export interface LakeEcosystemRule {
  /** Stable ring rule id: `lake:<lake>/<layer>`. */
  readonly id: string;
  readonly layer: string;
  readonly category: string;
  /** The `forge.foliageType` the rule places. */
  readonly foliageType: string;
  readonly rule: FoliageRuleParams;
}

export interface LakeEcosystemCompiled {
  readonly rules: LakeEcosystemRule[];
  /** Layers that place nothing, with why (no foliage type, zero density, duplicate id). */
  readonly skipped: { readonly layer: string; readonly reason: string }[];
}

export function lakeEcosystemRuleId(lake: string, layer: string): string {
  return `lake:${lake}/${layer}`;
}

/** FNV-1a over the text, mixed with the seed; unsigned 32 bit. */
export function lakeEcosystemLayerSeed(seed: number, lake: string, layer: string): number {
  let hash = (0x811c9dc5 ^ (Math.floor(seed) >>> 0)) >>> 0;
  const text = `${lake}/${layer}`;
  for (let i = 0; i < text.length; i += 1) {
    hash ^= text.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193) >>> 0;
  }
  return hash >>> 0;
}

function chosen(zone: LakeBand | undefined, layer: LakeEcosystemBandInput): LakeBand | undefined {
  if (layer.enabled) return { min: Math.min(layer.min, layer.max), max: Math.max(layer.min, layer.max), falloff: Math.max(0, layer.falloff) };
  return zone;
}

/** The layer's water band over its zone's. */
export function lakeEcosystemWaterBand(lake: string, zone: LakeZoneBands, layer: LakeEcosystemLayerInput): FoliageWaterBand {
  const depth = chosen(zone.depth, layer.depth), distance = chosen(zone.distance, layer.distance), shelter = chosen(zone.shelter, layer.shelter);
  return {
    body: lake,
    ...(depth ? { depth } : {}),
    ...(distance ? { distance } : {}),
    ...(shelter ? { shelter } : {}),
    ...(layer.anchor === "surface" ? { anchor: "surface" as const } : {}),
  };
}

export function lakeEcosystemRules(lake: string, ecosystem: LakeEcosystemInput, layers: readonly LakeEcosystemLayerInput[]): LakeEcosystemCompiled {
  const rules: LakeEcosystemRule[] = [], skipped: { layer: string; reason: string }[] = [];
  if (!ecosystem.enabled) return { rules, skipped };
  const zones = defaultLakeZones(Math.max(0, ecosystem.shoreWidth));
  const seen = new Set<string>();
  const placing: { layer: LakeEcosystemLayerInput; foliageType: string; density: number }[] = [];
  for (const layer of layers) {
    if (seen.has(layer.id)) { skipped.push({ layer: layer.id, reason: "duplicate layer id" }); continue; }
    seen.add(layer.id);
    if (!layer.foliageType) { skipped.push({ layer: layer.id, reason: "no foliage type" }); continue; }
    const density = layer.density * (ecosystem.density[layer.category] ?? 1);
    if (!(density > 0)) { skipped.push({ layer: layer.id, reason: "zero density" }); continue; }
    placing.push({ layer, foliageType: layer.foliageType, density });
  }
  // A stand's total density, the share each member has taken so far, and its first member's clusters.
  const stands = new Map<string, { total: number; taken: number; cluster: FoliageClusterParams | undefined }>();
  for (const { layer, density } of placing) {
    const name = layer.stand?.trim();
    if (!name) continue;
    const stand = stands.get(name) ?? { total: 0, taken: 0, cluster: layerCluster(layer) };
    stand.total += density;
    stands.set(name, stand);
  }
  for (const { layer, foliageType, density } of placing) {
    const name = layer.stand?.trim();
    const stand = name ? stands.get(name)! : undefined;
    const { slope, noise } = layer;
    let grid: Pick<FoliageRuleParams, "density" | "seed" | "stand" | "cluster">;
    if (stand) {
      const from = stand.taken / stand.total;
      stand.taken += density;
      grid = {
        density: stand.total,
        seed: lakeEcosystemLayerSeed(ecosystem.seed, lake, `stand:${name}`),
        stand: { from, to: Math.min(1, stand.taken / stand.total), patch: 0 },
        ...(stand.cluster ? { cluster: { ...stand.cluster, oneSpecies: true } } : {}),
      };
    } else {
      const cluster = layerCluster(layer);
      grid = { density, seed: lakeEcosystemLayerSeed(ecosystem.seed, lake, layer.id), ...(cluster ? { cluster } : {}) };
    }
    const rule: FoliageRuleParams = {
      layerId: "",
      minWeight: 0,
      ...grid,
      water: lakeEcosystemWaterBand(lake, zones[layer.zone], layer),
      ...(slope.min > 0 ? { slopeMin: slope.min } : {}),
      ...(slope.max < 90 ? { slopeMax: slope.max } : {}),
      ...(slope.falloff > 0 ? { slopeFalloff: slope.falloff } : {}),
      ...(noise.amount > 0 ? { noiseAmount: noise.amount, noiseScale: noise.scale } : {}),
      ...(layer.edgeScale < 1 ? { edgeScale: layer.edgeScale } : {}),
    };
    rules.push({ id: lakeEcosystemRuleId(lake, layer.id), layer: layer.id, category: layer.category, foliageType, rule });
  }
  return { rules, skipped };
}

function layerCluster({ cluster }: LakeEcosystemLayerInput): FoliageClusterParams | undefined {
  return cluster.enabled && cluster.spacing > 0 && cluster.radius > 0
    ? { spacing: cluster.spacing, radius: Math.min(cluster.radius, cluster.spacing / 2) } : undefined;
}
