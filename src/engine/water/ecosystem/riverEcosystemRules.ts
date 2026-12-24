import { waterEcosystemRules, type LakeEcosystemBandInput, type LakeEcosystemInput, type LakeEcosystemLayerInput } from "./lakeEcosystemRules.ts";
import type { LakeZoneBands } from "./lakeZones.ts";
import { RIVER_HABITAT_REACH as REACH } from "./riverHabitat.ts";

export const RIVER_ZONE_IDS = ["bank", "margin", "channel"] as const;
export type RiverZoneId = typeof RIVER_ZONE_IDS[number];

export function defaultRiverZones(bankWidth: number): Readonly<Record<RiverZoneId, LakeZoneBands>> {
  const width = Math.max(0, Math.min(12, bankWidth));
  return {
    bank: { distance: { min: -width, max: 0, falloff: Math.min(1.5, width / 4) }, depth: { min: -1.5, max: 0.05, falloff: 0.5 } },
    margin: { distance: { min: 0, max: 3, falloff: 0.5 }, depth: { min: 0, max: 0.45, falloff: 0.15 } },
    channel: { distance: { min: 1, max: 1e6, falloff: 0.5 }, depth: { min: 0.35, max: 3, falloff: 0.2 } },
  };
}

export interface RiverEcosystemInput {
  readonly enabled: boolean;
  readonly seed: number;
  readonly bankWidth: number;
  readonly density?: LakeEcosystemInput["density"];
  readonly layerDensity?: NonNullable<LakeEcosystemInput["layerDensity"]>;
  readonly bendInfluence?: number;
  readonly shelterInfluence?: number;
}

export type RiverEcosystemLayerInput = Omit<LakeEcosystemLayerInput<RiverZoneId>, "category" | "anchor" | "shelter"> & {
  readonly category?: string;
  readonly bend?: LakeEcosystemBandInput;
  readonly shelter?: LakeEcosystemBandInput;
};

// Widen the habitat instead of scaling a mask that centres threshold at 0.5.
function influenced(band: LakeEcosystemBandInput | undefined, fullMin: number, k = 1) {
  if (!band?.enabled || k <= 0) return undefined;
  if (k >= 1) return band;
  return {
    ...band,
    min: fullMin + (Math.min(band.min, band.max) - fullMin) * k,
    max: 1 + (Math.max(band.min, band.max) - 1) * k,
  };
}

export function riverEcosystemRules(river: string, ecosystem: RiverEcosystemInput, layers: readonly RiverEcosystemLayerInput[]) {
  const zones = defaultRiverZones(ecosystem.bankWidth);
  const noShelter = { enabled: false, min: 0, max: 0, falloff: 0 };
  const compiled = waterEcosystemRules({ prefix: "river", id: river, zones, scaleCentres: true }, { ...ecosystem, density: ecosystem.density ?? {} }, layers.map(layer => {
    // Even the fade must reach zero at the habitat's -16 m sentinel.
    const min = Math.max(0.5 - REACH, layer.distance.min), max = Math.max(0.5 - REACH, layer.distance.max);
    const falloff = Math.min(layer.distance.falloff, Math.min(min, max) + REACH);
    const distance = { ...layer.distance, min, max, falloff };
    const shelter = influenced(layer.shelter, 0, ecosystem.shelterInfluence) ?? noShelter;
    return { ...layer, distance, category: layer.category ?? "bankPlants", anchor: "ground" as const, shelter };
  }));
  for (const { layer, rule } of compiled.rules) {
    const bend = influenced(layers.find(input => input.id === layer)?.bend, -1, ecosystem.bendInfluence);
    if (bend) rule.water!.bend = { min: bend.min, max: bend.max, falloff: bend.falloff };
  }
  return compiled;
}
