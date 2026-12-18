import type { Node } from "three/webgpu";
import { Fn, If, abs, dFdx, dFdy, float, mix, positionWorld, select, smoothstep, vec2, vec3, vec4 } from "three/tsl";
import type { TerrainLayerInput } from "../resources/terrains.ts";
import { terrainLayerAlbedo, type TerrainLayerTextures } from "./terrainComposite.ts";
import { detailNoise } from "./terrainDetail.ts";

export interface RiverBankInput {
  readonly banks: readonly ((xz: Node<"vec2">) => Node<"float">)[];
  readonly ids: readonly string[];
}

/** PRE-06b/09a. Shade only natural ground in the World Builder palette. Leave
 * the source weights (including tracks, paint inspection and physics) intact.
 * Like snow, this runs after the surface cache. Shore wetness follows it. */
export function riverBankSurface({ banks, ids }: RiverBankInput, layers: readonly TerrainLayerInput[],
  textures: TerrainLayerTextures, weight: (i: number) => Node<"float">, local: Node<"vec2">, up: Node<"float">) {
  const bed = ids.indexOf("riverbed"), dirt = ids.indexOf("dirt");
  const array = textures.albedo;
  if (!array || !layers[bed] || !layers[dirt]) return null;
  const sand = textures.albedoIndex[bed] ?? -1, soil = textures.albedoIndex[dirt] ?? -1;
  if (sand < 0 || soil < 0) return null;
  const natural = new Set(["riverbed", "meadow", "forest", "meadow-islands"]);
  return Fn(() => {
    const xz = positionWorld.xz;
    const gradients = { dPx: dFdx(local).toVar(), dPy: dFdy(local).toVar() };
    const sample = terrainLayerAlbedo(local, undefined, gradients);
    const ground = layers.reduce<Node<"float">>((sum, _, i) => natural.has(ids[i]!) ? sum.add(weight(i)) : sum, float(0)).toVar();
    // The meadow often grades into dirt on a slope. Keep solid dirt paint
    // intact, as well as roads, rock and any non-natural paint.
    const allowed = smoothstep(0.92, 1, ground.add(weight(dirt))).mul(smoothstep(0.08, 0.42, ground)).toVar();
    const cover = vec4(0).toVar();
    let side: Node<"float"> = float(0);
    for (const bank of banks) {
      const b = bank(xz).toVar();
      side = select(abs(b).greaterThan(abs(side)), b, side);
    }
    If(abs(side).greaterThan(0.001).and(allowed.greaterThan(0)), () => {
      const inner = side.greaterThan(0);
      // Low shelves take gravel, rising ground exposes soil. Break up the
      // metre-grid edge in world space, keeping the core of the cut readable.
      const slope = select(inner, smoothstep(0.84, 0.96, up), smoothstep(0.004, 0.045, up.oneMinus()));
      const edge = detailNoise(xz.mul(1.7)).sub(0.5).mul(0.52);
      const mask = smoothstep(0.04, 0.78, abs(side).mul(edge.add(1))).mul(slope).mul(allowed);
      const sediment = sample(array, sand, vec2(...layers[bed]!.scale).mul(1.8)).rgb;
      const earth = sample(array, soil, vec2(...layers[dirt]!.scale)).rgb;
      const gravel = mix(sediment.mul(vec3(0.82, 0.84, 0.86)), earth, 0.26);
      const cut = earth.mul(vec3(0.85, 0.61, 0.46));
      cover.assign(vec4(select(inner, gravel, cut), mask.mul(0.94)));
    });
    return cover;
  })();
}
