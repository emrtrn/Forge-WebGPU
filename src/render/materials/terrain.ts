// The World Terrain's material (plan phase 3 step 8, decision 1; production
// layers phase 5a step 3): spike S2's TSL port of Forge WebGL's CDLOD terrain
// material (engine/render-three/terrain/terrainMaterial.ts). Vertex: tile slot
// or global map heights (the collider's triangle in a slot, bilinear on the
// global map), morph between LOD levels, skirts on borders of coarser or
// missing neighbours. Fragment (Forge's lit layer shader): the paint layers'
// albedo and normal arrays (terrainLayerArray.ts; one binding each, whatever
// the layer count), visual edges, roughness packed in the albedo's alpha,
// tangent-space normals, static detail and far tiling (terrainComposite.ts),
// and the far map's holes cut by
// `maskNode` in every pass.
//
// The textures, the instanced patch and its node attributes are the view's
// (sync/terrainView.ts: tile slots, residency, culling, selection). Puddles
// are phase 5a step 6; shore and caustics phase 7; tracks phase 8; the far
// foliage tint 5c.
//
// The Landscape view modes (5d step 3, Forge's uTerrainView): height, slope and
// the active layer's weight replace the albedo. Compiled only into an editor
// terrain (`editorViews`); a game's material has no branch and no uniform.
//
// Weather (plan phase W5): the surface cover takes the paint layers' weather
// response (`weather`, engine/environment/layerWeather.ts) blended by their
// weights, one uniform per layer, and dries late in the ground's hollows (the
// tile normals' divergence; the far map has none).
//
// Runtime tracks (terrainTracks.ts): compiled in for deformable paint or
// weather snow; every pass's vertex stage
// dents the surface, the lit pass shades the tracks.
//
// The height probe (phase 5a step 5, G8): the same vertex stage and hole cut,
// each pixel carrying its world position for a float readback
// (sync/terrainHeightProbe.ts); built only when a measurement asks for it.
//
// TSL's typings reject several valid uses here (integer texel coordinates,
// vector element access); the terrain modules take the functions untyped, as
// the spike did. Nothing else in the renderer does.

import * as THREE from "three/webgpu";
import * as TSLTyped from "three/tsl";
import { CAVITY_CURVATURE } from "../../engine/environment/surfaceResponse.ts";
import { SNOW_TRAFFIC } from "../../engine/environment/snowTraffic.ts";
import { ROAD_SNOW_BANK_DEPTH, ROAD_SNOW_CLEARANCE, ROAD_SNOW_FULL_LIFT_DEPTH } from "../../engine/environment/snowSurface.ts";
import {
  SNOW_BERM_DEPTH_SHARE, SNOW_DRIFT_BEND, SNOW_DRIFT_BEND_AMOUNT, SNOW_DRIFT_DEPTH_SHARE, SNOW_DRIFT_PRIMARY, SNOW_DRIFT_PRIMARY_WEIGHT, SNOW_DRIFT_SECONDARY,
  SNOW_FULL_GRIP_DEPTH, SNOW_HOLLOW_CURVATURE, SNOW_RUT_DEPTH_SHARE, SNOW_SLOPE_CENTRE_WEIGHT, SNOW_SLOPE_OFFSETS, SNOW_SLOPE_RADIUS, SNOW_TRACK_BLEND_START, SNOW_TRACK_MIN_SHARE,
} from "../../engine/environment/terrainSnow.ts";
import { TERRAIN_RENDER_LAYERS } from "../../engine/terrain/terrainRenderData.ts";
import type { TerrainLayerInput } from "../resources/terrains.ts";
import { waterLitSurface } from "./waterLighting.ts";
import { riverBankSurface, type RiverBankInput } from "./riverBankSurface.ts";
import { terrainComposite, terrainLayerWorldNormal, terrainNormalFromXZ, terrainSlotHeight, terrainSnowMaterial, type TerrainLayerTextures } from "./terrainComposite.ts";
import { applyContributions } from "./contributions.ts";
import { placedPosition } from "./displacement.ts";
import { createSurfaceCover, type SurfaceCoverInput } from "./surfaceCover.ts";
import { createTerrainLayerArray, packTerrainLayerHeight, packTerrainLayerRoughness, readTerrainLayerPixels, type TerrainLayerSource } from "./terrainLayerArray.ts";
import { buildTerrainSurfaceShading, type TerrainSurfaceShadingInput } from "./terrainSurfaceShading.ts";
import { terrainSteepProjection } from "./terrainSteepProjection.ts";
import type { TerrainRegional } from "./terrainRegional.ts";
import { regionalPaintWeights, type TerrainRegionalPaintInput } from "./terrainRegionalPaint.ts";
import { setScreenReflections } from "../pipeline/screenReflections.ts";
import { gradientBy, snowTrafficColor, snowWear, snowTileCode, trackWearNode, vertexOnlySnow, type SnowBindings } from "./terrainSnowUse.ts";
import { openedSnow } from "./snowCorridor.ts";
import { FILM_END, THIN_TRACKS } from "./roadSnowFilm.ts";
import type { TerrainTracks } from "./terrainTracks.ts";
import { seasonalAlbedo, type TerrainSeason } from "./terrainSeason.ts";
import type { SeasonState } from "../../engine/plant/plantResponse.ts";

export type { TerrainLayerTextures } from "./terrainComposite.ts";

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type AnyNode = any;
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const TSL = TSLTyped as unknown as Record<string, any>;
const {
  Fn, If, abs, attribute, clamp, dFdx, dFdy, distance, dot, float, floor, fract, int, ivec2, length, max, min, mix, normalize,
  positionLocal, positionView, positionWorld, select, sin, smoothstep, texture, textureLoad, transformNormalToView, uniform, vec2, vec3,
  vec4, uniformArray, varyingProperty, modelWorldMatrix, uint, output,
} = TSL;

// CPU twin: terrainWeatherPaint.snowCurve. The four lanes carry premultiplied
// coverage and depth, then their masks. Limit the slope at extrema so a bare
// cell beside a bank stays bare, even with a very hard brush.
function snowPaintCurve(a: AnyNode, b: AnyNode, c: AnyNode, d: AnyNode, t: AnyNode) {
  const tangent = (u: AnyNode, v: AnyNode) =>
    max(u.mul(v), 0).mul(2).mul(TSL.sign(u)).div(max(abs(u).add(abs(v)), 1e-8));
  const delta = c.sub(b).toVar();
  const slope = tangent(b.sub(a), delta).mul(t.oneMinus()).sub(tangent(delta, d.sub(c)).mul(t));
  return mix(b, c, smoothstep(0, 1, t)).add(slope.mul(t).mul(t.oneMinus())).toVar();
}

const devEdges = import.meta.env.DEV ? uniform(1) : null;

/** Development captures can compare both transition states on the same material. */
export function setDevTerrainEdges(enabled: boolean): void {
  if (devEdges) devEdges.value = enabled ? 1 : 0;
}

/**
 * The height probe writes world Y, X, Z plus this: a colour output clamps
 * negatives to 0 (spike S2). In float32 it leaves about 1 mm of precision.
 */
export const TERRAIN_HEIGHT_PROBE_OFFSET = 8192;

const SKIRT_RATIO = 0.05;
const FAR_TILING_START = 25;
const FAR_TILING_END = 100;

/** Unit patch with a skirt ring at y = 1 (Forge's createPatchGeometry). */
export function createTerrainPatchGeometry(patchQuads: number, capacity: number, regional = false): THREE.InstancedBufferGeometry {
  const verts = patchQuads + 1;
  const ring: [number, number][] = [];
  for (let i = 0; i < patchQuads; i += 1) ring.push([i, 0]);
  for (let i = 0; i < patchQuads; i += 1) ring.push([patchQuads, i]);
  for (let i = patchQuads; i > 0; i -= 1) ring.push([i, patchQuads]);
  for (let i = patchQuads; i > 0; i -= 1) ring.push([0, i]);
  const count = verts * verts + ring.length;
  const positions = new Float32Array(count * 3);
  const normals = new Float32Array(count * 3);
  for (let i = 0; i < count; i += 1) normals[i * 3 + 1] = 1;
  for (let z = 0; z < verts; z += 1) {
    for (let x = 0; x < verts; x += 1) {
      const index = (z * verts + x) * 3;
      positions[index] = x / patchQuads;
      positions[index + 2] = z / patchQuads;
    }
  }
  ring.forEach(([x, z], index) => positions.set([x / patchQuads, 1, z / patchQuads], (verts * verts + index) * 3));
  const indices = new Uint32Array(patchQuads * patchQuads * 6 + ring.length * 12);
  let cursor = 0;
  for (let z = 0; z < patchQuads; z += 1) {
    for (let x = 0; x < patchQuads; x += 1) {
      const a = z * verts + x;
      const b = a + 1;
      const c = a + verts;
      const d = c + 1;
      indices.set([a, c, b, b, c, d], cursor);
      cursor += 6;
    }
  }
  ring.forEach(([x, z], index) => {
    const [nx, nz] = ring[(index + 1) % ring.length]!;
    const top0 = z * verts + x;
    const top1 = nz * verts + nx;
    const bottom0 = verts * verts + index;
    const bottom1 = verts * verts + ((index + 1) % ring.length);
    indices.set([top0, bottom0, top1, top1, bottom0, bottom1, top0, top1, bottom0, top1, bottom1, bottom0], cursor);
    cursor += 12;
  });
  const geometry = new THREE.InstancedBufferGeometry();
  geometry.setAttribute("position", new THREE.BufferAttribute(positions, 3));
  geometry.setAttribute("normal", new THREE.BufferAttribute(normals, 3));
  geometry.setIndex(new THREE.BufferAttribute(indices, 1));
  setTerrainInstanceCapacity(geometry, capacity, regional);
  geometry.instanceCount = 0;
  return geometry;
}

/** (Re)allocates the per-node attributes (Forge's setInstanceCapacity). */
export function setTerrainInstanceCapacity(geometry: THREE.InstancedBufferGeometry, capacity: number, regional = false): void {
  const attributes: [string, number][] = [["terrainNodeA", 4], ["terrainNodeB", 4], ["terrainNodeC", 1]];
  if (regional) attributes.push(["terrainNodeD", 4]);
  for (const [name, size] of attributes) {
    const attr = new THREE.InstancedBufferAttribute(new Float32Array(capacity * size), size);
    attr.setUsage(THREE.DynamicDrawUsage);
    geometry.setAttribute(name, attr);
  }
}

export function createTerrainLayerTextures(input: readonly TerrainLayerInput[], snow?: TerrainLayerInput): TerrainLayerTextures {
  const layers = input.slice(0, TERRAIN_RENDER_LAYERS);
  let snowLayer = snow?.texture ? layers.findIndex((layer) => layer.texture === snow.texture && layer.roughnessTexture === snow.roughnessTexture
    && layer.flipY === snow.flipY) : -1;
  const albedoLayers = snow?.texture && snowLayer < 0 ? [...layers, snow] : layers;
  if (albedoLayers !== layers) snowLayer = layers.length;
  const roughnessInAlpha = albedoLayers.map(() => false);
  const albedoSources: TerrainLayerSource[] = albedoLayers.map((layer, i) => {
    const rough = layer.roughnessTexture ? readTerrainLayerPixels(layer.roughnessTexture, layer.flipY) : null;
    if (!rough) return layer.texture ? { texture: layer.texture, flipY: layer.flipY } : null;
    const albedo = layer.texture ? readTerrainLayerPixels(layer.texture, layer.flipY) : null;
    // A base colour texture that cannot be read keeps the colour, as Forge's packing failed to the layer colour.
    if (layer.texture && !albedo) return null;
    roughnessInAlpha[i] = true;
    return packTerrainLayerRoughness(albedo, rough, layer.color);
  });
  const albedo = createTerrainLayerArray(albedoSources);
  albedo.index.forEach((slice, i) => {
    if (slice < 0) roughnessInAlpha[i] = false;
  });
  const snowSlice = albedo.index[snowLayer] ?? -1;
  const heightInAlpha = layers.map(() => false);
  const normalSources = layers.map((layer, i): TerrainLayerSource => {
    if (!layer.normalTexture) return null;
    const source = { texture: layer.normalTexture, flipY: layer.flipY };
    if (!layer.heightTexture) return source;
    const normal = readTerrainLayerPixels(layer.normalTexture, layer.flipY);
    const height = readTerrainLayerPixels(layer.heightTexture, layer.flipY);
    if (!normal || !height) return source;
    heightInAlpha[i] = true;
    return { ...packTerrainLayerHeight(normal, height), anisotropy: layer.normalTexture.anisotropy };
  });
  // A painted LT_Snow already has its slice; the weather's own goes last.
  const ownSnowNormal = snow?.normalTexture && layers[snowLayer]?.normalTexture !== snow.normalTexture ? { texture: snow.normalTexture, flipY: snow.flipY } : null;
  const normals = createTerrainLayerArray(
    [
      ...normalSources,
      ...layers.map((layer) => (layer.detail ? { texture: layer.detail.normalTexture, flipY: layer.flipY } : null)),
      ownSnowNormal,
    ],
    true,
    [...layers.map(() => 1), ...layers.map((layer) => layer.detail?.atlasSize ?? 1), 1],
  );
  return {
    albedo: albedo.texture,
    normals: normals.texture,
    albedoIndex: albedo.index.slice(0, layers.length),
    roughnessInAlpha: roughnessInAlpha.slice(0, layers.length),
    ...(snow && snowSlice >= 0 ? { snow: { slice: snowSlice, scale: snow.scale, roughness: snow.roughness, roughnessInAlpha: roughnessInAlpha[snowLayer]!,
      normalSlice: normals.index[ownSnowNormal ? layers.length * 2 : snowLayer] ?? -1 } } : {}),
    normalIndex: layers.map((_, i) => normals.index[i] ?? -1),
    heightInAlpha,
    detailIndex: layers.map((_, i) => normals.index[layers.length + i] ?? -1),
    dispose() {
      albedo.texture?.dispose();
      normals.texture?.dispose();
    },
  };
}

export interface TerrainMaterialInput {
  /** Tile slots: heights (R32F, nearest), normals X / Z (RG), paint weights (2 RGBA8 layers per slot). */
  readonly heights: THREE.DataArrayTexture;
  readonly normals: THREE.DataArrayTexture;
  readonly weights: THREE.DataArrayTexture;
  readonly weatherPaint?: { near: THREE.DataArrayTexture; far: THREE.DataArrayTexture; snow: boolean };
  /** The far map: heights (holes filled), normals (RGBA), weights (2 RGBA8 layers). */
  readonly globalHeights: THREE.DataTexture;
  readonly globalNormals: THREE.DataTexture;
  readonly globalWeights: THREE.DataArrayTexture;
  readonly globalSize: readonly [number, number];
  /** Metres between far map samples. */
  readonly globalSpacing: number;
  /** World position of terrain-local 0. */
  readonly origin: THREE.Vector3;
  readonly spacing: number;
  /** Vertices per tile side. */
  readonly tileVertices: number;
  /** Terrain-local X / Z that is drawn. */
  readonly extent: readonly [number, number];
  readonly patchQuads: number;
  readonly layers: readonly TerrainLayerInput[];
  readonly layerTextures: TerrainLayerTextures;
  readonly season?: TerrainSeason;
  readonly surfaceShading?: TerrainSurfaceShadingInput;
  /** Opt-in grid of height deltas, evaluated before snow and runtime tracks. */
  readonly regional?: TerrainRegional;
  readonly roadSnow?: boolean;
  readonly snowMaps?: SnowBindings;
  readonly regionalPaint?: TerrainRegionalPaintInput;
  readonly roadLayer?: number;
  /** A fixed bed can need stitched edges even without a displacement grid. */
  readonly regionalEdges?: boolean;
  /** Forge's quality-gated far tiling break (`terrainFarTiling`). */
  readonly farTiling: boolean;
  /** Steep ground reads its layers from the side as well (quality `terrainSteepProjection`). */
  readonly steepProjection?: boolean;
  readonly waterLighting?: THREE.Node<"vec4"> | null;
  readonly riverBanks?: RiverBankInput;
  readonly submerged?: THREE.Node<"float"> | null;
  readonly snowMask?: ((xz: THREE.Node<"vec2">) => THREE.Node<"float">) | null;
  /** Compile the Landscape view modes in (the editor's terrains only). */
  readonly editorViews?: boolean;
  readonly geologyOverlay?: THREE.DataTexture;
  /** How covered a world point is from rain and snow (plan phase W3); absent: nothing covers. */
  readonly sheltered?: (position: THREE.Node<"vec3">) => THREE.Node<"float">;
  /** The world's runtime tracks. */
  readonly tracks?: TerrainTracks;
  /** Weather snow can take tracks even where the painted ground is firm. */
  readonly trackSnow?: boolean;
}

export const TERRAIN_VIEW_MODE_INDEX = { lit: 0, height: 1, slope: 2, layer: 3, surface: 4, geology: 5, snowUse: 6 } as const;

/** What a Landscape view mode shows (`setEditorView`). */
export interface TerrainEditorView {
  readonly mode: keyof typeof TERRAIN_VIEW_MODE_INDEX;
  readonly geologyPaint?: boolean;
  /** Index of the layer the layer view shows; -1 for none. */
  readonly layer: number;
  /** Terrain-local height range the height view spans (relative to the datum). */
  readonly heightMin: number;
  readonly heightMax: number;
  /** The surface view's colour of each layer (linear RGB, layer order); missing layers keep grey. */
  readonly surface?: readonly (readonly [number, number, number])[];
}

/** The far foliage tint (plan 5c F3): coverage sits in the far map normals' alpha; colour linear RGB. */
export interface TerrainFarTint {
  readonly start: number;
  readonly end: number;
  readonly color: readonly [number, number, number];
  readonly seasonal?: (state: SeasonState | null) => { color: readonly [number, number, number]; strength: number };
}

export interface TerrainMaterial {
  setSurfaceCover(input: SurfaceCoverInput | null): void;
  /** Blends the ground toward the plants' colour past `start` (fully by `end`) where the far map's alpha says; null: off. */
  setFarTint(tint: TerrainFarTint | null, state?: SeasonState | null): void;
  readonly material: THREE.MeshStandardNodeMaterial;
  /** Sets the terrain-local camera position the morph reads (the view, on each selection). */
  setLodCamera(x: number, y: number, z: number): void;
  /** The height probe: this material's vertex stage and hole cut, world Y / X / Z (+ the offset) per pixel; built on first use. */
  heightProbe(): THREE.MeshBasicNodeMaterial;
  paintProbe(block: 0 | 1): THREE.MeshBasicNodeMaterial;
  /** The Landscape view mode; ignored by a material built without `editorViews`. */
  setEditorView(view: TerrainEditorView): void;
}

export function createTerrainMaterial(input: TerrainMaterialInput): TerrainMaterial {
  const { heights: heightTex, normals: normalTex, weights: weightTex, globalHeights: globalHeightTex, globalNormals: globalNormalTex, globalWeights: globalWeightTex } = input;

  const paintMaps = input.weatherPaint;
  const uOrigin = uniform(input.origin);
  const uSpacing = uniform(input.spacing);
  const uTileVertices = uniform(input.tileVertices);
  const uExtent = uniform(new THREE.Vector2(input.extent[0], input.extent[1]));
  const uLodCamera = uniform(new THREE.Vector3());
  const uPatchQuads = uniform(input.patchQuads);
  const uSkirtRatio = uniform(SKIRT_RATIO);
  const uGlobalSize = uniform(new THREE.Vector2(input.globalSize[0], input.globalSize[1]));
  const uGlobalSpacing = uniform(input.globalSpacing);

  const nodeA = attribute("terrainNodeA", "vec4");
  const nodeB = attribute("terrainNodeB", "vec4");
  const nodeC = attribute("terrainNodeC", "float");
  const edgeMorph = input.regional || input.regionalEdges ? attribute("terrainNodeD", "vec4") : null;
  const regionalHeight = input.regional ? varyingProperty("vec4", "vTerrainRegionalHeight") : null;

  const globalTexel = (cell: AnyNode): AnyNode => {
    const last = ivec2(uGlobalSize).sub(ivec2(1, 1));
    return textureLoad(globalHeightTex, clamp(cell, ivec2(0, 0), last)).r;
  };
  // Tile slots: the collider's triangle (b-c diagonal); global map bilinear.
  const terrainHeight = Fn(([localXZ, tileOrigin, slotF]: [AnyNode, AnyNode, AnyNode]) => {
    const slot = int(max(slotF, float(0)));
    const tileH = terrainSlotHeight(heightTex, localXZ.sub(tileOrigin).div(uSpacing), slot, uTileVertices);
    const gg = localXZ.div(uGlobalSpacing);
    const gb = floor(gg);
    const gf = gg.sub(gb);
    const gc = ivec2(gb);
    const h00 = globalTexel(gc);
    const h10 = globalTexel(gc.add(ivec2(1, 0)));
    const h01 = globalTexel(gc.add(ivec2(0, 1)));
    const h11 = globalTexel(gc.add(ivec2(1, 1)));
    const globalH = mix(mix(h00, h10, gf.x), mix(h01, h11, gf.x), gf.y);
    return select(slotF.greaterThanEqual(0), tileH, globalH);
  });

  // Leave room for lighting and motion vectors under the 16-location limit.
  // Integer varyings are flat in both builders. Never interpolate a table index.
  const editorViews = input.editorViews === true;
  const local = varyingProperty("vec4", "vTerrainLocal"); // xz, editor height, snow normal blend
  const vLocal = local.xy;
  const vHeight = editorViews ? local.z : null;
  const vTile = varyingProperty(input.regional ? "vec4" : "vec3", "vTerrainTile");
  const regionalWeight = input.regional ? vTile.w : null;
  const roads = !!input.regional && input.roadSnow && !!input.snowMaps;
  const frame = roads ? varyingProperty("vec4", "vTerrainSnowUse") : null;
  const code = roads ? varyingProperty("uint", "vTerrainUseCode") : null;
  // Keep the local thickness separate from the lift, even in the fragment's rut gradient.
  const traffic = uniform(0), weather = uniform(new THREE.Vector4());
  const profiles = roads ? uniformArray(input.regional!.useProfiles, "vec4") : null;
  // Worn vertex rise, lift, mask, unworn rise. Evaluate the narrow line again
  // between vertices for shading without reading either regional texture.
  const snowSurface = varyingProperty(roads ? "vec4" : "float", "vTerrainSnowRise");
  // Road wear and melt each leave a spare component for one snow slope axis.
  const wearData = roads ? varyingProperty("vec4", "vTerrainCompactWear") : null;
  const meltData = roads ? varyingProperty("vec4", "vTerrainCompactMelt") : null;
  const compactWear = wearData?.xyz, compactMelt = meltData?.xyz;
  const snowSlope = roads ? vec2(wearData.w, meltData.w) : varyingProperty("vec2", "vTerrainSnowSlope");
  const wear = roads ? trackWearNode(input.snowMaps!, profiles, traffic, weather, regionalHeight.y, snowSurface.w, frame, code, positionWorld.xz,
    compactWear, compactMelt, { drawn: snowSurface.x, thin: THIN_TRACKS, reframe: () => input.regional!.frameAt(vLocal) }) : null;
  const snowLook = wear ? snowWear(wear, traffic, frame.z) : null;
  const snowRise = roads ? snowSurface.x : snowSurface;
  const snowHeight = roads ? wear.get("track").x.add(snowSurface.y) : snowRise;
  const layers = input.layers.slice(0, TERRAIN_RENDER_LAYERS);
  const tracks = input.tracks && (input.trackSnow || layers.some((layer) => layer.tracks || layer.wetTracks)) ? input.tracks : null;
  const snowTrack = tracks ? varyingProperty("vec4", "vTerrainSnowTrack") : null; // blend, height correction, snow berm, ground berm
  const trackBerm = snowTrack?.w;

  // Fragment helpers.
  const slotFrag = floor(vTile.x.add(0.5));
  const slotI = int(max(slotFrag, float(0)));
  const tileUv = vLocal.sub(vTile.yz).div(uSpacing).add(0.5).div(uTileVertices);
  const globalUv = vLocal.div(uGlobalSpacing).add(0.5).div(uGlobalSize);
  const useTile = slotFrag.greaterThanEqual(0);
  const nTile = texture(normalTex, tileUv).depth(slotI).rg;
  const globalNormal = texture(globalNormalTex, globalUv);
  const nXZ = select(useTile, nTile, globalNormal.rg);
  const base0 = select(useTile, texture(weightTex, tileUv).depth(slotI.mul(2)), texture(globalWeightTex, globalUv).depth(int(0)));
  const base1 = select(useTile, texture(weightTex, tileUv).depth(slotI.mul(2).add(1)), texture(globalWeightTex, globalUv).depth(int(1)));
  const paint = input.regionalPaint ? regionalPaintWeights(input.regionalPaint, positionWorld.xz, base0, base1) : null;
  const w0 = paint?.w0 ?? base0, w1 = paint?.w1 ?? base1;
  const farT = input.farTiling ? smoothstep(FAR_TILING_START, FAR_TILING_END, length(positionView)) : undefined;
  const groundNormal = (heightGradient: (height: AnyNode) => AnyNode): AnyNode => {
    const base = terrainNormalFromXZ(nXZ);
    if (!regionalHeight || !regionalWeight) return base;
    // Interpolate slopes of the two surfaces, including the derivative of the camera fade.
    const slope = regionalHeight.zw.add(heightGradient(regionalHeight.y).mul(regionalHeight.x));
    return normalize(vec3(base.xz.mul(regionalWeight.oneMinus()).sub(slope.mul(base.y)), base.y).xzy);
  };
  // Undo exactly the displacement interpolated into positionWorld. The track
  // correction belongs to that mesh too, even on a steep line shoulder.
  const drawnHeight = roads ? snowSurface.x.add(snowSurface.y) : snowHeight;
  const coverPosition = positionWorld.sub(vec3(0, snowTrack ? drawnHeight.sub(snowTrack.y) : drawnHeight, 0));
  // The normal is taken again after the composite, from its derivatives: the surface cache branches around these.
  const steepProjection = input.steepProjection && !input.surfaceShading
    ? terrainSteepProjection(vec3(vLocal.x, coverPosition.y, vLocal.y), groundNormal(gradientBy(dFdx(vLocal), dFdy(vLocal)))) : undefined;
  let groundShows: AnyNode = null; // set below: the snow's own nodes come after the layers'
  const composite: ReturnType<typeof buildTerrainSurfaceShading> = input.surfaceShading
    ? buildTerrainSurfaceShading(input.surfaceShading, layers, input.layerTextures, vLocal, w0, w1, farT, devEdges?.greaterThan(0), paint?.changed, input.roadLayer)
    : terrainComposite(layers, input.layerTextures, vLocal, positionWorld.xz, w0, w1, farT, devEdges?.greaterThan(0), undefined, input.roadLayer, steepProjection, () => groundShows);
  const { roughness: paintedRoughness, painted, total, response,
    weightsOf, responses, defaultResponse, dPx, dPy } = composite;
  const paintedAlbedo = seasonalAlbedo(input.season, composite);
  const normalSum = input.roadLayer === undefined ? composite.normalSum : composite.normalSum.toVar();
  const heightGradient = gradientBy(dPx, dPy);
  const base = groundNormal(heightGradient);
  // Far foliage tint (Forge's FAR_TINT, plan 5c F3): the far map normals' spare alpha holds how much ground
  // the plants hide; past the start the ground blends toward their colour, fully by the end. Off while end is 0.
  const uFarTint = uniform(new THREE.Vector3(0, 0, 1));
  const uFarTintColor = uniform(new THREE.Color(0, 0, 0));
  const tintFade = smoothstep(uFarTint.x, uFarTint.y, length(positionView));
  const tinted = mix(paintedAlbedo, uFarTintColor, clamp(globalNormal.a, 0, 1).mul(tintFade).mul(uFarTint.z));
  let albedo: AnyNode = select(uFarTint.y.greaterThan(0), tinted, paintedAlbedo);
  let roughness: AnyNode = paintedRoughness;
  if (input.riverBanks) {
    const bank = riverBankSurface(input.riverBanks, layers, input.layerTextures, weightsOf, vLocal, base.y);
    if (bank) {
      albedo = mix(albedo, bank.rgb, bank.a);
      roughness = mix(roughness, 0.86, bank.a);
    }
  }

  // Replace only the undisturbed triangle slope. Preserve the high-frequency
  // derivatives of road lift, worn paths and the separate runtime track texture.
  const undisturbed = roads ? snowSurface.w : snowRise;
  const gradient = mix(heightGradient(undisturbed), snowSlope, local.w)
    .add(roads ? heightGradient(snowHeight.sub(undisturbed)).add(wear.get("slope")) : vec2(0));
  const trackSurface = tracks && trackBerm && snowTrack ? tracks.surface(positionWorld.xz, trackBerm, {
    berm: snowTrack.z,
    blend: snowTrack.x,
    blendGradient: heightGradient(snowTrack.x),
    limit: snowRise.mul(SNOW_RUT_DEPTH_SHARE),
    limitGradient: (roads ? heightGradient(snowRise) : gradient).mul(SNOW_RUT_DEPTH_SHARE),
  }) : null;
  let raisedNormal: AnyNode = normalize(base.sub(vec3(gradient.x, 0, gradient.y).mul(base.y)));
  const trackLevel = raisedNormal.y;
  if (trackSurface) {
    // Add the tracks' height slopes to the surface's (not to a unit normal, which exaggerates them on slopes).
    const slopeY = max(raisedNormal.y, 0.05);
    const dented = normalize(vec3(raisedNormal.x.div(slopeY).sub(trackSurface.gradient.x), 1, raisedNormal.z.div(slopeY).sub(trackSurface.gradient.y)));
    raisedNormal = select(trackSurface.touched, dented, raisedNormal);
  }
  // Layer normals in the terrain normal's tangent space (Forge's normal block).
  const worldNormal: AnyNode = composite.worldNormal ? composite.worldNormal(raisedNormal)
    : input.layerTextures.normals === null ? raisedNormal : terrainLayerWorldNormal(raisedNormal, normalSum, painted);

  // Hollows: where the ground normal converges (negative divergence) over one tile texel.
  const cavity = (): AnyNode => {
    const texel = float(1).div(uTileVertices);
    const nx = texture(normalTex, tileUv.add(vec2(texel, 0))).depth(slotI).r;
    const nz = texture(normalTex, tileUv.add(vec2(0, texel))).depth(slotI).g;
    const divergence = nx.sub(nTile.x).add(nz.sub(nTile.y)).div(uSpacing);
    return select(useTile, clamp(divergence.negate().mul(CAVITY_CURVATURE), 0, 1), float(0));
  };
  const snowMaterial = terrainSnowMaterial(input.layerTextures, vLocal, farT);
  const paintedAmounts = input.weatherPaint ? varyingProperty("vec4", "vTerrainWeather") : null;
  const snowSpread = uniform(1);
  const surfaceCover = createSurfaceCover(input.sheltered, {
    ...(paintedAmounts ? { paintedAmounts } : {}),
    response: { wetting: response.x, porosity: response.y, snowAccept: roads ? mix(response.z, 1, snowSurface.z) : response.z }, cavity,
    position: coverPosition, geometryNormal: raisedNormal, snowRise,
    ...(roads ? { roadMask: snowSurface.z } : {}),
    ...(snowLook ? { snowWear: snowLook } : {}),
    ...(trackSurface ? { snowRut: trackSurface.snowRut, snowLumps: trackSurface.lumps } : {}),
    ...(input.snowMask ? { snowMask: () => input.snowMask!(coverPosition.xz) } : {}),
  }, snowMaterial);
  // Whole snow hides the ground: its layers, by far the dearest part of this shader, are then not read.
  const paintSum = layers.reduce((sum: AnyNode, _, i) => sum.add(weightsOf(i)), float(0));
  const paintAccepts = select(paintSum.greaterThan(0.0001),
    layers.reduce((sum: AnyNode, _, i) => sum.add(weightsOf(i).mul(responses[i].z)), float(0)).div(paintSum), defaultResponse.z);
  groundShows = surfaceCover.snowShare(base).mul(roads ? mix(paintAccepts, 1, snowSurface.z) : paintAccepts).lessThan(0.999);
  const submerged = input.submerged;
  let rut: ReturnType<TerrainTracks["rutWater"]["surface"]> | null = null;
  if (tracks && trackSurface) {
    // Ground under water is soaked, as physics reads it (terrainSurface.ts).
    const film = layers.some((layer) => layer.wetTracks !== undefined) ? surfaceCover.wetFilm(base, coverPosition) : null;
    const wetFilm = film ? (submerged ? max(film, submerged) : film) : float(0);
    const shaded = tracks.shade(trackSurface, layers, weightsOf, total, wetFilm, albedo, roughness);
    albedo = shaded.albedo;
    roughness = shaded.roughness;
    if (layers.some((layer) => (layer.tracks?.wetness ?? 0) > .4 || (layer.wetTracks?.wetness ?? 0) > .4)) {
      const covered = Fn(() => max(smoothstep(0, .05, snowRise), submerged ?? float(0)))();
      rut = tracks.rutWater.surface(trackSurface.depth, shaded.profileWet, trackLevel.mul(trackSurface.level), trackBerm, covered, (point) => tracks.depthAt(point));
    }
  }

  // Landscape view modes (Forge's terrain fragment): height bands from dark to
  // light over the range, slope green to red, the active layer's colour by its
  // weight. Forge's colours, unchanged. Surface (phase 8e): each layer's
  // physical material colour, blended by the weights.
  const uSurfaceColors = input.layers.slice(0, TERRAIN_RENDER_LAYERS).map(() => uniform(new THREE.Color(0.5, 0.5, 0.5)));
  const uView = uniform(0);
  const trafficView = editorViews ? uView.equal(TERRAIN_VIEW_MODE_INDEX.snowUse) : null;
  const uGeologyPaint = uniform(0);
  const uViewLayer = uniform(-1);
  const uHeightRange = uniform(new THREE.Vector2(0, 1));
  const rutMask = rut && (vHeight ? rut.mask.mul(uView.lessThan(0.5).select(1, 0)) : rut.mask);
  const rutLight = rut && (vHeight ? rut.light.mul(uView.lessThan(0.5).select(1, 0)) : rut.light);
  if (rut) albedo = mix(albedo, vec3(.025, .029, .027), rutMask.mul(.6));
  let shown: AnyNode = albedo;
  if (vHeight) {
    const t = clamp(vHeight.sub(uHeightRange.x).div(max(uHeightRange.y.sub(uHeightRange.x), float(0.0001))), 0, 1);
    const heightColor = vec3(t.mul(0.62).add(0.16), t.mul(0.5).add(0.28), t.mul(0.68).add(0.2));
    const slope = clamp(float(1).sub(base.y), 0, 1);
    const slopeColor = vec3(slope.mul(0.75).add(0.15), float(0.62).sub(slope.mul(0.34)), slope.mul(0.32).add(0.22));
    let layerWeight: AnyNode = float(0);
    let layerColor: AnyNode = vec3(0.5, 0.5, 0.5);
    input.layers.slice(0, TERRAIN_RENDER_LAYERS).forEach((layer, i) => {
      const active = uViewLayer.equal(i);
      layerWeight = select(active, weightsOf(i), layerWeight);
      layerColor = select(active, vec3(uniform(new THREE.Color(layer.color))), layerColor);
    });
    const layerShown = layerColor.mul(clamp(layerWeight, 0, 1).mul(0.8).add(0.2));
    let surfaceShown: AnyNode = vec3(0, 0, 0);
    uSurfaceColors.forEach((color, i) => { surfaceShown = surfaceShown.add(vec3(color).mul(clamp(weightsOf(i), 0, 1))); });
    shown = select(uView.lessThan(0.5), albedo, select(uView.lessThan(1.5), heightColor, select(uView.lessThan(2.5), slopeColor,
      select(uView.lessThan(3.5), layerShown, surfaceShown))));
    if (input.geologyOverlay) {
      const map = input.geologyOverlay;
      const size = ivec2(map.image.width, map.image.height);
      const geologyView = uView.equal(TERRAIN_VIEW_MODE_INDEX.geology);
      // Filtered by hand, without a sampler: a stage may have 16, and the lit shader needs nearly all.
      const overlay = Fn(() => {
        const color = vec4(0).toVar();
        If(geologyView, () => {
          const at = vLocal.div(uExtent).mul(vec2(size)).sub(0.5).toVar();
          const cell = ivec2(floor(at)).toVar();
          const f = fract(at).toVar();
          const load = (x: number, z: number): AnyNode => textureLoad(map, clamp(cell.add(ivec2(x, z)), ivec2(0), size.sub(1)));
          color.assign(mix(mix(load(0, 0), load(1, 0), f.x), mix(load(0, 1), load(1, 1), f.x), f.y));
        });
        return color;
      })();
      // Paint shares Surface's live weight blend, with a different per-layer palette.
      const tint = select(uGeologyPaint.greaterThan(0.5), vec4(surfaceShown, 1), overlay);
      shown = select(geologyView, mix(albedo, tint.rgb, tint.a.mul(0.6)), shown);
    }
  }

  const material = new THREE.MeshStandardNodeMaterial({ metalness: 0 });
  material.name = "terrain";
  if (trafficView) material.outputNode = Fn(() => {
    const result = output.toVar();
    If(trafficView, () => {
      result.assign(vec4(snowTrafficColor(profiles, frame, code), 1));
    });
    return result;
  })();
  material.colorNode = vec4(shown, 1);
  material.roughnessNode = roughness;
  material.normalNode = transformNormalToView(worldNormal);
  // A hole in the far map (no tile covers the sample) is cut, in every pass.
  const holeMask = useTile.or(globalNormal.b.lessThan(0.5));
  if (snowLook) setScreenReflections(material, snowLook.mirror);
  material.maskNode = wear ? Fn((builder: AnyNode) => {
    if (builder.material?.isShadowPassMaterial || vertexOnlySnow(builder)) return holeMask;
    // Coarse triangles cross the kerb step and leave saw teeth. The road mesh covers the whole triangle below.
    // Once it thaws, those triangles go first, while the snow beside them is still up to 3 cm thick. Behind the
    // kerb they already dip under the sidewalk: cutting them there would only open the edge of their neighbours.
    const use = int(code).mod(int(128)), walks = profiles.element(max(int(0), use.div(int(2)).mul(int(2)).sub(int(1))));
    const kerb = select(frame.x.lessThan(0), walks.x, walks.z);
    const step = smoothstep(.08, .16, length(heightGradient(snowSurface.y))).mul(weather.y)
      .mul(select(use.mod(int(2)).equal(int(1)).and(abs(frame.x).lessThan(kerb)), 1, 0));
    const film = snowSurface.z.greaterThanEqual(.999).and(snowSurface.w.greaterThan(0)).and(snowSurface.w.lessThan(mix(FILM_END, .03, step)));
    return holeMask.and(wear.get("cut").lessThanEqual(.5)).and(film.not());
  })() : holeMask;
  const snowAt = Fn(([xz, h, tileOrigin, slotF, roadMask, depth, coverage, pattern]: AnyNode[]) => {
    const slot = int(max(slotF, 0));
    const useSlot = slotF.greaterThanEqual(0);
    const coord = xz.sub(tileOrigin).div(uSpacing);
    const uv = coord.add(0.5).div(uTileVertices);
    const farUV = xz.div(uGlobalSpacing).add(0.5).div(uGlobalSize);
    const nearNormalAt = (at: AnyNode): AnyNode => texture(normalTex, at).depth(slot).level(0).rg;
    const nearNormal = nearNormalAt(uv);
    const normal = terrainNormalFromXZ(select(useSlot, nearNormal, texture(globalNormalTex, farUV).level(0).rg));
    const edge = min(coord, uTileVertices.sub(1).sub(coord));
    const edgeDistance = min(edge.x, edge.y);
    const wNear0 = texture(weightTex, uv).depth(slot.mul(2)).level(0);
    const wFar0 = texture(globalWeightTex, farUV).depth(int(0)).level(0);
    const weights = [select(useSlot, wNear0, wFar0)];
    if (layers.length > 4) {
      weights.push(select(useSlot, texture(weightTex, uv).depth(slot.mul(2).add(1)).level(0), texture(globalWeightTex, farUV).depth(int(1)).level(0)));
    }
    let accepted = float(0), total = float(0);
    responses.forEach((response, i) => {
      const weight = weights[Math.floor(i / 4)].element(int(i % 4));
      total = total.add(weight);
      accepted = accepted.add(weight.mul(response.z));
    });
    const groundAcceptance = select(total.greaterThan(0.0001), accepted.div(max(total, 0.0001)), defaultResponse.z);
    const acceptance = roads ? mix(groundAcceptance, 1, roadMask) : groundAcceptance;
    const local = uOrigin.add(vec3(xz.x, h, xz.y));
    const world = modelWorldMatrix.mul(vec4(local, 1)).xyz;
    const normalY = normal.y.toVar();
    const hollow = float(0).toVar();
    If(useSlot.and(acceptance.greaterThan(0)).and(edgeDistance.greaterThan(0)), () => {
      const radius = float(SNOW_SLOPE_RADIUS).div(uTileVertices);
      const weight = (1 - SNOW_SLOPE_CENTRE_WEIGHT) / SNOW_SLOPE_OFFSETS.length;
      let filtered = normalY.mul(SNOW_SLOPE_CENTRE_WEIGHT);
      let difference = float(0);
      for (const [x, z] of SNOW_SLOPE_OFFSETS) {
        const tap = nearNormalAt(uv.add(vec2(x, z).mul(radius))).toVar();
        filtered = filtered.add(terrainNormalFromXZ(tap).y.mul(weight));
        difference = difference.add(dot(tap, vec2(x, z)));
      }
      // Both tiles must use the same base normal on their shared edge.
      const fade = smoothstep(0, SNOW_SLOPE_RADIUS, edgeDistance);
      normalY.assign(mix(normalY, filtered, fade));
      const divergence = difference.div(uSpacing.mul(2 * SNOW_SLOPE_RADIUS));
      hollow.assign(clamp(divergence.negate().mul(SNOW_HOLLOW_CURVATURE), 0, 1).mul(fade));
    });
    // CPU twin: sampleSnowSurface evaluates the same drifts in world metres after the LOD morph.
    const phase = ([kx, kz]: readonly [number, number]) => dot(world.xz, vec2(kx, kz));
    const primary = sin(phase(SNOW_DRIFT_PRIMARY).add(sin(phase(SNOW_DRIFT_BEND)).mul(SNOW_DRIFT_BEND_AMOUNT)));
    const secondary = sin(phase(SNOW_DRIFT_SECONDARY));
    const wave = primary.mul(SNOW_DRIFT_PRIMARY_WEIGHT).add(secondary.mul(1 - SNOW_DRIFT_PRIMARY_WEIGHT));
    const localDepth = depth.mul(wave.mul(SNOW_DRIFT_DEPTH_SHARE).add(1));
    const rise = localDepth.mul(acceptance).mul(surfaceCover.snowShape(world, roads ? mix(normalY, 1, roadMask) : normalY));
    const masked = input.snowMask ? rise.mul(input.snowMask(world.xz)) : rise;
    return vec2(surfaceCover.patchDepth(masked, world, roads ? hollow.mul(roadMask.oneMinus()) : hollow, coverage,
      roads ? pattern : undefined), acceptance);
  });

  // Only displaced vertices between authored points need cubic reconstruction.
  // The four broad normal taps and the coarse global map keep hardware filtering.
  const amountsAt = (xz: AnyNode, slot: AnyNode, centre: boolean) => {
    let depth = surfaceCover.depth, coverage = surfaceCover.amount.x;
    if (paintMaps) {
      const grid = xz.sub(nodeB.xy).div(uSpacing);
      const uv = grid.add(.5).div(uTileVertices);
      const farUv = xz.div(uGlobalSpacing).add(.5).div(uGlobalSize);
      const sample = (plane: number) => {
        const near = texture(paintMaps.near, uv).depth(int(max(slot, 0)).mul(2).add(plane)).level(0);
        return centre ? select(slot.greaterThanEqual(0), near, texture(paintMaps.far, farUv).depth(int(plane)).level(0)).toVar() : near.toVar();
      };
      const target = sample(0), alpha = sample(1);
      const snow = vec4(target.xw, alpha.xw).toVar();
      if (centre) {
        const f = fract(grid).toVar();
        If(slot.greaterThanEqual(0).and(f.x.add(f.y).greaterThan(0)).and(alpha.x.add(alpha.w).greaterThan(0)), () => {
          const cell = ivec2(floor(grid)), last = ivec2(uTileVertices.sub(1)), layer = int(slot).mul(2);
          const tap = (x: number, z: number) => {
            const at = clamp(cell.add(ivec2(x, z)), ivec2(0), last);
            return vec4(textureLoad(paintMaps.near, at).depth(layer).xw, textureLoad(paintMaps.near, at).depth(layer.add(1)).xw).toVar();
          };
          const row = (z: number) => snowPaintCurve(tap(-1, z), tap(0, z), tap(1, z), tap(2, z), f.x);
          const result = snowPaintCurve(row(-1), row(0), row(1), row(2), f.y);
          snow.assign(vec4(min(result.xy, result.zw), result.zw));
        });
      }
      const inherited = select(coverage.equal(0).and(snow.y.greaterThan(0)), snow.w.mul(snowSpread), coverage);
      coverage = snow.x.mul(snowSpread).add(inherited.mul(snow.z.oneMinus())).toVar();
      depth = snow.y.mul(2).add(depth.mul(snow.w.oneMinus())).toVar();
      if (centre) {
        const wet = target.yz.add(surfaceCover.amount.yz.mul(alpha.yz.oneMinus()));
        paintedAmounts.assign(vec4(coverage, wet, target.z));
      }
    }
    return { depth, coverage };
  };

  const position = Fn((builder: AnyNode) => {
    const slot = floor(nodeA.w.add(0.5));
    const grid = positionLocal.xz;
    const start = nodeA.xy.add(grid.mul(nodeA.z));
    const h0 = terrainHeight(clamp(start, vec2(0, 0), uExtent), nodeB.xy, slot);
    let morph = clamp(distance(vec3(start.x, h0, start.y), uLodCamera).sub(nodeB.z).div(nodeB.w.sub(nodeB.z)), 0, 1);
    if (edgeMorph) {
      // minX, maxX, minZ, maxZ: collapse the fine edge and lock its coarse
      // neighbour. Corners are even vertices on both axes and never move.
      const edge = select(grid.x.equal(0), edgeMorph.x, select(grid.x.equal(1), edgeMorph.y,
        select(grid.y.equal(0), edgeMorph.z, select(grid.y.equal(1), edgeMorph.w, float(0)))));
      morph = select(edge.greaterThan(0), float(1), select(edge.lessThan(0), float(0), morph));
    }
    // Odd grid vertices slide onto the even (parent) grid as morph -> 1.
    const fracGrid = fract(grid.mul(uPatchQuads).mul(0.5)).mul(2).div(uPatchQuads);
    const xz = clamp(start.sub(fracGrid.mul(nodeA.z).mul(morph)), vec2(0, 0), uExtent).toVar();
    const height = terrainHeight(xz, nodeB.xy, slot).toVar();
    const { depth, coverage } = amountsAt(xz, slot, true);
    const snowy = depth.greaterThan(0).and(coverage.greaterThan(0));
    const wearing = traffic.greaterThan(0);
    const region = input.regional?.displacement(xz, height, uLodCamera, roads, trafficView ? wearing.or(trafficView) : wearing);
    if (frame && code) {
      const use = region?.use ?? vec4(0);
      frame.assign(vec4(use.rga, region?.churn ?? 0));
      code.assign(uint(use.b));
      // Full shaders interpolate the opening here. Compact ones consume it before writing wear.
      compactWear.assign(vec3(region!.opening, 0, 1));
      compactMelt.assign(vec3(0));
    }
    if (region && regionalHeight && regionalWeight) {
      const { delta, fade, slope, weight } = region;
      vTile.assign(vec4(nodeA.w, nodeB.xy, weight));
      regionalHeight.assign(vec4(delta, fade, slope.mul(weight)));
      height.addAssign(regionalHeight.x.mul(regionalHeight.y));
    }
    const rise = float(0).toVar();
    const lift = roads ? float(0).toVar() : null;
    const unworn = roads ? float(0).toVar() : null;
    const snowShare = float(0).toVar();
    // Bare vertices contribute a flat slope to the edge of a nearby patch.
    const smoothSnow = !builder.material?.isShadowPassMaterial;
    const blend = smoothSnow ? select(slot.greaterThanEqual(0), smoothstep(16, 32, distance(xz, uLodCamera.xz)).oneMinus(), 0) : float(0);
    const slope = vec2(0).toVar();
    If(snowy, () => {
      const datum = roads ? height.add(region!.lift) : height;
      const mask = roads ? region!.mask : float(0), pattern = roads ? region!.pattern : float(0);
      const snow = snowAt(xz, datum, nodeB.xy, slot, mask, depth, coverage, pattern).toVar();
      // Centred differences in metres, interpolated between vertices instead of
      // differentiating a piecewise planar triangle. Never read the next slot.
      if (smoothSnow) {
        If(blend.greaterThan(0).and(snow.x.greaterThan(0)), () => {
          const radius = clamp(uSpacing.mul(.45), .25, .65);
          const low = max(nodeB.xy, xz.sub(radius)), high = min(nodeB.xy.add(uTileVertices.sub(1).mul(uSpacing)), xz.add(radius));
          const delta = vec2(0).toVar();
          TSL.Loop(4, ({ i }: { i: AnyNode }) => {
            const axis = select(i.lessThan(2), vec2(1, 0), vec2(0, 1));
            const positive = i.equal(1).or(i.equal(3));
            const at = mix(xz, select(positive, high, low), axis).toVar();
            const local = amountsAt(at, slot, false);
            const tap = snowAt(at, datum, nodeB.xy, slot, mask, local.depth, local.coverage, pattern);
            delta.addAssign(axis.mul(select(positive, tap.x, tap.x.negate())));
          });
          slope.assign(delta.div(max(high.sub(low), .0001)));
        });
      }
      if (roads) {
        const world = modelWorldMatrix.mul(vec4(uOrigin.add(vec3(xz.x, height, xz.y)), 1));
        unworn.assign(snow.x);
        code.assign(snowTileCode(input.snowMaps!, code, world.xz));
        const worn = trackWearNode(input.snowMaps!, profiles, traffic, weather, region!.fade, unworn, frame, code, world.xz, compactWear, compactMelt).x.toVar();
        rise.assign(vertexOnlySnow(builder) ? worn : openedSnow(input.snowMaps!.corridor, unworn, world.xz,
          distance(vec3(xz.x, height, xz.y), uLodCamera), traffic, weather.x, { worn, fade: region!.fade }));
      } else rise.assign(snow.x);
      if (tracks) snowShare.assign(smoothstep(0, SNOW_FULL_GRIP_DEPTH, rise).mul(snow.y));
      // CPU twin: roadSnowOffset. Only the snow surface bridges the gap to the road.
      if (roads) If(rise.greaterThan(0), () => {
        const clearance = smoothstep(0, ROAD_SNOW_FULL_LIFT_DEPTH, rise).oneMinus().mul(ROAD_SNOW_CLEARANCE);
        lift.assign(max(0, region!.lift.sub(clearance)).add(region!.bank.mul(smoothstep(0, ROAD_SNOW_BANK_DEPTH, rise))));
      });
    });
    // Clear the road mesh and the uphill lip of a kerb, even on dry ground.
    // The same camera fade as the snow lift leaves distant geometry alone.
    if (roads && trafficView) If(trafficView, () => {
      lift.assign(region!.lift.add(region!.bank).add(region!.mask.mul(.05)));
    });
    snowSurface.assign(roads ? vec4(rise, lift, region!.mask, unworn) : rise);
    if (tracks && trackBerm && snowTrack) {
      // The tracks read world X/Z (the window is the World's); the terrain is never scaled, so the offset is local too.
      const world = modelWorldMatrix.mul(vec4(uOrigin.add(vec3(xz.x, height, xz.y)), 1)).xz;
      const track = tracks.displacement(world, tracks.bermShare(world)).toVar();
      snowTrack.assign(vec4(0, 0, 0, track.y));
      If(tracks.snowCover.greaterThan(0).and(snowShare.greaterThan(SNOW_TRACK_BLEND_START)), () => {
        const coverShare = smoothstep(SNOW_TRACK_BLEND_START, SNOW_TRACK_MIN_SHARE, snowShare);
        const rut = min(track.z, rise.mul(SNOW_RUT_DEPTH_SHARE)).toVar();
        const snowBerm = min(track.w, rise.mul(SNOW_BERM_DEPTH_SHARE)).toVar();
        const correction = rut.sub(snowBerm).add(track.x).mul(coverShare);
        rise.subAssign(correction);
        snowTrack.assign(vec4(coverShare, correction, snowBerm.mul(coverShare), track.y.mul(coverShare.oneMinus())));
      });
      rise.addAssign(track.x);
    }
    const border = xz.x.lessThanEqual(0).or(xz.y.lessThanEqual(0)).or(xz.x.greaterThanEqual(uExtent.x)).or(xz.y.greaterThanEqual(uExtent.y));
    // The edges this vertex lies on, as terrainSkirtEdges numbers them.
    const at = (on: AnyNode, bit: number) => select(on, uint(bit), uint(0));
    const edges = at(grid.x.equal(0), 1).bitOr(at(grid.x.equal(1), 2)).bitOr(at(grid.y.equal(0), 4)).bitOr(at(grid.y.equal(1), 8));
    const skirt = positionLocal.y.greaterThan(0.5).and(uint(nodeC).bitAnd(edges).greaterThan(uint(0))).and(border.not());
    // Every metre of skirt is drawn over again: only a bank gets its own height.
    const snowSkirt = depth.mul(1 + SNOW_DRIFT_DEPTH_SHARE).add(roads ? select(wearing, max(0, rise.sub(unworn)).add(SNOW_TRAFFIC.ridgeMax), 0) : 0);
    height.assign(select(skirt, height.sub(nodeA.z.mul(uSkirtRatio)).sub(snowSkirt), height));
    local.assign(vec4(xz, editorViews ? height : 0, blend));
    if (roads) {
      wearData.w.assign(slope.x);
      meltData.w.assign(slope.y);
    } else snowSlope.assign(slope);
    if (!region) vTile.assign(vec3(nodeA.w, nodeB.xy));
    return uOrigin.add(vec3(xz.x, height.add(roads ? rise.add(lift) : rise), xz.y));
  })();
  material.positionNode = placedPosition(position as unknown as THREE.Node<"vec3">);
  applyContributions(material, { wetness: surfaceCover }, base);
  if (rut) {
    material.normalNode = normalize(mix(material.normalNode, transformNormalToView(rut.normal), rutMask));
    material.roughnessNode = mix(material.roughnessNode, rut.roughness, rutMask);
    material.emissiveNode = rutLight;
  }
  const lighting = input.waterLighting;
  if (lighting) {
    const live = vHeight ? lighting.mul(uView.lessThan(0.5).select(1, 0)) : lighting;
    const lit = waterLitSurface((material.colorNode as AnyNode).rgb, material.roughnessNode, live);
    material.colorNode = vec4(lit.color, 1);
    material.roughnessNode = lit.roughness;
    material.emissiveNode = rutLight ? lit.emissive.add(rutLight) : lit.emissive;
  }
  // Three reads colorNode.a even for opaque casters. Terrain alpha is always
  // one. Keep the layer, weather and water graphs out of the shadow fragment
  // shader while retaining the hole mask and displaced vertices in both passes.
  material.colorNode = Fn(([lit]: AnyNode[], builder: { material?: { isShadowPassMaterial?: boolean } }) => {
    if (builder.material?.isShadowPassMaterial) return vec4(1);
    // Build the shared road composite before the conditional track / weather
    // paths. Otherwise TSL emits paint and relief again in each branch.
    paint?.result.toStack();
    if (input.roadLayer !== undefined) normalSum.toStack();
    if (input.season?.entries.length) paintedAlbedo.toStack();
    return lit;
  })(material.colorNode);
  let probe: THREE.MeshBasicNodeMaterial | null = null;
  const paintProbes: THREE.MeshBasicNodeMaterial[] = [];
  return {
    material,
    setSurfaceCover(input) {
      surfaceCover.update(input);
      snowSpread.value = input?.settings.snowSpread ?? 1;
      if (surfaceCover.localSnow) surfaceCover.localSnow.value = paintMaps?.snow ? 1 : 0;
      traffic.value = roads && (paintMaps?.snow || surfaceCover.depth.value > 0) ? input?.settings.snowTraffic ?? 0 : 0;
      if (input && traffic.value) {
        const { freshSnow = 0, snowThaw = 0, snowAge = 0 } = input.state;
        weather.value.set(freshSnow, snowThaw, snowAge, input.settings.snowDirt ?? 1);
      } else weather.value.setScalar(0);
    },
    setFarTint(tint, state = null) {
      const look = tint?.seasonal?.(state);
      (uFarTint.value as THREE.Vector3).set(tint?.start ?? 0, tint ? Math.max(tint.end, tint.start + 1) : 0, look?.strength ?? 1);
      (uFarTintColor.value as THREE.Color).setRGB(...(look?.color ?? tint?.color ?? [0, 0, 0]), THREE.LinearSRGBColorSpace);
    },
    setLodCamera(x, y, z) {
      (uLodCamera.value as THREE.Vector3).set(x, y, z);
    },
    setEditorView(view) {
      if (!editorViews) return;
      uView.value = TERRAIN_VIEW_MODE_INDEX[view.mode];
      uGeologyPaint.value = view.geologyPaint ? 1 : 0;
      uViewLayer.value = view.layer;
      (uHeightRange.value as THREE.Vector2).set(view.heightMin, view.heightMax);
      uSurfaceColors.forEach((color, i) => {
        const rgb = view.surface?.[i];
        (color.value as THREE.Color).setRGB(rgb?.[0] ?? 0.5, rgb?.[1] ?? 0.5, rgb?.[2] ?? 0.5, THREE.LinearSRGBColorSpace);
      });
    },
    heightProbe() {
      if (probe) return probe;
      const vObject = varyingProperty("vec3", "vTerrainProbe");
      probe = new THREE.MeshBasicNodeMaterial();
      probe.name = "terrain-height-probe";
      probe.positionNode = Fn(() => {
        vObject.assign(position);
        return vObject;
      })();
      const world = modelWorldMatrix.mul(vec4(vObject, 1)).xyz.add(TERRAIN_HEIGHT_PROBE_OFFSET);
      probe.colorNode = vec4(world.y, world.x, world.z, 1);
      probe.maskNode = holeMask;
      probe.toneMapped = false;
      material.addEventListener("dispose", () => probe?.dispose());
      return probe;
    },
    paintProbe(block) {
      const previous = paintProbes[block];
      if (previous) return previous;
      const raw = new THREE.MeshBasicNodeMaterial();
      raw.name = "terrain-paint-probe";
      raw.positionNode = material.positionNode;
      raw.fragmentNode = block === 0 ? w0 : w1;
      raw.maskNode = holeMask;
      raw.toneMapped = false;
      material.addEventListener("dispose", () => raw.dispose());
      paintProbes[block] = raw;
      return raw;
    },
  };
}
