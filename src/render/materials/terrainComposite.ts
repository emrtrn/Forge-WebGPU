// Shared terrain and surface-cache shading (plan TGE.2): slot height, paint, edges and normals.
// A layer is read, and its noise computed, only where it has weight (Yuzey.7): most pixels carry one to three of
// eight layers. The derivatives are taken before the branches. The cached terrain's fallback supplies its own.

import * as THREE from "three/webgpu";
import * as TSLTyped from "three/tsl";
import { LAYER_WEATHER_DEFAULTS } from "../../engine/environment/layerWeather.ts";
import type { TerrainLayerTurf } from "../../engine/terrain/terrainTypes.ts";
import type { TerrainLayerInput } from "../resources/terrains.ts";
import { detailNoise, terrainStaticDetail, type TerrainDetailParams } from "./terrainDetail.ts";
import { terrainForestFloor } from "./terrainForestFloor.ts";
import { readSteepLayer, type TerrainSteepProjection, type TerrainView2D } from "./terrainSteepProjection.ts";
import type { SnowMaterialSampling } from "./surfaceCover.ts";
import { terrainTurf } from "./terrainTurf.ts";

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type AnyNode = any;
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const TSL = TSLTyped as unknown as Record<string, any>;
const { Fn, If, clamp, cross, dFdx, dFdy, dot, float, floor, int, ivec2, length, mat2, max, min, mix, normalize, select, smoothstep, sqrt, texture, textureLoad, uniform, vec2, vec3, vec4 } = TSL;

const FAR_TILING_SCALE = 0.23;
const FAR_TILING_ANGLE = 0.6;

/** Tile-slot height on the collider's b-c diagonal. */
export function terrainSlotHeight(heights: THREE.DataArrayTexture, grid: AnyNode, slot: AnyNode, vertices: AnyNode): AnyNode {
  const base = floor(grid);
  const fraction = grid.sub(base);
  const cell = ivec2(base);
  const last = int(vertices).sub(1);
  const load = (x: number, z: number): AnyNode =>
    textureLoad(heights, clamp(cell.add(ivec2(x, z)), ivec2(0), ivec2(last))).depth(slot).r;
  const a = load(0, 0), b = load(1, 0), c = load(0, 1), d = load(1, 1);
  const lower = a.add(b.sub(a).mul(fraction.x)).add(c.sub(a).mul(fraction.y));
  const upper = d.add(c.sub(d).mul(float(1).sub(fraction.x))).add(b.sub(d).mul(float(1).sub(fraction.y)));
  return select(fraction.x.add(fraction.y).lessThanEqual(1), lower, upper);
}

export function terrainNormalFromXZ(xz: AnyNode): AnyNode {
  return normalize(vec3(xz.x, sqrt(max(float(1).sub(dot(xz, xz)), 0)), xz.y));
}

/** Layer normals in the terrain normal's tangent space. */
export function terrainLayerWorldNormal(base: AnyNode, normalSum: AnyNode, painted: AnyNode): AnyNode {
  const layer = select(painted, normalize(normalSum.add(vec3(0, 0, 0.00001))), vec3(0, 0, 1));
  const tangent = normalize(vec3(1, 0, 0).sub(base.mul(base.x)).add(vec3(0, 0, 0.000001)));
  const bitangent = normalize(cross(tangent, base));
  return normalize(tangent.mul(layer.x).add(bitangent.mul(layer.y)).add(base.mul(max(layer.z, float(0.05)))));
}

/** The paint textures packed as arrays (terrainLayerArray.ts), shared across material rebuilds. */
export interface TerrainLayerTextures {
  readonly albedo: THREE.DataArrayTexture | null;
  readonly normals: THREE.DataArrayTexture | null;
  /** Per layer: albedo slice, -1 drawn with its colour. */
  readonly albedoIndex: readonly number[];
  /** Per layer: the albedo's alpha is roughness. */
  readonly roughnessInAlpha: readonly boolean[];
  /** Per layer: normal map slice, -1 for none. */
  readonly normalIndex: readonly number[];
  readonly heightInAlpha: readonly boolean[];
  /** Per layer: detail first slice, -1 for none. */
  readonly detailIndex: readonly number[];
  /** LT_Snow in the same albedo array as the paint layers. */
  readonly snow?: { readonly slice: number; readonly scale: TerrainLayerInput["scale"]; readonly roughness: number; readonly roughnessInAlpha: boolean; readonly normalSlice: number };
  dispose(): void;
}

/** Sample a painted or weather layer with the same UVs and rotated far repeat. */
export function terrainLayerAlbedo(P: AnyNode, farT?: AnyNode, gradients?: { readonly dPx: AnyNode; readonly dPy: AnyNode }) {
  const farMatrix = farT === undefined ? null
    : mat2(Math.cos(FAR_TILING_ANGLE), Math.sin(FAR_TILING_ANGLE), -Math.sin(FAR_TILING_ANGLE), Math.cos(FAR_TILING_ANGLE));
  const farP = farMatrix?.mul(P).mul(FAR_TILING_SCALE);
  const farDx = gradients && farMatrix?.mul(gradients.dPx).mul(FAR_TILING_SCALE);
  const farDy = gradients && farMatrix?.mul(gradients.dPy).mul(FAR_TILING_SCALE);
  return (albedo: THREE.DataArrayTexture, slice: number, scale: AnyNode): AnyNode => {
    let sample = texture(albedo, P.mul(scale)).depth(int(slice));
    if (gradients) sample = sample.grad(gradients.dPx.mul(scale), gradients.dPy.mul(scale));
    if (farT === undefined) return sample;
    const blend = (near: AnyNode, far: AnyNode): AnyNode => mix(near, near.add(far).mul(0.5), farT);
    const far = texture(albedo, farP.mul(scale)).depth(int(slice));
    if (!gradients) return blend(sample, far);
    return Fn(() => {
      const value = sample.toVar();
      If(farT.greaterThan(0), () => { value.assign(blend(value, far.grad(farDx.mul(scale), farDy.mul(scale)))); });
      return value;
    })();
  };
}

/** LT_Snow for the weather's snow: its albedo and roughness at twice the material's paint repeat, its normal map at the grain's own (snowGrain.ts). */
export function terrainSnowMaterial(textures: TerrainLayerTextures, xz: AnyNode, farT?: AnyNode): SnowMaterialSampling | undefined {
  const { albedo, normals, snow } = textures;
  if (!albedo || !snow) return undefined;
  const sampleAlbedo = terrainLayerAlbedo(xz, farT);
  const repeat = vec2(...snow.scale).mul(2);
  return {
    look: () => {
      const sample = sampleAlbedo(albedo, snow.slice, repeat);
      return vec4(sample.rgb, snow.roughnessInAlpha ? sample.a.mul(snow.roughness) : float(snow.roughness));
    },
    ...(normals && snow.normalSlice >= 0
      ? { normal: (uv: AnyNode, dx: AnyNode, dy: AnyNode) => texture(normals, uv).depth(int(snow.normalSlice)).grad(dx, dy).rgb } : {}),
  };
}

/**
 * Reads `node` here, before a branch: TSL writes a node where it is first read, and skips a var only the branch reads.
 * A derivative taken inside a branch is undefined at its edge, and a value shared with the code after it stays unset.
 */
function readBefore(node: AnyNode): AnyNode {
  const value = node.toVar();
  value.assign(node);
  return value;
}

/** TSL twin of engine/terrain/terrainLayerTransition.ts. */
function transitionWeights(layers: readonly TerrainLayerInput[], raw: readonly AnyNode[], total: AnyNode, worldXZ: AnyNode, suppliedFootprint?: AnyNode, shows?: () => AnyNode): AnyNode[] {
  const denominator = select(total.greaterThan(0), total, float(1)).toVar();
  const weights = raw.map((w) => w.div(denominator).toVar());
  const footprint = suppliedFootprint ?? max(length(dFdx(worldXZ)), length(dFdy(worldXZ))).toVar();
  layers.forEach(({ transition }, i) => {
    if (!transition || transition.amount === 0) return;
    const { amount, scale, edgeIndex, edgeWidth } = transition;
    const w = weights[i];
    const offset = vec2(19.19 + i * 37.7, 47.53 + i * 23.3);
    const fineScale = scale * 0.31;
    const edgeNoise = (footprint: AnyNode): AnyNode => {
      const fine = detailNoise(worldXZ.div(fineScale).add(offset));
      const fineFade = smoothstep(fineScale * 0.25, fineScale * 0.5, footprint);
      return detailNoise(worldXZ.div(scale).add(offset)).mul(0.65).add(mix(fine, float(0.5), fineFade).mul(0.35));
    };
    // The noise moves only a mixed weight: 0 and 1 stay as they are.
    const noise = Fn(() => {
      const value = float(0.5).toVar();
      const width = readBefore(footprint);
      const mixed = w.greaterThan(0).and(w.lessThan(1));
      If(shows ? mixed.and(shows()) : mixed, () => { value.assign(edgeNoise(width)); });
      return value;
    })();
    const v = clamp(w.add(noise.sub(0.5).mul(amount * 4).mul(w).mul(float(1).sub(w))), 0, 1).toVar();
    const f = 0.5 - 0.4 * amount;
    const core = mix(w, smoothstep(0.5 - f, 0.5 + f, v), amount).toVar();
    const band = edgeIndex !== undefined && edgeIndex !== i && edgeIndex >= 0 && edgeIndex < layers.length && edgeWidth > 0
      ? min(float(1).sub(core), smoothstep(0, 1, v.div(Math.max(0.001, 0.5 * edgeWidth)))
        .mul(float(1).sub(smoothstep(0.5 - f, 0.5, v))).mul(amount)).toVar()
      : float(0);
    const other = float(1).sub(w);
    const rest = float(1).sub(core).sub(band).div(select(w.lessThan(1), other, float(1))).toVar();
    weights.forEach((weight, j) => {
      if (i === j) weights[j] = core;
      else weights[j] = (j === edgeIndex ? weight.mul(rest).add(band) : weight.mul(rest)).toVar();
    });
  });
  return weights;
}

/**
 * Composites the paint surface at terrain-local and world X/Z coordinates. `total` is the raw paint sum.
 * `shows`: whether anything of the ground is seen, asked when the shader is built. Where it is not (whole snow lies
 * on it), no layer is read and only `total` and the snow acceptance hold.
 */
export function terrainComposite(
  layers: readonly TerrainLayerInput[], textures: TerrainLayerTextures, P: AnyNode, worldXZ: AnyNode,
  w0: AnyNode, w1: AnyNode, farT?: AnyNode, edgesEnabled?: AnyNode,
  gradients?: { readonly dPx: AnyNode; readonly dPy: AnyNode; readonly footprint: AnyNode },
  roadLayer?: number, steepProjection?: TerrainSteepProjection, shows?: () => AnyNode,
) {
  const responses = layers.map((layer) => {
    const weather = layer.weather ?? LAYER_WEATHER_DEFAULTS;
    return uniform(new THREE.Vector3(weather.wetting, weather.porosity, weather.snowAccept));
  });
  const defaultResponse = responses[0] ?? vec3(1, 0.5, 1);
  const weightsOf = (i: number): AnyNode => (i < 4 ? w0.element(int(i)) : w1.element(int(i - 4)));
  const hasEdges = roadLayer !== undefined || layers.some((layer) => (layer.transition?.amount ?? 0) > 0);
  const rawWeights = hasEdges ? layers.map((_, i) => weightsOf(i)) : [];
  const rawTotal = rawWeights.reduce((sum, w) => sum.add(w), float(0));
  const adjusted = hasEdges ? transitionWeights(layers, rawWeights, rawTotal, worldXZ, gradients?.footprint, shows) : null;
  const dPx = gradients?.dPx ?? dFdx(P);
  const dPy = gradients?.dPy ?? dFdy(P);
  const pixel = gradients?.footprint ?? max(length(dPx), length(dPy));
  // An edge can give a layer weight where it has no paint. The road's own edge, below, only reshapes weights above 0.
  const drawn = layers.map((layer, i) => (adjusted && !layer.sparse ? weightsOf(i).add(adjusted[i]) : weightsOf(i)).greaterThan(0));
  /**
   * What layer `i` adds, computed only where it has weight; `none` elsewhere, for a weight of 0 to cancel.
   * `shared` are the nodes the branch reads that the code after it reads too.
   */
  const underPaint = (i: number, read: (at: { readonly dPx: AnyNode; readonly dPy: AnyNode; readonly footprint: AnyNode }) => AnyNode, none: AnyNode = vec4(0.5), shared: readonly AnyNode[] = []): AnyNode => Fn(() => {
    const at = { dPx: readBefore(dPx), dPy: readBefore(dPy), footprint: readBefore(pixel) };
    shared.forEach(readBefore);
    const value = none.toVar();
    If(shows ? drawn[i].and(shows()) : drawn[i], () => { value.assign(read(at)); });
    return value;
  })().toVar();
  /** Layer `i`'s texture, from the side too where the ground is steep. The road lies flat and keeps the view from above. */
  const readLayer = (i: number, read: (view: TerrainView2D) => AnyNode, none?: AnyNode, normalMap = false): AnyNode => {
    const steep = i === roadLayer ? undefined : steepProjection;
    if (!steep) return underPaint(i, (at) => read({ P, dPx: at.dPx, dPy: at.dPy }), none);
    return underPaint(i, () => readSteepLayer(steep, read, normalMap), none, farT === undefined ? steep.shared : [...steep.shared, farT]);
  };
  // A flat normal, not a zero one: the road's and the details' are normalized before their weight of 0 cancels them.
  const FLAT = vec4(0.5, 0.5, 1, 0.5);
  const normalSamples = layers.map((layer, i) => {
    const slice = textures.normalIndex[i] ?? -1;
    if (!textures.normals || slice < 0) return undefined;
    const scale = vec2(...layer.scale);
    return readLayer(i, (view) => texture(textures.normals, view.P.mul(scale)).depth(int(slice)).grad(view.dPx.mul(scale), view.dPy.mul(scale)), FLAT, true);
  });
  // Compare the scan heights at identical UVs to the normal maps. Keep the
  // painted core and the untouched ground, and filter narrow relief by footprint.
  let compact: AnyNode, gravel: AnyNode;
  if (adjusted && roadLayer !== undefined && layers[roadLayer]) {
    const w = adjusted[roadLayer];
    const heights = normalSamples.map((sample, i) => sample && textures.heightInAlpha[i] ? sample.a : float(0.5));
    const roadHeight = heights[roadLayer];
    const otherHeight = heights.reduce((sum, h, i) => i === roadLayer ? sum : sum.add(h.mul(adjusted[i])), float(0))
      .div(max(w.oneMinus(), 0.00001));
    // x the edge's relief, y the loose gravel, z the wheel tracks' packing.
    const surface = underPaint(roadLayer, ({ footprint }) => {
      const near = smoothstep(0.025, 0.12, footprint).oneMinus().toVar();
      const relief = roadHeight.sub(otherHeight).mul(near).mul(1.25)
        .add(detailNoise(worldXZ.div(0.85)).sub(0.5).mul(0.4))
        .add(detailNoise(worldXZ.div(0.22)).sub(0.5).mul(0.22).mul(near));
      const grain = detailNoise(worldXZ.div(0.065));
      const loose = smoothstep(0.58, 0.8, roadHeight).mul(smoothstep(0.67, 0.9, grain))
        .mul(smoothstep(0.008, 0.045, footprint).oneMinus());
      return vec4(relief, loose, detailNoise(worldXZ.div(1.6)).mul(0.25).add(0.75), 0);
    }, vec4(0), [roadHeight, otherHeight]);
    const relief = surface.x;
    gravel = surface.y;
    const edge = clamp(w.add(relief.mul(w).mul(w.oneMinus()).mul(2.4)), 0, 1).toVar();
    const shaped = mix(w, edge, float(0.88)).toVar();
    const rest = shaped.oneMinus().div(max(w.oneMinus(), 0.00001)).toVar();
    adjusted.forEach((weight, j) => { adjusted[j] = j === roadLayer ? shaped : weight.mul(rest); });
    compact = smoothstep(0.48, 0.96, shaped)
      .mul(surface.z).toVar();
  }
  let sum: AnyNode = vec3(0, 0, 0);
  let total: AnyNode = rawTotal;
  let rough: AnyNode = float(0);
  let normalSum: AnyNode = vec3(0, 0, 0);
  // Wetting and porosity follow the visual layers. Snow keeps the raw paint.
  let responseSum: AnyNode = vec3(0, 0, 0);
  const normalMapped = textures.normals !== null;
  // Turf ends over a river's gravel in a cut edge, which the coarse grid and paint only slope and blur from afar.
  // The bare ground just past the broken edge stands in its shade.
  let turfRaw: AnyNode = float(0), turfDrawn: AnyNode = float(0);
  const strand = layers.findIndex((layer) => layer.sparse);
  let snowSum: AnyNode = float(0);
  const turfs = new Map<string, ReturnType<typeof terrainTurf>>();
  const visualWeights: AnyNode[] = [], straw: AnyNode[] = [];
  const turfOf = (turf: TerrainLayerTurf): ReturnType<typeof terrainTurf> => {
    const key = JSON.stringify(turf), found = turfs.get(key);
    if (found) return found;
    const made = terrainTurf(worldXZ, sqrt(length(dPx).mul(length(dPy))), turf);
    turfs.set(key, made);
    return made;
  };
  layers.forEach((layer, i) => {
    const shaped = adjusted ? adjusted[i].mul(rawTotal) : weightsOf(i);
    // Mixed, not selected: a branch would hold the edges' whole graph, and the code after it would build it again.
    const w = adjusted && edgesEnabled ? mix(weightsOf(i), shaped, float(edgesEnabled)) : shaped;
    visualWeights.push(w);
    if (layer.turf) {
      turfRaw = turfRaw.add(weightsOf(i));
      turfDrawn = turfDrawn.add(w);
    }
    const scale = vec2(layer.scale[0], layer.scale[1]);
    const albedoSlice = textures.albedoIndex[i] ?? -1;
    let forestFloorRelief: AnyNode;
    let color: AnyNode;
    let r: AnyNode = float(layer.roughness);
    if (textures.albedo && albedoSlice >= 0) {
      const sample = readLayer(i, (view) => terrainLayerAlbedo(view.P, farT, view)(textures.albedo!, albedoSlice, scale));
      color = sample.rgb;
      if (layer.forestFloorPatchSeed !== undefined) {
        const litter = color, seed = layer.forestFloorPatchSeed;
        const forestFloor = underPaint(i, ({ footprint }) => {
          const floor = terrainForestFloor(worldXZ, litter, seed, footprint);
          return vec4(floor.color, floor.relief);
        }, vec4(0.5), [litter]);
        color = forestFloor.rgb;
        forestFloorRelief = forestFloor.a;
      }
      if (layer.turf) {
        const turf = turfOf(layer.turf);
        color = color.mul(turf.growth);
        straw[i] = turf.straw;
      }
      if (textures.roughnessInAlpha[i]) r = r.mul(sample.a);
    } else {
      color = vec3(uniform(new THREE.Color(layer.color)));
    }
    if (i === roadLayer && compact) {
      color = color.mul(mix(vec3(1), vec3(0.96, 0.86, 0.75), compact))
        .add(vec3(0.045, 0.038, 0.027).mul(gravel));
      r = mix(r, max(0.74, r.mul(0.92)), compact);
    }
    if (normalMapped) {
      const sample = normalSamples[i];
      let n: AnyNode = sample ? sample.xyz.mul(2).sub(1) : vec3(0, 0, 1);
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
        let stamp = underPaint(i, (at) => terrainStaticDetail(textures.normals!, P, at.dPx, at.dPy, scale.mul(vec2(d.uvTiling[0], d.uvTiling[1])), params), vec4(0, 0, 1, 0));
        // The stamps are laid from above: they go with that view.
        if (steepProjection && i !== roadLayer) stamp = mix(vec4(0, 0, 1, 0), stamp, steepProjection.top);
        n = normalize(vec3(n.xy.add(stamp.xy), n.z.mul(stamp.z)));
        r = mix(r, float(d.roughness), stamp.w);
      }
      if (forestFloorRelief) n = normalize(vec3(n.xy.mul(forestFloorRelief), n.z));
      if (i === roadLayer && compact) n = normalize(vec3(n.xy.mul(compact.mul(-0.48).add(1).add(gravel.mul(0.32))), n.z));
      normalSum = normalSum.add(n.mul(w));
    }
    sum = sum.add(color.mul(w));
    responseSum = responseSum.add(responses[i].mul(w));
    if (adjusted) snowSum = snowSum.add(responses[i].z.mul(rawWeights[i]));
    else total = total.add(w);
    rough = rough.add(r.mul(w));
  });
  if (adjusted && strand >= 0 && layers.some((layer) => layer.turf)) {
    const under = smoothstep(0.03, 0.26, turfRaw).mul(smoothstep(0.3, 0.8, turfDrawn).oneMinus()).mul(smoothstep(0, 0.12, weightsOf(strand)));
    sum = sum.mul(mix(vec3(1), vec3(0.34, 0.23, 0.17), under));
  }
  const painted = total.greaterThan(0.0001);
  const fallback = vec3(uniform(new THREE.Color(layers[0]?.color ?? "#808080")));
  const response = adjusted ? vec3(responseSum.xy, snowSum) : responseSum;
  return {
    albedo: select(painted, sum.div(total), fallback),
    roughness: select(painted, rough.div(total), float(1)),
    normalSum, painted, total,
    // Snow acceptance follows the raw paint, in both vertex and fragment stages.
    response: select(painted, response.div(total), defaultResponse),
    weightsOf, responses, defaultResponse, dPx, dPy, visualWeights, straw,
  };
}
