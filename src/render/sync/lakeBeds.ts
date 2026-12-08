// Lake bed surfaces (docs/planned/PLE_PROCEDURAL_LAKE_ECOSYSTEM_PLAN.md, PLE-06a; K-PLE-3): one per lake
// ecosystem whose profile has a bed, built from the lake's shape (the foliage binding hosts it beside the
// ecosystem's plants, and reads the bed material's fields).
//
// - The mesh is built off the frame (engine/water/ecosystem/lakeBedMesh.ts) and never saved; a new shape
//   version or bed setting builds a new one, and the drawn one stays until it is ready.
// - One material, read as a terrain layer into the material's arrays; its textures are given back once copied.
// - Water light: the terrain's sources for the lake's terrain (`terrainWaterLighting`), followed as the water
//   binding publishes them.
// - Distance: the quality profile's `lakeBedDistance` (0: no bed, the terrain's bed alone); the bed dissolves
//   over its last quarter, and a chunk wholly past it is hidden.
// - No depth write, drawn after the terrain: screen-space AO sees only the terrain (materials/lakeBed.ts).
// - A new bed compiles off the frame before it is added, with its water light already set (a change of
//   that light rebuilds the material): its first frame compiled for ~0.5 s (measure lakeHitch, 1 km world).
//   Not a shadow caster, never picked.

import { BufferAttribute, BufferGeometry, Group, Mesh, Sphere, Vector3, type Object3D } from "three/webgpu";
import { positionWorld } from "three/tsl";
import type { ActorId } from "../../core/index.ts";
import { lakeBedMeshSteps, type LakeBedMesh } from "../../engine/water/ecosystem/lakeBedMesh.ts";
import type { LakeWaterFieldInput } from "../../engine/water/ecosystem/lakeWaterField.ts";
import { CooperativeWork } from "../../engine/work/cooperativeWork.ts";
import { createLakeBedMaterial, LAKE_BED_RENDER_ORDER, type LakeBedMaterial } from "../materials/lakeBed.ts";
import { resourceKey } from "../resources/resourceCache.ts";
import { terrainLayerScale, type TerrainLayerInput } from "../resources/terrains.ts";
import type { WorldResources } from "../resources/worldResources.ts";
import { terrainWaterLighting, type TerrainWaterEffect, type TerrainWaterEffects } from "../water/terrainWaterEffects.ts";

/** The profile's `bed` group (features/water/schema.ts), as plain data. */
export interface LakeBedProfile {
  readonly enabled: boolean;
  readonly material: string | null;
  readonly edgeStart: number;
  readonly edgeEnd: number;
  readonly edgeNoiseScale: number;
}

/** A lake's own bed settings over its profile's (`forge.lakeEcosystem` `bedEdge` / `bedMaterial`). */
export interface LakeBedOverrides {
  readonly edge: { readonly override: boolean; readonly start: number; readonly end: number; readonly noiseScale: number };
  /** Null or empty keeps the profile's. */
  readonly material: string | null | undefined;
}

/** The profile's bed with a lake's overrides laid over it. */
export function withLakeBedOverrides(profile: LakeBedProfile, overrides: LakeBedOverrides): LakeBedProfile {
  const { edge, material } = overrides;
  return {
    ...profile,
    ...(edge.override ? { edgeStart: edge.start, edgeEnd: Math.max(edge.start, edge.end), edgeNoiseScale: edge.noiseScale } : {}),
    ...(typeof material === "string" && material ? { material } : {}),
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
  readonly profile: LakeBedProfile;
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
  /** Compiles a new bed before it is drawn (the host's warmup queue); absent: it compiles on its first frame. */
  readonly prepare?: (objects: readonly Object3D[]) => Promise<void>;
}

/** A bed material without a repeat length repeats every this many metres. */
const DEFAULT_REPEAT = 4;

const signature = (request: LakeBedRequest): string =>
  `${request.version}|${request.gridOrigin.join(",")}|${JSON.stringify(request.profile)}`;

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

  /** The bed material as a terrain layer; its textures are held in `keys` until the arrays are built. */
  const layerOf = async (guid: string | null, keys: string[]): Promise<TerrainLayerInput> => {
    const plain: TerrainLayerInput = { color: "#6b6150", texture: null, scale: [1 / DEFAULT_REPEAT, 1 / DEFAULT_REPEAT], roughness: 1, flipY: false, normalTexture: null, roughnessTexture: null, detail: null };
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
      const repeat = fields.terrainMetersPerRepeat && fields.terrainMetersPerRepeat > 0 ? fields.terrainMetersPerRepeat : DEFAULT_REPEAT;
      return {
        color: fields.baseColor, texture, normalTexture, roughnessTexture, detail: null, flipY: fields.flipY,
        scale: terrainLayerScale(1, repeat, fields.uvTiling),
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
    const keys: string[] = [];
    try {
      const work = new CooperativeWork({ signal: abort.signal });
      const meshPromise = work.run("lake-bed", lakeBedMeshSteps(request.input, { edgeStart: Math.max(0, profile.edgeStart), gridOrigin: request.gridOrigin }));
      const layer = await layerOf(profile.material, keys);
      const mesh = await meshPromise;
      if (abort.signal.aborted || entries.get(lake) !== entry) return;
      const material = createLakeBedMaterial({
        layer, level: request.input.level, edgeStart: profile.edgeStart, edgeEnd: profile.edgeEnd, edgeNoiseScale: profile.edgeNoiseScale,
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
        geometry.setAttribute("bedDepth", new BufferAttribute(chunk.depths, 1));
        geometry.setIndex(new BufferAttribute(chunk.indices, 1));
        geometry.computeBoundingSphere();
        const part = new Mesh(geometry, material.material);
        part.name = `lake bed/${lake}/${i}`;
        part.position.set(...centre);
        part.castShadow = false;
        part.receiveShadow = true;
        part.renderOrder = LAKE_BED_RENDER_ORDER;
        part.raycast = () => {};
        part.updateMatrixWorld(true);
        group.add(part);
        spheres.push(geometry.boundingSphere!.clone().applyMatrix4(part.matrixWorld));
      });
      // The water light it will draw with, before it compiles.
      const effects = options.waterEffects;
      const sources = effects ? effects.sources(request.terrain) : null;
      material.setWaterLighting(effects && sources && sources.length ? terrainWaterLighting(sources, effects, positionWorld) : null);
      if (options.prepare) {
        try { await options.prepare([group]); }
        catch (error) { warn(`lake bed ${lake}: warmup failed: ${String(error)}`); }
        // Replaced meanwhile: this one goes (its compile has settled).
        if (abort.signal.aborted || entries.get(lake) !== entry) {
          for (const child of group.children) (child as Mesh).geometry.dispose();
          material.dispose();
          return;
        }
      }
      dropBuilt(entry.built);
      entry.built = { group, material, mesh, spheres, sources };
      root.add(group);
    } catch (error) {
      if (!abort.signal.aborted && !(error instanceof Error && error.name === "AbortError")) warn(`lake bed ${lake}: ${String(error)}`);
    } finally {
      // The arrays hold copies: the textures and the material document go back.
      for (const key of keys) resources.release(key);
      if (entry.abort === abort) entry.abort = null;
    }
  };

  return {
    /** Sets (or with null removes) a lake's bed; an unchanged request keeps the drawn one. */
    set(lake: ActorId, request: LakeBedRequest | null): void {
      const old = entries.get(lake);
      const usable = request && request.profile.enabled ? request : null;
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
