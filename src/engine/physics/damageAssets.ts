import {
  normalizeAssetDeformable,
  type AssetDeformableDef,
  type AssetDeformableWear,
  type DeformablePartDetach,
  type DeformablePartZone,
} from "./deformable/deformableTypes.ts";
import {
  normalizeAssetFracture,
  type AssetFractureDef,
  type FractureGrainAxis,
  type FracturePattern,
  type FractureSupportDef,
} from "./fracture/fractureTypes.ts";

// These are the schema's field values without a dependency on the feature.
export interface FractureAssetValues {
  model: string | null;
  enabled: boolean;
  seed: number;
  cellCount: number;
  pattern: FracturePattern;
  grainAxis: FractureGrainAxis;
  grainStretch: number;
  density: number;
  interiorMaterial: string | null;
  interiorUvScale: number;
  breakImpulse: number;
  damageToBreak: number;
  chunkLifetime: number;
  maxActiveChunks: number;
  breakEffect: string | null;
  breakSound: string | null;
  crumbleBelow: number;
  crumbleEffect: string | null;
  maxSeparation: number;
  support: FractureSupportDef;
}

export interface DeformableAssetValues {
  model: string | null;
  enabled: boolean;
  dentImpulse: number;
  fullImpulse: number;
  radius: number;
  maxDepth: number;
  plasticity: number;
  maxDents: number;
  parts: {
    id: string;
    nodes: string[];
    zone: DeformablePartZone;
    detach: DeformablePartDetach & { enabled: boolean };
    alsoDents: string[];
  }[];
  wear: AssetDeformableWear & { enabled: boolean };
}

export function fractureDefFromAsset(values: FractureAssetValues): AssetFractureDef {
  // The normalizer accepts this shape and supplies the legacy version and source.
  return normalizeAssetFracture({
    enabled: values.enabled,
    seed: values.seed,
    cellCount: values.cellCount,
    pattern: values.pattern,
    grainAxis: values.grainAxis,
    grainStretch: values.grainStretch,
    density: values.density,
    interiorMaterialId: values.interiorMaterial,
    interiorUvScale: values.interiorUvScale,
    breakImpulse: values.breakImpulse,
    damageToBreak: values.damageToBreak === 0 ? null : values.damageToBreak,
    chunkLifetime: values.chunkLifetime,
    maxActiveChunks: values.maxActiveChunks,
    breakEffect: values.breakEffect,
    breakSound: values.breakSound,
    crumbleBelow: values.crumbleBelow,
    crumbleEffect: values.crumbleEffect,
    maxSeparation: values.maxSeparation,
    support: values.support,
    sourceHash: null,
  })!;
}

export function deformableDefFromAsset(values: DeformableAssetValues): AssetDeformableDef {
  const { enabled: wearEnabled, depth, color, roughness, materials } = values.wear;
  // The normalizer supplies the legacy version, mode and collision policy.
  return normalizeAssetDeformable({
    enabled: values.enabled,
    dentImpulse: values.dentImpulse,
    fullImpulse: values.fullImpulse,
    radius: values.radius,
    maxDepth: values.maxDepth,
    plasticity: values.plasticity,
    maxDents: values.maxDents,
    parts: values.parts.map(({ id, nodes, zone, detach, alsoDents }) => ({
      id,
      nodes,
      zone,
      ...(detach.enabled ? { detach: { impulse: detach.impulse, massKg: detach.massKg, kick: detach.kick } } : {}),
      ...(alsoDents.length > 0 ? { alsoDents } : {}),
    })),
    ...(wearEnabled && materials.length > 0 ? { wear: { depth, color, roughness, materials } } : {}),
  })!;
}
