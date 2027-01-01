// A `forge.material` asset as a node material (architecture §4.9; phase 3
// decision 5). Forge WebGL's createThreeMaterialFromForgeDef
// (engine/render-three/materials.ts) rewritten with TSL slot nodes instead of
// standard map properties and `onBeforeCompile` patches:
//
// - Standard -> MeshStandardNodeMaterial, Basic -> MeshBasicNodeMaterial;
//   colour, roughness, metalness, opacity, emissive, alpha mode, alpha test
//   and side as Forge set them. Base colour, roughness, metalness, opacity and
//   emissive are read through the material's own properties
//   (`materialColor`, ...), so a placement tint is a clone with another
//   `color` (Forge's tintedMaterial).
// - Textures are sampled in the slot nodes with the material's UV tiling and
//   flip, not through `texture.repeat` / `texture.flipY`: a texture is shared by
//   every material that uses it (`texture:<guid>:<colour space>`). Forge's
//   flipY (true by default, off for glTF UVs) flips V of an uncompressed image;
//   a compressed one (KTX2) was never flipped on upload and is not here either.
// - Channels as in three: roughness G, metalness B, AO R, opacity G; ORM
//   replaces the three separate maps. The base colour map's alpha multiplies
//   opacity; with `useBaseColorAlphaForOpacity` on an opaque material without
//   an opacity map it becomes a cutout at `alphaTest` (Forge's rule).
// - Emissive is authored in ~1-based units and scaled by 1000 (Forge's
//   EMISSIVE_INTENSITY_SCALE, the counterpart of its bloom scale).
// - Layer blend: layer 1 over the base by a constant, the world-normal slope,
//   world height, a mask texture (base UV, no tiling) or a vertex colour
//   channel (an unpainted mesh reads 0 and keeps the base, as in Forge), with
//   `pow(value, contrast)`; colour, roughness, metalness, opacity, emissive,
//   AO and (with a base normal map) the normal are mixed.
// - Normal motion: two scrolling samples of the normal map, averaged, scaled.
// - Projection (PG1): `triplanar` samples every slot through three model-space
//   axis projections (triplanar.ts) instead of the UVs; normal maps get each
//   projection's derivative frame. `stoneAtlas` uses the six padded rock
//   charts over normalized model coordinates. Flip Y does not apply.
// - Variation (PG1, the hybrid path's shader share): after the layer blend,
//   a low-frequency world noise shifts the colour toward `tint`, vertex
//   colour R (the generator's concavity) darkens cavities, and up-facing
//   geometry takes `topColor` (`pow(normal.y, topSharpness)`, broken up by the
//   same noise). One noise sample per pixel.
// - Damage (roads plan PRI.9): cracks, sealed cracks and patches from a mask
//   texture in the mesh's own metre UV (surfaceDamage.ts).
// - Wear (buildings plan PB3b): rounded edges, layers coming off, dirt, where the generator's attributes put them
//   (surfaceWear.ts).
// - Strewn (roads plan PRI.8a): another material over this one where the mesh's
//   cover attribute passes a world-space noise (engine/terrain/roadCover.ts):
//   gravel thinning out over asphalt. One opaque surface shows one or the
//   other, so nothing is sorted and nothing lies twice at one depth.
// - Contributions (world mask, ...) last, in their fixed order.
// - `weather` (plan phase W4) rides in `userData`: the world that draws the
//   material weathers its own copy (surfaceWeather.ts).
// - Cloth (buildings plan PB5): `sway` with the cloth mask rides in `userData`; the world copy moves it (clothWind.ts).
// `sway` by height (5c) and `terrainDetail` (5a) are drawn in their phases.

import {
  attribute,
  clamp,
  dot,
  float,
  Fn,
  materialColor,
  materialEmissive,
  materialMetalness,
  materialOpacity,
  materialRoughness,
  max,
  mix,
  mx_noise_float,
  normalize,
  normalMap,
  normalView,
  normalWorldGeometry,
  positionWorld,
  pow,
  smoothstep,
  texture,
  time,
  transformNormalToView,
  uniform,
  uv,
  vec2,
  vec3,
  vec4,
} from "three/tsl";
import {
  BackSide,
  Color,
  DoubleSide,
  FrontSide,
  MeshBasicNodeMaterial,
  MeshStandardNodeMaterial,
  type Node,
  type Texture,
  Vector2,
} from "three/webgpu";
import { applyContributions, type MaterialContributions } from "./contributions.ts";
import { MATERIAL_WATERLINE_KEY, MATERIAL_WEATHER_KEY } from "./surfaceWeather.ts";
import { placedColor, setMaterialWears, setPlacementColorMode, type PlacementColorMode } from "./placementColor.ts";
import { MATERIAL_GROUND_BLEND_KEY, type GroundBlend } from "./groundBlend.ts";
import { COVER_NOISE, COVER_NOISE_EDGE, COVER_RANGE, ROAD_COVER_ATTRIBUTE } from "../../engine/terrain/roadCover.ts";
import { perturb, stoneAtlasProjection, triplanarProjection } from "./triplanar.ts";
import { applyDamage, setSurfaceDamageMasks, type SurfaceDamage } from "./surfaceDamage.ts";
import { setMaterialCloth } from "./clothWind.ts";
import { applyWear, type SurfaceWear } from "./surfaceWear.ts";
import { interiorWindow } from "./interiorWindow.ts";
import { lampEmission } from "./streetLamp.ts";
import { valueNoiseNode } from "./waterRipples.ts";
import { heightAboveLake } from "./waterLine.ts";

/** Authored emissive 1 -> 1000 (Forge WebGL's scale, matched by its bloom). */
export const EMISSIVE_INTENSITY_SCALE = 1000;

type Pair = readonly [number, number];

/** The fields of a `forge.material` the renderer reads (the schema is the feature's; render cannot import it). */
export interface SurfaceLayerData {
  readonly baseColor: string;
  readonly baseColorTexture: string | null;
  readonly normalTexture: string | null;
  readonly roughnessTexture: string | null;
  readonly metalnessTexture: string | null;
  readonly opacityTexture: string | null;
  readonly emissiveTexture: string | null;
  readonly aoTexture: string | null;
  readonly roughness: number;
  readonly metalness: number;
  readonly opacity: number;
  readonly emissive: string;
  readonly emissiveIntensity: number;
  readonly aoIntensity: number;
  readonly uvTiling: Pair;
}

export interface SurfaceMaterialData extends Omit<SurfaceLayerData, "baseColor"> {
  readonly materialType: "standard" | "basic";
  readonly baseColor: string;
  /** Absent in older data: `all`. Where a placement's colour shows (placementColor.ts). */
  readonly placementColor?: PlacementColorMode;
  readonly maskTexture: string | null;
  readonly ormTexture: string | null;
  readonly useBaseColorAlphaForOpacity: boolean;
  readonly flipY: boolean;
  readonly alphaMode: "opaque" | "blend" | "mask";
  readonly alphaTest: number;
  readonly side: "front" | "back" | "double";
  readonly normalSpace?: "tangent" | "object";
  readonly normalMotion: {
    readonly enabled: boolean;
    readonly primaryVelocity: Pair;
    readonly secondaryTiling: Pair;
    readonly secondaryVelocity: Pair;
    readonly strength: number;
  };
  readonly layerBlend: {
    readonly enabled: boolean;
    readonly layer1: SurfaceLayerData;
    readonly driver: "constant" | "slope" | "worldHeight" | "maskTexture" | "vertexColor";
    readonly amount: number;
    readonly min: number;
    readonly max: number;
    readonly contrast: number;
    readonly maskTexture: string | null;
    readonly vertexColorChannel: "r" | "g" | "b" | "a";
    readonly invertVertexColor: boolean;
  };
  /** Absent in older data: UV projection. */
  readonly projection?: { readonly mode: "uv" | "triplanar" | "stoneAtlas"; readonly metersPerRepeat: number; readonly sharpness: number };
  /** Absent in older data: off. */
  readonly variation?: {
    readonly enabled: boolean;
    readonly scale: number;
    readonly tint: string;
    readonly strength: number;
    readonly cavityColor: string;
    readonly cavity: number;
    readonly topColor: string;
    readonly top: number;
    readonly topSharpness: number;
    /** Absent in older data: off. */
    readonly waterline?: { readonly strength: number; readonly color: string; readonly above: number; readonly below: number; readonly wet: number };
  };
  /** Absent in older data: off. Cracks, sealed cracks and patches (surfaceDamage.ts). */
  readonly damage?: SurfaceDamage;
  /** Absent in older data: off. Rounded edges and layered weathering of a generated building (surfaceWear.ts). */
  readonly wear?: SurfaceWear;
  readonly interiorAtlas?: string | null;
  /** Absent in older data: off. Only the cloth mask is drawn (clothWind.ts). */
  readonly sway?: { readonly enabled: boolean; readonly amplitude: number; readonly frequency: number; readonly mask?: "height" | "cloth" };
  /** Absent in older data: off. The terrain contact band is drawn by the world copy. */
  readonly groundBlend?: GroundBlend;
  /** Absent in older data: the defaults. How the surface takes wetness and snow (plan phase W4, surfaceWeather.ts). */
  readonly weather?: { readonly wetting: number; readonly porosity: number; readonly snowAccept: number; readonly puddleAccept: number };
}

/** Texture slots by field path (`baseColorTexture`, `layerBlend.layer1.normalTexture`, `layerBlend.maskTexture`). */
export type SurfaceTextures = ReadonlyMap<string, Texture>;

/** Every texture slot a material names, with its GUID and colour space. */
export function surfaceTextureSlots(data: SurfaceMaterialData): Array<{ slot: string; guid: string; colorSpace: "srgb" | "linear" }> {
  const out: Array<{ slot: string; guid: string; colorSpace: "srgb" | "linear" }> = [];
  const add = (slot: string, guid: string | null, srgb = false): void => {
    if (guid !== null) out.push({ slot, guid, colorSpace: srgb ? "srgb" : "linear" });
  };
  const layerSlots = (prefix: string, layer: SurfaceLayerData): void => {
    add(`${prefix}baseColorTexture`, layer.baseColorTexture, true);
    add(`${prefix}normalTexture`, layer.normalTexture);
    add(`${prefix}roughnessTexture`, layer.roughnessTexture);
    add(`${prefix}metalnessTexture`, layer.metalnessTexture);
    add(`${prefix}opacityTexture`, layer.opacityTexture);
    add(`${prefix}emissiveTexture`, layer.emissiveTexture, true);
    add(`${prefix}aoTexture`, layer.aoTexture);
  };
  layerSlots("", data);
  add("ormTexture", data.ormTexture);
  if (data.layerBlend.enabled) {
    layerSlots("layerBlend.layer1.", data.layerBlend.layer1);
    add("layerBlend.maskTexture", data.layerBlend.maskTexture);
  }
  if (data.damage?.enabled) add("damage.maskTexture", data.damage.maskTexture);
  if (data.interiorAtlas && data.materialType === "standard") add("interiorAtlas", data.interiorAtlas, true);
  if (data.wear?.enabled) {
    add("wear.texture", data.wear.texture, true);
    add("wear.normalTexture", data.wear.normalTexture);
  }
  return out;
}

const DRIVER_SLOPE = "slope";
type FloatNode = Node<"float">;
type Vec3Node = Node<"vec3">;

/** A colour as a linear vec3 (the hex is sRGB; Color converts it). */
function linear(hex: string, scale = 1): Vec3Node {
  const value = new Color(hex).multiplyScalar(scale);
  return vec3(value.r, value.g, value.b);
}

/** A vertex colour channel, or 0 when the geometry has no `color` attribute (or no alpha for `a`): Forge's rule. */
function vertexColorChannel(channel: SurfaceMaterialData["layerBlend"]["vertexColorChannel"]): FloatNode {
  // The geometry's attributes are part of the material's program key, so this branches per geometry.
  return Fn((builder) => {
    const geometry = (builder as unknown as { geometry?: { getAttribute(name: string): { itemSize: number } | undefined } }).geometry;
    const color = geometry?.getAttribute("color");
    if (!color) return float(0);
    if (channel === "a") return color.itemSize === 4 ? attribute("color", "vec4").w : float(0);
    return color.itemSize === 4 ? attribute("color", "vec4")[channel] : attribute("color", "vec3")[channel];
  })() as unknown as FloatNode;
}

/** The variation group over a colour (linear). */
function applyVariation(colorRgb: Vec3Node, variation: NonNullable<SurfaceMaterialData["variation"]>): Vec3Node {
  const noise = mx_noise_float(positionWorld.div(Math.max(0.1, variation.scale))).mul(0.5).add(0.5).toVar("forgeVariationNoise");
  let out: Vec3Node = mix(colorRgb, colorRgb.mul(linear(variation.tint)), noise.mul(variation.strength));
  if (variation.cavity > 0) out = mix(out, linear(variation.cavityColor), clamp(vertexColorChannel("r").mul(variation.cavity), 0, 1));
  if (variation.top > 0) {
    const up = pow(max(normalWorldGeometry.y, 0), variation.topSharpness);
    out = mix(out, linear(variation.topColor), clamp(up.mul(noise.mul(0.6).add(0.7)).mul(variation.top), 0, 1));
  }
  const line = variation.waterline;
  if (line && line.strength > 0) {
    // Height over the lake's level (render/materials/waterLine.ts), the line made ragged by the noise.
    const above = Math.max(1e-3, line.above), below = Math.max(1e-3, line.below);
    const height = heightAboveLake.add(noise.sub(0.5).mul(above * 0.4 + 0.02));
    const band = smoothstep(-below, 0, height).mul(float(1).sub(smoothstep(0, above, height)));
    const submerged = float(1).sub(smoothstep(-0.03, 0.03, height));
    out = out.mul(float(1).sub(submerged.mul(line.wet)));
    out = mix(out, linear(line.color), band.mul(line.strength));
  }
  return out;
}

/**
 * What a CPU bake reads of a surface material (plan 5c F3: an imported model's far billboard,
 * render/plant/modelImpostor.ts): its base colour map as the material samples it, UV × tiling, V flipped when
 * `flipV`. The colour, alpha test and side are the material's own properties.
 */
export interface SurfaceBakeSource {
  readonly map: Texture;
  readonly tiling: Pair;
  readonly flipV: boolean;
}

const bakeSources = new WeakMap<object, SurfaceBakeSource>();

/** The bake source of a material made here (UV-mapped base colour only); null otherwise. */
export function surfaceBakeSource(material: object): SurfaceBakeSource | null {
  return bakeSources.get(material) ?? null;
}

/** A material strewn over another: its data and its own textures. */
export interface StrewnSurface {
  readonly data: SurfaceMaterialData;
  readonly textures: SurfaceTextures;
}

/** Half the width of the rim between two strewn surfaces, in shares of cover: a soft pixel, not a blend. */
const STREWN_RIM = 0.035;
/** How far the bright grains of the strewn surface reach past its edge, in shares of cover. */
const STREWN_GRAIN = 0.5;

/** The strewn surface's slots and where it shows; its own UV and share come with the mesh. */
function strewnSurface({ data, textures }: StrewnSurface) {
  const cover = attribute<"vec3">(ROAD_COVER_ATTRIBUTE, "vec3");
  const tiled = cover.yz.mul(uniform(new Vector2(data.uvTiling[0], data.uvTiling[1])));
  const uvOf = (tex: Texture): Node<"vec2"> =>
    (data.flipY && (tex as Texture & { isCompressedTexture?: boolean }).isCompressedTexture !== true ? vec2(tiled.x, float(1).sub(tiled.y)) : tiled);
  const sampled = (slot: string): Node<"vec4"> | null => {
    const tex = textures.get(slot);
    return tex ? texture(tex, uvOf(tex)) as unknown as Node<"vec4"> : null;
  };
  const map = sampled("baseColorTexture"), orm = sampled("ormTexture"), normalTex = textures.get("normalTexture");
  const rough = orm?.g ?? sampled("roughnessTexture")?.g, ao = orm?.r ?? sampled("aoTexture")?.r;
  const color = map ? linear(data.baseColor).mul(map.rgb) : linear(data.baseColor);
  // roadCover.ts `coverThreshold`, its CPU twin.
  const noise = COVER_NOISE.reduce<FloatNode>((sum, [size, weight]) => sum.add(valueNoiseNode(positionWorld.xz.div(size)).mul(weight)), float(0));
  const threshold = mix(COVER_RANGE[0], COVER_RANGE[1], smoothstep(COVER_NOISE_EDGE[0], COVER_NOISE_EDGE[1], noise));
  // Single stones stand past the edge: the grain counts only where the share is between none and whole.
  const grain = map ? dot(map.rgb, vec3(0.333)).sqrt().sub(0.5).mul(STREWN_GRAIN).mul(cover.x.mul(cover.x.oneMinus()).mul(4)) : float(0);
  const shows = smoothstep(threshold.sub(STREWN_RIM), threshold.add(STREWN_RIM), cover.x.add(grain)).toVar("forgeStrewn");
  return {
    shows,
    color: data.variation?.enabled ? applyVariation(color, data.variation) : color,
    roughness: rough ? rough.mul(data.roughness) : float(data.roughness),
    ao: ao ? ao.sub(1).mul(data.aoIntensity).add(1) : null,
    normal: normalTex ? perturb(texture(normalTex, uvOf(normalTex)).xyz, tiled, float(1)) as unknown as Vec3Node : null,
  };
}

export function createSurfaceMaterial(
  data: SurfaceMaterialData,
  textures: SurfaceTextures,
  contributions: MaterialContributions = {},
  strewn: StrewnSurface | null = null,
): MeshStandardNodeMaterial | MeshBasicNodeMaterial {
  const map = (slot: string): Texture | undefined => textures.get(slot);
  // The tiling is a uniform: materials that differ only in it share one program and pipeline (P0, first use).
  // Keyed by the pair, not its values: equal values in two slots must not change the program's shape.
  const tilings = new Map<Pair, Node<"vec2">>();
  const tilingOf = (tiling: Pair): Node<"vec2"> => {
    let node = tilings.get(tiling);
    if (!node) tilings.set(tiling, node = uniform(new Vector2(tiling[0], tiling[1])));
    return node;
  };
  /** UV of a texture: tiled, then V flipped for an uncompressed image when the material flips. */
  const uvFor = (tex: Texture, tiling: Pair): Node<"vec2"> => {
    const tiled = uv().mul(tilingOf(tiling));
    const flip = data.flipY && (tex as Texture & { isCompressedTexture?: boolean }).isCompressedTexture !== true;
    return flip ? vec2(tiled.x, float(1).sub(tiled.y)) : tiled;
  };
  const projection = data.projection;
  const projected = projection?.mode === "stoneAtlas" ? stoneAtlasProjection()
    : projection?.mode === "triplanar" ? triplanarProjection(projection.metersPerRepeat, projection.sharpness) : null;
  const sample = (tex: Texture, tiling: Pair) => (projected ? projected.sample(tex, tiling) : texture(tex, uvFor(tex, tiling)));
  const variation = data.variation?.enabled ? data.variation : null;

  const baseMap = map("baseColorTexture");
  const opacityMap = map("opacityTexture");
  const cutout = data.useBaseColorAlphaForOpacity && baseMap !== undefined && opacityMap === undefined && data.alphaMode === "opaque";
  const shared = {
    transparent: data.alphaMode === "blend" || data.opacity < 1 || opacityMap !== undefined,
    opacity: data.opacity,
    alphaTest: data.alphaMode === "mask" || cutout ? data.alphaTest : 0,
    depthWrite: data.alphaMode !== "blend",
    side: data.side === "back" ? BackSide : data.side === "double" ? DoubleSide : FrontSide,
  };
  const material = data.materialType === "basic" ? new MeshBasicNodeMaterial(shared) : new MeshStandardNodeMaterial(shared);
  material.color = new Color(data.baseColor);
  if (data.placementColor) setPlacementColorMode(material, data.placementColor);
  if (data.wear?.enabled) setMaterialWears(material);
  if (data.sway?.enabled && data.sway.mask === "cloth") setMaterialCloth(material, data.sway);
  // The world copy reads these before drawing its ground blend and weather.
  if (variation?.waterline && variation.waterline.strength > 0) material.userData[MATERIAL_WATERLINE_KEY] = true;
  if (data.weather) material.userData[MATERIAL_WEATHER_KEY] = { ...data.weather };
  if (data.groundBlend?.enabled) material.userData[MATERIAL_GROUND_BLEND_KEY] = { ...data.groundBlend };
  if (baseMap && !projected) {
    bakeSources.set(material, { map: baseMap, tiling: data.uvTiling, flipV: data.flipY && (baseMap as Texture & { isCompressedTexture?: boolean }).isCompressedTexture !== true });
  }

  // Base colour: the material's colour times the map; the map's alpha goes into opacity (three's rule).
  const baseSample = baseMap ? sample(baseMap, data.uvTiling) : null;
  let colorRgb: Vec3Node = baseSample ? materialColor.mul(baseSample.rgb) : materialColor;
  const colorAlpha: FloatNode = baseSample ? baseSample.a : float(1);
  let opacityNode: FloatNode = opacityMap ? materialOpacity.mul(sample(opacityMap, data.uvTiling).g) : materialOpacity;

  if (material instanceof MeshBasicNodeMaterial) {
    if (variation) colorRgb = applyVariation(colorRgb, variation);
    material.colorNode = vec4(colorRgb, colorAlpha);
    material.opacityNode = opacityNode;
    applyContributions(material, contributions);
    return material;
  }

  material.roughness = data.roughness;
  material.metalness = data.metalness;
  material.emissive = new Color(data.emissive);
  material.emissiveIntensity = data.emissiveIntensity * EMISSIVE_INTENSITY_SCALE;

  const orm = map("ormTexture");
  const ormSample = orm ? sample(orm, data.uvTiling) : null;
  const roughnessMap = map("roughnessTexture");
  const metalnessMap = map("metalnessTexture");
  const aoMap = map("aoTexture");
  const emissiveMap = map("emissiveTexture");
  let roughnessNode: FloatNode = ormSample
    ? materialRoughness.mul(ormSample.g)
    : roughnessMap ? materialRoughness.mul(sample(roughnessMap, data.uvTiling).g) : materialRoughness;
  let metalnessNode: FloatNode = ormSample
    ? materialMetalness.mul(ormSample.b)
    : metalnessMap ? materialMetalness.mul(sample(metalnessMap, data.uvTiling).b) : materialMetalness;
  const aoSource: FloatNode | null = ormSample ? ormSample.r : aoMap ? sample(aoMap, data.uvTiling).r : null;
  let aoNode: FloatNode | null = aoSource ? aoSource.sub(1).mul(data.aoIntensity).add(1) : null;
  let emissiveNode: Vec3Node = emissiveMap ? materialEmissive.mul(sample(emissiveMap, data.uvTiling).rgb) : materialEmissive;

  // Normal: the map, or two scrolling samples of it averaged (normal motion), in 0..1 for normalMap.
  const normalTex = map("normalTexture");
  const objectNormal = !projected && data.normalSpace === "object";
  let normalNode: Vec3Node | null = null;
  if (normalTex) {
    const motion = data.normalMotion;
    let packed: Vec3Node;
    if (motion.enabled) {
      const base = uvFor(normalTex, data.uvTiling);
      const first = texture(normalTex, base.add(vec2(motion.primaryVelocity[0], motion.primaryVelocity[1]).mul(time))).xyz.mul(2).sub(1);
      const second = texture(
        normalTex,
        base.mul(vec2(motion.secondaryTiling[0], motion.secondaryTiling[1])).add(vec2(motion.secondaryVelocity[0], motion.secondaryVelocity[1]).mul(time)),
      ).xyz.mul(2).sub(1);
      packed = normalize(mix(first, second, 0.5)).mul(0.5).add(0.5);
    } else {
      packed = sample(normalTex, data.uvTiling).xyz;
    }
    const scale = motion.enabled ? motion.strength : 1;
    // Triplanar: each projection's own frame; normal motion scrolls UVs and is not projected.
    normalNode = projected && !motion.enabled
      ? projected.normal(normalTex, data.uvTiling)
      : objectNormal ? transformNormalToView(packed.mul(2).sub(1))
        : (normalMap(packed, vec2(scale, scale)) as unknown as Vec3Node);
  }

  const blend = data.layerBlend;
  if (blend.enabled) {
    const layer = blend.layer1;
    const layerMap = (slot: string): Texture | undefined => map(`layerBlend.layer1.${slot}`);
    const maskMap = map("layerBlend.maskTexture");
    let value: FloatNode;
    if (blend.driver === DRIVER_SLOPE) value = smoothstep(blend.min, blend.max, clamp(dot(normalWorldGeometry, vec3(0, 1, 0)), 0, 1));
    else if (blend.driver === "worldHeight") value = smoothstep(blend.min, blend.max, positionWorld.y);
    // The blend mask covers the whole surface: base UV, no tiling.
    else if (blend.driver === "maskTexture") value = maskMap ? texture(maskMap, uvFor(maskMap, [1, 1])).r : float(0);
    else if (blend.driver === "vertexColor") {
      const channel = vertexColorChannel(blend.vertexColorChannel);
      value = blend.invertVertexColor ? float(1).sub(channel) : channel;
    } else value = float(blend.amount);
    const f = clamp(pow(clamp(value, 0, 1), blend.contrast), 0, 1).toVar("forgeLayerBlend");

    const layerColorMap = layerMap("baseColorTexture");
    const layerColor = layerColorMap ? linear(layer.baseColor).mul(sample(layerColorMap, layer.uvTiling).rgb) : linear(layer.baseColor);
    colorRgb = mix(colorRgb, layerColor, f);
    const layerRoughnessMap = layerMap("roughnessTexture");
    roughnessNode = mix(roughnessNode, layerRoughnessMap ? float(layer.roughness).mul(sample(layerRoughnessMap, layer.uvTiling).g) : float(layer.roughness), f);
    const layerMetalnessMap = layerMap("metalnessTexture");
    metalnessNode = mix(metalnessNode, layerMetalnessMap ? float(layer.metalness).mul(sample(layerMetalnessMap, layer.uvTiling).b) : float(layer.metalness), f);
    const layerOpacityMap = layerMap("opacityTexture");
    opacityNode = mix(opacityNode, layerOpacityMap ? float(layer.opacity).mul(sample(layerOpacityMap, layer.uvTiling).g) : float(layer.opacity), f);
    if (layer.opacity < 1 || layerOpacityMap) material.transparent = true;
    const layerEmissive = linear(layer.emissive, layer.emissiveIntensity * EMISSIVE_INTENSITY_SCALE);
    const layerEmissiveMap = layerMap("emissiveTexture");
    emissiveNode = mix(emissiveNode, layerEmissiveMap ? layerEmissive.mul(sample(layerEmissiveMap, layer.uvTiling).rgb) : layerEmissive, f);
    const layerAoMap = layerMap("aoTexture");
    const layerAo: FloatNode = layerAoMap ? sample(layerAoMap, layer.uvTiling).r.sub(1).mul(layer.aoIntensity).add(1) : float(1);
    aoNode = mix(aoNode ?? float(1), layerAo, f);
    // The layer's normal only over a base normal map (Forge's USE_NORMALMAP_TANGENTSPACE condition).
    const layerNormalMap = layerMap("normalTexture");
    if (normalNode && layerNormalMap) {
      const layerNormal = projected ? projected.normal(layerNormalMap, layer.uvTiling) : (normalMap(sample(layerNormalMap, layer.uvTiling).xyz) as unknown as Vec3Node);
      normalNode = normalize(mix(normalNode, layerNormal, f));
    }
  }

  if (variation) colorRgb = applyVariation(colorRgb, variation);
  const damageMask = map("damage.maskTexture");
  if (data.damage?.enabled && damageMask) {
    const worn = applyDamage(data.damage, damageMask, colorRgb, roughnessNode);
    colorRgb = worn.color;
    roughnessNode = worn.roughness;
    setSurfaceDamageMasks(material, worn.masks);
  }
  let coat: FloatNode | undefined;
  if (data.wear?.enabled) {
    const worn = applyWear(data.wear, { under: map("wear.texture"), normal: map("wear.normalTexture") }, { color: colorRgb, roughness: roughnessNode, metalness: metalnessNode, normal: normalNode });
    colorRgb = worn.color; roughnessNode = worn.roughness; metalnessNode = worn.metalness; normalNode = worn.normal; coat = worn.coat;
  }
  if (strewn) {
    const over = strewnSurface(strewn);
    colorRgb = mix(colorRgb, over.color, over.shows);
    roughnessNode = mix(roughnessNode, over.roughness, over.shows);
    metalnessNode = mix(metalnessNode, float(strewn.data.metalness), over.shows);
    if (aoNode || over.ao) aoNode = mix(aoNode ?? float(1), over.ao ?? float(1), over.shows);
    if (normalNode || over.normal) normalNode = normalize(mix(normalNode ?? normalView, over.normal ?? normalView, over.shows));
  }
  const atlas = map("interiorAtlas");
  if (atlas) {
    const room = interiorWindow(atlas);
    colorRgb = mix(colorRgb, room.diffuse, room.mask);
    roughnessNode = mix(roughnessNode, room.roughness, room.mask);
    metalnessNode = mix(metalnessNode, float(0), room.mask);
    emissiveNode = mix(emissiveNode, room.light, room.mask);
    if (normalNode) normalNode = normalize(mix(normalNode, normalView, room.mask));
    if (data.placementColor === "none") material.userData.forgeRoomSeed = true;
  }
  if (data.placementColor === "mask" || data.wear?.enabled || (atlas && data.placementColor === "none")) colorRgb = placedColor(colorRgb, data.placementColor ?? "all", data.wear?.enabled === true, coat);
  material.colorNode = vec4(colorRgb, colorAlpha);
  material.opacityNode = opacityNode;
  material.roughnessNode = roughnessNode;
  material.metalnessNode = metalnessNode;
  material.emissiveNode = lampEmission(emissiveNode);
  if (aoNode) material.aoNode = aoNode;
  if (normalNode) material.normalNode = normalNode;
  applyContributions(material, contributions);
  return material;
}
