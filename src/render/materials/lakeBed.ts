// The lake bed surface's material (docs/planned/PLE_PROCEDURAL_LAKE_ECOSYSTEM_PLAN.md, PLE-06a; K-PLE-3).
//
// - One material read as a terrain layer (an albedo + roughness array and a normal array, materials/terrain.ts
//   `createTerrainLayerTextures`), planar in world X / Z (user decision 2026-12-02: one bed material).
// - Edge: a pixel shallower than a world-fixed noisy depth between `edgeStart` and `edgeEnd` (the mesh's
//   `bedDepth`) is cut, so the bed ends under the water line with a ragged border; the terrain's bed layer
//   shows beyond it.
// - Distance: past the fade start the same kind of cut dissolves the bed toward the fade end (the quality
//   profile's `lakeBedDistance`); there the terrain's bed is drawn alone.
// - Water light: the terrain's `terrainWaterLighting` node through `waterLitSurface`, so caustics and wetness
//   carry across the edge; under water the bed is never drier than `UNDERWATER_WETNESS`.
// - Ambient occlusion (user 2026-12-02: AO along the bed's edge made it float): the bed writes no depth and is
//   drawn after the terrain (`LAKE_BED_RENDER_ORDER`), so screen-space AO only ever sees the terrain under it:
//   the bed's edge casts none, and its pixels take what the bare terrain would. (A per-material AO mask through
//   the material's MRT breaks passes without the pipeline's MRT, such as the planar reflection.)
//
// Opaque, so the lake's refraction sees it; no shadow cast (it lies on the ground under water).

import * as THREE from "three/webgpu";
import * as TSLTyped from "three/tsl";
import type { TerrainLayerInput } from "../resources/terrains.ts";
import { createTerrainLayerTextures } from "./terrain.ts";
import { waterLitSurface } from "./waterLighting.ts";

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type AnyNode = any;
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const TSL = TSLTyped as unknown as Record<string, any>;
const {
  Fn, If, attribute, cross, float, int, length, max, mx_noise_float, normalize, positionView,
  positionWorld, smoothstep, texture, transformNormalToView, uniform, vec2, vec3, vec4,
} = TSL;

/** Wetness of the bed wherever the lake's own shore wetness is weaker or off (it is always under water). */
export const UNDERWATER_WETNESS = 0.65;
/** After the terrain (render order 0): the bed writes no depth and must not be drawn over by it. */
export const LAKE_BED_RENDER_ORDER = 1;

export interface LakeBedMaterialInput {
  /** The material as a terrain layer (its `scale` is UV per metre). */
  readonly layer: TerrainLayerInput;
  readonly level: number;
  readonly edgeStart: number;
  readonly edgeEnd: number;
  readonly edgeNoiseScale: number;
}

export interface LakeBedMaterial {
  readonly material: THREE.MeshStandardNodeMaterial;
  setWaterLighting(lighting: THREE.Node<"vec4"> | null): void;
  /** Distance the bed starts to dissolve and is gone by, metres. */
  setFade(start: number, end: number): void;
  dispose(): void;
}

export function createLakeBedMaterial(input: LakeBedMaterialInput): LakeBedMaterial {
  const { layer } = input;
  const textures = createTerrainLayerTextures([layer]);
  const uLevel = uniform(input.level);
  const uEdge = uniform(new THREE.Vector3(input.edgeStart, Math.max(input.edgeStart, input.edgeEnd), Math.max(0.05, input.edgeNoiseScale)));
  const uFade = uniform(new THREE.Vector2(1e6, 2e6));

  const P = positionWorld.xz;
  const depth = attribute("bedDepth", "float");
  const base = normalize(attribute("normal", "vec3"));
  const uv = P.mul(vec2(layer.scale[0], layer.scale[1]));

  let albedo: AnyNode;
  let rough: AnyNode = float(layer.roughness);
  const albedoSlice = textures.albedoIndex[0] ?? -1;
  if (textures.albedo && albedoSlice >= 0) {
    const sample = texture(textures.albedo, uv).depth(int(albedoSlice));
    albedo = sample.rgb;
    if (textures.roughnessInAlpha[0]) rough = rough.mul(sample.a);
  } else {
    albedo = vec3(uniform(new THREE.Color(layer.color)));
  }
  const normalSlice = textures.normalIndex[0] ?? -1;
  const layerNormal = textures.normals && normalSlice >= 0
    ? normalize(texture(textures.normals, uv).depth(int(normalSlice)).xyz.mul(2).sub(1))
    : vec3(0, 0, 1);

  // The layer normal in the ground normal's tangent space (the terrain's frame: tangent along world X).
  const tangent = normalize(vec3(1, 0, 0).sub(base.mul(base.x)).add(vec3(0, 0, 0.000001)));
  const bitangent = normalize(cross(tangent, base));
  const worldNormal = normalize(tangent.mul(layerNormal.x).add(bitangent.mul(layerNormal.y)).add(base.mul(max(layerNormal.z, float(0.05)))));

  // Two octaves of world noise in 0..1: the edge's and the far dissolve's thresholds.
  const noise01 = (at: AnyNode, scale: AnyNode, offset: number): AnyNode => {
    const p = vec3(at.div(scale), offset);
    return mx_noise_float(p).mul(0.65).add(mx_noise_float(p.mul(2.7).add(17.3)).mul(0.35)).mul(0.5).add(0.5).clamp(0, 1);
  };
  // The noise runs only where it decides: in the edge band and past the fade start.
  const keep = Fn(() => {
    const kept = float(1).toVar();
    If(depth.lessThan(uEdge.y), () => {
      const edgeAt = uEdge.x.add(uEdge.y.sub(uEdge.x).mul(noise01(P, uEdge.z, 0.37)));
      If(depth.lessThanEqual(edgeAt), () => { kept.assign(0); });
    });
    const distance = length(positionView);
    If(distance.greaterThan(uFade.x), () => {
      If(noise01(P, float(0.45), 5.1).lessThanEqual(smoothstep(uFade.x, uFade.y, distance)), () => { kept.assign(0); });
    });
    return kept.greaterThan(0.5);
  })();

  const material = new THREE.MeshStandardNodeMaterial({ metalness: 0 });
  material.name = "lake bed";
  material.depthWrite = false;
  material.normalNode = transformNormalToView(worldNormal);
  material.maskNode = keep.and(positionWorld.y.lessThan(uLevel));
  const apply = (lighting: AnyNode): void => {
    const lit = waterLitSurface(albedo, rough, vec4(lighting.x, lighting.y, max(lighting.z, UNDERWATER_WETNESS), lighting.w));
    material.colorNode = vec4(lit.color, 1);
    material.roughnessNode = lit.roughness;
    material.emissiveNode = lit.emissive;
    material.needsUpdate = true;
  };
  apply(vec4(0, 0, 0, 0));
  return {
    material,
    setWaterLighting(lighting) { apply(lighting ?? vec4(0, 0, 0, 0)); },
    setFade(start, end) { (uFade.value as THREE.Vector2).set(start, Math.max(end, start + 0.001)); },
    dispose() {
      material.dispose();
      textures.dispose();
    },
  };
}
