// A world's typed view of the host's resource cache (architecture A6, §4.9).
// Bindings ask for what they draw by asset GUID or procedural recipe; the
// counts go to the world's owner, and `releaseAll` runs when the world goes.

import type { AnimationClip, BufferGeometry, Material, Object3D, Texture } from "three/webgpu";
import type { JsonObject } from "../../core/index.ts";
import type { ModelSocket } from "../../core/assets/modelSockets.ts";
import type { ModelAnimationEvent } from "../../core/assets/modelAnimationEvents.ts";
import type { MaterialContributions } from "../materials/contributions.ts";
import { createShapeMaterial } from "../materials/shapeMaterial.ts";
import { resourceKey, type ResourceCache, type ResourceOwner } from "./resourceCache.ts";
import { createShapeGeometry, type ShapePrimitive } from "./shapes.ts";
import type { SurfaceMaterials } from "./surfaceMaterials.ts";
import type { TerrainData, TerrainSource } from "./terrains.ts";
import type { TextureSource } from "./textures.ts";

/** A loaded model: placements clone `scene` (geometry and materials are shared). */
export interface ModelTemplate {
  readonly scene: Object3D;
  /** The GLB's unique materials in traversal order: slot i (`modelMaterialSlots`). */
  readonly slots: readonly Material[];
  /** The model's default material per slot (`forge.model` `materials`); null keeps the GLB's. */
  readonly slotMaterials: readonly (string | null)[];
  readonly animations?: readonly AnimationClip[];
  readonly sockets?: readonly ModelSocket[];
  readonly animationEvents?: readonly ModelAnimationEvent[];
}

/** Loads a model asset by GUID (the host's glTF loader and asset URLs). */
export interface ModelSource {
  importSettings?(guid: string): JsonObject | null;
  load(guid: string): Promise<ModelTemplate>;
}

/** Reads a JSON asset's document by GUID, as stored (the binding normalizes it with its own type). */
export interface JsonAssetSource {
  load(guid: string): Promise<unknown>;
}

export const shapeMaterialKey = (color: string, doubleSided: boolean): string =>
  `shapeMaterial:${color.toLowerCase()}:${doubleSided ? "double" : "single"}`;

export interface WorldResources {
  readonly owner: ResourceOwner;
  /** Synchronous metadata, even before the placement's GLB has loaded. */
  readonly modelSettings?: ModelSource["importSettings"];
  /** Key `model:<guid>`. */
  model(guid: string): Promise<ModelTemplate>;
  /** Key `shape:<primitive>`. */
  shapeGeometry(primitive: ShapePrimitive): Promise<BufferGeometry>;
  /** Key `shapeMaterial:<color>:<sides>`. */
  shapeMaterial(color: string, doubleSided: boolean): Promise<Material>;
  /** A `forge.material` asset with these contributions; key `material:<guid>:<signature>`. */
  material(guid: string, contributions?: MaterialContributions): Promise<Material>;
  /** The key `material(guid, contributions)` counts under, for `release`. */
  materialKey(guid: string, contributions?: MaterialContributions): string;
  /**
   * A `forge.terrain` data document: its definition, far map and layer inputs,
   * every tile or a tile reader when it streams; key `terrain:<guid>`.
   */
  terrain(guid: string): Promise<TerrainData>;
  /** Counts a load outside the cache (a streamed tile) toward readiness (`ResourceCache.track`). */
  track<T>(work: Promise<T>): Promise<T>;
  /** Holds readiness until the returned call (`ResourceCache.busy`). */
  busy(activity?: string): () => void;
  /** A `forge.texture` asset; key `texture:<guid>:<colour space>` (the editor's thumbnails). */
  texture(guid: string, colorSpace: "srgb" | "linear"): Promise<Texture>;
  hasTexture?(guid: string): boolean;
  /** A JSON asset's stored document (a `forge.foliageType`); key `json:<guid>`, evicted when the editor saves it. */
  json(guid: string): Promise<unknown>;
  /** Gives back one use of a key. */
  release(key: string): void;
  releaseAll(): void;
}

export function createWorldResources(
  cache: ResourceCache,
  name: string,
  models: ModelSource,
  materials: SurfaceMaterials | null = null,
  terrains: TerrainSource | null = null,
  textures: TextureSource | null = null,
  jsonAssets: JsonAssetSource | null = null,
): WorldResources {
  const owner = cache.owner(name);
  const materialKey = (guid: string, contributions: MaterialContributions = {}): string =>
    materials ? materials.key(guid, contributions) : resourceKey.material(guid, "none");
  return {
    owner,
    modelSettings: models.importSettings,
    model: (guid) => owner.acquire(resourceKey.model(guid), () => models.load(guid)),
    material: (guid, contributions = {}) =>
      owner.acquire(materialKey(guid, contributions), () =>
        materials ? materials.build(guid, contributions) : Promise.reject(new Error(`forge render: no material source for ${guid}`)),
      ),
    materialKey,
    terrain: (guid) =>
      owner.acquire(resourceKey.terrain(guid), () =>
        terrains ? terrains.load(guid) : Promise.reject(new Error(`forge render: no terrain source for ${guid}`)),
      ),
    texture: (guid, colorSpace) =>
      owner.acquire(resourceKey.texture(guid, colorSpace), () =>
        textures ? textures.load(guid, colorSpace) : Promise.reject(new Error(`forge render: no texture source for ${guid}`)),
      ),
    hasTexture: (guid) => textures !== null && (textures.has?.(guid) ?? true),
    json: (guid) =>
      owner.acquire(resourceKey.json(guid), () =>
        jsonAssets ? jsonAssets.load(guid) : Promise.reject(new Error(`forge render: no JSON asset source for ${guid}`)),
      ),
    shapeGeometry: (primitive) => owner.acquire(resourceKey.shape(primitive), () => createShapeGeometry(primitive)),
    shapeMaterial: (color, doubleSided) =>
      owner.acquire(shapeMaterialKey(color, doubleSided), () => createShapeMaterial(color, doubleSided)),
    track: (work) => cache.track(work),
    busy: (activity) => cache.busy(activity),
    release: (key) => owner.release(key),
    releaseAll: () => owner.releaseAll(),
  };
}
