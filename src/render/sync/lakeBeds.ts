// Lake bed surfaces (docs/planned/PLE_PROCEDURAL_LAKE_ECOSYSTEM_PLAN.md, PLE-06a; K-PLE-3): one per lake
// ecosystem whose profile has a bed, built from the lake's shape and water field (the foliage binding hosts
// it beside the ecosystem's plants and hands it both, and reads the slot materials' fields).
//
// - The mesh is built off the frame (engine/water/ecosystem/lakeBedMesh.ts) and never saved; a new shape
//   version or profile builds a new one, and the drawn one stays until it is ready.
// - The slot materials are read as terrain layers into the material's two arrays; their textures are given
//   back once copied there.
// - Water light: the terrain's sources for the lake's terrain (`terrainWaterLighting`), followed as the water
//   binding publishes them.
// - Distance: the quality profile's `lakeBedDistance` (0: no bed, the terrain's bed alone); the bed dissolves
//   over its last quarter, and a chunk wholly past it is hidden.
// - Opaque, not a shadow caster, never picked.

import { BufferAttribute, BufferGeometry, Group, Mesh, Sphere, Vector3 } from "three/webgpu";
import { positionWorld } from "three/tsl";
import type { ActorId } from "../../core/index.ts";
import { lakeBedMeshSteps, LAKE_BED_MAX_SLOTS, type LakeBedBand, type LakeBedMesh, type LakeBedSlot } from "../../engine/water/ecosystem/lakeBedMesh.ts";
import type { LakeWaterField, LakeWaterFieldInput } from "../../engine/water/ecosystem/lakeWaterField.ts";
import { CooperativeWork } from "../../engine/work/cooperativeWork.ts";
import { createLakeBedMaterial, type LakeBedMaterial, type LakeBedSlotInput } from "../materials/lakeBed.ts";
import { resourceKey } from "../resources/resourceCache.ts";
import { terrainLayerScale, type TerrainLayerInput } from "../resources/terrains.ts";
import type { WorldResources } from "../resources/worldResources.ts";
import { terrainWaterLighting, type TerrainWaterEffect, type TerrainWaterEffects } from "../water/terrainWaterEffects.ts";

/** The profile's `bed` group (features/water/schema.ts), as plain data. */
export interface LakeBedProfile {
  readonly enabled: boolean;
  readonly edgeStart: number;
  readonly edgeEnd: number;
  readonly edgeNoiseScale: number;
  readonly sharpness: number;
  readonly materials: readonly (Omit<LakeBedSlot, "depth" | "distance" | "shelter"> & {
    readonly material: string | null;
    readonly rotation: number;
    readonly depth: LakeBedBand;
    readonly distance: LakeBedBand;
    readonly shelter: LakeBedBand;
  })[];
}

/** A lake's own bed settings over its profile's (`forge.lakeEcosystem` `bedEdge` / `bedMaterials`). */
export interface LakeBedOverrides {
  readonly edge: { readonly override: boolean; readonly start: number; readonly end: number; readonly noiseScale: number };
  /** Per profile slot; null or empty keeps the profile's. A slot the profile does not have is ignored. */
  readonly materials: readonly (string | null | undefined)[];
}

/** The profile's bed with a lake's overrides laid over it. */
export function withLakeBedOverrides(profile: LakeBedProfile, overrides: LakeBedOverrides): LakeBedProfile {
  const { edge } = overrides;
  return {
    ...profile,
    ...(edge.override ? { edgeStart: edge.start, edgeEnd: Math.max(edge.start, edge.end), edgeNoiseScale: edge.noiseScale } : {}),
    materials: profile.materials.map((slot, i) => {
      const material = overrides.materials[i];
      return typeof material === "string" && material ? { ...slot, material } : slot;
    }),
  };
}

/** A `forge.material`'s fields the bed reads (features/material/schema.ts). */
export interface LakeBedMaterialFields {
  readonly baseColor: string;
  readonly baseColorTexture?: string | null;
  readonly normalTexture?: string | null;
  readonly roughnessTexture?: string | null;
  readonly roughness: number;
  readonly uvTiling: readonly [number, number];
  readonly terrainMetersPerRepeat?: number;
  readonly flipY: boolean;
}

export interface LakeBedRequest {
  readonly terrain: ActorId;
  /** The shape's version: a new one builds the mesh again. */
  readonly version: number;
  readonly input: LakeWaterFieldInput;
  readonly field: LakeWaterField;
  readonly profile: LakeBedProfile;
  readonly seed: number;
  /** World X / Z of the terrain grid's vertex (0, 0). */
  readonly gridOrigin: readonly [number, number];
}

export interface LakeBedStats {
  readonly lakes: number;
  readonly chunks: number;
  readonly visible: number;
  readonly triangles: number;
  readonly building: number;
}

interface Built {
  readonly group: Group;
  readonly material: LakeBedMaterial;
  readonly mesh: LakeBedMesh;
  readonly spheres: Sphere[];
  sources: readonly TerrainWaterEffect[] | null;
}

interface Entry {
  key: string;
  request: LakeBedRequest;
  built: Built | null;
  abort: AbortController | null;
}

export interface LakeBedsOptions {
  readonly parent: Group;
  readonly resources: WorldResources;
  /** Reads a `forge.material` (json) as the bed's fields; its key goes to `keys`. */
  readonly readMaterial: (guid: string, keys: string[]) => Promise<LakeBedMaterialFields>;
  readonly waterEffects?: TerrainWaterEffects;
  readonly warn?: (message: string) => void;
}

const signature = (request: LakeBedRequest): string =>
  `${request.version}|${request.seed}|${request.gridOrigin.join(",")}|${JSON.stringify(request.profile)}`;

export function createLakeBeds(options: LakeBedsOptions) {
  const { resources } = options;
  const warn = options.warn ?? ((message: string) => console.warn(`forge render: ${message}`));
  const root = new Group();
  root.name = "lake beds";
  root.userData.framing = false;
  options.parent.add(root);
  const entries = new Map<ActorId, Entry>();
  const camera = new Vector3();
  let fade = { start: 0, end: 0 };

  const dropBuilt = (built: Built | null): void => {
    if (!built) return;
    built.group.removeFromParent();
    for (const child of built.group.children) (child as Mesh).geometry.dispose();
    built.material.dispose();
  };

  /** A slot's material as a terrain layer; its textures are held in `keys` until the arrays are built. */
  const layerOf = async (guid: string | null, keys: string[]): Promise<TerrainLayerInput> => {
    const plain: TerrainLayerInput = { color: "#6b6150", texture: null, scale: [0.25, 0.25], roughness: 1, flipY: false, normalTexture: null, roughnessTexture: null, detail: null };
    if (!guid) return plain;
    try {
      const fields = await options.readMaterial(guid, keys);
      const load = async (id: string | null | undefined, colorSpace: "srgb" | "linear") => {
        if (!id) return null;
        keys.push(resourceKey.texture(id, colorSpace));
        return resources.texture(id, colorSpace).catch((error: unknown) => { warn(`lake bed material ${guid}: texture ${id}: ${String(error)}`); return null; });
      };
      const [texture, normalTexture, roughnessTexture] = await Promise.all([
        load(fields.baseColorTexture, "srgb"), load(fields.normalTexture, "linear"), load(fields.roughnessTexture, "linear"),
      ]);
      return {
        color: fields.baseColor, texture, normalTexture, roughnessTexture, detail: null, flipY: fields.flipY,
        // A bed without a repeat length repeats every 4 m.
        scale: terrainLayerScale(1, fields.terrainMetersPerRepeat && fields.terrainMetersPerRepeat > 0 ? fields.terrainMetersPerRepeat : 4, fields.uvTiling),
        roughness: texture || roughnessTexture ? fields.roughness : 1,
      };
    } catch (error) {
      warn(`lake bed material ${guid} not read: ${String(error)}`);
      return plain;
    }
  };

  const build = async (lake: ActorId, entry: Entry, abort: AbortController): Promise<void> => {
    const { request } = entry;
    const { profile } = request;
    const slots = profile.materials.slice(0, LAKE_BED_MAX_SLOTS);
    const keys: string[] = [];
    try {
      const work = new CooperativeWork({ signal: abort.signal });
      const meshPromise = work.run("lake-bed", lakeBedMeshSteps(request.input, request.field, {
        edgeStart: Math.max(0, profile.edgeStart), gridOrigin: request.gridOrigin, slots,
      }, request.seed));
      const layers = await Promise.all(slots.map((slot) => layerOf(slot.material, keys)));
      const mesh = await meshPromise;
      if (abort.signal.aborted || entries.get(lake) !== entry) return;
      const slotInputs: LakeBedSlotInput[] = layers.map((layer, i) => ({ layer, rotation: (slots[i]!.rotation * Math.PI) / 180 }));
      const material = createLakeBedMaterial({
        slots: slotInputs, level: request.input.level, edgeStart: profile.edgeStart, edgeEnd: profile.edgeEnd,
        edgeNoiseScale: profile.edgeNoiseScale, sharpness: profile.sharpness,
      });
      material.setFade(fade.start, fade.end);
      const group = new Group();
      group.name = `lake bed/${lake}`;
      const spheres: Sphere[] = [];
      mesh.chunks.forEach((chunk, i) => {
        const centre = [(chunk.min[0] + chunk.max[0]) / 2, (chunk.min[1] + chunk.max[1]) / 2, (chunk.min[2] + chunk.max[2]) / 2] as const;
        const local = new Float32Array(chunk.positions.length);
        for (let v = 0; v < local.length; v += 3) {
          local[v] = chunk.positions[v]! - centre[0];
          local[v + 1] = chunk.positions[v + 1]! - centre[1];
          local[v + 2] = chunk.positions[v + 2]! - centre[2];
        }
        const geometry = new BufferGeometry();
        geometry.setAttribute("position", new BufferAttribute(local, 3));
        geometry.setAttribute("normal", new BufferAttribute(chunk.normals, 3));
        geometry.setAttribute("bedWeights", new BufferAttribute(chunk.weights, 4));
        geometry.setAttribute("bedDepth", new BufferAttribute(chunk.depths, 1));
        geometry.setIndex(new BufferAttribute(chunk.indices, 1));
        geometry.computeBoundingSphere();
        const part = new Mesh(geometry, material.material);
        part.name = `lake bed/${lake}/${i}`;
        part.position.set(...centre);
        part.castShadow = false;
        part.receiveShadow = true;
        part.raycast = () => {};
        part.updateMatrixWorld(true);
        group.add(part);
        spheres.push(geometry.boundingSphere!.clone().applyMatrix4(part.matrixWorld));
      });
      dropBuilt(entry.built);
      entry.built = { group, material, mesh, spheres, sources: null };
      root.add(group);
    } catch (error) {
      if (!abort.signal.aborted && !(error instanceof Error && error.name === "AbortError")) warn(`lake bed ${lake}: ${String(error)}`);
    } finally {
      // The arrays hold copies: the slot textures and material documents go back.
      for (const key of keys) resources.release(key);
      if (entry.abort === abort) entry.abort = null;
    }
  };

  return {
    /** Sets (or with null removes) a lake's bed; an unchanged request keeps the drawn one. */
    set(lake: ActorId, request: LakeBedRequest | null): void {
      const old = entries.get(lake);
      const usable = request && request.profile.enabled && request.profile.materials.length > 0 ? request : null;
      if (!usable) {
        if (!old) return;
        old.abort?.abort();
        dropBuilt(old.built);
        entries.delete(lake);
        return;
      }
      const key = signature(usable);
      if (old && old.key === key) return;
      old?.abort?.abort();
      const abort = new AbortController();
      const entry: Entry = { key, request: usable, built: old?.built ?? null, abort };
      entries.set(lake, entry);
      void build(lake, entry, abort);
    },

    /** Each frame: the distance the beds are drawn to, and the water light of each lake's terrain. */
    sync(cameraPosition: Vector3, distance: number): void {
      camera.copy(cameraPosition);
      const start = distance * 0.75, end = distance;
      const changed = start !== fade.start || end !== fade.end;
      fade = { start, end };
      for (const entry of entries.values()) {
        const built = entry.built;
        if (!built) continue;
        if (changed) built.material.setFade(start, end);
        const effects = options.waterEffects;
        const sources = effects ? effects.sources(entry.request.terrain) : null;
        if (sources !== built.sources) {
          built.sources = sources;
          built.material.setWaterLighting(effects && sources && sources.length ? terrainWaterLighting(sources, effects, positionWorld) : null);
        }
        built.group.visible = distance > 0;
        built.group.children.forEach((child, i) => {
          const sphere = built.spheres[i]!;
          child.visible = distance > 0 && sphere.center.distanceTo(camera) - sphere.radius < end;
        });
      }
    },

    stats(): LakeBedStats {
      let chunks = 0, visible = 0, triangles = 0, building = 0;
      for (const entry of entries.values()) {
        if (entry.abort) building += 1;
        if (!entry.built) continue;
        chunks += entry.built.group.children.length;
        triangles += entry.built.mesh.triangles;
        if (entry.built.group.visible) visible += entry.built.group.children.filter((child) => child.visible).length;
      }
      return { lakes: entries.size, chunks, visible, triangles, building };
    },

    dispose(): void {
      for (const entry of entries.values()) {
        entry.abort?.abort();
        dropBuilt(entry.built);
      }
      entries.clear();
      root.removeFromParent();
    },
  };
}

export type LakeBeds = ReturnType<typeof createLakeBeds>;
