// The World Terrain's material (plan phase 3 step 8, decision 1; production
// layers phase 5a step 3): spike S2's TSL port of Forge WebGL's CDLOD terrain
// material (engine/render-three/terrain/terrainMaterial.ts). Vertex: tile slot
// or global map heights (the collider's triangle in a slot, bilinear on the
// global map), morph between LOD levels, skirts on borders of coarser or
// missing neighbours. Fragment (Forge's lit layer shader): the paint layers'
// albedo and normal arrays (terrainLayerArray.ts; one binding each, whatever
// the layer count), roughness packed in the albedo's alpha, layer normals in
// the terrain normal's tangent space, static detail stamps (terrainDetail.ts),
// the quality-gated far tiling break, and the far map's holes cut by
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
import { LAYER_WEATHER_DEFAULTS } from "../../engine/environment/layerWeather.ts";
import { CAVITY_CURVATURE } from "../../engine/environment/surfaceResponse.ts";
import { SNOW_FULL_GRIP_DEPTH, SNOW_RUT_DEPTH_SHARE, SNOW_SLOPE_CENTRE_WEIGHT, SNOW_SLOPE_OFFSETS, SNOW_SLOPE_RADIUS, SNOW_TRACK_BLEND_START, SNOW_TRACK_MIN_SHARE } from "../../engine/environment/terrainSnow.ts";
import { TERRAIN_RENDER_LAYERS } from "../../engine/terrain/terrainRenderData.ts";
import type { TerrainLayerInput } from "../resources/terrains.ts";
import { waterLitSurface } from "./waterLighting.ts";
import { terrainStaticDetail, type TerrainDetailParams } from "./terrainDetail.ts";
import { terrainForestFloor } from "./terrainForestFloor.ts";
import { applyContributions } from "./contributions.ts";
import { placedPosition } from "./displacement.ts";
import { createSurfaceCover, type SurfaceCoverInput } from "./surfaceCover.ts";
import { createTerrainLayerArray, packTerrainLayerRoughness, readTerrainLayerPixels, type TerrainLayerSource } from "./terrainLayerArray.ts";
import type { TerrainTracks } from "./terrainTracks.ts";

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type AnyNode = any;
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const TSL = TSLTyped as unknown as Record<string, any>;
const {
  Fn, If, abs, attribute, clamp, cross, dFdx, dFdy, distance, dot, float, floor, fract, int, ivec2, length, max, min, mix, normalize,
  positionLocal, positionView, positionWorld, select, smoothstep, sqrt, texture, textureLoad, transformNormalToView, uniform, vec2, vec3,
  vec4, varyingProperty, mat2, modelWorldMatrix,
} = TSL;

/**
 * The height probe writes world Y, X, Z plus this: a colour output clamps
 * negatives to 0 (spike S2). In float32 it leaves about 1 mm of precision.
 */
export const TERRAIN_HEIGHT_PROBE_OFFSET = 8192;

const SKIRT_RATIO = 0.05;
const FAR_TILING_START = 25;
const FAR_TILING_END = 100;
const FAR_TILING_SCALE = 0.23;
const FAR_TILING_ANGLE = 0.6;

/** Unit patch with a skirt ring at y = 1 (Forge's createPatchGeometry). */
export function createTerrainPatchGeometry(patchQuads: number, capacity: number): THREE.InstancedBufferGeometry {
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
  setTerrainInstanceCapacity(geometry, capacity);
  geometry.instanceCount = 0;
  return geometry;
}

/** (Re)allocates the per-node attributes (Forge's setInstanceCapacity). */
export function setTerrainInstanceCapacity(geometry: THREE.InstancedBufferGeometry, capacity: number): void {
  for (const [name, size] of [["terrainNodeA", 4], ["terrainNodeB", 4], ["terrainNodeC", 1]] as const) {
    const attr = new THREE.InstancedBufferAttribute(new Float32Array(capacity * size), size);
    attr.setUsage(THREE.DynamicDrawUsage);
    geometry.setAttribute(name, attr);
  }
}

/**
 * The paint layers' textures as two arrays (Forge's createTerrainMaterials):
 * albedo (sRGB, roughness packed in alpha where the material has a roughness
 * map) and normals (linear: each layer's normal map, then each layer's detail
 * map, a 2 x 2 atlas as four slices). Built once per terrain; a material
 * rebuild (a quality switch) reuses it.
 */
export interface TerrainLayerTextures {
  readonly albedo: THREE.DataArrayTexture | null;
  readonly normals: THREE.DataArrayTexture | null;
  /** Per layer: albedo slice, -1 drawn with its colour. */
  readonly albedoIndex: readonly number[];
  /** Per layer: the albedo's alpha is roughness. */
  readonly roughnessInAlpha: readonly boolean[];
  /** Per layer: normal map slice, -1 for none. */
  readonly normalIndex: readonly number[];
  /** Per layer: detail first slice, -1 for none. */
  readonly detailIndex: readonly number[];
  dispose(): void;
}

export function createTerrainLayerTextures(input: readonly TerrainLayerInput[]): TerrainLayerTextures {
  const layers = input.slice(0, TERRAIN_RENDER_LAYERS);
  const roughnessInAlpha = layers.map(() => false);
  const albedoSources: TerrainLayerSource[] = layers.map((layer, i) => {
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
  const normals = createTerrainLayerArray(
    [
      ...layers.map((layer) => (layer.normalTexture ? { texture: layer.normalTexture, flipY: layer.flipY } : null)),
      ...layers.map((layer) => (layer.detail ? { texture: layer.detail.normalTexture, flipY: layer.flipY } : null)),
    ],
    true,
    [...layers.map(() => 1), ...layers.map((layer) => layer.detail?.atlasSize ?? 1)],
  );
  return {
    albedo: albedo.texture,
    normals: normals.texture,
    albedoIndex: albedo.index,
    roughnessInAlpha,
    normalIndex: layers.map((_, i) => normals.index[i] ?? -1),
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
  /** Forge's quality-gated far tiling break (`terrainFarTiling`). */
  readonly farTiling: boolean;
  /** Compile the Landscape view modes in (the editor's terrains only). */
  readonly editorViews?: boolean;
  /** How covered a world point is from rain and snow (plan phase W3); absent: nothing covers. */
  readonly sheltered?: (position: THREE.Node<"vec3">) => THREE.Node<"float">;
  /** The world's runtime tracks. */
  readonly tracks?: TerrainTracks;
  /** Weather snow can take tracks even where the painted ground is firm. */
  readonly trackSnow?: boolean;
}

/** Forge's LandscapeViewMode as the shader's index: lit 0, height 1, slope 2, layer 3, surface 4 (phase 8e). */
export const TERRAIN_VIEW_MODE_INDEX = { lit: 0, height: 1, slope: 2, layer: 3, surface: 4 } as const;

/** What a Landscape view mode shows (`setEditorView`). */
export interface TerrainEditorView {
  readonly mode: keyof typeof TERRAIN_VIEW_MODE_INDEX;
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
}

export interface TerrainMaterial {
  setSurfaceCover(input: SurfaceCoverInput | null): void;
  setWaterLighting(lighting: THREE.Node<"vec4"> | null, submerged?: THREE.Node<"float"> | null): void;
  /** Blends the ground toward the plants' colour past `start` (fully by `end`) where the far map's alpha says; null: off. */
  setFarTint(tint: TerrainFarTint | null): void;
  readonly material: THREE.MeshStandardNodeMaterial;
  /** Sets the terrain-local camera position the morph reads (the view, on each selection). */
  setLodCamera(x: number, y: number, z: number): void;
  /** The height probe: this material's vertex stage and hole cut, world Y / X / Z (+ the offset) per pixel; built on first use. */
  heightProbe(): THREE.MeshBasicNodeMaterial;
  /** The Landscape view mode; ignored by a material built without `editorViews`. */
  setEditorView(view: TerrainEditorView): void;
}

export function createTerrainMaterial(input: TerrainMaterialInput): TerrainMaterial {
  const { heights: heightTex, normals: normalTex, weights: weightTex, globalHeights: globalHeightTex, globalNormals: globalNormalTex, globalWeights: globalWeightTex } = input;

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

  const tileTexel = (cell: AnyNode, slot: AnyNode): AnyNode => {
    const last = int(uTileVertices).sub(1);
    return textureLoad(heightTex, clamp(cell, ivec2(0, 0), ivec2(last, last))).depth(slot).r;
  };
  const globalTexel = (cell: AnyNode): AnyNode => {
    const last = ivec2(uGlobalSize).sub(ivec2(1, 1));
    return textureLoad(globalHeightTex, clamp(cell, ivec2(0, 0), last)).r;
  };
  // Tile slots: the collider's triangle (b-c diagonal); global map bilinear.
  const terrainHeight = Fn(([localXZ, tileOrigin, slotF]: [AnyNode, AnyNode, AnyNode]) => {
    const slot = int(max(slotF, float(0)));
    const tg = localXZ.sub(tileOrigin).div(uSpacing);
    const tb = floor(tg);
    const tf = tg.sub(tb);
    const tc = ivec2(tb);
    const ha = tileTexel(tc, slot);
    const hb = tileTexel(tc.add(ivec2(1, 0)), slot);
    const hc = tileTexel(tc.add(ivec2(0, 1)), slot);
    const hd = tileTexel(tc.add(ivec2(1, 1)), slot);
    const lower = ha.add(hb.sub(ha).mul(tf.x)).add(hc.sub(ha).mul(tf.y));
    const upper = hd.add(hc.sub(hd).mul(float(1).sub(tf.x))).add(hb.sub(hd).mul(float(1).sub(tf.y)));
    const tileH = select(tf.x.add(tf.y).lessThanEqual(1), lower, upper);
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

  const vLocal = varyingProperty("vec2", "vTerrainLocal");
  const vTile = varyingProperty("vec3", "vTerrainTile"); // slot, tile origin x / z
  const editorViews = input.editorViews === true;
  const vHeight = editorViews ? varyingProperty("float", "vTerrainHeight") : null;
  const snowRise = varyingProperty("float", "vTerrainSnowRise");
  const layers = input.layers.slice(0, TERRAIN_RENDER_LAYERS);
  const tracks = input.tracks && (input.trackSnow || layers.some((layer) => layer.tracks || layer.wetTracks)) ? input.tracks : null;
  const trackBerm = tracks ? varyingProperty("float", "vTerrainTrackBerm") : null;
  const snowTrack = tracks ? varyingProperty("vec2", "vTerrainSnowTrack") : null; // blend, vertex height correction
  const responses = layers.map((layer) => {
    const weather = layer.weather ?? LAYER_WEATHER_DEFAULTS;
    return uniform(new THREE.Vector3(weather.wetting, weather.porosity, weather.snowAccept));
  });
  const defaultResponse = responses[0] ?? vec3(1, 0.5, 1);
  const normalOf = (xz: AnyNode): AnyNode => vec3(xz.x, sqrt(max(float(1).sub(dot(xz, xz)), 0)), xz.y).normalize();

  // Fragment helpers.
  const slotFrag = floor(vTile.x.add(0.5));
  const slotI = int(max(slotFrag, float(0)));
  const tileUv = vLocal.sub(vTile.yz).div(uSpacing).add(0.5).div(uTileVertices);
  const globalUv = vLocal.div(uGlobalSpacing).add(0.5).div(uGlobalSize);
  const useTile = slotFrag.greaterThanEqual(0);
  const nTile = texture(normalTex, tileUv).depth(slotI).rg;
  const globalNormal = texture(globalNormalTex, globalUv);
  const nXZ = select(useTile, nTile, globalNormal.rg);
  const base = normalOf(nXZ);
  const w0 = select(useTile, texture(weightTex, tileUv).depth(slotI.mul(2)), texture(globalWeightTex, globalUv).depth(int(0)));
  const w1 = select(useTile, texture(weightTex, tileUv).depth(slotI.mul(2).add(1)), texture(globalWeightTex, globalUv).depth(int(1)));
  const weightsOf = (i: number): AnyNode => (i < 4 ? w0.element(int(i)) : w1.element(int(i - 4)));

  // The Landscape look (Forge's fragmentColor): each layer's albedo slice or
  // colour, roughness (times the packed alpha), normal map and static detail,
  // weighted by its paint. Every read is unconditional (uniform control flow
  // for derivatives); a layer without a slice compiles no read at all.
  const { layerTextures: textures } = input;
  const P = vLocal;
  const dPx = dFdx(P);
  const dPy = dFdy(P);
  // Far tiling break: past 25 m each painted layer also reads a rotated 0.23x
  // copy and averages the two, whose periods share no multiple.
  const farT = smoothstep(FAR_TILING_START, FAR_TILING_END, length(positionView));
  const farP = mat2(Math.cos(FAR_TILING_ANGLE), Math.sin(FAR_TILING_ANGLE), -Math.sin(FAR_TILING_ANGLE), Math.cos(FAR_TILING_ANGLE)).mul(P).mul(FAR_TILING_SCALE);
  let sum: AnyNode = vec3(0, 0, 0);
  let total: AnyNode = float(0);
  let rough: AnyNode = float(0);
  let normalSum: AnyNode = vec3(0, 0, 0);
  // Each layer's weather response (wetting, porosity, snow acceptance), blended like its colour.
  let responseSum: AnyNode = vec3(0, 0, 0);
  const normalMapped = textures.normals !== null;
  layers.forEach((layer, i) => {
    const w = weightsOf(i);
    const scale = vec2(layer.scale[0], layer.scale[1]);
    const albedoSlice = textures.albedoIndex[i] ?? -1;
    let forestFloorRelief: AnyNode;
    let color: AnyNode;
    let r: AnyNode = float(layer.roughness);
    if (textures.albedo && albedoSlice >= 0) {
      let sample = texture(textures.albedo, P.mul(scale)).depth(int(albedoSlice));
      if (input.farTiling) {
        const far = texture(textures.albedo, farP.mul(scale)).depth(int(albedoSlice));
        sample = mix(sample, sample.add(far).mul(0.5), farT);
      }
      color = sample.rgb;
      if (layer.forestFloorPatchSeed !== undefined) {
        const forestFloor = terrainForestFloor(positionWorld.xz, color, layer.forestFloorPatchSeed);
        color = forestFloor.color;
        forestFloorRelief = forestFloor.relief;
      }
      if (textures.roughnessInAlpha[i]) r = r.mul(sample.a);
    } else {
      color = vec3(uniform(new THREE.Color(layer.color)));
    }
    if (normalMapped) {
      const normalSlice = textures.normalIndex[i] ?? -1;
      let n: AnyNode = normalSlice >= 0 ? texture(textures.normals!, P.mul(scale)).depth(int(normalSlice)).xyz.mul(2).sub(1) : vec3(0, 0, 1);
      const detailSlice = textures.detailIndex[i] ?? -1;
      if (layer.detail && detailSlice >= 0) {
        const d = layer.detail;
        const params: TerrainDetailParams = {
          index: detailSlice,
          grid: d.atlasSize,
          uv: d.uvTiling,
          strength: d.strength,
          coverage: d.coverage,
          patchSize: d.patchSize,
          seed: d.seed,
          direction: (d.direction * Math.PI) / 180,
          directionVariation: (d.directionVariation * Math.PI) / 180,
        };
        n = normalize(vec3(n.xy.mul(d.baseNormalStrength), n.z));
        const stamp = terrainStaticDetail(textures.normals!, P, dPx, dPy, scale.mul(vec2(d.uvTiling[0], d.uvTiling[1])), params);
        n = normalize(vec3(n.xy.add(stamp.xy), n.z.mul(stamp.z)));
        r = mix(r, float(d.roughness), stamp.w);
      }
      if (forestFloorRelief) n = normalize(vec3(n.xy.mul(forestFloorRelief), n.z));
      normalSum = normalSum.add(n.mul(w));
    }
    sum = sum.add(color.mul(w));
    responseSum = responseSum.add(responses[i].mul(w));
    total = total.add(w);
    rough = rough.add(r.mul(w));
  });
  const painted = total.greaterThan(0.0001);
  const fallback = vec3(uniform(new THREE.Color(input.layers[0]?.color ?? "#808080")));
  const paintedAlbedo = select(painted, sum.div(total), fallback);
  // Far foliage tint (Forge's FAR_TINT, plan 5c F3): the far map normals' spare alpha holds how much ground
  // the plants hide; past the start the ground blends toward their colour, fully by the end. Off while end is 0.
  const uFarTint = uniform(new THREE.Vector2(0, 0));
  const uFarTintColor = uniform(new THREE.Color(0, 0, 0));
  const tintFade = smoothstep(uFarTint.x, uFarTint.y, length(positionView));
  const tinted = mix(paintedAlbedo, uFarTintColor, clamp(globalNormal.a, 0, 1).mul(tintFade));
  let albedo: AnyNode = select(uFarTint.y.greaterThan(0), tinted, paintedAlbedo);
  let roughness: AnyNode = select(painted, rough.div(total), float(1));

  // Only the snow cover itself is differentiated across the mesh. Track slopes are sampled from the texture.
  const det = dPx.x.mul(dPy.y).sub(dPx.y.mul(dPy.x));
  const heightGradient = (height: AnyNode): AnyNode => {
    const dx = dFdx(height), dy = dFdy(height);
    return vec2(dx.mul(dPy.y).sub(dy.mul(dPx.y)), dPx.x.mul(dy).sub(dPy.x.mul(dx)))
      .div(select(abs(det).greaterThan(0.0000001), det, float(1)));
  };
  const gradient = heightGradient(snowRise);
  const trackSurface = tracks && trackBerm && snowTrack ? tracks.surface(positionWorld.xz, trackBerm, {
    blend: snowTrack.x,
    blendGradient: heightGradient(snowTrack.x),
    limit: snowRise.mul(SNOW_RUT_DEPTH_SHARE),
    limitGradient: gradient.mul(SNOW_RUT_DEPTH_SHARE),
  }) : null;
  let raisedNormal: AnyNode = normalize(base.sub(vec3(gradient.x, 0, gradient.y).mul(base.y)));
  if (trackSurface) {
    // Add the tracks' height slopes to the surface's (not to a unit normal, which exaggerates them on slopes).
    const slopeY = max(raisedNormal.y, 0.05);
    const dented = normalize(vec3(raisedNormal.x.div(slopeY).sub(trackSurface.gradient.x), 1, raisedNormal.z.div(slopeY).sub(trackSurface.gradient.y)));
    raisedNormal = select(trackSurface.touched, dented, raisedNormal);
  }
  // Layer normals in the terrain normal's tangent space (Forge's normal block).
  let worldNormal: AnyNode = raisedNormal;
  if (normalMapped) {
    const layerNormal = select(painted, normalize(normalSum.add(vec3(0, 0, 0.00001))), vec3(0, 0, 1));
    const tangent = normalize(vec3(1, 0, 0).sub(raisedNormal.mul(raisedNormal.x)).add(vec3(0, 0, 0.000001)));
    const bitangent = normalize(cross(tangent, raisedNormal));
    worldNormal = normalize(tangent.mul(layerNormal.x).add(bitangent.mul(layerNormal.y)).add(raisedNormal.mul(max(layerNormal.z, float(0.05)))));
  }

  const response = select(painted, responseSum.div(total), defaultResponse);
  // Hollows: where the ground normal converges (negative divergence) over one tile texel.
  const cavity = (): AnyNode => {
    const texel = float(1).div(uTileVertices);
    const nx = texture(normalTex, tileUv.add(vec2(texel, 0))).depth(slotI).r;
    const nz = texture(normalTex, tileUv.add(vec2(0, texel))).depth(slotI).g;
    const divergence = nx.sub(nTile.x).add(nz.sub(nTile.y)).div(uSpacing);
    return select(useTile, clamp(divergence.negate().mul(CAVITY_CURVATURE), 0, 1), float(0));
  };
  const coverPosition = positionWorld.sub(vec3(0, snowTrack ? snowRise.sub(snowTrack.y) : snowRise, 0));
  const surfaceCover = createSurfaceCover(input.sheltered, {
    response: { wetting: response.x, porosity: response.y, snowAccept: response.z }, cavity,
    position: coverPosition, geometryNormal: raisedNormal,
  });
  let submerged: THREE.Node<"float"> | null = null;
  let rut: ReturnType<TerrainTracks["rutWater"]["surface"]> | null = null;
  if (tracks && trackSurface) {
    const wetFilm = layers.some((layer) => layer.wetTracks !== undefined) ? surfaceCover.wetFilm(base, coverPosition) : float(0);
    const shaded = tracks.shade(trackSurface, layers, weightsOf, total, wetFilm, albedo, roughness);
    albedo = shaded.albedo;
    roughness = shaded.roughness;
    if (layers.some((layer) => (layer.tracks?.wetness ?? 0) > .4 || (layer.wetTracks?.wetness ?? 0) > .4)) {
      const covered = Fn(() => max(smoothstep(0, .05, snowRise), submerged ?? float(0)))();
      rut = tracks.rutWater.surface(trackSurface.depth, shaded.profileWet, raisedNormal.y, trackBerm, covered, (point) => tracks.depthAt(point));
    }
  }

  // Landscape view modes (Forge's terrain fragment): height bands from dark to
  // light over the range, slope green to red, the active layer's colour by its
  // weight. Forge's colours, unchanged. Surface (phase 8e): each layer's
  // physical material colour, blended by the weights.
  const uSurfaceColors = input.layers.slice(0, TERRAIN_RENDER_LAYERS).map(() => uniform(new THREE.Color(0.5, 0.5, 0.5)));
  const uView = uniform(0);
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
  }

  const material = new THREE.MeshStandardNodeMaterial({ metalness: 0 });
  material.name = "terrain";
  material.colorNode = vec4(shown, 1);
  material.roughnessNode = roughness;
  material.normalNode = transformNormalToView(worldNormal);
  // A hole in the far map (no tile covers the sample) is cut, in every pass.
  material.maskNode = useTile.or(globalNormal.b.lessThan(0.5));
  const snowAt = Fn(([xz, h, tileOrigin, slotF]: AnyNode[]) => {
    const slot = int(max(slotF, 0));
    const useSlot = slotF.greaterThanEqual(0);
    const coord = xz.sub(tileOrigin).div(uSpacing);
    const uv = coord.add(0.5).div(uTileVertices);
    const farUV = xz.div(uGlobalSpacing).add(0.5).div(uGlobalSize);
    const nearNormalAt = (at: AnyNode): AnyNode => texture(normalTex, at).depth(slot).level(0).rg;
    const nearNormal = nearNormalAt(uv);
    const normal = normalOf(select(useSlot, nearNormal, texture(globalNormalTex, farUV).level(0).rg));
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
    const acceptance = select(total.greaterThan(0.0001), accepted.div(max(total, 0.0001)), defaultResponse.z);
    const local = uOrigin.add(vec3(xz.x, h, xz.y));
    const world = modelWorldMatrix.mul(vec4(local, 1)).xyz;
    const normalY = normal.y.toVar();
    If(useSlot.and(acceptance.greaterThan(0)), () => {
      const radius = float(SNOW_SLOPE_RADIUS).div(uTileVertices);
      const weight = (1 - SNOW_SLOPE_CENTRE_WEIGHT) / SNOW_SLOPE_OFFSETS.length;
      let filtered = normalY.mul(SNOW_SLOPE_CENTRE_WEIGHT);
      for (const [x, z] of SNOW_SLOPE_OFFSETS) {
        filtered = filtered.add(normalOf(nearNormalAt(uv.add(vec2(x, z).mul(radius)))).y.mul(weight));
      }
      // Both tiles must use the same base normal on their shared edge.
      normalY.assign(mix(normalY, filtered, smoothstep(0, SNOW_SLOPE_RADIUS, edgeDistance)));
    });
    return vec2(surfaceCover.depth.mul(acceptance).mul(surfaceCover.snowShape(world, normalY)), acceptance);
  });

  const position = Fn(() => {
    const slot = floor(nodeA.w.add(0.5));
    const grid = positionLocal.xz;
    const start = nodeA.xy.add(grid.mul(nodeA.z));
    const h0 = terrainHeight(clamp(start, vec2(0, 0), uExtent), nodeB.xy, slot);
    const morph = clamp(distance(vec3(start.x, h0, start.y), uLodCamera).sub(nodeB.z).div(nodeB.w.sub(nodeB.z)), 0, 1);
    // Odd grid vertices slide onto the even (parent) grid as morph -> 1.
    const fracGrid = fract(grid.mul(uPatchQuads).mul(0.5)).mul(2).div(uPatchQuads);
    const xz = clamp(start.sub(fracGrid.mul(nodeA.z).mul(morph)), vec2(0, 0), uExtent).toVar();
    const height = terrainHeight(xz, nodeB.xy, slot).toVar();
    const rise = float(0).toVar();
    const snowShare = float(0).toVar();
    If(surfaceCover.depth.greaterThan(0), () => {
      const snow = snowAt(xz, height, nodeB.xy, slot);
      rise.assign(snow.x);
      if (tracks) snowShare.assign(smoothstep(0, SNOW_FULL_GRIP_DEPTH, snow.x).mul(snow.y));
    });
    snowRise.assign(rise);
    if (tracks && trackBerm && snowTrack) {
      // The tracks read world X/Z (the window is the World's); the terrain is never scaled, so the offset is local too.
      const world = modelWorldMatrix.mul(vec4(uOrigin.add(vec3(xz.x, height, xz.y)), 1)).xz;
      const track = tracks.displacement(world);
      trackBerm.assign(track.y);
      snowTrack.assign(vec2(0));
      If(tracks.snowCover.greaterThan(0).and(snowShare.greaterThan(SNOW_TRACK_BLEND_START)), () => {
        const coverShare = smoothstep(SNOW_TRACK_BLEND_START, SNOW_TRACK_MIN_SHARE, snowShare);
        const rut = min(tracks.snowDepthAt(world), rise.mul(SNOW_RUT_DEPTH_SHARE));
        const correction = rut.add(track.x).mul(coverShare);
        rise.subAssign(correction);
        snowTrack.assign(vec2(coverShare, correction));
        trackBerm.assign(track.y.mul(float(1).sub(coverShare)));
      });
      rise.addAssign(track.x);
    }
    const border = xz.x.lessThanEqual(0).or(xz.y.lessThanEqual(0)).or(xz.x.greaterThanEqual(uExtent.x)).or(xz.y.greaterThanEqual(uExtent.y));
    const skirt = positionLocal.y.greaterThan(0.5).and(nodeC.greaterThan(0.5)).and(border.not());
    height.assign(select(skirt, height.sub(nodeA.z.mul(uSkirtRatio)).sub(surfaceCover.depth), height));
    vLocal.assign(xz);
    vTile.assign(vec3(nodeA.w, nodeB.xy));
    if (vHeight) vHeight.assign(height);
    return uOrigin.add(vec3(xz.x, height.add(rise), xz.y));
  })();
  material.positionNode = placedPosition(position as unknown as THREE.Node<"vec3">);
  applyContributions(material, { wetness: surfaceCover }, base);
  if (rut) {
    material.normalNode = normalize(mix(material.normalNode, transformNormalToView(rut.normal), rutMask));
    material.roughnessNode = mix(material.roughnessNode, rut.roughness, rutMask);
    material.emissiveNode = rutLight;
  }
  const baseColor = material.colorNode;
  const baseRoughness = material.roughnessNode;
  let probe: THREE.MeshBasicNodeMaterial | null = null;
  return {
    material,
    setSurfaceCover: (input) => surfaceCover.update(input),
    setWaterLighting(lighting, nextSubmerged = null) {
      submerged = nextSubmerged;
      const live = lighting && vHeight ? lighting.mul(uView.lessThan(0.5).select(1, 0)) : lighting;
      const lit = live ? waterLitSurface((baseColor as AnyNode).rgb, baseRoughness, live) : null;
      material.colorNode = lit ? vec4(lit.color, 1) : baseColor;
      material.roughnessNode = lit ? lit.roughness : baseRoughness;
      material.emissiveNode = lit && rutLight ? lit.emissive.add(rutLight) : lit?.emissive ?? rutLight;
      material.needsUpdate = true;
    },
    setFarTint(tint) {
      (uFarTint.value as THREE.Vector2).set(tint?.start ?? 0, tint ? Math.max(tint.end, tint.start + 1) : 0);
      (uFarTintColor.value as THREE.Color).setRGB(...(tint?.color ?? [0, 0, 0]), THREE.LinearSRGBColorSpace);
    },
    setLodCamera(x, y, z) {
      (uLodCamera.value as THREE.Vector3).set(x, y, z);
    },
    setEditorView(view) {
      if (!editorViews) return;
      uView.value = TERRAIN_VIEW_MODE_INDEX[view.mode];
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
      probe.maskNode = material.maskNode;
      probe.toneMapped = false;
      material.addEventListener("dispose", () => probe?.dispose());
      return probe;
    },
  };
}
