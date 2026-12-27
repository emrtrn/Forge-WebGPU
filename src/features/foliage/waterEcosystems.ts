// The ecosystems a water body can carry, as the foliage binding grows them: lakes (PLE-01) and rivers (PRE-13a).
// One entry says which component and profile it reads, how the layers compile to foliage rules and where the
// body's water comes from; everything after that (ring, workers, batches, collision) is the same for both.
import { normalizeJsonAsset, parseComponentTypeTag, type ActorId, type Services, type WorldActor } from "../../core/index.ts";
import type { FoliageRingBounds } from "../../engine/world/foliageRing.ts";
import type { FoliageWaterSource } from "../../engine/foliage/proceduralFoliage.ts";
import type { FoliageTypeParams } from "../../engine/foliage/foliageTypeParams.ts";
import type { RiverLockSources } from "../../engine/water/ecosystem/riverLocks.ts";
import { lakeEcosystemRules, resolveLakeEcosystemAround, type LakeEcosystemCompiled } from "../../engine/water/ecosystem/lakeEcosystemRules.ts";
import { lakeShapes } from "../../engine/water/ecosystem/lakeShapes.ts";
import { capDepthBand, lakeVisibleDepth, SUBMERGED_TOP_MARGIN, SUBMERGED_VISIBILITY, type LakeClarity } from "../../engine/water/ecosystem/lakeSubmerged.ts";
import { riverEcosystemRules, type RiverEcosystemLayerInput } from "../../engine/water/ecosystem/riverEcosystemRules.ts";
import { resolveRiverReaches, type RiverReachProblem } from "../../engine/water/ecosystem/riverReaches.ts";
import { riverSetBounds, type RiverHabitatSet } from "../../engine/water/ecosystem/riverHabitatSet.ts";
import { riverShapes } from "../../engine/water/ecosystem/riverShapes.ts";
import { limitRiverFloating } from "../../engine/water/ecosystem/riverSurfaceCover.ts";
import {
  LakeEcosystem, LakeEcosystemProfileAssetType, RiverEcosystem, RiverEcosystemProfileAssetType, RiverReachProblemsKey,
  type LakeEcosystemData, type LakeEcosystemProfileData, type RiverEcosystemData, type RiverEcosystemProfileData,
} from "../water/schema.ts";

export type WaterEcosystemData = LakeEcosystemData | RiverEcosystemData;

/** A read profile, ready to compile with the component's values. */
export interface WaterEcosystemProfile {
  /** Every foliage type its layers name. */
  readonly foliageTypes: readonly string[];
  /** Open Water (PLE-04): the share of the surface its floating layers leave free. */
  readonly openWater: number;
  /** Submerged Visibility (PLE-05): the bed's light share where the submerged zone ends. */
  readonly submergedVisibility: number;
  readonly riverLayers?: readonly RiverEcosystemLayerInput[];
  readonly requiresIsland?: boolean;
  readonly openWaterByProfile?: ReadonlyMap<string, number>;
  rules(body: ActorId, data: WaterEcosystemData, water?: FoliageWaterSource, typeOf?: RiverLockSources["typeOf"]):
    LakeEcosystemCompiled & { problems?: RiverReachProblem[]; lockProblems?: RiverReachProblem[] };
}

function ecosystemProfiles(data: WaterEcosystemData): string[] {
  const ids = new Set<string>();
  if (data.profile) ids.add(data.profile);
  if ("reaches" in data) {
    for (const reach of data.reaches) if (reach.enabled && reach.profile) ids.add(reach.profile);
  }
  return [...ids].sort();
}

export function profilesChanged(a: WaterEcosystemData, b: WaterEcosystemData): boolean {
  return a.profile !== b.profile || JSON.stringify(ecosystemProfiles(a)) !== JSON.stringify(ecosystemProfiles(b));
}

export function lockTypes(data: WaterEcosystemData) {
  return "locks" in data ? data.locks.flatMap(lock => lock.foliageType || []) : [];
}

export function riverProblems(services: Services, key = RiverReachProblemsKey) {
  const existing = services.get(key);
  if (existing) return existing;
  const problems = new Map<ActorId, readonly RiverReachProblem[]>();
  services.provide(key, problems);
  return problems;
}

export async function loadWaterProfile(
  kind: WaterEcosystemKind, data: WaterEcosystemData, read: (id: string) => Promise<unknown>, warn: (message: string) => void,
): Promise<WaterEcosystemProfile | null> {
  const ids = ecosystemProfiles(data), profiles = new Map<string, WaterEcosystemProfile>();
  await Promise.all(ids.map(async id => {
    try {
      const profile = kind.profile(await read(id));
      if (!profile) throw new Error("invalid profile");
      profiles.set(id, profile);
    } catch (error) {
      warn(`forge render: ${kind.label} profile ${id} not read: ${String(error)}`);
    }
  }));
  const main = data.profile && profiles.get(data.profile);
  if (!main?.riverLayers) return main ?? null;
  const layers = main.riverLayers;
  const byProfile = new Map<string, readonly RiverEcosystemLayerInput[]>();
  for (const [id, profile] of profiles) if (profile.riverLayers) byProfile.set(id, profile.riverLayers);
  return {
    ...main,
    openWaterByProfile: new Map([...profiles].map(([id, profile]) => [id, profile.openWater])),
    foliageTypes: ids.flatMap(id => profiles.get(id)?.foliageTypes ?? []),
    rules(body, current, water, typeOf) {
      if (!("reaches" in current)) return main.rules(body, current);
      const habitat = water && isRiverWater(water) ? water : undefined;
      const inactive = !!main.requiresIsland && !habitat?.islands?.length;
      const sources = typeOf && { water: habitat, typeOf, inactive };
      const compile = (spans: ReturnType<typeof resolveRiverReaches>["spans"]) => {
        const result = riverEcosystemRules(body, current, inactive ? [] : layers, spans, byProfile, sources);
        if (inactive && habitat) result.skipped.push({ layer: "profile", reason: "no river island" });
        return result;
      };
      if (!habitat || !current.reaches.length) return compile([]);
      const problems: RiverReachProblem[] = [];
      const active = current.reaches.filter(reach => {
        if (!reach.enabled) return false;
        if (!reach.profile || byProfile.has(reach.profile)) return true;
        problems.push({ id: reach.id, reason: `missing profile ${reach.profile}` });
        return false;
      });
      const result = resolveRiverReaches(habitat, active, current.reachBlend);
      const spans = result.spans.filter(span => {
        const id = active.find(r => r.id === span.id)?.profile;
        if (!id || !profiles.get(id)?.requiresIsland) return true;
        if (habitat.islands?.some(island => island.chain === span.chain && island.sections.some(s =>
          s.arc >= span.from && s.arc < span.to && (!span.side || (s.lateral >= 0 ? 1 : -1) === span.side)))) return true;
        problems.push({ id: span.id, reason: "no river island" });
        return false;
      });
      return { ...compile(spans), problems: [...problems, ...result.problems] };
    },
  };
}

/** Even without a readable profile a river can still grow its locks. */
export function compileWaterRules(body: ActorId, data: WaterEcosystemData, profile: WaterEcosystemProfile | null,
  water: FoliageWaterSource | undefined,
  typeOf: (id: string) => (FoliageTypeParams & { underwaterHeight?: number }) | null,
  clarity?: LakeClarity) {
  const compiled: ReturnType<WaterEcosystemProfile["rules"]> = profile?.rules(body, data, water, typeOf)
    ?? ("locks" in data ? riverEcosystemRules(body, data, [], [], undefined,
      { water: water && isRiverWater(water) ? water : undefined, typeOf }) : { rules: [], skipped: [] });
  // PRE-11c. The inland water column is shared with lakes. Allow for the
  // tallest tip above the bed, except where even a pressed tip is lost.
  const hidden: typeof compiled.skipped = [];
  const visible = clarity && "reaches" in data ? lakeVisibleDepth(clarity) : Infinity;
  const candidates = Number.isFinite(visible) ? compiled.rules.flatMap(entry => {
    const w = entry.rule.water;
    if (!w?.depth || w.anchor === "surface" || w.streamHeight || entry.rule.fixed) return [entry];
    const type = typeOf(entry.foliageType);
    if (!type?.underwaterHeight) return [entry];
    const limit = visible <= SUBMERGED_TOP_MARGIN ? 0 : visible + type.underwaterHeight * type.scaleMax[1];
    const depth = capDepthBand(w.depth, limit);
    if (depth) return [depth === w.depth ? entry : { ...entry, rule: { ...entry.rule, water: { ...w, depth } } }];
    hidden.push({ layer: entry.layer, reason: "below river visibility" });
    return [];
  }) : compiled.rules;
  const resolved = resolveLakeEcosystemAround(candidates, typeOf);
  let rules = resolved.rules;
  if (water && isRiverWater(water) && "reaches" in data && rules.some(e => e.rule.water?.anchor === "surface")) {
    const open = profile?.openWater ?? 0.65;
    const byReach = rules[0]?.rule.water?.reach?.spans.map(span => {
      const id = data.reaches.find(r => r.id === span.id)?.profile;
      return id ? profile?.openWaterByProfile?.get(id) ?? open : open;
    });
    rules = limitRiverFloating(rules, water, typeOf, open, byReach);
  }
  return { ...compiled, rules, skipped: [...compiled.skipped, ...hidden, ...resolved.skipped] };
}

export interface WaterEcosystemKind {
  /** For messages. */
  readonly label: string;
  component(actor: WorldActor): WaterEcosystemData | null;
  profile(raw: unknown): WaterEcosystemProfile | null;
  /** The body's shape now; null while it has no water. */
  shape(body: ActorId): { readonly version: number; readonly terrain: ActorId } | null;
  /** Called after any body's shape is set or removed; returns the unsubscribe. */
  subscribe(listener: () => void): () => void;
  /** The water the rules read, built off the frame for the body's current shape. */
  water(body: ActorId): Promise<FoliageWaterSource>;
}

export function componentNamed<T>(actor: WorldActor, name: string): T | null {
  for (const component of Object.values(actor.components)) {
    if (parseComponentTypeTag(component.type)?.name === name) return component as unknown as T;
  }
  return null;
}

/** A layer with its foliage type's GUID, or null when none is set. */
function withType<L extends { readonly foliageType: unknown }>(layer: L) {
  return { ...layer, foliageType: typeof layer.foliageType === "string" && layer.foliageType ? layer.foliageType : null };
}

export function waterEcosystemKinds(services: Services): readonly WaterEcosystemKind[] {
  const lakes = lakeShapes(services), rivers = riverShapes(services);
  return [{
    label: "lake ecosystem",
    component: (actor) => componentNamed<LakeEcosystemData>(actor, LakeEcosystem.name),
    profile(raw) {
      const read = normalizeJsonAsset(LakeEcosystemProfileAssetType, raw, { strict: false }).value as unknown as LakeEcosystemProfileData | null;
      if (!read) return null;
      const layers = read.layers.map(withType);
      return {
        foliageTypes: layers.flatMap(({ foliageType }) => foliageType ?? []),
        openWater: read.openWater ?? 1, submergedVisibility: read.submergedVisibility ?? SUBMERGED_VISIBILITY,
        rules: (body, data) => lakeEcosystemRules(body, data as LakeEcosystemData, layers),
      };
    },
    shape: (body) => lakes.get(body),
    subscribe: (listener) => lakes.subscribe(listener),
    water: (body) => lakes.field(lakes.get(body)!),
  }, {
    label: "river ecosystem",
    component: (actor) => componentNamed<RiverEcosystemData>(actor, RiverEcosystem.name),
    profile(raw) {
      const read = normalizeJsonAsset(RiverEcosystemProfileAssetType, raw, { strict: false }).value as unknown as RiverEcosystemProfileData | null;
      if (!read) return null;
      const layers = read.layers.map(withType);
      return {
        foliageTypes: layers.flatMap(({ foliageType }) => foliageType ?? []),
        openWater: read.openWater, submergedVisibility: SUBMERGED_VISIBILITY, riverLayers: layers,
        requiresIsland: read.requiresIsland,
        rules: (body, data, water) => read.requiresIsland && !(water && isRiverWater(water) && water.islands?.length)
          ? { rules: [], skipped: [{ layer: "profile", reason: "no river island" }] }
          : riverEcosystemRules(body, data as RiverEcosystemData, layers),
      };
    },
    shape: (body) => rivers.get(body),
    subscribe: (listener) => rivers.subscribe(listener),
    water: (body) => rivers.derived(rivers.get(body)!),
  }];
}

export function isRiverWater(water: FoliageWaterSource): water is RiverHabitatSet {
  return "kind" in water;
}

/** The ground the body's water data covers: its ecosystem grows nowhere else. */
export function waterArea(water: FoliageWaterSource | undefined): FoliageRingBounds | undefined {
  if (!water) return undefined;
  if (isRiverWater(water)) return riverSetBounds(water) ?? undefined;
  const { min: [minX, minZ], nx, nz, spacing } = water;
  return { minX, maxX: minX + nx * spacing, minZ, maxZ: minZ + nz * spacing };
}
