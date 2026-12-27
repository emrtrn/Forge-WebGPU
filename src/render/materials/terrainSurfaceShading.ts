// TGE.7 development variants of the terrain's fragment composite.
import { Color, Vector3 } from "three/webgpu";
import * as TSLTyped from "three/tsl";
import { LAYER_WEATHER_DEFAULTS } from "../../engine/environment/layerWeather.ts";
import type { TerrainLayerInput } from "../resources/terrains.ts";
import { terrainComposite, terrainLayerWorldNormal, type TerrainLayerTextures } from "./terrainComposite.ts";
import type { SampleTerrainSurface } from "./terrainSurfaceSample.ts";

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type AnyNode = any;
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const TSL = TSLTyped as unknown as Record<string, any>;
const { Fn, If, dFdx, dFdy, float, int, length, mat4, max, mix, normalize, positionWorld, select, uniform, vec3, vec4 } = TSL;

export type TerrainSurfaceShading = "classic" | "cache" | "bound";

export function parseTerrainSurfaceShading(value: string | null): TerrainSurfaceShading {
  return value === "cache" || value === "bound" ? value : "classic";
}

export type TerrainSurfaceShadingInput =
  | { readonly mode: "cache"; readonly sample: SampleTerrainSurface }
  | { readonly mode: "bound" };

function rawBlend(layers: readonly TerrainLayerInput[], w0: AnyNode, w1: AnyNode) {
  const responses = layers.map((layer) => {
    const weather = layer.weather ?? LAYER_WEATHER_DEFAULTS;
    return uniform(new Vector3(weather.wetting, weather.porosity, weather.snowAccept));
  });
  const defaultResponse = responses[0] ?? vec3(1, 0.5, 1);
  const weightsOf = (i: number): AnyNode => (i < 4 ? w0.element(int(i)) : w1.element(int(i - 4)));
  let total: AnyNode = float(0);
  let responseSum: AnyNode = vec3(0, 0, 0);
  responses.forEach((response, i) => {
    const weight = weightsOf(i);
    total = total.add(weight);
    responseSum = responseSum.add(response.mul(weight));
  });
  const painted = total.greaterThan(0.0001);
  const response = select(painted, responseSum.div(total), defaultResponse);
  return { painted, total, response, weightsOf, responses, defaultResponse, visualWeights: layers.map((_, i) => weightsOf(i)), straw: [] };
}

export function buildTerrainSurfaceShading(
  shading: TerrainSurfaceShadingInput, layers: readonly TerrainLayerInput[], textures: TerrainLayerTextures,
  local: AnyNode, w0: AnyNode, w1: AnyNode, farT?: AnyNode, edgesEnabled?: AnyNode, regionalPaint?: AnyNode, roadLayer?: number,
): ReturnType<typeof terrainComposite> & { readonly worldNormal?: (raisedNormal: AnyNode) => AnyNode } {
  // Cache mode uses raw paint for weather and tracks. Transition edges still affect the visible fallback surface.
  const raw = rawBlend(layers, w0, w1);
  if (shading.mode === "bound") {
    let colorSum: AnyNode = vec3(0);
    let roughSum: AnyNode = float(0);
    layers.forEach((layer, i) => {
      const weight = raw.weightsOf(i);
      colorSum = colorSum.add(vec3(uniform(new Color(layer.color))).mul(weight));
      roughSum = roughSum.add(float(layer.roughness).mul(weight));
    });
    const fallback = vec3(uniform(new Color(layers[0]?.color ?? "#808080")));
    return {
      ...raw,
      albedo: select(raw.painted, colorSum.div(raw.total), fallback),
      roughness: select(raw.painted, roughSum.div(raw.total), float(1)),
      normalSum: vec3(0, 0, 1).mul(raw.total),
      dPx: dFdx(local), dPy: dFdy(local),
    };
  }

  const surface = Fn(() => {
    // Variables on this stack are evaluated before the non-uniform fallback, including implicit paint reads.
    const dPx = dFdx(local).toVar();
    const dPy = dFdy(local).toVar();
    // World XZ and terrain-local XZ differ by a translation.
    const footprint = max(length(dPx), length(dPy)).toVar();
    const paint0 = w0.toVar(), paint1 = w1.toVar();
    const cached = shading.sample(positionWorld);
    const weight = regionalPaint ? cached.weight.mul(regionalPaint.oneMinus()).toVar() : cached.weight;
    const albedo = cached.albedo.toVar();
    const roughness = cached.roughness.toVar();
    const normalSum = vec3(0, 0, 1).toVar();
    const painted = float(0).toVar();
    If(weight.lessThan(0.999), () => {
      const classic = terrainComposite(layers, textures, local, positionWorld.xz, paint0, paint1, farT, edgesEnabled, { dPx, dPy, footprint }, roadLayer);
      albedo.assign(classic.albedo);
      roughness.assign(classic.roughness);
      normalSum.assign(classic.normalSum);
      painted.assign(select(classic.painted, float(1), float(0)));
    });
    return mat4(
      vec4(mix(albedo, cached.albedo, weight), mix(roughness, cached.roughness, weight)),
      vec4(normalSum, painted), vec4(cached.normal, weight), vec4(dPx, dPy),
    );
  })().toVar();
  const material = surface.element(0);
  const fallbackNormal = surface.element(1);
  const cachedNormal = surface.element(2);
  const derivatives = surface.element(3);
  return {
    ...raw,
    albedo: material.rgb, roughness: material.a, normalSum: fallbackNormal.xyz,
    dPx: derivatives.xy, dPy: derivatives.zw,
    // The baked world normal includes layer maps but skips snow-rise gradients for this clear-summer experiment.
    worldNormal: (raisedNormal) => normalize(mix(
      terrainLayerWorldNormal(raisedNormal, fallbackNormal.xyz, fallbackNormal.w.greaterThan(0.5)),
      cachedNormal.xyz, cachedNormal.w,
    )),
  };
}
