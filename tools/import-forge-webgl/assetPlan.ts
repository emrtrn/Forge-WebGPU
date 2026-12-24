// Which Forge WebGL assets an import brings and how (plan 2b importer, user
// decisions 2026-11-12).
//
// From seed asset ids (the models the levels place, the materials of their
// terrain layers, any asset asked for), the plan follows Forge's chain
// foliage type -> model -> `<model>.materials.json` slots -> material ->
// textures. Three Forge types become binary assets (`forge.model`,
// `forge.texture`, `forge.sound`), materials and foliage types JSON assets
// (`forge.material`, phase 3 step 4; `forge.foliageType`, phase 5c), an actor
// script an actor class; every other
// type is reported with the phase that brings it, the K12 types are skipped
// and listed, and the licence decides through the provenance table
// (`provenance.ts`; a JSON asset carries no licence, its textures do).

import type { ForgeManifestAsset, ForgeSource } from "./forgeSource.ts";
import { provenanceOf, type Provenance } from "./provenance.ts";

export type BinaryTarget = "forge.model" | "forge.texture" | "forge.sound";
export type ImportTarget = BinaryTarget | "forge.material" | "forge.foliageType" | "forge.actorClass";

/** Forge manifest types: the asset type they become now, or the phase that brings them. */
export const FORGE_ASSET_TYPES: Readonly<Record<string, { readonly type: ImportTarget } | { readonly phase: string }>> = {
  staticMesh: { type: "forge.model" },
  texture: { type: "forge.texture" },
  sound: { type: "forge.sound" },
  material: { type: "forge.material" },
  foliageType: { type: "forge.foliageType" },
  effect: { phase: "6" },
  skeletalMesh: { type: "forge.model" },
  animation: { phase: "6" },
  vehicle: { phase: "6" },
  prefab: { type: "forge.actorClass" },
  ui: { phase: "6" },
  level: { phase: "level (--level)" },
  aiQuery: { phase: "- (K12)" },
  behaviorTree: { phase: "- (K12)" },
  blackboard: { phase: "- (K12)" },
  stateTree: { phase: "- (K12)" },
  conversation: { phase: "- (K12)" },
  dialogueLine: { phase: "- (K12)" },
  dialogueVoice: { phase: "- (K12)" },
  soundCue: { phase: "- (K12)" },
};

/** Forge model sidecars that become their own JSON assets. */
export const DAMAGE_MODEL_SIDECARS = {
  ".fracture.json": "forge.fracture",
  ".deformable.json": "forge.deformable",
} as const;

/** Forge model sidecars: the phase that converts each; `converted` for those converted now. */
export const MODEL_SIDECAR_PHASES: Readonly<Record<string, string>> = {
  ".materials.json": "converted",
  ".uvw.json": "converted",
  ".vertexcolors.json": "converted",
  ".collision.json": "converted",
  ".skeleton.json": "converted",
  ".fracture.json": "converted",
  ".deformable.json": "converted",
};

export const CONVERTED_MODEL_SIDECARS = Object.keys(MODEL_SIDECAR_PHASES).filter((suffix) => MODEL_SIDECAR_PHASES[suffix] === "converted");

export interface PlannedAsset {
  readonly asset: ForgeManifestAsset;
  readonly type: ImportTarget;
  readonly provenance: Provenance;
  readonly rule: string;
}

export interface AssetPlan {
  /** Assets to import, by Forge id. */
  readonly imported: Map<string, PlannedAsset>;
  /** Assets of a type a later phase brings, by Forge id: the phase. */
  readonly deferred: Map<string, { readonly asset: ForgeManifestAsset; readonly phase: string }>;
  /** Assets the provenance table refuses (Kenney / Quaternius), by Forge id. */
  readonly excluded: Map<string, { readonly asset: ForgeManifestAsset; readonly reason: string }>;
  /** Ids a level or material names that the manifest does not list. */
  readonly unknownIds: Set<string>;
  /** Model sidecars seen, by suffix: how many. */
  readonly sidecars: Map<string, number>;
}

export const modelBase = (path: string): string => path.replace(/\.(glb|gltf)$/i, "");

/** Texture ids a Forge material names: every string under a key ending in `Texture`, nested layers too. */
export function materialTextureIds(material: unknown): string[] {
  const ids: string[] = [];
  const visit = (value: unknown): void => {
    if (Array.isArray(value)) value.forEach(visit);
    else if (value !== null && typeof value === "object") {
      for (const [key, child] of Object.entries(value)) {
        if (/Texture$/.test(key) && typeof child === "string" && child !== "") ids.push(child);
        else visit(child);
      }
    }
  };
  visit(material);
  return ids;
}

export async function planAssets(source: ForgeSource, seeds: Iterable<string>): Promise<AssetPlan> {
  const plan: AssetPlan = {
    imported: new Map(), deferred: new Map(), excluded: new Map(), unknownIds: new Set(), sidecars: new Map(),
  };
  const seen = new Set<string>();
  const queue = [...seeds];
  while (queue.length > 0) {
    const id = queue.shift()!;
    if (seen.has(id)) continue;
    seen.add(id);
    const asset = source.assets.get(id);
    if (!asset) {
      plan.unknownIds.add(id);
      continue;
    }
    const decision = provenanceOf(asset);
    if (decision.kind === "excluded") {
      plan.excluded.set(id, { asset, reason: decision.reason });
      continue;
    }
    const target = FORGE_ASSET_TYPES[asset.assetType] ?? { phase: "?" };
    if ("phase" in target) {
      plan.deferred.set(id, { asset, phase: target.phase });
      continue;
    }
    plan.imported.set(id, { asset, type: target.type, provenance: decision.provenance, rule: decision.rule });
    // A material brings the textures it names.
    if (target.type === "forge.material" && await source.exists(asset.path)) {
      queue.push(...materialTextureIds(await source.readJson(asset.path)));
    }
    // A foliage type brings its model.
    if (target.type === "forge.foliageType" && await source.exists(asset.path)) {
      const type = (await source.readJson(asset.path)) as { meshAssetId?: unknown };
      if (typeof type.meshAssetId === "string" && type.meshAssetId !== "") queue.push(type.meshAssetId);
    }
    // An actor brings the models its components show.
    if (target.type === "forge.actorClass" && await source.exists(asset.path)) {
      const { components } = (await source.readJson(asset.path)) as { components?: unknown };
      for (const component of (Array.isArray(components) ? components : []) as { props?: { assetId?: unknown } }[]) {
        if (typeof component?.props?.assetId === "string" && component.props.assetId !== "") queue.push(component.props.assetId);
      }
    }
    if (target.type !== "forge.model") continue;
    for (const suffix of Object.keys(MODEL_SIDECAR_PHASES)) {
      const sidecar = `${modelBase(asset.path)}${suffix}`;
      if (!(await source.exists(sidecar))) continue;
      plan.sidecars.set(suffix, (plan.sidecars.get(suffix) ?? 0) + 1);
      if (suffix !== ".materials.json") continue;
      const slots = (await source.readJson(sidecar)) as { slots?: unknown };
      for (const slot of Array.isArray(slots.slots) ? slots.slots : []) if (typeof slot === "string" && slot !== "") queue.push(slot);
    }
  }
  return plan;
}
