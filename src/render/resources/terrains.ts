// Terrain data for the renderer (plan phase 3 step 8, decision 1; streaming
// phase 5a step 2). A `forge.terrain` data document by GUID: its definition
// (the engine's normaliser, unchanged), its far map and its paint layers'
// materials (GUIDs, user decision 2026-11-13) as the layer inputs Forge's
// runtime resolved (RuntimeSceneApp.resolveRuntimeLandscapeLayerTextures):
// colour, base colour texture, tiling, roughness. Kept in the host's cache
// (`terrain:<guid>`); the GPU side is the binding's (sync/terrainView.ts).
//
// Tiles (phase 5a decision 3, Forge's loadWorldTerrain): a multi-tile terrain
// with a valid global map part (`{stem}.global.bin`) streams. Only the
// definition and the map are read here; the binding reads tiles around its
// camera through `openTiles` (fetch, then decode in a worker,
// resources/terrainWorkerPool.ts). A single tile, or a terrain whose map is
// missing or does not match, loads every tile at once and builds its map from
// them, as before. Tiles are checked against the definition either way
// (header, bounds, summary). A layer whose material fails paints with its
// colour, as Forge drew one.
//
// The editor (plan 5d step 2) also needs what a file was read as: the
// revision the dev server reports (`X-Forge-Revision`) for the document, the
// far map and each tile read at once (`revisions`), and a tile's raw bytes
// with theirs (`readTile`), decoded by the editor against its own, possibly
// wider, definition. Its paint layers may change (5d step 3: added, removed, a
// material or edge edited): `layersFor` resolves the inputs of a changed definition.

import { resolveLayerWeather, type LayerWeather } from "../../engine/environment/layerWeather.ts";
import { normalizeWorldTerrain } from "../../engine/terrain/terrainDefinition.ts";
import { decodeGeologyAnalysis } from "../../engine/terrain/geologyAnalysis.ts";
import { decodeRiverSurfaceFile, type RiverSurfaceFile } from "../../engine/terrain/riverSurfaceFile.ts";
import { decodeRoadSurfaceFile, type RoadSurfaceFile } from "../../engine/terrain/roadSurfaceFile.ts";
import { resolveTerrainPhysicalMaterial, resolveTerrainWetPhysicalMaterial } from "../../engine/terrain/terrainPhysicalMaterial.ts";
import { validateTerrainGlobalMap } from "../../engine/terrain/terrainGlobalMapFile.ts";
import { validateTerrainTile } from "../../engine/terrain/terrainLoader.ts";
import { buildTerrainGlobalAttributes, worldTerrainRenderSource, type TerrainGlobalAttributes } from "../../engine/terrain/terrainRenderSource.ts";
import { TERRAIN_RENDER_LAYERS } from "../../engine/terrain/terrainRenderData.ts";
import { decodeTerrainTileForStreaming, type StreamingTerrainTile } from "../../engine/terrain/terrainTileStreaming.ts";
import type { TerrainHeightFormat } from "../../engine/terrain/terrainTileCodec.ts";
import { parseTileKey, TERRAIN_RIVERS_SUFFIX, TERRAIN_ROADS_SUFFIX, type TerrainLayerTransition, type TerrainLayerTurf, type TerrainTileData, type WorldTerrainDef } from "../../engine/terrain/terrainTypes.ts";
import { isMultiTileTerrain, worldTerrainExtent } from "../../engine/terrain/worldTerrainActor.ts";
import { RIVER_GRAVEL } from "../../engine/terrain/riverGround.ts";
import type { Texture } from "three/webgpu";
import type { AssetUrls } from "./assetUrls.ts";
import type { TerrainLayerTracks } from "../materials/terrainTracks.ts";
import type { SurfaceMaterials, TerrainLayerDetail, TerrainLayerMaterial } from "./surfaceMaterials.ts";
import { TerrainWorkerPool } from "./terrainWorkerPool.ts";

export const TERRAIN_DOCUMENT_SUFFIX = ".terrain.json";
/** The starter pack's LT_Snow, also used by the painted Alpine ground cover. */
export const TERRAIN_SNOW_MATERIAL = "ast_d75f05621bda85695d71e0cb6c197116";
/** The nominal paint repeat in metres before the terrain-wide repeat count is rounded and capped. */
export const TERRAIN_LAYER_DEFAULT_REPEAT = 8;
const TERRAIN_SCHEMA = "forge.terrain/1";
/** Tiles fetched at once. */
const TILE_BATCH = 16;

export class TerrainNotFoundError extends Error {
  constructor(guid: string, why: string) {
    super(`Terrain ${guid}: ${why}.`);
    this.name = "TerrainNotFoundError";
  }
}

/** One paint layer as the terrain material draws it. */
export interface TerrainLayerInput {
  /** `#rrggbb`: the material's base colour, else the layer's own. */
  readonly color: string;
  readonly texture: Texture | null;
  /** UV per local metre (x, z). */
  readonly scale: readonly [number, number];
  readonly roughness: number;
  /** The layer's textures are read with V flipped (a flipping material; the layer array honours it). */
  readonly flipY: boolean;
  /** Tangent-space normal map (linear). */
  readonly normalTexture: Texture | null;
  /** Roughness map (green), packed into the albedo's alpha by the layer array. */
  readonly roughnessTexture: Texture | null;
  readonly heightTexture?: Texture | null;
  /** Forge's static normal stamps; null when off. */
  readonly detail: TerrainLayerDetail | null;
  /** How the layer takes wetness and snow (plan phase W5): its `weather`, else its physical material's default; absent: the defaults. */
  readonly weather?: LayerWeather;
  readonly forestFloorPatchSeed?: number;
  readonly turf?: TerrainLayerTurf;
  /** Painted on little of the ground: its textures and edge noise run only where it has weight. */
  readonly sparse?: boolean;
  /** Visual edge with its optional band layer resolved to a paint channel. */
  readonly transition?: Omit<TerrainLayerTransition, "edgeLayer"> & { readonly edgeIndex?: number };
  /** How the layer's runtime tracks look (phase 8b): its physical material's soft profile; absent: it takes no tracks. */
  readonly tracks?: TerrainLayerTracks;
  /** A different wet preset's track look. Null means the wet preset is firm. */
  readonly wetTracks?: TerrainLayerTracks | null;
}

/** A paint layer's track look from its physical material and overrides; null when it takes no tracks. */
function terrainLayerTracks(profile: ReturnType<typeof resolveTerrainPhysicalMaterial>["deformation"]): TerrainLayerTracks | null {
  if (!profile || !(profile.maxDepth > 0)) return null;
  return { tint: [profile.tint[0], profile.tint[1], profile.tint[2]], tintStrength: profile.tintStrength, wetness: profile.wetness };
}

/** A file's bytes and the revision the server reported (null where it reports none). */
export interface TerrainFileRead {
  readonly bytes: Uint8Array;
  readonly revision: string | null;
}

/** Reads streamed tiles of one terrain; dispose ends its workers and fails what is in flight. */
export interface TerrainTileReader {
  read(key: string, signal: AbortSignal): Promise<TerrainTileData>;
  dispose(): void;
}

export interface TerrainData {
  readonly def: WorldTerrainDef;
  /** The far map: the global map part when the terrain streams, else built from every tile. */
  readonly global: TerrainGlobalAttributes;
  /** Every tile when the terrain loads at once; null when it streams. */
  readonly tiles: ReadonlyMap<string, TerrainTileData> | null;
  readonly layers: readonly TerrainLayerInput[];
  /** Weather overlay resolved through the same material path as painted layers. */
  readonly snowLayer?: TerrainLayerInput;
  /** Clears when a tile read no longer matches the generated source. */
  readonly roadSurface?: RoadSurfaceFile | undefined;
  readonly roadSurfaceRevision?: string | null;
  readonly riverSurface?: RiverSurfaceFile | undefined;
  readonly riverSurfaceRevision?: string | null;
  /** A reader for streamed tiles (a terrain loaded at once reads from `tiles`). */
  openTiles(): TerrainTileReader;
  /** What the files were read as: revisions of the document, the far map part (null when absent) and each tile of `tiles`. */
  readonly revisions: {
    readonly document: string | null;
    readonly global: string | null;
    readonly tiles: ReadonlyMap<string, { readonly format: TerrainHeightFormat; readonly revision: string | null }>;
  };
  /** One tile's file as it is now, undecoded (the editor's reads). */
  readTile(key: string, signal?: AbortSignal): Promise<TerrainFileRead>;
  /** Requested only by an editing session. Older terrain has no analysis. */
  readGeologyAnalysis?(): Promise<TerrainFileRead | null>;
  /** The layer inputs of `def`'s paint layers (an edited definition; the editor's). */
  layersFor(def: WorldTerrainDef): Promise<readonly TerrainLayerInput[]>;
}

export interface TerrainSource {
  load(guid: string): Promise<TerrainData>;
}

/**
 * Forge's layer tiling (RuntimeSceneApp + landscape.ts): UV per metre is
 * 1 / terrainMetersPerRepeat when the material sets it, else
 * clamp(round(width / 8), 1, 128) / width; times the material's UV tiling.
 */
export function terrainLayerScale(width: number, metersPerRepeat: number, uvTiling: readonly [number, number]): [number, number] {
  const tiling = Math.min(128, Math.max(1, Math.round(width / TERRAIN_LAYER_DEFAULT_REPEAT)));
  const scale = metersPerRepeat > 0 ? 1 / metersPerRepeat : tiling / width;
  return [scale * uvTiling[0], scale * uvTiling[1]];
}

export function terrainLayerAppearance(width: number, material: TerrainLayerMaterial): TerrainLayerInput {
  const texture = material.baseColorTexture;
  return {
    color: material.baseColor,
    texture,
    scale: terrainLayerScale(width, material.terrainMetersPerRepeat, material.uvTiling),
    // Forge: a layer without a texture is matte.
    roughness: texture || material.roughnessTexture ? material.roughness : 1,
    flipY: material.flipY,
    normalTexture: material.normalTexture,
    roughnessTexture: material.roughnessTexture,
    ...(material.heightTexture ? { heightTexture: material.heightTexture } : {}),
    detail: material.detail,
  };
}

export interface TerrainSourceOptions {
  readonly urls: AssetUrls;
  /** Null: every layer paints with its colour. */
  readonly materials: SurfaceMaterials | null;
  /** The render host can share LT_Snow with static surfaces. */
  readonly snowMaterial?: TerrainLayerMaterial;
  readonly fetchJson?: (url: string, headers: Readonly<Record<string, string>>) => Promise<unknown>;
  /** A file's bytes, with its revision when the fetcher knows it. */
  readonly fetchBytes?: (url: string, headers: Readonly<Record<string, string>>, signal?: AbortSignal) => Promise<Uint8Array | TerrainFileRead>;
  readonly warn?: (message: string, error: unknown) => void;
  /** Decode streamed tiles in workers (default: when `Worker` exists). */
  readonly workers?: boolean;
}

/** The dev server's revision header (tools/server/forgeServer.ts). */
const REVISION_HEADER = "X-Forge-Revision";

const defaultFetchBytes = async (url: string, headers: Readonly<Record<string, string>>, signal?: AbortSignal): Promise<TerrainFileRead> => {
  const response = await fetch(url, { headers: { ...headers }, ...(signal ? { signal } : {}) });
  if (!response.ok) throw new Error(`${url}: ${response.status}`);
  return { bytes: new Uint8Array(await response.arrayBuffer()), revision: response.headers.get(REVISION_HEADER) };
};

async function matchesRevision(read: TerrainFileRead, expected: string): Promise<boolean> {
  if (read.revision !== null) return read.revision === expected;
  if (!globalThis.crypto?.subtle) return false;
  const { bytes } = read;
  const data = bytes.buffer instanceof ArrayBuffer ? new Uint8Array(bytes.buffer, bytes.byteOffset, bytes.byteLength) : Uint8Array.from(bytes);
  const digest = new Uint8Array(await globalThis.crypto.subtle.digest("SHA-256", data));
  return Array.from(digest.subarray(0, 8), byte => byte.toString(16).padStart(2, "0")).join("") === expected;
}

export function createTerrainSource(options: TerrainSourceOptions): TerrainSource {
  const fetchRead = async (url: string, headers: Readonly<Record<string, string>>, signal?: AbortSignal): Promise<TerrainFileRead> => {
    const read = await (options.fetchBytes ?? defaultFetchBytes)(url, headers, signal);
    return read instanceof Uint8Array ? { bytes: read, revision: null } : read;
  };
  // A given JSON fetcher (tests) reports no revision; the default reads the document's bytes with theirs.
  const fetchDocument = async (url: string, headers: Readonly<Record<string, string>>): Promise<{ value: unknown; revision: string | null }> => {
    if (options.fetchJson) return { value: await options.fetchJson(url, headers), revision: null };
    const read = await fetchRead(url, headers);
    return { value: JSON.parse(new TextDecoder().decode(read.bytes)), revision: read.revision };
  };
  const warn = options.warn ?? ((message, error) => console.warn(message, error));
  const { urls } = options;
  return {
    async load(guid) {
      const url = urls.url(guid);
      if (url === null || urls.type(guid) !== "forge.terrain") throw new TerrainNotFoundError(guid, "not a terrain in the asset index");
      const fetched = await fetchDocument(url, urls.headers);
      const document = fetched.value as { schema?: unknown; data?: unknown };
      if (document.schema !== TERRAIN_SCHEMA) throw new TerrainNotFoundError(guid, `expected "${TERRAIN_SCHEMA}"`);
      const def = normalizeWorldTerrain(document.data);
      async function surfacePart<T>(enabled: boolean, suffix: string, decode: (bytes: Uint8Array, def: WorldTerrainDef) => T) {
        let revision: string | null = null;
        let surface: T | undefined;
        if (enabled) {
          try {
            const path = urls.part(guid, TERRAIN_DOCUMENT_SUFFIX, "{stem}" + suffix);
            if (!path) throw new Error("the surface part has no address");
            const read = await fetchRead(path, urls.headers);
            revision = read.revision;
            surface = decode(read.bytes, def);
          } catch (error) {
            warn(`forge render: terrain ${guid} uses saved tiles without ${suffix}`, error);
          }
        }
        return { surface, revision };
      }
      const [roads, rivers] = await Promise.all([
        surfacePart(def.regionalRoads === 1, TERRAIN_ROADS_SUFFIX, decodeRoadSurfaceFile),
        surfacePart(def.regionalRivers === 1, TERRAIN_RIVERS_SUFFIX, decodeRiverSurfaceFile),
      ]);
      const discard = () => { roads.surface = undefined; rivers.surface = undefined; };
      const verify = async (read: TerrainFileRead, key?: string, signal?: AbortSignal) => {
        const expected = (part: RoadSurfaceFile | RiverSurfaceFile) => key === undefined ? part.globalRevision : part.tileRevisions[key];
        const source = roads.surface ?? rivers.surface;
        if (!source) return;
        const revision = expected(source);
        if ((!revision || (rivers.surface && revision !== expected(rivers.surface)) || !await matchesRevision(read, revision))
          && !signal?.aborted) {
          discard();
          warn(`forge render: terrain ${guid} uses saved tiles after a surface revision mismatch`, key ?? "global");
        }
      };
      const tileUrl = (key: string): string => {
        const found = urls.part(guid, TERRAIN_DOCUMENT_SUFFIX, `{stem}.tiles/${key}.tile.bin`);
        if (found === null) throw new TerrainNotFoundError(guid, "its tiles have no address");
        return found;
      };
      const readTile = async (key: string, signal?: AbortSignal): Promise<TerrainFileRead> => {
        let read: TerrainFileRead;
        try {
          read = await fetchRead(tileUrl(key), urls.headers, signal);
        } catch (error) {
          if (!signal?.aborted) discard();
          throw error;
        }
        await verify(read, key, signal);
        return read;
      };
      let global: TerrainGlobalAttributes | null = null;
      let globalRevision: string | null = null;
      const tileFiles = new Map<string, { format: TerrainHeightFormat; revision: string | null }>();
      const streams = isMultiTileTerrain(def);
      if (streams || roads.surface || rivers.surface) {
        const mapUrl = urls.part(guid, TERRAIN_DOCUMENT_SUFFIX, "{stem}.global.bin");
        try {
          if (mapUrl === null) throw new Error("the global map has no address");
          const read = await fetchRead(mapUrl, urls.headers);
          const map = validateTerrainGlobalMap(def, read.bytes);
          if (streams) {
            global = map;
            globalRevision = read.revision;
          }
          await verify(read);
        } catch (error) {
          discard();
          warn(`forge render: terrain ${guid} loads every tile: its global map is missing or does not match`, error);
        }
      }
      let tiles: Map<string, TerrainTileData> | null = null;
      if (global === null) {
        const all = new Map<string, TerrainTileData>();
        const keys = def.tiles.map((tile) => tile.key);
        for (let start = 0; start < keys.length; start += TILE_BATCH) {
          await Promise.all(
            keys.slice(start, start + TILE_BATCH).map(async (key) => {
              const read = await readTile(key);
              const tile = validateTerrainTile(def, key, read.bytes);
              all.set(key, tile);
              tileFiles.set(key, { format: tile.heightFormat, revision: read.revision });
            }),
          );
        }
        tiles = all;
        global = buildTerrainGlobalAttributes(worldTerrainRenderSource(def, all));
      }
      const asTile = (key: string, payload: StreamingTerrainTile): TerrainTileData => {
        const { x, z } = parseTileKey(key)!;
        // The weight blocks share one buffer (the codec's; transferred whole from a worker).
        const weights = payload.weights.length ? new Uint8Array(payload.weights[0]!.buffer) : new Uint8Array();
        return { x, z, size: def.tileQuads + 1, heights: payload.heights, layerCount: def.layers.length, weights,
          ...(payload.weatherPaint ? { weatherPaint: payload.weatherPaint } : {}) };
      };
      const useWorkers = options.workers ?? typeof Worker !== "undefined";
      const openTiles = (): TerrainTileReader => {
        const pool = useWorkers ? new TerrainWorkerPool(def) : null;
        return {
          async read(key, signal) {
            const { bytes } = await readTile(key, signal);
            if (signal.aborted) throw new DOMException("Aborted", "AbortError");
            if (!pool) return asTile(key, decodeTerrainTileForStreaming(bytes, def));
            // The pool transfers its buffer: give it one of its own.
            const whole = bytes.byteOffset === 0 && bytes.byteLength === bytes.buffer.byteLength;
            const owned = whole ? (bytes.buffer as ArrayBuffer) : (bytes.slice().buffer as ArrayBuffer);
            return asTile(key, await pool.decode(key, owned, signal));
          },
          dispose() {
            pool?.dispose();
          },
        };
      };
      const resolveLayers = (target: WorldTerrainDef): Promise<TerrainLayerInput[]> => {
        const width = worldTerrainExtent(target)[0];
        const layers = target.layers.slice(0, TERRAIN_RENDER_LAYERS);
        return Promise.all(
        layers.map(async (layer): Promise<TerrainLayerInput> => {
          const own = layer.color ?? "#808080";
          const weather = resolveLayerWeather({ weather: layer.weather, physicalMaterial: layer.physicalMaterial ?? null });
          const edge = layer.transition;
          const edgeIndex = edge?.edgeLayer === undefined ? -1 : layers.findIndex(({ id }) => id === edge.edgeLayer);
          const transition = edge ? { transition: { amount: edge.amount, scale: edge.scale, edgeWidth: edge.edgeWidth,
            ...(edgeIndex < 0 ? {} : { edgeIndex }),
          } } : {};
          const tracks = terrainLayerTracks(resolveTerrainPhysicalMaterial(layer.physicalMaterial, layer.physicalMaterialOverrides).deformation);
          const wetPreset = resolveTerrainWetPhysicalMaterial(layer.physicalMaterial, weather.wetPhysicalMaterial);
          const wetTracks = terrainLayerTracks(wetPreset?.deformation);
          const trackLooks = {
            ...(tracks ? { tracks } : {}),
            ...(wetPreset && (tracks || wetTracks) ? { wetTracks } : {}),
          };
          const plain: TerrainLayerInput = {
            color: own, texture: null, scale: terrainLayerScale(width, 0, [1, 1]), roughness: 1, flipY: false, normalTexture: null, roughnessTexture: null, detail: null, weather,
            ...trackLooks,
            ...transition,
          };
          if (!layer.material || options.materials === null) return plain;
          try {
            const material = await options.materials.terrainLayer(layer.material);
            return {
              ...terrainLayerAppearance(width, material),
              weather,
              ...trackLooks,
              ...transition,
              ...(layer.id === RIVER_GRAVEL ? { sparse: true } : {}),
              ...(layer.forestFloorPatchSeed === undefined ? {} : { forestFloorPatchSeed: layer.forestFloorPatchSeed }),
              ...(layer.turf ? { turf: layer.turf } : {}),
            };
          } catch (error) {
            warn(`forge render: terrain ${guid} layer ${layer.id} paints with its colour (material ${layer.material})`, error);
            return plain;
          }
        }),
        );
      };
      const layers = await resolveLayers(def);
      let snowLayer = layers[def.layers.findIndex((layer) => layer.material === TERRAIN_SNOW_MATERIAL)];
      if (!snowLayer?.texture && options.snowMaterial) {
        snowLayer = terrainLayerAppearance(worldTerrainExtent(def)[0], options.snowMaterial);
      } else if (!snowLayer?.texture && options.materials && urls.type(TERRAIN_SNOW_MATERIAL) === "forge.material") {
        try {
          const material = await options.materials.terrainLayer(TERRAIN_SNOW_MATERIAL);
          snowLayer = terrainLayerAppearance(worldTerrainExtent(def)[0], material);
        } catch (error) {
          warn(`forge render: terrain ${guid} could not load LT_Snow`, error);
        }
      }
      return {
        def, global, tiles, layers, openTiles,
        get roadSurface() { return roads.surface; }, roadSurfaceRevision: roads.revision,
        get riverSurface() { return rivers.surface; }, riverSurfaceRevision: rivers.revision,
        ...(snowLayer?.texture ? { snowLayer } : {}),
        revisions: { document: fetched.revision, global: globalRevision, tiles: tileFiles },
        readTile,
        async readGeologyAnalysis() {
          if ((def.geology?.selection.generatorVersion ?? 0) < 5) return null;
          const path = urls.part(guid, TERRAIN_DOCUMENT_SUFFIX, "{stem}.geology.bin");
          if (!path) return null;
          try {
            const file = await fetchRead(path, urls.headers);
            decodeGeologyAnalysis(file.bytes);
            return file;
          } catch (error) {
            warn(`Terrain ${guid} has no readable generation analysis`, error);
            return null;
          }
        },
        layersFor: resolveLayers,
      };
    },
  };
}
