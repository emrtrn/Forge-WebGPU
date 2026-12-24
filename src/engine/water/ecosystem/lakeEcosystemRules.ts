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
 * Composition (PLE-03): a One per Cluster layer (`cluster.centre`) puts one instance at each cluster's centre
 * (a large rock); in a stand the members deal the clusters by their density shares (one rock per cluster, its
 * kind by the cluster). With `packing` a cluster holds a rock group instead: many rocks on a sub-grid, the
 * largest in its middle, and a stand's members deal the slots. A layer with `around` grows round those instances and never inside them; the rule
 * works them out itself ({@link resolveLakeEcosystemAround} hands it the anchors' rules and types), so no rule
 * waits for another.
 *
 * One per Cluster rules do not read their density, so a multiplier works on the clusters instead: below 1 the layer
 * keeps that share of its own clusters (the same instances, the others leave gaps), above 1 the grid gets denser.
 * A stand's shares there come from the profile alone, so no member takes another's place. A layer that grows only round
 * such instances of its own category gets the category's multiplier through their number, not a second time.
 *
 * The inputs are the shapes of `forge.lakeEcosystem` and `forge.lakeEcosystemProfile`
 * (features/water/schema.ts); this module does not import the feature. Pure and deterministic.
 */
import type { FoliageClusterParams } from "../../foliage/foliageCluster.ts";
import type { FoliageAroundParams, FoliageRuleParams, FoliageWaterBand } from "../../foliage/proceduralFoliage.ts";
import type { FoliageTypeParams } from "../../foliage/foliageTypeParams.ts";
import { compileLakePlacementMasks, type LakeBrushLayer } from "./lakeBrushMask.ts";
import { defaultLakeZones, type LakeBand, type LakeZoneBands, type LakeZoneId } from "./lakeZones.ts";

export interface LakeEcosystemBandInput {
  readonly enabled: boolean;
  readonly min: number;
  readonly max: number;
  readonly falloff: number;
}

export interface LakeEcosystemLayerInput<Zone extends string = LakeZoneId> {
  readonly id: string;
  readonly category: string;
  readonly zone: Zone;
  readonly foliageType: string | null;
  readonly density: number;
  readonly anchor: "ground" | "surface";
  readonly orientation?: "default" | "towardWater" | "alongShore";
  readonly groundInset?: number;
  readonly depth: LakeEcosystemBandInput;
  readonly distance: LakeEcosystemBandInput;
  readonly shelter: LakeEcosystemBandInput;
  readonly slope: { readonly min: number; readonly max: number; readonly falloff: number };
  readonly cluster: { readonly enabled: boolean; readonly spacing: number; readonly radius: number; readonly centre?: boolean; readonly packing?: number };
  readonly noise: { readonly amount: number; readonly scale: number };
  readonly edgeScale: number;
  /** Stand name; layers with the same one share a grid and clusters. Empty or absent: on its own. */
  readonly stand?: string;
  readonly attachToStand?: string;
  readonly avoidPaint?: readonly string[];
  /** Grow only where this terrain layer has at least `onPaintWeight` of the paint (default half; 0: anywhere on a terrain that has the layer); nowhere on a terrain without it. */
  readonly onPaint?: string;
  readonly onPaintWeight?: number;
  /** PLE-03: the layer grows round a `centre` layer's instances (its id) and never inside them. */
  readonly around?: { readonly layer: string; readonly inner: number; readonly outer: number; readonly side?: FoliageAroundParams["side"] };
  /** Lay the instances on their types' two end contacts (PRE-10). */
  readonly restOnEnds?: boolean;
  /** A One per Cluster layer the layers written after it stay out of (PRE-10: fallen trunks). */
  readonly keepClear?: boolean;
}

export interface LakeEcosystemInput {
  readonly enabled: boolean;
  readonly seed: number;
  readonly shoreWidth: number;
  /** Density multiplier per category; a category without one keeps the profile's density. */
  readonly density: Readonly<Record<string, number>>;
  readonly layerDensity?: readonly { readonly layer: string; readonly multiplier: number }[];
  readonly brushMask?: readonly LakeBrushLayer[];
}

export interface LakeEcosystemRule {
  /** With variants, Keep Clear follows this profile's order even for locally disabled layers. */
  readonly order?: readonly string[];
  /** Each stand member also answers for members absent on its side of a reach border. */
  readonly standLayers?: readonly string[];
  /** Stable ring rule id: `<prefix>:<actor>/<layer>`. */
  readonly id: string;
  readonly layer: string;
  readonly category: string;
  /** The layer's ecological zone (PLE-05: the submerged zone's depth ends at the lake's visible depth). */
  readonly zone: string;
  /** The `forge.foliageType` the rule places. */
  readonly foliageType: string;
  readonly rule: FoliageRuleParams;
  readonly stand?: string;
  readonly attachToStand?: string;
  /** The `centre` layer the rule grows round; {@link resolveLakeEcosystemAround} sets `rule.around` once the types are read. */
  readonly around?: { readonly layer: string; readonly inner: number; readonly outer: number; readonly side?: FoliageAroundParams["side"] };
  readonly keepClear?: boolean;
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
export function lakeEcosystemWaterBand(lake: string, zone: LakeZoneBands, layer: LakeEcosystemLayerInput<string>): FoliageWaterBand {
  const depth = chosen(zone.depth, layer.depth), distance = chosen(zone.distance, layer.distance), shelter = chosen(zone.shelter, layer.shelter);
  const groundInset = layer.groundInset ?? 0;
  return {
    body: lake,
    ...(depth ? { depth } : {}),
    ...(distance ? { distance } : {}),
    ...(shelter ? { shelter } : {}),
    ...(layer.anchor === "surface" ? { anchor: "surface" as const } : {}),
    ...(layer.orientation && layer.orientation !== "default" ? { orientation: layer.orientation } : {}),
    ...(layer.anchor === "ground" && groundInset > 0 ? { groundInset } : {}),
  };
}

export function lakeEcosystemRules(lake: string, ecosystem: LakeEcosystemInput, layers: readonly LakeEcosystemLayerInput[]): LakeEcosystemCompiled {
  const zones = defaultLakeZones(Math.max(0, ecosystem.shoreWidth));
  return waterEcosystemRules({ prefix: "lake", id: lake, zones }, ecosystem, layers);
}

export function waterEcosystemRules<Zone extends string>(
  { prefix, id, zones }: { prefix: "lake" | "river"; id: string; zones: Readonly<Record<Zone, LakeZoneBands>> },
  ecosystem: Omit<LakeEcosystemInput, "shoreWidth">, layers: readonly LakeEcosystemLayerInput<Zone>[],
): LakeEcosystemCompiled {
  const rules: LakeEcosystemRule[] = [], skipped: { layer: string; reason: string }[] = [];
  if (!ecosystem.enabled) return { rules, skipped };
  const layerDensity = new Map(ecosystem.layerDensity?.map(({ layer, multiplier }) => [layer.trim(), multiplier]));
  const placementMask = compileLakePlacementMasks(ecosystem.brushMask ?? []);
  const seen = new Set<string>();
  type Stand = { total: number; cluster: FoliageClusterParams | undefined; centres: boolean; gain: number; anchor?: string };
  const stands = new Map<string, Stand>();
  const omittedAnchors = new Map<string, Stand>();
  const placing: {
    layer: LakeEcosystemLayerInput<Zone>; foliageType: string; density: number; multiplier: number;
    stand: Stand | undefined; start: number; end: number;
  }[] = [];
  for (const layer of layers) {
    if (seen.has(layer.id)) { skipped.push({ layer: layer.id, reason: "duplicate layer id" }); continue; }
    seen.add(layer.id);
    if (!layer.foliageType) { skipped.push({ layer: layer.id, reason: "no foliage type" }); continue; }
    const factor = layerDensity.get(layer.id) ?? 1, own = ecosystem.density[layer.category] ?? 1;
    // Stones round a boulder of their own category already follow the number of boulders.
    const category = own > 0 && followsAnchor(layer, layers) ? 1 : own;
    const density = layer.density * category * factor, multiplier = category * factor;
    const name = layer.attachToStand?.trim() ? undefined : layer.stand?.trim();
    let stand = name ? stands.get(name) : undefined;
    if (name && !stand && layer.density > 0) {
      const cluster = layerCluster(layer);
      stand = { total: 0, cluster, centres: !!cluster?.centre, gain: 1 };
      stands.set(name, stand);
    }
    const start = stand?.total ?? 0;
    if (stand?.centres && layer.density > 0) {
      // A missing species leaves a hole in the original grid, even when it defined the grid.
      stand.total += layer.density;
      stand.gain = Math.max(stand.gain, multiplier);
      if (density > 0) stand.anchor ??= layer.id;
      else omittedAnchors.set(layer.id, stand);
    } else if (stand && density > 0) {
      if (!stand.total) stand.cluster = layerCluster(layer);
      stand.total += density;
    }
    if (!(density > 0)) { skipped.push({ layer: layer.id, reason: "zero density" }); continue; }
    placing.push({ layer, foliageType: layer.foliageType, density, multiplier, stand, start, end: stand?.total ?? 0 });
  }
  const scaled = (cluster: FoliageClusterParams, gain: number) => {
    if (gain === 1) return cluster;
    const spacing = cluster.spacing / Math.sqrt(gain);
    return { ...cluster, spacing, radius: Math.min(cluster.radius, spacing / 2) };
  };
  for (const { layer, foliageType, density, multiplier, stand, start, end } of placing) {
    const attachToStand = layer.attachToStand?.trim();
    const name = attachToStand ? undefined : layer.stand?.trim();
    const { slope, noise } = layer;
    let grid: Pick<FoliageRuleParams, "density" | "seed" | "stand" | "cluster">;
    if (stand) {
      const from = start / stand.total, limit = Math.min(1, end / stand.total);
      // Keep the exact original boundary for a full share.
      const to = stand.centres && multiplier < stand.gain
        ? Math.min(limit, from + layer.density / stand.total * multiplier / stand.gain) : limit;
      grid = {
        density: stand.total,
        seed: lakeEcosystemLayerSeed(ecosystem.seed, id, `stand:${name}`),
        stand: { from, to, patch: 0 },
        ...(stand.cluster ? { cluster: { ...scaled(stand.cluster, stand.gain), oneSpecies: true } } : {}),
      };
    } else {
      const cluster = attachToStand ? undefined : layerCluster(layer);
      grid = { density, seed: lakeEcosystemLayerSeed(ecosystem.seed, id, layer.id), ...(cluster ? { cluster } : {}) };
      if (cluster?.centre && multiplier !== 1) {
        const gain = Math.max(1, multiplier);
        grid = { ...grid, cluster: scaled(cluster, gain), stand: { from: 0, to: multiplier / gain, patch: 0 } };
      }
    }
    const avoidPaint = layer.avoidPaint?.map((id) => id.trim()).filter(Boolean);
    const onPaint = layer.onPaint?.trim() ?? "";
    const painted = placementMask(layer.id);
    const rule: FoliageRuleParams = {
      layerId: onPaint,
      minWeight: onPaint ? layer.onPaintWeight ?? 0.5 : 0,
      ...grid,
      water: lakeEcosystemWaterBand(id, zones[layer.zone], layer),
      ...(painted ? { lakeMask: painted } : {}),
      ...(slope.min > 0 ? { slopeMin: slope.min } : {}),
      ...(slope.max < 90 ? { slopeMax: slope.max } : {}),
      ...(slope.falloff > 0 ? { slopeFalloff: slope.falloff } : {}),
      ...(noise.amount > 0 ? { noiseAmount: noise.amount, noiseScale: noise.scale } : {}),
      ...(layer.edgeScale < 1 ? { edgeScale: layer.edgeScale } : {}),
      ...(avoidPaint?.length ? { avoidPaint } : {}),
      ...(layer.restOnEnds ? { restOnEnds: true } : {}),
    };
    const requested = layer.around?.layer.trim();
    // Around names one representative, but resolves against the entire surviving stand.
    const around = requested && (omittedAnchors.get(requested)?.anchor ?? requested);
    rules.push({
      id: `${prefix}:${id}/${layer.id}`, layer: layer.id, category: prefix === "river" ? "" : layer.category, zone: layer.zone, foliageType, rule,
      ...(name ? { stand: name } : {}),
      ...(attachToStand ? { attachToStand } : {}),
      ...(around && !attachToStand ? { around: { layer: around, inner: Math.max(0, layer.around!.inner), outer: Math.max(0, layer.around!.outer),
        ...(layer.around!.side && layer.around!.side !== "all" ? { side: layer.around!.side } : {}) } } : {}),
      ...(layer.keepClear && rule.cluster?.centre ? { keepClear: true } : {}),
    });
  }
  return { rules, skipped };
}

/**
 * Gives each rule that grows round a `centre` layer (PLE-03) its anchor: that layer's rule and the type it
 * places, so the rule can work the anchors out for itself. A rule whose anchor layer is missing, places
 * nothing or is not one per cluster is dropped (it would otherwise grow everywhere).
 *
 * A One per Cluster rule may itself keep out of another (PLE-06b: shore cobbles out of the boulders). Those are
 * resolved first, against the plain rules; every other rule then grows round the resolved ones, so gravel does
 * not grow round a cobble that was kept out.
 *
 * Every rule also stays out of the Keep Clear layers written before it (their own stand excepted), whatever it
 * grows round.
 */
export function resolveLakeEcosystemAround(
  rules: readonly LakeEcosystemRule[], typeOf: (foliageType: string) => FoliageTypeParams | null,
): LakeEcosystemCompiled {
  const centres = resolveAround(rules.filter((rule) => rule.rule.cluster?.centre), rules, typeOf);
  const byId = new Map<string, LakeEcosystemRule>();
  const solids = centres.rules.filter(rule => rule.keepClear);
  const defaultOrder = rules.map(rule => rule.layer);
  const resolving = new Set<string>();
  const clearOf = (rule: LakeEcosystemRule): LakeEcosystemRule => {
    const done = byId.get(rule.id);
    if (done) return done;
    const order = rule.order ?? defaultOrder, index = order.indexOf(rule.layer);
    resolving.add(rule.id);
    const clear = solids.flatMap(solid => {
      const before = order.indexOf(solid.layer);
      // Profiles can disagree about order. Never build a recursive anchor graph.
      if (before < 0 || before >= index || resolving.has(solid.id) || (solid.stand && solid.stand === rule.stand)) return [];
      const type = typeOf(solid.foliageType);
      return type ? [{ rule: clearOf(solid).rule, type }] : [];
    });
    resolving.delete(rule.id);
    const result = clear.length ? { ...rule, rule: { ...rule.rule, clear } } : rule;
    byId.set(rule.id, result);
    return result;
  };
  for (const rule of centres.rules) clearOf(rule);
  const kept = rules.flatMap((rule) => !rule.rule.cluster?.centre ? [rule] : byId.get(rule.id) ?? []);
  const others = resolveAround(rules.filter((rule) => !rule.rule.cluster?.centre), kept, typeOf);
  for (const rule of others.rules) clearOf(rule);
  const resolved = rules.flatMap(rule => byId.get(rule.id) ?? []);
  return { rules: resolved, skipped: [...centres.skipped, ...others.skipped] };
}

function resolveAround(
  rules: readonly LakeEcosystemRule[], anchorsFrom: readonly LakeEcosystemRule[], typeOf: (foliageType: string) => FoliageTypeParams | null,
): LakeEcosystemCompiled {
  const resolved: LakeEcosystemRule[] = [], skipped: { layer: string; reason: string }[] = [];
  for (const rule of rules) {
    if (rule.attachToStand) {
      const anchors = anchorsFrom.flatMap((member) => {
        if (member.rule.water?.reach?.own !== rule.rule.water?.reach?.own) return [];
        if (member.stand !== rule.attachToStand || !member.rule.cluster?.centre || member.rule.water?.anchor === "surface") return [];
        const type = typeOf(member.foliageType);
        return type ? [{ rule: member.rule, type }] : [];
      });
      if (anchors.length) resolved.push({ ...rule, rule: { ...rule.rule, attached: anchors } });
      else skipped.push({ layer: rule.layer, reason: `attached stand ${rule.attachToStand} has no ground centres` });
      continue;
    }
    if (!rule.around) { resolved.push(rule); continue; }
    const members = anchorMembers(rule, rule.around.layer, anchorsFrom);
    const anchors = members.flatMap((member) => {
      const type = typeOf(member.foliageType);
      return type ? [{ rule: member.rule, type }] : [];
    });
    const { inner, side } = rule.around;
    // A One per Cluster rule only keeps out: a reach does not apply to its centres.
    const outer = rule.rule.cluster?.centre ? 0 : rule.around.outer;
    if (anchors.length === 0) {
      // Nothing to keep out of: a layer that only keeps out grows as it is; one that grows round the rocks does not.
      const { around: _around, ...plain } = rule;
      if (!(outer > inner)) resolved.push(plain);
      else skipped.push({ layer: rule.layer, reason: `around layer ${rule.around.layer} is not a placed One per Cluster layer` });
      continue;
    }
    resolved.push({ ...rule, rule: { ...rule.rule, around: { anchors, inner, outer: outer > inner ? outer : 0, ...(side && outer > inner ? { side } : {}) } } });
  }
  return { rules: resolved, skipped };
}

function anchorMembers(rule: LakeEcosystemRule, requested: string, rules: readonly LakeEcosystemRule[]) {
  if (rule.rule.water?.reach) {
    // Each variant can have a different stand and seed for the same anchor layer.
    if (requested === rule.layer) return [];
    return rules.filter(other => other.rule.cluster?.centre &&
      (other.layer === requested || other.standLayers?.includes(requested)));
  }
  const anchor = rules.find(other => other.layer === requested && other !== rule);
  if (!anchor?.rule.cluster?.centre) return [];
  return anchor.rule.stand
    ? rules.filter(other => other.rule.cluster?.centre && other.rule.stand && other.rule.seed === anchor.rule.seed)
    : rule.rule.riverLocks ? rules.filter(other => other.layer === requested && other.rule.cluster?.centre) : [anchor];
}

/** Grows only round a One per Cluster layer of the same category. */
function followsAnchor(layer: LakeEcosystemLayerInput<string>, layers: readonly LakeEcosystemLayerInput<string>[]): boolean {
  const { around } = layer, id = around?.layer.trim();
  if (!id || !(around!.outer > around!.inner) || layerCluster(layer)?.centre) return false;
  const anchor = layers.find((other) => other.id === id);
  return !!anchor && anchor !== layer && anchor.category === layer.category && !!layerCluster(anchor)?.centre;
}

function layerCluster({ cluster }: LakeEcosystemLayerInput<string>): FoliageClusterParams | undefined {
  if (!(cluster.enabled && cluster.spacing > 0 && cluster.radius > 0)) return undefined;
  const packing = cluster.centre && (cluster.packing ?? 0) > 0 ? cluster.packing! : 0;
  return {
    spacing: cluster.spacing, radius: Math.min(cluster.radius, cluster.spacing / 2),
    ...(cluster.centre ? { centre: true } : {}), ...(packing > 0 ? { packing } : {}),
  };
}
