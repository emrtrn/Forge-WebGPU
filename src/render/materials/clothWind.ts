// Cloth of a generated building in the world's wind (buildings plan PB5): an awning's sheet lifts and ripples between the
// wall and its bar, its hem flaps. The generator says what is cloth and how freely each corner moves along its normal
// (`_WEAR`'s last value, procgen/building/buildingKit.ts `cloth`), 0 where it is held; the two sides of a cloth carry
// opposite signs and stay together. Two waves run over it, at a phase of the building's own place, and a slow gust.
//
// Not a simulation: the corners follow the wind in the vertex stage, on every path that draws a static model (a mesh of
// its own, instanced, GPU-driven) and in their shadows, and nothing is stored per awning. It touches nothing.
import * as TSLTyped from "three/tsl";
import { type BufferGeometry, type Material, type Node, type NodeMaterial } from "three/webgpu";
import type { ResolvedWind } from "../../engine/environment/wind.ts";
import { BUILDING_WEAR_KINDS } from "../../engine/procgen/building/buildingEdges.ts";
import { offsetPosition } from "./displacement.ts";
import { WEAR_ATTRIBUTE, WEAR_UNIT, wearKind } from "./placementColor.ts";

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type AnyNode = any;
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const TSL = TSLTyped as unknown as Record<string, any>;

const MATERIAL_CLOTH_KEY = "forgeCloth", TAU = 2 * Math.PI;
/** `forge.material` `sway` with the cloth mask: metres at wind strength 1, and waves a second. */
export interface ClothSway { readonly amplitude: number; readonly frequency: number }

export function setMaterialCloth(material: Material, { amplitude, frequency }: ClothSway): void { material.userData[MATERIAL_CLOTH_KEY] = { amplitude, frequency }; }
export const materialCloth = (material: Material): ClothSway | null => (material.userData?.[MATERIAL_CLOTH_KEY] as ClothSway | undefined) ?? null;

/** Whether any corner of `geometry` moves with the wind when its material is cloth: one rule with the shader's below. */
export function hasMovingCloth(geometry: BufferGeometry): boolean {
  const wear = geometry.attributes[WEAR_ATTRIBUTE];
  if (!wear) return false;
  for (let i = 0; i < wear.count; i += 1) {
    if (Math.floor(wear.getX(i) + 0.5) % WEAR_UNIT === BUILDING_WEAR_KINDS.cloth && wear.getW(i) !== 0) return true;
  }
  return false;
}

export interface ClothWind {
  /** The world's wind and its simulation seconds; uniforms only. */
  update(wind: Pick<ResolvedWind, "strength" | "gust">, seconds: number): void;
  /** Lets a world's own copy of a material move its cloth. */
  apply(material: NodeMaterial, sway: ClothSway): void;
}

export function createClothWind(): ClothWind {
  const { abs, attribute, cos, dot, float, Fn, modelWorldMatrix, normalize, normalLocal, positionLocal, renderGroup, select, sin, uniform, vec2, vec3, vec4 } = TSL;
  const time = uniform(0).setGroup(renderGroup), strength = uniform(0).setGroup(renderGroup), gust = uniform(0).setGroup(renderGroup);
  return {
    update(wind, seconds) {
      time.value = seconds;
      // A storm strains the cloth more than it lifts it.
      strength.value = wind.strength / (1 + 0.6 * wind.strength);
      gust.value = wind.gust;
    },
    apply(material, sway) {
      const amplitude = uniform(sway.amplitude), pace = uniform(sway.frequency * TAU);
      const base = (material.positionNode as AnyNode | null) ?? positionLocal;
      material.positionNode = Fn((_args: unknown[], builder: { geometry?: { hasAttribute(name: string): boolean } }) => {
        // The geometry's attributes are part of the program key: a model without the data keeps its program's shape.
        if (!builder.geometry?.hasAttribute(WEAR_ATTRIBUTE)) return base;
        const data = attribute(WEAR_ATTRIBUTE, "vec4");
        const free = select(abs((wearKind(data.x) as AnyNode).sub(BUILDING_WEAR_KINDS.cloth)).lessThan(0.5), data.w, float(0)).toVar();
        const p = positionLocal.toVar(), n = normalLocal.toVar(), phase = dot(modelWorldMatrix.mul(vec4(0, 0, 0, 1)).xz, vec2(0.73, 0.41)).toVar();
        // Lengths of 2.4 m and 0.9 m, across the awning whichever way its wall faces.
        const [k1, k2] = [vec3(2.1, 1.1, 1.6), vec3(5.2, -2.3, 4.6)];
        const a1 = dot(p, k1).sub(time.mul(pace)).add(phase).toVar(), a2 = dot(p, k2).sub(time.mul(pace).mul(2.3)).add(phase.mul(1.7)).toVar();
        const swell = float(0.75).add(gust.mul(sin(time.mul(0.9).add(phase)).mul(0.5).add(0.5))), reach = amplitude.mul(strength).mul(free).mul(swell).toVar();
        const lift = reach.mul(sin(a1).mul(0.4).add(sin(a2).mul(0.25)).add(0.35));
        normalLocal.assign(normalize(n.sub(k1.mul(cos(a1).mul(0.4)).add(k2.mul(cos(a2).mul(0.25))).mul(reach))));
        return offsetPosition(base, n.mul(lift) as Node<"vec3">);
      })() as unknown as Node<"vec3">;
    },
  };
}
