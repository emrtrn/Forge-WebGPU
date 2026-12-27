import { lakeEcosystemLayerSeed, waterEcosystemRules, type LakeEcosystemBandInput, type LakeEcosystemInput, type LakeEcosystemLayerInput } from "./lakeEcosystemRules.ts";
import type { RiverReach, RiverSpan } from "./riverReaches.ts";
import { resolveRiverLocks, type RiverLock, type RiverLockSources } from "./riverLocks.ts";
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
  readonly reaches?: readonly RiverReach[];
  readonly locks?: readonly RiverLock[];
  readonly brushMask?: NonNullable<LakeEcosystemInput["brushMask"]>;
  readonly reachBlend?: number;
}

export type RiverEcosystemLayerInput = Omit<LakeEcosystemLayerInput<RiverZoneId>, "category" | "anchor" | "shelter"> & {
  readonly category?: string;
  readonly anchor?: "ground" | "surface";
  readonly alignToFlow?: boolean;
  readonly streamHeight?: number;
  readonly landform?: "any" | "island" | "mainland";
  readonly calm?: LakeEcosystemBandInput;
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

function compileProfile(river: string, ecosystem: RiverEcosystemInput, layers: readonly RiverEcosystemLayerInput[]) {
  const zones = defaultRiverZones(ecosystem.bankWidth);
  const noShelter = { enabled: false, min: 0, max: 0, falloff: 0 };
  const compiled = waterEcosystemRules({ prefix: "river", id: river, zones }, { ...ecosystem, density: ecosystem.density ?? {} }, layers.map(layer => {
    // Even the fade must reach zero at the habitat's -16 m sentinel.
    const min = Math.max(0.5 - REACH, layer.distance.min), max = Math.max(0.5 - REACH, layer.distance.max);
    const falloff = Math.min(layer.distance.falloff, Math.min(min, max) + REACH);
    const distance = { ...layer.distance, min, max, falloff };
    const shelter = influenced(layer.shelter, 0, ecosystem.shelterInfluence) ?? noShelter;
    return { ...layer, distance, category: layer.category ?? "bankPlants", anchor: layer.anchor ?? "ground", shelter };
  }));
  for (const { layer, rule } of compiled.rules) {
    const input = layers.find(input => input.id === layer);
    if (input?.landform && input.landform !== "any") rule.water!.landform = input.landform;
    const bend = influenced(input?.bend, -1, ecosystem.bendInfluence);
    if (bend) rule.water!.bend = { min: bend.min, max: bend.max, falloff: bend.falloff };
    const calm = input?.calm;
    if (input?.alignToFlow && input.anchor !== "surface") {
      rule.water!.alignToFlow = true;
      if (input.streamHeight && input.streamHeight > 0) rule.water!.streamHeight = input.streamHeight;
    }
    if (input?.anchor === "surface") {
      const min = calm?.enabled ? Math.max(0.5, Math.min(calm.min, calm.max)) : 0.5;
      const max = calm?.enabled ? Math.max(min, calm.min, calm.max) : 1;
      rule.water!.calm = { min, max, falloff: calm?.enabled ? Math.min(calm.falloff, min - 0.35) : 0.15 };
    } else if (calm?.enabled) rule.water!.calm = { min: calm.min, max: calm.max, falloff: calm.falloff };
  }
  return compiled;
}

// Raise when the same input places differently. Reported only, never hashed into seeds.
export const RIVER_ECOSYSTEM_GENERATOR = 2;

export function riverEcosystemRules(
  river: string, ecosystem: RiverEcosystemInput, layers: readonly RiverEcosystemLayerInput[],
  resolved: readonly RiverSpan[] = [], profiles?: ReadonlyMap<string, readonly RiverEcosystemLayerInput[]>,
  sources?: RiverLockSources,
) {
  const compiled = compileProfile(river, ecosystem, layers);
  const finish = (rules: typeof compiled.rules, spans: readonly RiverSpan[]) => {
    if (!ecosystem.enabled || !ecosystem.locks?.length || !sources) return { rules, skipped: compiled.skipped };
    return { ...resolveRiverLocks(river, ecosystem, rules, layers, spans, profiles, sources), skipped: compiled.skipped };
  };
  if (!resolved.length || !ecosystem.enabled) return finish(compiled.rules, []);
  const variants = resolved.flatMap(span => {
    const reach = ecosystem.reaches?.find(r => r.enabled && r.id === span.id);
    const profile = reach?.profile ? profiles?.get(reach.profile) : layers;
    return reach && profile ? [{ reach, span, profile }] : [];
  });
  if (!variants.length) return finish(compiled.rules, []);
  const spans = variants.map(v => v.span), blend = ecosystem.reachBlend ?? 12;
  const bind = (source: typeof compiled, profile: readonly RiverEcosystemLayerInput[], own: number) => {
    const order = profile.map(layer => layer.id);
    const stands = new Map<string, string[]>();
    for (const layer of profile) {
      const name = layer.stand?.trim();
      if (!name || layer.attachToStand?.trim()) continue;
      let members = stands.get(name);
      if (!members) stands.set(name, members = []);
      members.push(layer.id);
    }
    const band = { spans, blend, own };
    return source.rules.map(rule => {
      rule.rule.water!.reach = band;
      const id = own < 0 ? rule.id : `river-reach:${river}/${encodeURIComponent(spans[own]!.id)}/${rule.layer}`;
      // A local replacement for an omitted anchor may not exist in the other profile.
      const requested = rule.around && profile[order.indexOf(rule.layer)]?.around?.layer.trim();
      return { ...rule, id, order, ...(rule.stand ? { standLayers: stands.get(rule.stand)! } : {}),
        ...(rule.around && requested ? { around: { ...rule.around, layer: requested } } : {}) };
    });
  };
  const rules = bind(compiled, layers, -1);
  variants.forEach(({ reach, profile }, own) => {
    const variation = Math.max(0, Math.min(9999, Math.trunc(reach.variation ?? 0)));
    const seed = variation ? lakeEcosystemLayerSeed(ecosystem.seed, reach.id, String(variation)) : ecosystem.seed;
    const density = { ...ecosystem.density };
    for (const [category, gain] of Object.entries(reach.density ?? {})) density[category] = (density[category] ?? 1) * gain;
    const variant = compileProfile(river, { ...ecosystem, seed, density }, profile);
    rules.push(...bind(variant, profile, own));
    compiled.skipped.push(...variant.skipped);
  });
  return finish(rules, spans);
}
