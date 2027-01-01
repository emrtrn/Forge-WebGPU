// One drawn World Terrain (plan phase 5a step 2): the residency, culling and
// selection half of Forge WebGL's TerrainRenderer
// (engine/render-three/terrain/terrainRenderer.ts @ forge-webgl-final), its
// rules unchanged. The material is materials/terrain.ts (spike S2's TSL port).
//
// - Tiles: `tiles` is the live map a stream writes (or every tile of a terrain
//   loaded at once). The nearest loaded tiles hold a slot of the slot pool
//   (64), at most 4 new uploads per update; a tile that leaves the wanted set
//   keeps its data cached in its slot until another needs it. An upload sends
//   one texture layer (`addLayerUpdate`), not the array; a neighbour's arrival
//   re-uploads the tiles beside it (normals across the seam). Every other node
//   reads the global map, holes filled from their neighbours.
// - Culling: the four side planes of the view camera and, while the terrain
//   casts shadows, of each shadow-casting directional light (a cascade too), so
//   a ridge off screen still shades the valley in view; padded by 1 % of a leaf
//   plus 0.005 rad of distance, re-selected when a plane turns 0.1 degrees or
//   moves 1 % of a leaf. The view test widens a box to the mirror of the
//   terrain's height range (planar reflections, phase 5a step 6).
// - Selection: skirts hang only on the edges where two surfaces can part
//   (terrainSkirtEdges), and near nodes are drawn first; the patch grows to the
//   next power of two when a selection needs more nodes.
//
// - Quality (step 3): Forge's hooks, self shadow (`castShadow`, joins the
//   cull) and far tiling (a material rebuild). A profile change compiles its
//   material off the frame and is drawn once ready (`setQuality`): the driver
//   needs seconds for this shader. Normals are half floats, as in
//   Forge (filterable without a float32 feature).
// - The paint layers' textures are two arrays built once (materials/terrain.ts).
//
// - G8 (step 5): `visualSurface` hands the drawn selection to the CPU twin
//   (engine/terrain/terrainVisualHeight.ts); `heightProbe` is the material's
//   height probe for a GPU readback (sync/terrainHeightProbe.ts).
//
// - Edits (5d step 2, Forge's updateTile): `updateTile(key, rect)` re-reads a
//   changed rectangle of a tile from the live map: its slot (and the normals
//   one vertex around it, across a seam into the neighbours' slots), the node
//   height bounds and the far map (heights with holes filled again, normals,
//   weights). Uploads stay whole texture layers (r187 has no sub-rectangle
//   upload); the CPU work is the rectangle's.
// - The visual surface cache (TGE.2) reads resident slots and gets world
//   rectangles on uploads, seam edits and evictions.
//
// Left for later steps: track detail (8).

import { SNOW_PLOUGH_MAX_RISE } from "../../engine/environment/snowPlough.ts";
import { SNOW_TRAFFIC } from "../../engine/environment/snowTraffic.ts";
import { emptySnowUse } from "../../engine/terrain/snowUse.ts";
import type { SnowDoor } from "../../engine/terrain/doorPaths.ts";
import * as THREE from "three/webgpu";
import type { Node } from "three/webgpu";
import {
  TerrainWorldHeightBounds,
  computeTileNormals,
  updateTerrainGlobalAttributes,
  worldTerrainRenderSource,
  type TerrainGlobalAttributes,
  type TerrainRenderSource,
} from "../../engine/terrain/terrainRenderSource.ts";
import { TerrainLodSelector, terrainResidentTileKeys, terrainSkirtEdges, type TerrainLodBox, type TerrainLodDetail, type TerrainLodNode } from "../../engine/terrain/terrainLod.ts";
import { TERRAIN_DEFORMATION_BERM_MAX, TERRAIN_DEFORMATION_DEPTH_RANGE } from "../../engine/terrain/terrainTrackTexels.ts";
import { TERRAIN_PATCH_QUADS, TERRAIN_WEIGHT_BLOCKS, type TerrainVertexRect } from "../../engine/terrain/terrainRenderData.ts";
import { invalidateTerrainTileRange } from "../../engine/terrain/terrainHeightQuery.ts";
import type { SurfaceRegion } from "../../engine/terrain/surfaceRegions.ts";
import { REGIONAL_PAINT_QUADS, REGIONAL_PAINT_SPANS } from "../../engine/terrain/regionalPaint.ts";
import type { TerrainWorldBounds } from "../../engine/terrain/terrainTypes.ts";
import type { RoadRenderDetail } from "../../engine/terrain/roadRenderQuality.ts";
import { geologyOverlaySize, rasterizeGeologyOverlay, type GeologyView } from "../../engine/terrain/geologyOverlay.ts";
import { TerrainSlotPool } from "../../engine/terrain/terrainSlotPool.ts";
import { parseTileKey, tileKey, type TerrainTileData, type WorldTerrainDef } from "../../engine/terrain/terrainTypes.ts";
import type { TerrainDrawnNode, TerrainVisualSurface } from "../../engine/terrain/terrainVisualHeight.ts";
import {
  createTerrainLayerTextures,
  createTerrainMaterial,
  createTerrainPatchGeometry,
  setTerrainInstanceCapacity,
  type TerrainFarTint,
  type TerrainLayerTextures,
  type TerrainEditorView,
  type TerrainMaterial,
  type TerrainMaterialInput,
} from "../materials/terrain.ts";
import type { TerrainSurfaceShading } from "../materials/terrainSurfaceShading.ts";
import { createTerrainSeason } from "../materials/terrainSeason.ts";
import type { SeasonState } from "../../engine/plant/plantResponse.ts";
import type { TerrainLayerInput } from "../resources/terrains.ts";
import type { SurfaceCoverInput } from "../materials/surfaceCover.ts";
import type { TerrainTracks } from "../materials/terrainTracks.ts";
import { WORLD_ENVIRONMENT_DEFAULTS } from "../../engine/environment/worldEnvironment.ts";
import { SNOW_DEPTH_LIMIT } from "../../engine/environment/worldEnvironmentController.ts";
import { SNOW_DRIFT_DEPTH_SHARE, terrainSnowTrackOffset } from "../../engine/environment/terrainSnow.ts";
import { snowCoverDepth } from "../../engine/environment/snowSurface.ts";
import { ROAD_SNOW_MAX_LIFT, type RoadTops } from "../../engine/terrain/roadTops.ts";
import { terrainShaderHeight } from "../../engine/terrain/terrainVisualHeight.ts";
import { SnowTrackOwner } from "./snowTrackOwner.ts";
import { terrainSnowSample } from "./terrainSnow.ts";
import { terrainRegionGeometry, type TerrainRegionOptions } from "./terrainRegionGeometry.ts";
import { TerrainRegionPaint } from "./terrainRegionPaint.ts";
import type { WarmupWork } from "../host/cameraViewWarmup.ts";
import { REFLECTED_STAND_IN } from "./puddleReflections.ts";
import type { EditableTerrain } from "../../engine/terrain/terrainEditing.ts";
import { createTerrainFarTextures, writeTerrainFarTextures } from "./terrainFarTextures.ts";
import type { TerrainSurfaceCache, TerrainSurfaceView } from "./terrainSurfaceCache.ts";
import { surfaceEditBounds, surfaceTileBounds } from "./terrainSurfaceLayout.ts";
import { terrainSnowMask, type TerrainWaterEffect } from "../water/terrainWaterEffects.ts";

export { fillTerrainHoles } from "./terrainFarTextures.ts";

const DRY_COVER: SurfaceCoverInput = {
  state: { wetness: 0, puddleFill: 0, snowCoverage: 0, snowDepth: 0 }, settings: WORLD_ENVIRONMENT_DEFAULTS.surface,
};

/** Forge's defaults (terrainRenderer.ts). */
export const TERRAIN_SLOT_CAPACITY = 64;
export const TERRAIN_UPLOADS_PER_FRAME = 4;
/**
 * Angular slack of the frustum cull, in radians of view distance: a node is
 * dropped only when it lies this far past a side plane (plus 1% of a leaf), so
 * a re-select every 0.1° of turn never shows a gap at the screen edge.
 */
const CULL_ANGULAR_PAD = 0.005;
/** cos(0.1°): a side plane turning further than this re-selects. */
const CULL_RESELECT_COS = Math.cos((0.1 * Math.PI) / 180);

/** A light that renders a shadow map through an orthographic camera aimed at its target. */
export interface TerrainShadowCaster {
  readonly castShadow: boolean;
  readonly shadow: { readonly camera: THREE.Camera; updateMatrices(light: THREE.Object3D): void };
  readonly target: THREE.Object3D;
  updateWorldMatrix(updateParents: boolean, updateChildren: boolean): void;
}

/**
 * The shadow-casting directional lights placed directly under `parents` (the
 * scene and the world's root hold every sun; walking the whole scene each frame
 * found no other). A sun with cascades (three's CSMShadowNode) casts through its
 * cascade lights, which sit beside it; the sun's own shadow camera is left out.
 */
export function terrainShadowCasters(...parents: readonly THREE.Object3D[]): TerrainShadowCaster[] {
  const casters: TerrainShadowCaster[] = [];
  for (const parent of parents) for (const object of parent.children) {
    const light = object as unknown as Partial<TerrainShadowCaster> & { shadow?: { camera?: THREE.Camera; shadowNode?: { lights?: unknown } } };
    if (!object.visible || !light.castShadow || !light.target || !light.shadow?.camera) continue;
    if (!(light.shadow.camera as THREE.OrthographicCamera).isOrthographicCamera) continue;
    if (Array.isArray(light.shadow.shadowNode?.lights)) continue;
    casters.push(light as TerrainShadowCaster);
  }
  return casters;
}

function arrayTexture(data: Float32Array | Uint16Array | Uint8Array, size: number, layers: number, format: THREE.PixelFormat, type: THREE.TextureDataType, filter: THREE.MagnificationTextureFilter): THREE.DataArrayTexture {
  const tex = new THREE.DataArrayTexture(data, size, size, layers);
  tex.format = format;
  tex.type = type;
  tex.magFilter = filter;
  tex.minFilter = filter;
  tex.generateMipmaps = false;
  tex.needsUpdate = true;
  return tex;
}

export interface TerrainViewOptions {
  readonly def: WorldTerrainDef;
  readonly global: TerrainGlobalAttributes;
  /** The live tile map: every tile, or the ones a stream holds (it writes this map). */
  readonly tiles: ReadonlyMap<string, TerrainTileData>;
  readonly layers: readonly TerrainLayerInput[];
  readonly snowLayer?: TerrainLayerInput;
  /** Tile slots on the GPU (default: every tile, at most 64). */
  readonly slotCapacity?: number;
  /** New tile uploads per update (default 4). */
  readonly uploadsPerFrame?: number;
  /** Quality hooks (`terrainSelfShadow`, `terrainFarTiling`, `terrainSteepProjection`); on by default. */
  readonly selfShadow?: boolean;
  readonly farTiling?: boolean;
  readonly steepProjection?: boolean;
  /** An editor terrain: the Landscape view modes are compiled in (`setEditorView`, 5d step 3). */
  readonly editorViews?: boolean;
  /** The precipitation cover (plan phase W3): sheltered terrain stays dry. */
  readonly sheltered?: TerrainMaterialInput["sheltered"];
  /** The world's runtime tracks (phase 8b): drawn where a paint layer takes them, refined inside their window. */
  readonly tracks?: TerrainTracks;
  /** This world can put weather snow above a terrain with no authored soft layer. */
  readonly trackSnow?: boolean;
  /** CDLOD levels below the tile spacing inside the track window (`terrainTrackDetailLevels`; default 2). */
  readonly trackDetailLevels?: number;
  readonly surfaceCache?: Pick<TerrainSurfaceCache, "register" | "invalidate" | "samplePaint"> & Partial<Pick<TerrainSurfaceCache, "prepare">>;
  /** The host's warmup queue: the surface cache's batch of a coming profile compiles in it. */
  readonly warm?: (work: WarmupWork) => Promise<void>;
  readonly terrainSurfaceShading?: TerrainSurfaceShading;
}

/** 1 m tiles: 0.5 m and 0.25 m vertices near the camera inside the track window. */
export const DEFAULT_TRACK_DETAIL_LEVELS = 2;

export interface TerrainSelection {
  readonly nodes: number;
  readonly slotNodes: number;
  readonly standIns: number;
}

/** Main thread time a frame gives to sampling a coming profile's road grid, ms. */
const PREFILL_BUDGET_MS = 3;

/** What a quality profile compiles into the terrain's material. */
export interface TerrainQuality {
  /** The generated roads' and rivers' detail; undefined leaves it. */
  readonly road?: RoadRenderDetail;
  readonly farTiling: boolean;
  readonly shading: TerrainSurfaceShading;
  readonly steepProjection: boolean;
  readonly selfShadow: boolean;
}

/** A profile compiling off the frame: its material, and its own grid and paint when the road detail changes. */
interface PendingQuality {
  readonly quality: TerrainQuality;
  readonly controller: AbortController;
  readonly road: { readonly regional: ReturnType<typeof terrainRegionGeometry>; readonly paint: TerrainRegionPaint | null } | null;
}

export class TerrainView {
  private cover: SurfaceCoverInput | null = null;
  private paintMaps?: { near: THREE.DataArrayTexture; far: THREE.DataArrayTexture; bytes: Uint8Array; snow: boolean };

  /** Only terrains with authored weather pay for two extra planes per slot. */
  private enableWeatherPaint(data: Uint8Array): void {
    if (this.paintMaps?.snow) return;
    // Wet-only edits don't enable snow LOD refinement or the snow material.
    let snow = false;
    for (let i = 0; i < data.length / 2; i += 4) {
      if (data[i] || data[i + 3]) { snow = true; break; }
    }
    if (this.paintMaps) {
      if (snow) {
        this.paintMaps.snow = true;
        this.setSurfaceCover(this.cover);
      }
      return;
    }
    const { map, weatherPaint } = this.global;
    const bytes = new Uint8Array(this.weights.length);
    const near = arrayTexture(bytes, this.def.tileQuads + 1, bytes.length / (4 * this.tileTexels), THREE.RGBAFormat, THREE.UnsignedByteType, THREE.LinearFilter);
    const far = new THREE.DataArrayTexture(weatherPaint ?? new Uint8Array(map.width * map.height * 8), map.width, map.height, 2);
    far.minFilter = far.magFilter = THREE.LinearFilter;
    far.needsUpdate = true;
    this.paintMaps = { near, far, bytes, snow };
    this.rebuildMaterial();
    this.setSurfaceCover(this.cover);
  }
  private waterLighting: Node<"vec4"> | null = null;
  private waterCoverage: Node<"float"> | null = null;
  private waterSources: readonly TerrainWaterEffect[] | null = null;

  setWaterLighting(sources: readonly TerrainWaterEffect[], create: () => Node<"vec4">, coverage: () => Node<"float"> | null): void {
    if (sources === this.waterSources) return;
    if (!this.waterSources && sources.length === 0) { this.waterSources = sources; return; }
    this.waterSources = sources;
    this.waterLighting = sources.length > 0 ? create() : null;
    this.waterCoverage = coverage();
    this.rebuildMaterial();
  }
  private snowPadding = 0;
  private farTint: TerrainFarTint | null = null;
  private seasonState: SeasonState | null = null;
  private editorView = { mode: "lit" as TerrainEditorView["mode"], layer: -1, surface: [] as readonly (readonly [number, number, number])[], geologyPaint: false };
  private overlayKey?: { mode: GeologyView; bytes: Uint8Array | undefined; geology: WorldTerrainDef["geology"]; frame: string };
  private readonly overlayPixels?: Uint8Array<ArrayBuffer>;
  setSeason(state: SeasonState | null): void {
    if (this.seasonState?.season === state?.season && this.seasonState?.seasonFrom === state?.seasonFrom
      && this.seasonState?.seasonProgress === state?.seasonProgress) return;
    this.seasonState = state;
    this.materialInput.season?.update(state);
    if (this.farTint?.seasonal) this.terrainMaterial.setFarTint(this.farTint, state);
  }

  setSurfaceCover(input: SurfaceCoverInput | null): void {
    if (this.paintMaps && !input) input = DRY_COVER;
    this.cover = input;
    this.terrainMaterial.setSurfaceCover(input);
    const padding = input && (this.paintMaps?.snow || snowCoverDepth(input.state, input.settings.snowSpread) > 0)
      ? SNOW_DEPTH_LIMIT * (1 + SNOW_DRIFT_DEPTH_SHARE) + ROAD_SNOW_MAX_LIFT + (input.settings.snowTraffic ? SNOW_PLOUGH_MAX_RISE + SNOW_TRAFFIC.ridgeMax : 0) : 0;
    if (padding !== this.snowPadding) {
      this.snowPadding = padding;
      this.selectionDirty = true;
    }
  }

  /**
   * The far foliage tint (plan 5c F3, Forge's TerrainRenderer.setFarTint): coverage per far map sample into
   * the far map normals' spare alpha, start / end / colour into the material; null clears it.
   */
  setFarTint(tint: (TerrainFarTint & { readonly coverage: Float32Array }) | null): void {
    const texture = this.farTextures.textures[1];
    const { width, height } = texture.image as { width: number; height: number };
    if (tint && tint.coverage.length !== width * height) throw new Error("terrain: far tint does not match the far map");
    const halves = (texture.image as { data: Uint16Array }).data;
    for (let i = 0; i < width * height; i += 1) halves[i * 4 + 3] = THREE.DataUtils.toHalfFloat(tint ? tint.coverage[i]! : 0);
    texture.needsUpdate = true;
    this.farTint = tint;
    this.terrainMaterial.setFarTint(this.farTint, this.seasonState);
  }
  readonly mesh: THREE.Mesh<THREE.InstancedBufferGeometry, THREE.MeshStandardNodeMaterial>;
  /** World position of terrain-local 0. */
  readonly origin: THREE.Vector3;
  /** The live tiles as a render source (heights relative to the datum, terrain-local frame). */
  readonly source: TerrainRenderSource;
  readonly global: TerrainGlobalAttributes;
  private readonly def: WorldTerrainDef;
  private readonly tileTexels: number;
  private readonly declared: ReadonlySet<string>;
  /** Every declared tile fits in a slot and is loaded at once: residency never changes. */
  private readonly allResident: boolean;
  private readonly uploadsPerFrame: number;
  private readonly heights: Float32Array;
  /** Half floats: normal X / Z per texel (Forge's slot format). */
  private readonly normals: Uint16Array;
  private readonly weights: Uint8Array;
  private readonly normalScratch: Float32Array;
  private readonly heightTex: THREE.DataArrayTexture;
  private readonly normalTex: THREE.DataArrayTexture;
  private readonly weightTex: THREE.DataArrayTexture;
  private readonly bounds: TerrainWorldHeightBounds;
  private readonly selector: TerrainLodSelector;
  private readonly pool: TerrainSlotPool;
  private terrainMaterial: TerrainMaterial;
  private readonly farTextures: ReturnType<typeof createTerrainFarTextures>;
  private readonly surfaceCache: TerrainViewOptions["surfaceCache"];
  private readonly surfaceView: TerrainSurfaceView;
  private readonly warm: TerrainViewOptions["warm"];
  private readonly removeSurface: (() => void) | undefined;
  private readonly surfaceOrigin = new THREE.Vector3();
  private readonly layerTextures: TerrainLayerTextures;
  private readonly materialInput: Omit<TerrainMaterialInput, "farTiling">;
  private surfaceInput: Omit<TerrainMaterialInput, "farTiling">;
  private surfaceShading: TerrainMaterialInput["surfaceShading"];
  private farTiling: boolean;
  private steepProjection: boolean;
  /** Tiles that hold a slot and want it; the pool may still cache released ones. */
  private readonly active = new Set<string>();
  /** Tiles whose slot holds their current data. */
  private readonly uploaded = new Set<string>();
  /**
   * Uploaded tiles whose seam normals a neighbour's arrival / departure changed: re-uploaded once at the next
   * `update`, skipped if they left meanwhile (P0: a teleport's tiles leave one by one in one frame, and each
   * re-uploaded its neighbours about to leave too: ~120 ms frames).
   */
  private readonly seamDirty = new Set<string>();
  private waiting = 0;
  private readonly lastCamera = new THREE.Vector3(Number.NaN, Number.NaN, Number.NaN);
  /** Side planes in selector space: the view camera's, then each shadow caster's; null until the first update. */
  private cullPlanes: THREE.Plane[][] | null = null;
  /** The frozen camera `cullPlanes` are held at (`update`'s `hold`). */
  private heldCamera: THREE.Camera | null = null;
  private readonly cullFrustum = new THREE.Frustum();
  private readonly cullMatrix = new THREE.Matrix4();
  private readonly cameraScratch = new THREE.Vector3();
  private selectionDirty = true;
  private last: TerrainSelection = { nodes: 0, slotNodes: 0, standIns: 0 };
  /** The tracks this terrain draws (null: none of its layers takes them), their detail levels and the window revision selected for. */
  private readonly tracks: TerrainTracks | null;
  private trackDetailLevels: number;
  private trackRevision = -1;
  private regional: ReturnType<typeof terrainRegionGeometry> = null;
  private readonly snowMaps: SnowTrackOwner;
  get snowTracksReady() { return this.snowMaps.ready; }

  /** The culling eye in world metres, before update converts it to terrain metres. */
  farSnow(eye: THREE.Vector3) {
    return { maps: this.snowMaps.bindings, eye, range: () => this.roadSnow ? this.regional?.grid?.range ?? 0 : 0,
      openings: () => this.roadSnow?.openings };
  }
  private roadTops: RoadTops | null = null;
  private surfaceRegions: { regions: readonly SurfaceRegion[]; options: TerrainRegionOptions } = { regions: [], options: {} };

  private get trafficView() { return this.materialInput.editorViews && this.editorView.mode === "snowUse"; }

  refreshSplines(): void {
    const hadUse = !!this.regional?.grid?.useProfiles.length;
    this.regional?.refreshSplines();
    this.pending?.road?.regional?.refreshSplines();
    if (!hadUse && this.regional?.grid?.useProfiles.length) this.rebuildMaterial();
    this.selectionDirty = true;
  }

  /** Physics reads the current grid's source, including after a quality swap or an edit. */
  get roadSnow() { return this.regional?.roadSnow ?? null; }

  private snowDoors?: ReadonlySet<SnowDoor>;
  setSnowDoors(doors: ReadonlySet<SnowDoor>): void { this.snowDoors = doors; }

  setRoadTops(tops: RoadTops | null): void {
    if (this.roadTops === tops) return;
    const hadUse = !!this.regional?.grid?.useProfiles.length;
    this.roadTops = tops;
    this.snowMaps.reset(tops);
    this.regional?.setRoadTops(tops);
    this.pending?.road?.regional?.setRoadTops(tops);
    // Only the first road ever drawn on a terrain made without one gets here.
    const added = tops !== null && !hadUse;
    if (!this.regional?.grid) return;
    this.selectionDirty = true;
    if (added) this.rebuildMaterial();
  }
  private regionalPaint: TerrainRegionPaint | null = null;
  private roadDetail: RoadRenderDetail | undefined;
  private pending: PendingQuality | null = null;
  private generatedRegions: { regions: readonly SurfaceRegion[]; options: TerrainRegionOptions } | undefined;
  private discardBake: (() => void) | undefined;

  constructor(options: TerrainViewOptions) {
    const { def, global, tiles } = options;
    this.surfaceCache = options.surfaceCache;
    this.surfaceShading = this.shadingInput(options.terrainSurfaceShading);
    this.def = def;
    this.global = global;
    this.origin = new THREE.Vector3(def.origin[0], def.origin[1], def.origin[2]);
    this.source = worldTerrainRenderSource(def, tiles, global);
    const size = def.tileQuads + 1;
    this.tileTexels = size * size;
    this.declared = new Set(def.tiles.map(({ key }) => key));
    const capacity = Math.max(1, Math.min(this.declared.size, options.slotCapacity ?? TERRAIN_SLOT_CAPACITY));
    this.allResident = this.declared.size <= capacity && [...this.declared].every((key) => tiles.has(key));
    this.uploadsPerFrame = options.uploadsPerFrame ?? TERRAIN_UPLOADS_PER_FRAME;
    this.pool = new TerrainSlotPool(capacity);

    this.heights = new Float32Array(this.tileTexels * capacity);
    this.normals = new Uint16Array(this.tileTexels * 2 * capacity);
    this.weights = new Uint8Array(this.tileTexels * 4 * TERRAIN_WEIGHT_BLOCKS * capacity);
    this.normalScratch = new Float32Array(this.tileTexels * 2);
    this.heightTex = arrayTexture(this.heights, size, capacity, THREE.RedFormat, THREE.FloatType, THREE.NearestFilter);
    this.normalTex = arrayTexture(this.normals, size, capacity, THREE.RGFormat, THREE.HalfFloatType, THREE.LinearFilter);
    this.weightTex = arrayTexture(this.weights, size, capacity * TERRAIN_WEIGHT_BLOCKS, THREE.RGBAFormat, THREE.UnsignedByteType, THREE.LinearFilter);

    this.bounds = new TerrainWorldHeightBounds(this.source, TERRAIN_PATCH_QUADS);
    const { map } = global;
    this.farTextures = createTerrainFarTextures(global, this.bounds.range().min);
    const [globalHeightTex, globalNormalTex, globalWeightTex] = this.farTextures.textures;

    const world = { tileQuads: def.tileQuads, spacing: def.spacing, tilesX: def.tilesX, tilesZ: def.tilesZ, origin: [0, 0, 0] as [number, number, number] };
    this.selector = new TerrainLodSelector(world, (level, ix, iz) => this.bounds.node(level, ix, iz), { patchQuads: TERRAIN_PATCH_QUADS, extent: this.source.extent });
    this.layerTextures = createTerrainLayerTextures(options.layers, options.snowLayer);
    this.snowMaps = new SnowTrackOwner(this.layerTextures.albedo?.anisotropy ?? this.layerTextures.normals?.anisotropy ?? 1);
    const { leafSize, range0, patchQuads } = this.selector.settings;
    Object.assign(this.snowMaps.bindings.corridor.grid.value, { x: leafSize / patchQuads, y: range0 });
    this.tracks = options.tracks && (options.trackSnow || options.layers.some((layer) => layer.tracks || layer.wetTracks)) ? options.tracks : null;
    this.trackDetailLevels = options.trackDetailLevels ?? DEFAULT_TRACK_DETAIL_LEVELS;
    this.farTiling = options.farTiling ?? true;
    this.steepProjection = options.steepProjection ?? true;
    let geologyOverlay: THREE.DataTexture | undefined;
    if (options.editorViews) {
      const [width, height] = geologyOverlaySize(def);
      this.overlayPixels = new Uint8Array(width * height * 4);
      geologyOverlay = new THREE.DataTexture(this.overlayPixels, width, height);
      geologyOverlay.name = "terrain-geology";
      // Nearest: three then binds no sampler for it (the material filters it).
      geologyOverlay.minFilter = geologyOverlay.magFilter = THREE.NearestFilter;
      geologyOverlay.needsUpdate = true;
    }
    this.materialInput = {
      heights: this.heightTex,
      normals: this.normalTex,
      weights: this.weightTex,
      globalHeights: globalHeightTex,
      globalNormals: globalNormalTex,
      globalWeights: globalWeightTex,
      globalSize: [map.width, map.height],
      globalSpacing: map.stride * def.spacing,
      origin: this.origin,
      spacing: def.spacing,
      tileVertices: size,
      extent: this.source.extent,
      patchQuads: TERRAIN_PATCH_QUADS,
      layers: options.layers,
      season: createTerrainSeason(def.layers),
      layerTextures: this.layerTextures,
      editorViews: options.editorViews === true,
      ...(geologyOverlay ? { geologyOverlay } : {}),
      trackSnow: options.trackSnow === true,
      ...(options.sheltered ? { sheltered: options.sheltered } : {}),
      ...(this.tracks ? { tracks: this.tracks } : {}),
    };
    const material = createTerrainMaterial({ ...this.materialInput, farTiling: this.farTiling, steepProjection: this.steepProjection,
      ...(this.surfaceShading ? { surfaceShading: this.surfaceShading } : {}) });
    this.terrainMaterial = material;
    const leaves = (def.tilesX * def.tilesZ * def.tileQuads * def.tileQuads) / (TERRAIN_PATCH_QUADS * TERRAIN_PATCH_QUADS);
    this.mesh = new THREE.Mesh(createTerrainPatchGeometry(TERRAIN_PATCH_QUADS, Math.min(leaves, 1024)), material.material);
    this.mesh.name = `terrain/${def.name}`;
    this.mesh.frustumCulled = false;
    this.mesh.castShadow = options.selfShadow ?? true;
    this.mesh.receiveShadow = true;

    this.surfaceInput = this.materialInput;
    if (global.weatherPaint) this.enableWeatherPaint(global.weatherPaint);
    if (this.allResident) for (const key of this.declared) this.makeResident(key);
    const terrain = this;
    this.warm = options.warm;
    this.surfaceView = {
      get input() { return terrain.surfaceInput; },
      tilesX: def.tilesX, tilesZ: def.tilesZ, tileSize: def.tileQuads * def.spacing,
      origin: () => this.mesh.getWorldPosition(this.surfaceOrigin).add(this.origin),
      slot: (x, z) => {
        const key = tileKey(x, z);
        if (this.uploaded.has(key)) return this.pool.slotOf(key)!;
        return this.declared.has(key) ? null : undefined;
      },
    };
    this.removeSurface = this.surfaceCache?.register(this.surfaceView);
    // Until the first camera update, draw the whole grid from a far viewpoint.
    const [width, depth] = this.source.extent;
    this.select(new THREE.Vector3(width / 2, Number.MAX_SAFE_INTEGER / 4, depth / 2), false);
  }

  /** Tiles drawn from a slot at full resolution. */
  get residentTileCount(): number {
    return this.uploaded.size;
  }

  /** Loaded tiles that want a slot and have no current upload yet (the last update's count). */
  get pendingUploads(): number {
    return this.waiting;
  }

  /** The last selection's counts. */
  get selection(): TerrainSelection {
    return this.last;
  }

  /** Quality hook (`terrainTrackDetailLevels`): re-selects on the next update when it changes. */
  setTrackDetailLevels(levels: number): void {
    const next = Number.isFinite(levels) ? Math.max(0, Math.floor(levels)) : 0;
    if (next === this.trackDetailLevels) return;
    this.trackDetailLevels = next;
    this.selectionDirty = true;
  }

  setRoadDetail(detail: RoadRenderDetail): void {
    if (detail === this.roadDetail) return;
    this.roadDetail = detail;
    if (this.generatedRegions) this.setSurfaceRegions(this.generatedRegions.regions, this.generatedRegions.options);
  }

  /**
   * Replace the opt-in world profiles and fixed beds for the next update. An empty list clears them.
   * `area`: only the sources' content changed, and only there (an edit); what is drawn elsewhere stays.
   */
  setSurfaceRegions(regions: readonly SurfaceRegion[], options: TerrainRegionOptions = {}, area?: readonly TerrainWorldBounds[]): void {
    this.surfaceRegions = { regions, options };
    const { roadLayer: _discardedRoadLayer, paintGround, ...otherOptions } = options;
    this.generatedRegions = options.roadLayer !== undefined || regions.some(r => r.discardOnEdit) ? { regions, options } : undefined;
    const detail = this.generatedRegions ? this.roadDetail : undefined;
    this.discardBake = this.generatedRegions
      ? () => this.setSurfaceRegions(regions.filter(r => !r.discardOnEdit), otherOptions)
      : undefined;
    this.dropPending();
    const previous = this.regional;
    const next = area && previous?.replace(regions, options) ? previous : terrainRegionGeometry(this.def, this.source, regions, options, detail, this.trafficView);
    next?.setRoadTops(this.roadTops);
    const priorPaint = this.regionalPaint;
    const paint = this.paintProfiles(regions, options);
    const reusePaint = priorPaint && (detail
      ? priorPaint.input.spans === detail.paintSpans && priorPaint.input.quads === detail.paintQuads
      : priorPaint.input.spans === REGIONAL_PAINT_SPANS && priorPaint.input.quads === REGIONAL_PAINT_QUADS);
    this.regionalPaint = paint.length ? (reusePaint ? priorPaint : new TerrainRegionPaint(this.def, this.source,
      bounds => this.surfaceCache?.invalidate(bounds), detail?.paintSpans, detail?.paintQuads)) : null;
    this.regionalPaint?.setRegions(paint, area, paintGround);
    this.regional = next;
    if (!!previous !== !!next) {
      const geometry = this.mesh.geometry;
      this.mesh.geometry = createTerrainPatchGeometry(TERRAIN_PATCH_QUADS, geometry.getAttribute("terrainNodeA").count, !!next);
      geometry.dispose();
    }
    const changed = this.regionalPaint !== priorPaint || options.roadLayer !== this.surfaceInput.roadLayer;
    if (changed) {
      this.surfaceInput = { ...this.materialInput,
        ...(this.regionalPaint ? { regionalPaint: this.regionalPaint.input } : {}),
        ...(options.roadLayer === undefined ? {} : { roadLayer: options.roadLayer }) };
      this.surfaceCache?.invalidate(null);
    }
    const swapped = previous !== next;
    if ((swapped && (previous?.grid || next?.grid || !!previous !== !!next)) || changed) this.rebuildMaterial();
    if (swapped) previous?.grid?.dispose();
    if (priorPaint !== this.regionalPaint) priorPaint?.dispose();
    if (previous || next) this.selectionDirty = true;
  }

  /** The sources painted finer than the terrain's own vertices. */
  private paintProfiles(regions: readonly SurfaceRegion[], options: TerrainRegionOptions): readonly SurfaceRegion[] {
    const baked = options.bakedSources ?? new Set(this.def.splines?.map(s => s.id));
    return regions.filter(region => region.paintSpacing !== undefined && region.paintSpacing < this.def.spacing && !baked.has(region.source));
  }

  /** A live terrain or spline edit invalidates any reconstruction from its old bake. */
  discardGeneratedSurface(): void {
    this.discardBake?.();
  }

  /** Terrain-local height range including regional targets and additive strokes. */
  heightRange(): { min: number; max: number } {
    const range = this.bounds.range();
    return this.regional?.range(range) ?? range;
  }

  /** The material's height probe (G8): same vertex stage and hole cut, world position per pixel. */
  heightProbe(): THREE.MeshBasicNodeMaterial {
    return this.terrainMaterial.heightProbe();
  }

  paintProbe(block: 0 | 1): THREE.MeshBasicNodeMaterial {
    return this.terrainMaterial.paintProbe(block);
  }

  get regionalPaintStats() { return this.regionalPaint?.stats; }

  async bakeRoadPaint(terrain: EditableTerrain, id: string, signal: AbortSignal, progress: (done: number, total: number) => void) {
    if (!this.regionalPaint) throw new Error("Bölgesel boya hazır değil.");
    return this.regionalPaint.bakeRoad(terrain, id, signal, progress);
  }

  /** The drawn surface as the CPU twin reads it: the last selection, its LOD camera, the tiles and the filled far map. */
  visualSurface(includeSnow = false): { surface: TerrainVisualSurface; nodes: TerrainDrawnNode[] } {
    const geometry = this.mesh.geometry;
    const a = geometry.getAttribute("terrainNodeA");
    const b = geometry.getAttribute("terrainNodeB");
    const d = geometry.getAttribute("terrainNodeD");
    const tileSize = this.def.tileQuads * this.def.spacing;
    const nodes: TerrainDrawnNode[] = [];
    for (let i = 0; i < geometry.instanceCount; i += 1) {
      const slot = Math.floor(a.getW(i) + 0.5);
      nodes.push({
        x0: a.getX(i), z0: a.getY(i), size: a.getZ(i),
        tile: slot >= 0 ? { x: Math.round(b.getX(i) / tileSize), z: Math.round(b.getY(i) / tileSize) } : null,
        morph: [b.getZ(i), b.getW(i)],
        ...(d ? { edgeMorph: [d.getX(i), d.getY(i), d.getZ(i), d.getW(i)] as const } : {}),
      });
    }
    const { map } = this.global;
    const cover = this.cover;
    // The tracks read world X/Z: terrain-local plus the drawn origin.
    const placed = new THREE.Vector3().setFromMatrixPosition(this.mesh.matrixWorld).add(this.origin);
    // This frame's texels: a readback compares against them after later frames have moved on.
    const tracks = this.tracks?.texels.window() ? this.tracks.texels.captureOffsets() : null;
    const snowTracks = (this.tracks?.snowCover.value ?? 0) > 0;
    const snowAt = includeSnow && this.snowPadding > 0 && cover ? terrainSnowSample({
      cover, tracks: this.roadSnow?.tracks, water: this.waterSources ?? [], profiles: this.regional?.profiles,
      origin: placed.toArray(),
      tileSlot: (x, z) => this.pool.slotOf(`${x}_${z}`) ?? -1,
      layers: this.materialInput.layers,
      tile: { width: this.def.tileQuads + 1, height: this.def.tileQuads + 1, spacing: this.def.spacing, normals: this.normals, weights: this.weights, weatherPaint: this.paintMaps?.bytes },
      far: {
        width: map.width, height: map.height, spacing: map.stride * this.def.spacing,
        normals: (this.farTextures.textures[1].image as { data: Uint16Array }).data, weights: this.global.weights, weatherPaint: this.global.weatherPaint,
      },
    }) : undefined;
    const regionalOffset = this.regional?.grid?.capture();
    const use = cover?.settings.snowTraffic ? emptySnowUse() : undefined;
    const road = this.roadSnow && { lift: 0, mask: 0, bank: 0, pattern: 0 };
    const surface: TerrainVisualSurface = {
        tileQuads: this.def.tileQuads, spacing: this.def.spacing, extent: this.source.extent, patchQuads: TERRAIN_PATCH_QUADS,
        tiles: this.source,
        global: { width: map.width, height: map.height, spacing: map.stride * this.def.spacing, heights: this.farTextures.heights },
        camera: [this.lastCamera.x, this.lastCamera.y, this.lastCamera.z],
        ...(regionalOffset ? { regionalOffset } : {}),
        ...(snowAt ? { snowOffset: (node: TerrainDrawnNode, x: number, y: number, z: number) => {
          if (road) regionalOffset!(x, z, terrainShaderHeight(surface, node, x, z), road, use);
          const { rise, lift, snowAccept } = snowAt(node, x, y, z, road?.lift, road?.mask, road?.bank, use, road?.pattern);
          if (!snowTracks || !tracks) return rise + lift;
          const wx = x + placed.x, wz = z + placed.z;
          const base = tracks.base(wx, wz);
          return rise + lift + terrainSnowTrackOffset(base, tracks.snow(wx, wz), rise, snowAccept, tracks.snowBerm(wx, wz)) - base;
        } } : {}),
        ...(tracks ? { trackOffset: (x: number, z: number) => tracks.base(x + placed.x, z + placed.z) } : {}),
    };
    return { surface, nodes };
  }

  /** Quality hook: cast shadows onto itself; re-selects on the next update (shadow frusta join the cull). */
  setSelfShadow(enabled: boolean): void {
    if (this.mesh.castShadow === enabled) return;
    this.mesh.castShadow = enabled;
    this.selectionDirty = true;
  }

  get terrainShading(): TerrainSurfaceShading {
    return this.surfaceShading?.mode ?? "classic";
  }

  private shadingInput(mode?: TerrainSurfaceShading): TerrainMaterialInput["surfaceShading"] {
    if (mode === "bound") return { mode };
    if (mode === "cache" && this.surfaceCache) return { mode, sample: this.surfaceCache.samplePaint };
    return undefined;
  }

  /** The far tiling break, the steep projection and the dev shading variant are compiled into the material. */
  setFarTiling(enabled: boolean, shading = this.terrainShading, steepProjection = this.steepProjection): void {
    if (this.farTiling === enabled && this.terrainShading === shading && this.steepProjection === steepProjection) return;
    this.farTiling = enabled;
    this.steepProjection = steepProjection;
    this.surfaceShading = this.shadingInput(shading);
    this.rebuildMaterial();
  }

  /**
   * Draws the profile's variant once `prepare` has compiled it on a stand-in; until then the present one stays.
   * A change of the ground's content meanwhile drops it, and the next call starts again.
   */
  setQuality(quality: TerrainQuality, prepare?: (objects: readonly THREE.Object3D[], signal: AbortSignal) => Promise<void>): void {
    const { farTiling, shading, steepProjection, selfShadow } = quality;
    const road = quality.road ?? this.roadDetail;
    if (!this.generatedRegions) this.roadDetail = road;
    const shows = (drawn: TerrainQuality) => (drawn.road ?? this.roadDetail) === road && drawn.farTiling === farTiling
      && drawn.shading === shading && drawn.steepProjection === steepProjection && drawn.selfShadow === selfShadow;
    if (this.pending && shows(this.pending.quality)) return;
    this.dropPending();
    if (shows({ farTiling: this.farTiling, shading: this.terrainShading, steepProjection: this.steepProjection, selfShadow: this.mesh.castShadow })) return;
    const regions = road !== this.roadDetail ? this.generatedRegions : undefined;
    const regional = regions ? terrainRegionGeometry(this.def, this.source, regions.regions, regions.options, road, this.trafficView) : this.regional;
    regional?.setRoadTops(this.roadTops);
    // Without a grid to put in place of the drawn one the patch itself changes: no stand-in for that.
    if (!prepare || !regional !== !this.regional) {
      if (road) this.setRoadDetail(road);
      this.setSelfShadow(selfShadow);
      this.setFarTiling(farTiling, shading, steepProjection);
      return;
    }
    let paint: TerrainRegionPaint | null = null;
    if (regions) {
      const profiles = this.paintProfiles(regions.regions, regions.options);
      if (profiles.length) {
        const made: TerrainRegionPaint = paint = new TerrainRegionPaint(this.def, this.source,
          bounds => { if (this.regionalPaint === made) this.surfaceCache?.invalidate(bounds); }, road?.paintSpans, road?.paintQuads);
        made.setRegions(profiles, undefined, regions.options.paintGround);
      }
    }
    const { regionalPaint: _drawn, ...input } = this.surfaceInput;
    const surfaceInput = regions ? { ...input, ...(paint ? { regionalPaint: paint.input } : {}) } : this.surfaceInput;
    const surfaceShading = this.shadingInput(shading);
    const material = this.createMaterial({ surfaceInput, regional, farTiling, steepProjection, surfaceShading });
    const pending: PendingQuality = { quality, controller: new AbortController(), road: regions ? { regional, paint } : null };
    this.pending = pending;
    const standIn = new THREE.Mesh(this.mesh.geometry, material.material);
    standIn.name = `${this.mesh.name} quality`;
    standIn.matrixAutoUpdate = false;
    standIn.matrix.copy(this.mesh.matrixWorld);
    standIn.castShadow = selfShadow;
    standIn.receiveShadow = true;
    standIn.userData[REFLECTED_STAND_IN] = true;
    const surface = this.surfaceView, { warm } = this;
    void prepare([standIn], pending.controller.signal)
      .then(() => (surface && warm && surfaceInput !== this.surfaceInput && this.pending === pending
        ? this.surfaceCache?.prepare?.(surface, surfaceInput, warm) : undefined))
      .catch((error: unknown) => console.warn("forge render: terrain quality warmup failed", error))
      .then(() => {
        // Its resources go only now: a material disposed while it compiles can stall the queue.
        if (this.pending !== pending) {
          material.material.dispose();
          if (regions) regional?.grid?.dispose();
          paint?.dispose();
          return;
        }
        this.pending = null;
        const before = { regional: this.regional, paint: this.regionalPaint };
        this.farTiling = farTiling;
        this.steepProjection = steepProjection;
        this.surfaceShading = surfaceShading;
        this.surfaceInput = surfaceInput;
        this.roadDetail = road;
        this.setSelfShadow(selfShadow);
        if (regions) {
          this.regional = regional;
          this.regionalPaint = paint;
          this.surfaceCache?.invalidate(null);
        }
        this.useMaterial(material);
        if (regions) {
          before.regional?.grid?.dispose();
          before.paint?.dispose();
        }
      });
  }

  private dropPending(): void {
    this.pending?.controller.abort();
    this.pending = null;
  }

  private rebuildMaterial(): void {
    this.dropPending();
    this.useMaterial(this.createMaterial({
      surfaceInput: this.surfaceInput, regional: this.regional, farTiling: this.farTiling, steepProjection: this.steepProjection, surfaceShading: this.surfaceShading,
    }));
  }

  private createMaterial({ surfaceInput, regional, farTiling, steepProjection, surfaceShading }: {
    readonly surfaceInput: Omit<TerrainMaterialInput, "farTiling">;
    readonly regional: ReturnType<typeof terrainRegionGeometry>;
    readonly farTiling: boolean;
    readonly steepProjection: boolean;
    readonly surfaceShading: TerrainMaterialInput["surfaceShading"];
  }): TerrainMaterial {
    const banks = this.waterSources?.flatMap(s => s.riverBank ? [s.riverBank] : []);
    return createTerrainMaterial({ ...surfaceInput, farTiling, steepProjection,
      ...(this.paintMaps ? { weatherPaint: this.paintMaps } : {}),
      ...(regional ? { regionalEdges: true } : {}),
      ...(regional?.grid ? { regional: regional.grid, roadSnow: !!regional.grid.useProfiles.length, snowMaps: this.snowMaps.bindings } : {}),
      ...(surfaceShading ? { surfaceShading } : {}),
      ...(banks?.length ? { riverBanks: { banks, ids: this.def.layers.map(layer => layer.id) } } : {}),
      waterLighting: this.waterLighting, submerged: this.waterCoverage, snowMask: terrainSnowMask(this.waterSources ?? []) });
  }

  private useMaterial(material: TerrainMaterial): void {
    const previous = this.mesh.material;
    material.setLodCamera(this.lastCamera.x, this.lastCamera.y, this.lastCamera.z);
    this.terrainMaterial = material;
    material.setSurfaceCover(this.cover);
    material.setFarTint(this.farTint, this.seasonState);
    this.applyEditorView();
    this.mesh.material = material.material;
    previous.dispose();
    this.selectionDirty = true;
  }

  /**
   * The Landscape view mode (Forge's setAppearance): lit, or the height / slope /
   * layer `layer` preview. Only a view built with `editorViews` shows it; the
   * height view spans the terrain's current height range.
   */
  setEditorView(mode: TerrainEditorView["mode"], layer: number, surface: readonly (readonly [number, number, number])[] = [],
    geologyView: GeologyView = "protection", bytes?: Uint8Array): void {
    const geologyPaint = mode === "geology" && geologyView === "paint";
    const overlay = this.materialInput.geologyOverlay;
    if (overlay && this.overlayPixels && mode === "geology" && geologyView !== "paint") {
      const { geology, origin } = this.def;
      const frame = `${origin}/${geology?.offset}`;
      const key = this.overlayKey;
      if (!key || key.mode !== geologyView || key.bytes !== bytes || key.geology !== geology || key.frame !== frame) {
        rasterizeGeologyOverlay(this.def, geologyView, bytes, this.overlayPixels);
        this.overlayKey = { mode: geologyView, bytes, geology, frame };
        overlay.needsUpdate = true;
      }
    }
    const same = surface.length === this.editorView.surface.length
      && surface.every((rgb, i) => rgb.every((value, axis) => value === this.editorView.surface[i]![axis]));
    if (this.editorView.mode === mode && this.editorView.layer === layer && same && this.editorView.geologyPaint === geologyPaint) return;
    const wasTraffic = this.trafficView;
    this.editorView = { mode, layer, surface, geologyPaint };
    if (wasTraffic !== this.trafficView) {
      this.selectionDirty = true;
      if (!this.regional?.grid || this.regional.previewOnly) {
        this.setSurfaceRegions(this.surfaceRegions.regions, this.surfaceRegions.options);
      }
    }
    this.applyEditorView();
  }

  private applyEditorView(): void {
    const { min, max } = this.bounds.range();
    this.terrainMaterial.setEditorView({ ...this.editorView, heightMin: min, heightMax: max });
  }

  /** Streaming changed tile `key`'s residency; the global map never changes (Forge's refreshTile). */
  refreshTile(key: string): void {
    this.regional?.tilesChanged();
    this.pending?.road?.regional?.tilesChanged();
    this.regionalPaint?.tileChanged(key);
    this.pending?.road?.paint?.tileChanged(key);
    const { x, z } = parseTileKey(key)!;
    const span = this.def.tileQuads * this.def.spacing;
    this.regional?.grid?.invalidateTile(x, z, span);
    this.pending?.road?.regional?.grid?.invalidate();
    this.bounds.refreshTile(key);
    this.active.delete(key);
    const uploaded = this.uploaded.delete(key);
    if (uploaded || this.regionalPaint) this.invalidateSurface(key, undefined, uploaded);
    this.pool.release(key);
    if (this.allResident && this.source.tile(x, z)) this.makeResident(key);
    // A neighbour arriving / leaving changes central differences along the seam: re-uploaded at the next update.
    for (let dz = -1; dz <= 1; dz += 1) {
      for (let dx = -1; dx <= 1; dx += 1) {
        const neighbour = tileKey(x + dx, z + dz);
        if (neighbour !== key && this.uploaded.has(neighbour)) this.seamDirty.add(neighbour);
      }
    }
    this.selectionDirty = true;
  }

  /** The seams `refreshTile` left: each still uploaded tile once. */
  private flushSeams(): void {
    for (const key of this.seamDirty) {
      const slot = this.pool.slotOf(key);
      if (this.uploaded.has(key) && slot !== undefined) this.uploadTile(key, slot);
    }
    this.seamDirty.clear();
  }

  /**
   * Tile `key`'s data changed inside `rect` (tile-local inclusive vertices; an
   * edit): its slot, the neighbours' normals along the seam, the node bounds and
   * the far map follow (Forge's TerrainRenderer.updateTile). A game's own ground
   * (`replaced`) comes as a new tile object and leaves the generated rivers and
   * roads standing. So does an edit session (`kept`), which gives the detail its
   * edits leave through `setSurfaceRegions`. Any other edit puts them out of date.
   */
  updateTile(key: string, rect: TerrainVertexRect, source: "edited" | "kept" | "replaced" = "edited"): void {
    this.regionalPaint?.tileChanged(key);
    this.pending?.road?.paint?.tileChanged(key);
    const coord = parseTileKey(key)!;
    const tile = this.source.tile(coord.x, coord.z);
    if (!tile) return;
    if (source === "edited") this.discardGeneratedSurface();
    this.regional?.grid?.invalidate();
    this.pending?.road?.regional?.grid?.invalidate();
    invalidateTerrainTileRange(tile);
    if (source === "replaced") this.bounds.refreshTile(key);
    else this.bounds.updateTile(key, rect);
    if (this.uploaded.has(key)) this.uploadTile(key, this.pool.slotOf(key)!, rect);
    else if (this.regionalPaint) this.invalidateSurface(key, rect, false);
    // The dirty vertices and their one-vertex normal reach, in the adjacent tiles (corner copies of a seam vertex too).
    const last = this.def.tileQuads;
    for (let dz = -1; dz <= 1; dz += 1) {
      for (let dx = -1; dx <= 1; dx += 1) {
        if (dx === 0 && dz === 0) continue;
        const neighbour = tileKey(coord.x + dx, coord.z + dz);
        if (!this.uploaded.has(neighbour)) continue;
        const overlap = (pad: number): TerrainVertexRect | null => {
          const area = {
            x0: Math.max(0, rect.x0 - pad - dx * last), x1: Math.min(last, rect.x1 + pad - dx * last),
            z0: Math.max(0, rect.z0 - pad - dz * last), z1: Math.min(last, rect.z1 + pad - dz * last),
          };
          return area.x0 <= area.x1 && area.z0 <= area.z1 ? area : null;
        };
        const normals = overlap(1);
        if (normals) this.uploadTile(neighbour, this.pool.slotOf(neighbour)!, overlap(0), normals);
      }
    }
    const globalRect = updateTerrainGlobalAttributes(this.global, this.source, key, rect);
    if (globalRect && this.global.weatherPaint) {
      if (!this.paintMaps) this.enableWeatherPaint(this.global.weatherPaint);
      const far = this.paintMaps!.far;
      if (far.image.data !== this.global.weatherPaint) (far.image.data as Uint8Array).set(this.global.weatherPaint);
      far.needsUpdate = true;
    }
    if (globalRect) writeTerrainFarTextures(this.global, this.farTextures, globalRect, this.bounds.range().min);
    if (this.editorView.mode === "height") this.applyEditorView();
    this.selectionDirty = true;
  }

  /**
   * Streams tile slots and re-selects for `camera` (Forge's updateLod): call
   * once a frame before rendering. While the terrain casts shadows, nodes
   * inside the casters' shadow frusta stay selected too. `cull: false` keeps
   * every node in range. `hold` (frozen culling): the planes stay as `camera`'s
   * first held update made them, since the casters go on following the camera
   * that draws.
   */
  update(camera: THREE.Camera, casters: readonly TerrainShadowCaster[], cull = true, hold = false): void {
    this.mesh.updateWorldMatrix(true, false);
    if (this.regional?.place(this.mesh.matrixWorld, this.origin)) this.selectionDirty = true;
    const changedDoors = this.snowDoors && this.regional?.syncDoors(this.snowDoors);
    const world = camera.getWorldPosition(this.cameraScratch);
    const { x, z } = world;
    const { snowCoverage = 0, snowThaw = 0, meltWater = 0 } = this.cover?.state ?? {};
    // The road film needs tracks through the last thaw and until the wheel lines dry.
    const snowTracks = this.snowPadding > 0 || (snowCoverage > 0 && snowThaw > 0) || meltWater > 0;
    this.snowMaps.update(this.roadSnow, snowTracks && !!this.cover?.settings.snowTraffic, x, z);
    const local = this.mesh.worldToLocal(world).sub(this.origin);
    if (this.seamDirty.size > 0) this.flushSeams();
    const residencyChanged = this.allResident ? false : this.updateResidency(local);
    const grid = this.pending?.road?.regional;
    if (grid) {
      grid.place(this.mesh.matrixWorld, this.origin);
      if (this.snowDoors) grid.syncDoors(this.snowDoors);
      grid.grid?.prefill(local.x, local.z, PREFILL_BUDGET_MS);
    }
    const coming = this.pending?.road?.paint;
    if (this.regionalPaint || coming) {
      const origin = this.mesh.getWorldPosition(this.surfaceOrigin).add(this.origin);
      this.regionalPaint?.update(x, z, origin.x, origin.z);
      // Painted by the time its material is drawn: a road does not vanish at the switch.
      coming?.update(x, z, origin.x, origin.z);
    }
    const threshold = this.selector.settings.leafSize * 0.01;
    let viewChanged: boolean;
    const held = hold && this.heldCamera === camera;
    this.heldCamera = hold ? camera : null;
    if (held) {
      viewChanged = false;
    } else if (cull) {
      viewChanged = this.updateCullPlanes(camera, this.mesh.castShadow ? casters : [], threshold);
    } else {
      viewChanged = this.cullPlanes !== null;
      this.cullPlanes = null;
    }
    if (this.tracks && this.tracks.texels.revision !== this.trackRevision) this.selectionDirty = true;
    // A leaf's ordinary movement tolerance can freeze the regional height fade
    // over several frames. Keep the grid, shader and CPU probe on the same pose.
    const samePose = this.regional?.grid ? local.equals(this.lastCamera) : local.distanceToSquared(this.lastCamera) < threshold * threshold;
    if (!residencyChanged && !viewChanged && !this.selectionDirty && samePose) {
      if (changedDoors) this.regional?.grid?.update(local.x, local.y, local.z);
      return;
    }
    this.select(local, cull);
  }

  dispose(): void {
    this.dropPending();
    this.removeSurface?.();
    this.mesh.removeFromParent();
    this.mesh.geometry.dispose();
    this.mesh.material.dispose();
    this.regional?.grid?.dispose();
    this.regionalPaint?.dispose();
    this.snowMaps.dispose();
    this.layerTextures.dispose();
    this.materialInput.geologyOverlay?.dispose();
    this.paintMaps?.near.dispose();
    this.paintMaps?.far.dispose();
    for (const tex of [this.heightTex, this.normalTex, this.weightTex, ...this.farTextures.textures]) tex.dispose();
  }

  private updateCullPlanes(camera: THREE.Camera, casters: readonly TerrainShadowCaster[], threshold: number): boolean {
    const sets: THREE.Plane[][] = [this.sidePlanes(camera)];
    for (const light of casters) {
      if (!light.castShadow) continue;
      light.updateWorldMatrix(true, false);
      light.target.updateWorldMatrix(true, false);
      light.shadow.updateMatrices(light as unknown as THREE.Object3D);
      sets.push(this.sidePlanes(light.shadow.camera));
    }
    const last = this.cullPlanes;
    let changed = !last || last.length !== sets.length;
    for (let set = 0; set < sets.length && !changed; set += 1) {
      for (let i = 0; i < 4 && !changed; i += 1) {
        const plane = sets[set]![i]!;
        const previous = last![set]![i]!;
        changed = plane.normal.dot(previous.normal) < CULL_RESELECT_COS || Math.abs(plane.constant - previous.constant) > threshold;
      }
    }
    if (changed) this.cullPlanes = sets;
    return changed;
  }

  /** `camera`'s four side planes in selector space. */
  private sidePlanes(camera: THREE.Camera): THREE.Plane[] {
    // Selector space -> clip: projection · view · terrain world · origin offset.
    this.cullMatrix
      .makeTranslation(this.origin.x, this.origin.y, this.origin.z)
      .premultiply(this.mesh.matrixWorld)
      .premultiply(camera.matrixWorldInverse)
      .premultiply(camera.projectionMatrix);
    const planes = this.cullFrustum.setFromProjectionMatrix(this.cullMatrix, camera.coordinateSystem, camera.reversedDepth).planes;
    return planes.slice(0, 4).map((plane) => plane.clone());
  }

  /**
   * Frustum test for one quadtree box, or undefined to keep every node. A box
   * stays when it is inside the view set or any shadow set, dropping only past
   * a padded side plane; in the view test its height span is widened to the
   * mirror of the terrain's whole height range.
   */
  private cullVisibility(cameraLocal: THREE.Vector3, cull: boolean): ((box: TerrainLodBox) => boolean) | undefined {
    const sets = cull ? this.cullPlanes : null;
    if (!sets) return undefined;
    const range = this.heightRange();
    const mirrorMin = 2 * range.min - range.max;
    const mirrorMax = 2 * (range.max + this.snowPadding) - range.min;
    const pad = this.selector.settings.leafSize * 0.01;
    const inside = (planes: readonly THREE.Plane[], box: TerrainLodBox, minY: number, maxY: number, slack: number): boolean => {
      for (const plane of planes) {
        const { x, y, z } = plane.normal;
        // The box corner furthest along the plane normal.
        const distance = x * (x > 0 ? box.maxX : box.minX) + y * (y > 0 ? maxY : minY) + z * (z > 0 ? box.maxZ : box.minZ) + plane.constant;
        if (distance < -slack) return false;
      }
      return true;
    };
    return (box) => {
      const dx = Math.max(box.minX - cameraLocal.x, 0, cameraLocal.x - box.maxX);
      const dz = Math.max(box.minZ - cameraLocal.z, 0, cameraLocal.z - box.maxZ);
      const slack = pad + CULL_ANGULAR_PAD * Math.hypot(dx, dz);
      const maxY = box.maxY + this.snowPadding;
      if (inside(sets[0]!, box, Math.min(box.minY, mirrorMin), Math.max(maxY, mirrorMax), slack)) return true;
      for (let set = 1; set < sets.length; set += 1) {
        if (inside(sets[set]!, box, box.minY, maxY, slack)) return true;
      }
      return false;
    };
  }

  /**
   * Gives the nearest loaded tiles a slot, at most `uploadsPerFrame` new
   * uploads per call; tiles that left the wanted set release theirs. True if a
   * slot changed.
   */
  private updateResidency(cameraLocal: THREE.Vector3): boolean {
    const world = { tileQuads: this.def.tileQuads, spacing: this.def.spacing, tilesX: this.def.tilesX, tilesZ: this.def.tilesZ, origin: [0, 0, 0] as [number, number, number] };
    const wanted = terrainResidentTileKeys(world, this.selector.settings, [cameraLocal.x, cameraLocal.y, cameraLocal.z])
      .filter((key) => {
        const coord = parseTileKey(key)!;
        return this.declared.has(key) && this.source.tile(coord.x, coord.z) !== undefined;
      })
      .slice(0, this.pool.capacity);
    const wantedSet = new Set(wanted);
    let changed = false;
    for (const key of [...this.active]) {
      if (wantedSet.has(key)) continue;
      this.active.delete(key);
      this.pool.release(key);
    }
    let uploads = 0;
    for (const key of wanted) {
      if (this.active.has(key)) continue;
      if (uploads >= this.uploadsPerFrame) break;
      const before = this.uploaded.has(key);
      if (!this.makeResident(key)) break;
      if (!before) uploads += 1;
      changed = true;
    }
    this.waiting = wanted.filter((key) => !this.active.has(key) || !this.uploaded.has(key)).length;
    return changed;
  }

  /** Acquires a slot for `key` and uploads it unless the slot still holds it. */
  private makeResident(key: string): boolean {
    const coord = parseTileKey(key)!;
    if (!this.source.tile(coord.x, coord.z)) return false;
    const acquired = this.pool.acquire(key);
    if (!acquired) return false;
    if (acquired.evictedKey && this.uploaded.delete(acquired.evictedKey)) this.invalidateSurface(acquired.evictedKey);
    this.active.add(key);
    if (!acquired.cached || !this.uploaded.has(key)) this.uploadTile(key, acquired.slot);
    return true;
  }

  /**
   * Writes tile `key` into its slot (one texture layer each): heights and
   * weights inside `rect` (the whole tile when omitted, none when null), normals
   * inside `normalRect` (default: `rect` and one vertex around it), across seams.
   */
  private uploadTile(key: string, slot: number, rect?: TerrainVertexRect | null, normalRect?: TerrainVertexRect): void {
    const { x, z } = parseTileKey(key)!;
    const tile = this.source.tile(x, z)!;
    const texels = this.tileTexels;
    const size = tile.size;
    const vertices = rect === undefined ? { x0: 0, x1: size - 1, z0: 0, z1: size - 1 } : rect;
    if (vertices && tile.weatherPaint) this.enableWeatherPaint(tile.weatherPaint);
    if (vertices && this.paintMaps) {
      const { near, bytes } = this.paintMaps;
      const offset = slot * texels * 8;
      if (tile.weatherPaint) bytes.set(tile.weatherPaint, offset);
      else bytes.fill(0, offset, offset + texels * 8);
      near.addLayerUpdate(slot * 2);
      near.addLayerUpdate(slot * 2 + 1);
      near.needsUpdate = true;
    }
    const area = normalRect ?? {
      x0: Math.max(0, vertices!.x0 - 1), x1: Math.min(size - 1, vertices!.x1 + 1),
      z0: Math.max(0, vertices!.z0 - 1), z1: Math.min(size - 1, vertices!.z1 + 1),
    };
    computeTileNormals(this.source, key, this.normalScratch, area);
    const normalBase = slot * texels * 2;
    for (let row = area.z0; row <= area.z1; row += 1) {
      for (let column = area.x0; column <= area.x1; column += 1) {
        const index = (row * size + column) * 2;
        this.normals[normalBase + index] = THREE.DataUtils.toHalfFloat(this.normalScratch[index]!);
        this.normals[normalBase + index + 1] = THREE.DataUtils.toHalfFloat(this.normalScratch[index + 1]!);
      }
    }
    this.normalTex.addLayerUpdate(slot);
    this.normalTex.needsUpdate = true;
    if (vertices) {
      const blockBytes = texels * 4;
      const blocks = Math.ceil(tile.layerCount / 4);
      for (let row = vertices.z0; row <= vertices.z1; row += 1) {
        const start = row * size + vertices.x0;
        const end = row * size + vertices.x1 + 1;
        this.heights.set(tile.heights.subarray(start, end), slot * texels + start);
        for (let block = 0; block < TERRAIN_WEIGHT_BLOCKS; block += 1) {
          const target = (slot * TERRAIN_WEIGHT_BLOCKS + block) * blockBytes;
          if (block < blocks) this.weights.set(tile.weights.subarray(block * blockBytes + start * 4, block * blockBytes + end * 4), target + start * 4);
          else this.weights.fill(0, target + start * 4, target + end * 4);
        }
      }
      this.heightTex.addLayerUpdate(slot);
      for (let block = 0; block < TERRAIN_WEIGHT_BLOCKS; block += 1) this.weightTex.addLayerUpdate(slot * TERRAIN_WEIGHT_BLOCKS + block);
      this.heightTex.needsUpdate = true;
      this.weightTex.needsUpdate = true;
    }
    this.uploaded.add(key);
    this.invalidateSurface(key, rect === undefined ? undefined : area);
    this.selectionDirty = true;
  }

  private invalidateSurface(key: string, rect?: TerrainVertexRect, cache = true): void {
    const surfaceCache = cache && this.removeSurface ? this.surfaceCache : undefined;
    const coming = this.pending?.road?.paint;
    if (!surfaceCache && !this.regionalPaint && !coming) return;
    const { x, z } = parseTileKey(key)!;
    const { tileQuads, spacing } = this.def;
    const origin = this.mesh.getWorldPosition(this.surfaceOrigin).add(this.origin);
    const tile = surfaceTileBounds(x, z, tileQuads * spacing, origin.x, origin.z);
    const bounds = rect ? surfaceEditBounds(tile, rect, spacing) : tile;
    surfaceCache?.invalidate(bounds);
    this.regionalPaint?.invalidate(bounds);
    coming?.invalidate(bounds);
  }

  private select(cameraLocal: THREE.Vector3, cull: boolean): void {
    this.lastCamera.copy(cameraLocal);
    this.selectionDirty = false;
    this.terrainMaterial.setLodCamera(cameraLocal.x, cameraLocal.y, cameraLocal.z);
    this.regional?.grid?.update(cameraLocal.x, cameraLocal.y, cameraLocal.z);
    const geometry = this.mesh.geometry;
    const tileSize = this.def.tileQuads * this.def.spacing;
    const [width, depth] = this.source.extent;
    // Refine the snow surface within the CDLOD distance band. The whole extent is eligible
    // so the distance morph can join the coarser mesh without a hard refinement-window edge.
    // A second subdivision within 16 m resolves curved snow edges at high quality.
    const snowDetail = this.snowPadding > 0 ? { minX: 0, minZ: 0, maxX: width, maxZ: depth,
      ...(this.trackDetailLevels >= 2 ? { levels: 2, range0: 64 } : { levels: 1, range0: 48 }) } : null;
    const detail = this.trafficView ? { minX: 0, minZ: 0, maxX: width, maxZ: depth, levels: 3, margin: .4 }
      : this.trackDetail() ?? snowDetail;
    const nodes: TerrainLodNode[] = this.selector
      .select([cameraLocal.x, cameraLocal.y, cameraLocal.z], this.cullVisibility(cameraLocal, cull),
        this.regional?.detail(detail) ?? detail, this.regional?.lod ?? null)
      // Nodes wholly past the drawn extent or on a missing tile draw nothing.
      .filter((node) => node.offsetX < width && node.offsetZ < depth && (!node.tileKey || this.declared.has(node.tileKey)));
    // Near ground first: it hides what lies behind it before that is shaded.
    const away = ({ box }: TerrainLodNode): number =>
      Math.max(box.minX - cameraLocal.x, 0, cameraLocal.x - box.maxX) ** 2 + Math.max(box.minZ - cameraLocal.z, 0, cameraLocal.z - box.maxZ) ** 2;
    const order = new Map(nodes.map((node) => [node, away(node)]));
    nodes.sort((p, q) => order.get(p)! - order.get(q)!);
    if (nodes.length > (geometry.getAttribute("terrainNodeA") as THREE.InstancedBufferAttribute).count) {
      setTerrainInstanceCapacity(geometry, 2 ** Math.ceil(Math.log2(nodes.length)), !!this.regional);
    }
    const a = geometry.getAttribute("terrainNodeA") as THREE.InstancedBufferAttribute;
    const b = geometry.getAttribute("terrainNodeB") as THREE.InstancedBufferAttribute;
    const c = geometry.getAttribute("terrainNodeC") as THREE.InstancedBufferAttribute;
    const d = geometry.getAttribute("terrainNodeD") as THREE.InstancedBufferAttribute | undefined;
    const slots = nodes.map((node) => (node.tileKey && this.uploaded.has(node.tileKey) ? this.pool.slotOf(node.tileKey)! : -1));
    // A node that wants its tile's slot but has none yet stands in from the
    // coarser global map; on an edge it shares with a slot node the two
    // surfaces can part, so both sides hang a skirt.
    const standIns = nodes.filter((node, i) => node.tileKey !== null && slots[i]! < 0);
    const skirts = terrainSkirtEdges(nodes, new Set(standIns));
    nodes.forEach((node, i) => {
      const slot = slots[i]!;
      const tile = slot >= 0 ? parseTileKey(node.tileKey!)! : { x: 0, z: 0 };
      a.setXYZW(i, node.offsetX, node.offsetZ, node.size, slot);
      b.setXYZW(i, tile.x * tileSize, tile.z * tileSize, node.morphRange[0], node.morphRange[1]);
      c.setX(i, skirts.get(node) ?? 0);
      if (d) {
        if (node.edgeMorph) d.setXYZW(i, ...node.edgeMorph);
        else d.setXYZW(i, 0, 0, 0, 0);
      }
    });
    a.needsUpdate = true;
    b.needsUpdate = true;
    c.needsUpdate = true;
    if (d) d.needsUpdate = true;
    geometry.instanceCount = nodes.length;
    this.last = { nodes: nodes.length, slotNodes: slots.filter((slot) => slot >= 0).length, standIns: standIns.length };
  }

  /**
   * The track window in terrain-local X/Z with the quality's detail levels
   * (Forge's TerrainRenderer.trackDetail), or null without tracks or levels.
   * The window takes priority over the snow's whole-extent refinement.
   */
  private trackDetail(): TerrainLodDetail | null {
    this.trackRevision = this.tracks?.texels.revision ?? -1;
    const window = this.trackDetailLevels > 0 ? this.tracks?.texels.window() : null;
    if (!window) return null;
    const placed = new THREE.Vector3().setFromMatrixPosition(this.mesh.matrixWorld).add(this.origin);
    return {
      minX: window.minX - placed.x, minZ: window.minZ - placed.z,
      maxX: window.minX + window.size - placed.x, maxZ: window.minZ + window.size - placed.z,
      levels: this.trackDetailLevels,
      margin: TERRAIN_DEFORMATION_DEPTH_RANGE + TERRAIN_DEFORMATION_BERM_MAX,
    };
  }
}
