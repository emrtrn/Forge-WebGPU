import { waterEcosystemRules, type LakeEcosystemBandInput, type LakeEcosystemLayerInput } from "./lakeEcosystemRules.ts";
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
}

export type RiverEcosystemLayerInput = Omit<LakeEcosystemLayerInput<RiverZoneId>, "category" | "anchor" | "shelter"> & {
  readonly bend?: LakeEcosystemBandInput;
  readonly shelter?: LakeEcosystemBandInput;
};

export function riverEcosystemRules(river: string, ecosystem: RiverEcosystemInput, layers: readonly RiverEcosystemLayerInput[]) {
  const zones = defaultRiverZones(ecosystem.bankWidth);
  const noShelter = { enabled: false, min: 0, max: 0, falloff: 0 };
  const compiled = waterEcosystemRules({ prefix: "river", id: river, zones }, { ...ecosystem, density: {} }, layers.map(layer => {
    // Even the fade must reach zero at the habitat's -16 m sentinel.
    const min = Math.max(0.5 - REACH, layer.distance.min), max = Math.max(0.5 - REACH, layer.distance.max);
    const falloff = Math.min(layer.distance.falloff, Math.min(min, max) + REACH);
    const distance = { ...layer.distance, min, max, falloff };
    return { ...layer, distance, category: "", anchor: "ground" as const, shelter: layer.shelter ?? noShelter };
  }));
  for (const { layer, rule } of compiled.rules) {
    const bend = layers.find(input => input.id === layer)?.bend;
    if (bend?.enabled) rule.water!.bend = { min: bend.min, max: bend.max, falloff: bend.falloff };
  }
  return compiled;
}
