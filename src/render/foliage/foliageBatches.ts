// Foliage on the GPU-driven path (plan 5c R4 / step 5.4; decision 5: every
// foliage type draws GPU-driven, in the shadow cascades too).
//
// One GPU-driven batch (or member of a family group) per `forge.foliageType`
// in use: LOD 0 its model, LOD
// 1.. its `lods` models (each LOD the model's parts with its slot
// materials), the bounding sphere of LOD 0, Forge's foliage fade (distance
// from the camera to the instance origin, `cullStart` → `cullEnd` × the
// quality's `foliageCullDistanceScale`), LOD starts from the `screenSize`s
// at the template's own size, and its `castShadow`.
//
// Instances arrive by owner: a painted cell (step 7) or a procedural ring
// tile (step 6) sets the instances it contributes to a type and later
// replaces or removes them; the owner never sees handles. A type whose
// models are still loading keeps its owners' instances and adds them when
// its batch exists. Changing the quality only sets the batches' distances.
// The WebGL2 twin comes with the batch (`gpuDriven.ts`), nothing here.
// A type with `sway` sways in the world's wind (`foliageWind.ts`, PG2), every
// view and both paths, through the batch's instance-shading hook.
// A family type can also pick up its root colour from the world's terrain cache.

import { Box3, Sphere, type Object3D, type Texture } from "three/webgpu";
import { foliageFadeWindow, lodStartsOfScreenSizes, NO_CULL_DISTANCE } from "../../engine/world/instanceCulling.ts";
import type { GpuDrivenDrawing } from "../gpu/gpuDriven.ts";
import type { GpuBatchPart, GpuDrivenBatch } from "../gpu/gpuDrivenBatch.ts";
import { MATRIX_FLOATS } from "../gpu/gpuInstances.ts";
import { modelParts } from "../resources/modelParts.ts";
import { resourceKey } from "../resources/resourceCache.ts";
import type { WorldResources } from "../resources/worldResources.ts";
import type { FoliageSway, FoliageWind } from "./foliageWind.ts";
import type { PlantFamilyDraw, PlantWorld } from "../plant/plantDrawing.ts";
import type { ImpostorRef } from "../plant/plantFamilies.ts";
import { applyImpostor, impostorPart, isImpostor } from "../plant/impostorMaterial.ts";
import type { SurfaceWeather } from "../materials/surfaceWeather.ts";
import type { SampleTerrainSurface } from "../materials/terrainSurfaceSample.ts";
import type { InstanceShading } from "../gpu/instanceShading.ts";
import { prewarmGpuBatch } from "../gpu/prewarmBatch.ts";
import { markWaterPlant } from "../water/waterPlant.ts";
import type { SubmergedFoliage, UnderwaterSway } from "./submergedFoliage.ts";

/** Near LODs first, all before the ground (the sky is -1): what a near crown covers is not shaded again. */
const LOD_ORDER = [-0.9, -0.8, -0.7, -0.6];
/** LODs a batch draws at most (gpuDrivenBatch: three LOD starts). */
const MAX_BATCH_LODS = 4;

/** What drawing needs of one `forge.foliageType` (its asset fields). */
export interface FoliageTypeDraw {
  /** The type's GUID: one batch per type. */
  readonly id: string;
  /** `forge.model` GUID of LOD 0. */
  readonly mesh: string;
  readonly lods: readonly { readonly mesh: string; readonly screenSize: number }[];
  readonly castShadow: boolean;
  readonly cullStart: number;
  readonly cullEnd: number;
  /** Staggers the distance fade over stable per-instance offsets, reducing far density. */
  readonly fadeSpread?: number;
  /** Wind sway; absent or null: still. */
  readonly sway?: FoliageSway | null;
  /** A generated plant family's prototype (PG2): its response shades the instances. */
  readonly plant?: PlantFamilyDraw | null;
  readonly groundTint?: number;
  readonly groundTintHeight?: number;
  /** The baked impostor (PG3): drawn as the last LOD from its screen size. */
  readonly impostor?: ImpostorRef | null;
  /** A stand's draw (PG5b): LOD distances × `lodScale`, LODs past the first cast shadows. */
  readonly stand?: { readonly lodScale: number };
  /** The editor's comparisons: this LOD at any distance (the last when it has fewer; the impostor is the last). */
  readonly forcedLod?: number;
  /** Lakes share the batch hook. A river owns its shape's wave table. */
  readonly floating?: boolean | InstanceShading;
  /** Extra reach in template metres for moving river foliage. LOD uses the rest radius. */
  readonly motionPadding?: number;
  /** Grows under water (PLE-05): sways in the water, pressed under the surface (`FoliageBatchesOptions.submerged`). */
  readonly underwater?: UnderwaterSway | null;
}

export interface FoliageQuality {
  /** `QualitySettings.foliageCullDistanceScale`. */
  readonly cullScale: number;
  /** The camera's vertical field of view, degrees (LOD starts from screen sizes). */
  readonly verticalFov: number;
}

export interface FoliageBatches {
  /** Read the resident CPU matrices without mirroring them in the editor. */
  visitOwners?(prefix: string, visit: (owner: string, type: FoliageTypeDraw, matrices: Float32Array) => void): void;
  /** Replaces the instances `owner` contributes to `type` (16 column-major floats each); an empty list removes them. */
  set(type: FoliageTypeDraw, owner: string, matrices: ArrayLike<number>, seeds?: ArrayLike<number>): void;
  /** Removes everything `owner` contributes, every type. */
  remove(owner: string): void;
  /**
   * Disposes the types that ride a wave table about to go (`FoliageTypeDraw.floating`). Until then an empty one keeps
   * its batch: the ring drops and refills a river's plants as the camera moves, and a new batch compiles again.
   */
  retire(owns: (floating: InstanceShading) => boolean): void;
  setQuality(quality: FoliageQuality): void;
  /** The batches of the types whose models loaded. */
  readonly batches: readonly GpuDrivenBatch[];
  /** Settles when every type asked for so far has its batch (or failed to load). */
  ready(): Promise<void>;
  dispose(): void;
}

export interface FoliageBatchesOptions {
  readonly gpuDriven: Pick<GpuDrivenDrawing, "createBatch" | "removeBatch">;
  readonly resources: WorldResources;
  readonly parent: Object3D;
  readonly quality: FoliageQuality;
  /** Render bundles for the batches (5.3; off by default, see gpuDrivenBatch.ts). */
  readonly bundle?: boolean;
  /** The `?debug` scene-cost bucket. */
  readonly source?: string;
  /** The world's wind uniforms; without them nothing sways. */
  readonly wind?: FoliageWind;
  /** The world's plant drawing (family appearance); without it a family type draws unshaded. */
  readonly plants?: PlantWorld;
  readonly sampleGround?: SampleTerrainSurface;
  /** The world's wetness and snow (plan phase W4): a type without a plant family (a rock) takes it; a family keeps its own response. */
  readonly weather?: SurfaceWeather;
  /** Compiles a new batch's meshes before it draws (the host's warmup queue); absent: it compiles on its first frame. */
  readonly prepare?: (objects: readonly Object3D[]) => Promise<void>;
  /** The lakes' waves a floating type rides (render/foliage/floatingFoliage.ts); without them it stays on the level. */
  readonly floating?: InstanceShading;
  /** The water's sway of submerged types (render/foliage/submergedFoliage.ts); without it they stand still. */
  readonly submerged?: SubmergedFoliage;
}

interface Owned {
  readonly matrices: Float32Array;
  readonly seeds: Uint32Array | null;
  /** Its handles in the batch; null while the batch loads. */
  handles: number[] | null;
}

interface TypeEntry {
  readonly type: FoliageTypeDraw;
  readonly keys: string[];
  batch: GpuDrivenBatch | null;
  radius: number;
  disposed: boolean;
  /** The impostor part this entry made (its geometry and source material are its own). */
  impostor: GpuBatchPart | null;
  readonly owners: Map<string, Owned>;
  loading: Promise<void>;
  /**
   * Its batch's warmup while it runs. A batch disposed meanwhile waits for it: under WebGL2 a program
   * deleted while it compiles never reports done, and the host's warmup queue stopped for good.
   */
  warming: Promise<void> | null;
}

const sameSway = (a: FoliageSway | null | undefined, b: FoliageSway | null | undefined): boolean =>
  (a ?? null) === (b ?? null) || (!!a && !!b && a.amplitude === b.amplitude && a.height === b.height && a.frequency === b.frequency && a.source === b.source
    && (a.instancePhase ?? 0) === (b.instancePhase ?? 0));

const groundTintOf = (type: FoliageTypeDraw) => (type.plant && (type.groundTint ?? 0) > 0)
  ? { strength: type.groundTint!, height: type.groundTintHeight ?? 0.12 } : null;

const sameType = (a: FoliageTypeDraw, b: FoliageTypeDraw): boolean =>
  sameSway(a.sway, b.sway) && JSON.stringify(a.plant ?? null) === JSON.stringify(b.plant ?? null) && JSON.stringify(a.impostor ?? null) === JSON.stringify(b.impostor ?? null) && a.mesh === b.mesh && a.castShadow === b.castShadow && a.cullStart === b.cullStart && a.cullEnd === b.cullEnd
  && a.fadeSpread === b.fadeSpread && a.stand?.lodScale === b.stand?.lodScale && a.forcedLod === b.forcedLod && a.floating === b.floating
  && a.motionPadding === b.motionPadding
  && (a.groundTint ?? 0) === (b.groundTint ?? 0) && (!a.groundTint || (a.groundTintHeight ?? 0.12) === (b.groundTintHeight ?? 0.12))
  && JSON.stringify(a.underwater ?? null) === JSON.stringify(b.underwater ?? null) && a.lods.length === b.lods.length
  && a.lods.every((lod, index) => lod.mesh === b.lods[index]!.mesh && lod.screenSize === b.lods[index]!.screenSize);

/** Only shading and view settings shared by every member belong in this key. */
export function foliageGroupKey(type: FoliageTypeDraw, hasWindWeights: boolean, bundle = false): string | undefined {
  const { plant, sway, castShadow } = type;
  if (type.floating || type.underwater || bundle || (sway && (sway.source !== "vertex" || !hasWindWeights))) return undefined;
  const tint = groundTintOf(type);
  return JSON.stringify([
    plant ?? null, sway ? [sway.amplitude, sway.frequency, sway.source, sway.instancePhase ?? 0] : null,
    castShadow, Boolean(type.fadeSpread), plant ? null : Boolean(type.impostor), ...(tint ? [tint.strength] : []),
  ]);
}

/**
 * A model's parts with its slot materials, and LOD 0's bounding sphere (three's Box3 → sphere, what an impostor's
 * frames span). The resource keys it acquires go to `keys`, released by the caller.
 */
export async function loadModelParts(world: WorldResources, guid: string, keys: string[]): Promise<{ parts: GpuBatchPart[]; sphere: Sphere }> {
  keys.push(resourceKey.model(guid));
  const template = await world.model(guid);
  const materials = await Promise.all(template.slots.map(async (own, slot) => {
    const material = template.slotMaterials[slot] ?? null;
    if (material === null) return own;
    keys.push(world.materialKey(material));
    return world.material(material).catch(() => own);
  }));
  return { parts: modelParts(template, materials), sphere: new Box3().setFromObject(template.scene).getBoundingSphere(new Sphere()) };
}

/** Development: the LOD every foliage batch draws at any distance (`__forgeDev.foliageLod`); null: by screen size. */
let lodOverride: number | null = null;
const liveBatches = new Set<() => void>();

/** Development (smoke / measurement): every foliage batch draws LOD `lod` (its last when it has fewer; the impostor is the last) at any distance; null restores the screen sizes. */
export function setFoliageLodOverride(lod: number | null): void {
  lodOverride = lod === null ? null : Math.max(0, Math.floor(lod));
  for (const apply of liveBatches) apply();
}

export function createFoliageBatches(options: FoliageBatchesOptions): FoliageBatches {
  const types = new Map<string, TypeEntry>();
  let quality = options.quality;

  const applyDistances = (entry: TypeEntry): void => {
    if (!entry.batch) return;
    const window = foliageFadeWindow(entry.type.cullStart, entry.type.cullEnd, quality.cullScale);
    const fadeSpread = window ? Math.min(window[0], (entry.type.fadeSpread ?? 0) * quality.cullScale) : 0;
    const screenSizes = entry.type.lods.map((lod) => lod.screenSize);
    if (entry.batch.lodCount > screenSizes.length + 1) screenSizes.push(entry.type.impostor!.screenSize);
    const forcedLod = lodOverride ?? entry.type.forcedLod ?? null;
    if (forcedLod !== null) {
      const forced = Math.min(forcedLod, entry.batch.lodCount - 1);
      entry.batch.setDistances({
        fadeStart: window?.[0] ?? NO_CULL_DISTANCE, cullEnd: window?.[1] ?? NO_CULL_DISTANCE,
        fadeSpread, lodStarts: screenSizes.map((_, index) => (index < forced ? 0 : NO_CULL_DISTANCE)),
      });
      return;
    }
    const meshLods = entry.type.lods.length, lodScale = entry.type.stand?.lodScale ?? 1;
    const lodStarts = lodStartsOfScreenSizes(entry.radius, screenSizes, quality.verticalFov)
      // The finest LOD costs most: it takes the whole scale, the next its root; the impostor keeps its own distance.
      .map((start, index) => (index < meshLods ? start * (index === 0 ? lodScale : Math.sqrt(lodScale)) : start))
      // Ascending, as the batch requires.
      .map((start, index, all) => Math.max(start, index > 0 ? all[index - 1]! : 0));
    // One LOD coarser in the shadow maps, never the impostor before its distance.
    const shadowLodStarts = entry.type.stand && meshLods > 0 ? lodStarts.map((start, index) => (index === 0 ? 0 : index < meshLods ? lodStarts[index - 1]! : start)) : undefined;
    entry.batch.setDistances({
      fadeStart: window?.[0] ?? NO_CULL_DISTANCE, cullEnd: window?.[1] ?? NO_CULL_DISTANCE, fadeSpread, lodStarts, ...(shadowLodStarts ? { shadowLodStarts } : {}),
    });
  };

  const shadingOf = (type: FoliageTypeDraw, points: Texture | null): InstanceShading | null => {
    const own = ownShadingOf(type, points);
    const water = typeof type.floating === "function" ? type.floating : type.floating ? options.floating
      : type.underwater && options.submerged ? options.submerged.shading(type.underwater) : undefined;
    const herb = type.plant?.wood === null || !!type.underwater;
    if (!water && !herb) return own;
    // Both hooks shade the material; their offsets add up.
    return (material, instance, role) => {
      const sway = own?.(material, instance, role)?.worldOffset, wave = water?.(material, instance, role)?.worldOffset;
      if (herb && role === "main" && !isImpostor(material)) markWaterPlant(material);
      return { ...(sway && wave ? { worldOffset: sway.add(wave) } : sway || wave ? { worldOffset: (sway ?? wave)! } : {}) };
    };
  };

  const ownShadingOf = (type: FoliageTypeDraw, points: Texture | null): InstanceShading | null => {
    const fadeEnd = type.cullEnd * quality.cullScale;
    if (type.plant && options.plants) {
      const tint = options.sampleGround ? groundTintOf(type) : null;
      return options.plants.shading(type.plant, type.sway ?? null, fadeEnd, points,
        tint && options.sampleGround ? { ...tint, sample: options.sampleGround } : undefined);
    }
    const sway = type.sway && options.wind ? options.wind.shading(type.sway, fadeEnd) : null;
    if (!type.impostor) return sway;
    // A plain type's impostor: the summer look, no sway.
    return (material, instance, role) => (isImpostor(material) ? applyImpostor(material, instance, role, null) : sway?.(material, instance, role));
  };

  const addTo = (batch: GpuDrivenBatch, owned: Owned): void => {
    owned.handles = batch.instances.addMany(owned.matrices, owned.matrices.length / MATRIX_FLOATS, owned.seeds ?? undefined);
  };

  const load = async (entry: TypeEntry): Promise<void> => {
    const world = options.resources;
    const lodParts = (guid: string) => loadModelParts(world, guid, entry.keys);
    try {
      const mask = entry.type.plant?.points?.mask;
      if (mask) entry.keys.push(resourceKey.texture(mask, "linear"));
      const [loaded, points] = await Promise.all([
        Promise.all([entry.type.mesh, ...entry.type.lods.map((lod) => lod.mesh)].map(lodParts)),
        mask ? world.texture(mask, "linear").catch((error: unknown) => {
          console.warn(`foliage type ${entry.type.id}: points not drawn: ${String(error)}`);
          return null;
        }) : null,
      ]);
      if (entry.disposed) return;
      // Plan phase W4: a type without a family (a rock) is a static surface; its impostor is not weathered.
      const weather = entry.type.plant ? null : options.weather ?? null;
      const lods = weather ? loaded.map((lod) => ({ ...lod, parts: lod.parts.map((part) => ({ ...part, material: weather.materials(part.material) })) })) : loaded;
      const group = foliageGroupKey(entry.type,
        lods.every(({ parts }) => parts.every(({ geometry }) => geometry.hasAttribute("_wind"))), options.bundle);
      const sphere = lods[0]!.sphere;
      const impostor = entry.type.impostor;
      if (impostor && lods.length < MAX_BATCH_LODS) {
        entry.keys.push(resourceKey.texture(impostor.albedo, "srgb"), resourceKey.texture(impostor.normal, "linear"));
        try {
          const [albedo, normal] = await Promise.all([world.texture(impostor.albedo, "srgb"), world.texture(impostor.normal, "linear")]);
          if (entry.disposed) return;
          entry.impostor = impostorPart({ albedo, normal, views: impostor.views, center: sphere.center.clone(), radius: sphere.radius,
            frames: impostor.frames, woodCutoff: impostor.woodCutoff, coverageCutoff: impostor.leafCutoff, mipBias: impostor.mipBias }, `foliage/${entry.type.id}`);
          lods.push({ parts: [entry.impostor], sphere });
        } catch (error) {
          console.warn(`foliage type ${entry.type.id}: impostor not drawn: ${String(error)}`);
        }
        if (entry.disposed) return;
      } else if (impostor) {
        console.warn(`foliage type ${entry.type.id}: ${lods.length} LODs leave no room for the impostor (${MAX_BATCH_LODS} at most)`);
      }
      entry.radius = sphere.radius;
      const capacity = [...entry.owners.values()].reduce((sum, owned) => sum + owned.matrices.length / MATRIX_FLOATS, 0);
      const instanceShading = shadingOf(entry.type, points);
      const tint = groundTintOf(entry.type);
      entry.batch = options.gpuDriven.createBatch({
        name: `foliage/${entry.type.id}`, parent: options.parent, lods: lods.map((lod) => lod.parts),
        bounds: { center: [sphere.center.x, sphere.center.y, sphere.center.z], radius: sphere.radius + (entry.type.motionPadding ?? 0) },
        distanceMode: "origin", castShadow: entry.type.castShadow, source: options.source ?? "foliage", lodOrder: LOD_ORDER,
        ...(entry.type.fadeSpread ? { staggeredFade: true } : {}),
        ...(options.bundle !== undefined ? { bundle: options.bundle } : {}),
        ...(capacity > 0 ? { capacity } : {}),
        ...(instanceShading ? { instanceShading } : {}),
        ...(tint ? { groundTintHeight: tint.height } : {}),
        ...(group !== undefined ? { group, combineOpaqueLods: true } : {}),
        // Under the water or flat on it: a lake's reflection does not show it (PLE-09).
        ...(entry.type.floating || entry.type.underwater ? { reflected: false } : {}),
      });
      applyDistances(entry);
      for (const owned of entry.owners.values()) addTo(entry.batch, owned);
      if (options.prepare) {
        entry.warming = prewarmGpuBatch(entry.batch, entry.type.castShadow, options.prepare);
        try { await entry.warming; } finally { entry.warming = null; }
      }
    } catch (error) {
      console.warn(`foliage type ${entry.type.id}: ${String(error)}; not drawn`);
    }
  };

  const disposeEntry = (entry: TypeEntry): void => {
    entry.disposed = true;
    const { batch, impostor, keys } = entry;
    entry.batch = null;
    entry.impostor = null;
    types.delete(entry.type.id);
    const release = (): void => {
      if (batch) options.gpuDriven.removeBatch(batch);
      if (impostor) {
        impostor.geometry.dispose();
        for (const material of [impostor.material].flat()) material.dispose();
      }
      for (const key of keys) options.resources.release(key);
    };
    if (entry.warming) void entry.warming.then(release, release);
    else release();
  };

  const entryFor = (type: FoliageTypeDraw): TypeEntry => {
    const existing = types.get(type.id);
    if (existing && sameType(existing.type, type)) return existing;
    // A changed type (another model, LODs, shadow or band) is a new batch; its owners move along.
    const owners = new Map<string, Owned>();
    if (existing) {
      if (existing.type.floating === type.floating) {
        for (const [owner, owned] of existing.owners) owners.set(owner, { matrices: owned.matrices, seeds: owned.seeds, handles: null });
      }
      disposeEntry(existing);
    }
    const entry: TypeEntry = { type, keys: [], batch: null, radius: 0, disposed: false, impostor: null, owners, loading: Promise.resolve(), warming: null };
    entry.loading = load(entry);
    types.set(type.id, entry);
    return entry;
  };

  const drop = (entry: TypeEntry, owner: string): void => {
    const owned = entry.owners.get(owner);
    if (owned === undefined) return;
    entry.owners.delete(owner);
    if (owned.handles && entry.batch) for (const handle of owned.handles) entry.batch.instances.remove(handle);
  };

  const reapply = (): void => { for (const entry of types.values()) applyDistances(entry); };
  liveBatches.add(reapply);

  return {
    visitOwners(prefix, visit) {
      for (const entry of types.values()) {
        if (!entry.batch) continue;
        for (const [owner, owned] of entry.owners) {
          if (owner.startsWith(prefix)) visit(owner, entry.type, owned.matrices);
        }
      }
    },
    set(type, owner, matrices, seeds) {
      const entry = entryFor(type);
      drop(entry, owner);
      if (matrices.length < MATRIX_FLOATS) return;
      const owned: Owned = { matrices: Float32Array.from(matrices), seeds: seeds ? Uint32Array.from(seeds) : null, handles: null };
      entry.owners.set(owner, owned);
      if (entry.batch) addTo(entry.batch, owned);
    },
    remove(owner) {
      for (const entry of types.values()) drop(entry, owner);
    },
    retire(owns) {
      for (const entry of [...types.values()]) {
        if (typeof entry.type.floating === "function" && owns(entry.type.floating)) disposeEntry(entry);
      }
    },
    setQuality(next) {
      quality = next;
      for (const entry of types.values()) applyDistances(entry);
    },
    get batches() {
      return [...types.values()].flatMap((entry) => (entry.batch ? [entry.batch] : []));
    },
    async ready() {
      await Promise.all([...types.values()].map((entry) => entry.loading));
    },
    dispose() {
      liveBatches.delete(reapply);
      for (const entry of [...types.values()]) disposeEntry(entry);
    },
  };
}
