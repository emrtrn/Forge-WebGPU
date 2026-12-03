import type { AssetId } from "../../core/index.ts";
import type { DeformableAssetValues, FractureAssetValues } from "../physics/damageAssets.ts";
import { DEFORMABLE_DETACH_DEFAULTS, normalizeAssetDeformable } from "../physics/deformable/deformableTypes.ts";
import { normalizeAssetFracture } from "../physics/fracture/fractureTypes.ts";

export interface DamageSidecarRefs {
  /** The model the sidecar belongs to. */
  readonly model: AssetId;
  /** Resolves a Forge manifest id to an asset GUID. */
  readonly asset: (forgeId: string) => AssetId | null;
  /** Unresolved references and dropped values for the importer's report. */
  readonly report?: (message: string) => void;
}

function resolveRef(refs: DamageSidecarRefs, field: string, forgeId: string | null): AssetId | null {
  if (forgeId === null) return null;
  const asset = refs.asset(forgeId);
  if (asset === null) refs.report?.(`Fracture ${field}: unresolved Forge asset "${forgeId}".`);
  return asset;
}

/** Returns null when Forge's normalizer rejects the sidecar. */
export function fractureAssetFromForge(sidecar: unknown, refs: DamageSidecarRefs): FractureAssetValues | null {
  const def = normalizeAssetFracture(sidecar);
  if (def === null) return null;
  if (def.sourceHash !== null) refs.report?.(`Fracture sourceHash: dropped Forge bake hash "${def.sourceHash}".`);
  return {
    model: refs.model,
    enabled: def.enabled,
    seed: def.seed,
    cellCount: def.cellCount,
    pattern: def.pattern,
    grainAxis: def.grainAxis,
    grainStretch: def.grainStretch,
    density: def.density,
    interiorMaterial: resolveRef(refs, "interiorMaterial", def.interiorMaterialId),
    interiorUvScale: def.interiorUvScale,
    breakImpulse: def.breakImpulse,
    damageToBreak: def.damageToBreak ?? 0,
    chunkLifetime: def.chunkLifetime,
    maxActiveChunks: def.maxActiveChunks,
    breakEffect: resolveRef(refs, "breakEffect", def.breakEffect),
    breakSound: resolveRef(refs, "breakSound", def.breakSound),
    crumbleBelow: def.crumbleBelow,
    crumbleEffect: resolveRef(refs, "crumbleEffect", def.crumbleEffect),
    maxSeparation: def.maxSeparation,
    support: def.support,
  };
}

/** Returns null when Forge's normalizer rejects the sidecar. */
export function deformableAssetFromForge(sidecar: unknown, refs: DamageSidecarRefs): DeformableAssetValues | null {
  const def = normalizeAssetDeformable(sidecar);
  if (def === null) return null;
  return {
    model: refs.model,
    enabled: def.enabled,
    dentImpulse: def.dentImpulse,
    fullImpulse: def.fullImpulse,
    radius: def.radius,
    maxDepth: def.maxDepth,
    plasticity: def.plasticity,
    maxDents: def.maxDents,
    parts: (def.parts ?? []).map(({ id, nodes, zone, detach, alsoDents }) => ({
      id,
      nodes,
      zone,
      detach: { enabled: detach !== undefined, ...(detach ?? DEFORMABLE_DETACH_DEFAULTS) },
      alsoDents: alsoDents ?? [],
    })),
    // Keep the off block's values aligned with the feature's authoring defaults.
    wear: def.wear
      ? { enabled: true, ...def.wear }
      : { enabled: false, depth: 0.05, color: [0.17, 0.165, 0.16], roughness: 0.7, materials: [] },
  };
}
