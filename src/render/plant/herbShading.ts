import { attribute, clamp, dot, float, Fn, fract, max, mix, normalWorld, positionLocal, select, sin, smoothstep, varying, vec2, vec3, vec4, vertexColor } from "three/tsl";
import type { Node, NodeMaterial } from "three/webgpu";
import { plantSnow, underSnow } from "./plantSnow.ts";
import type { InstanceShadingNodes } from "../gpu/instanceShading.ts";

type HerbColorNodes = {
  readonly dry: Node<"float">;
  readonly dryColor: Node<"vec3">;
  readonly tint: Node<"vec3">;
  readonly snowLeaf: Node<"float">;
  readonly wet: Node<"float">;
};

// The plant and water hooks share one input object per material and view.
const motionScale = new WeakMap<InstanceShadingNodes, Node<"float">>();

export function herbWaterOffset(instance: InstanceShadingNodes, offset: Node<"vec3">): Node<"vec3"> {
  const scale = motionScale.get(instance);
  return scale ? offset.mul(scale) : offset;
}

export function herbGrowth(instance: InstanceShadingNodes, foliage: Node<"float">) {
  // Floating and submerged plants store depth in the seed. Use the wind's origin hash.
  const hash = fract(sin(dot(instance.origin.xz, vec2(12.9898, 78.233))).mul(43758.5453));
  const shown = smoothstep(0, 1, clamp(foliage.sub(hash.mul(0.9)).div(0.1), 0, 1));
  return { hash, shown };
}

export function herbVertex(material: NodeMaterial, instance: InstanceShadingNodes, foliage: Node<"float">, blossom: Node<"float">, sway?: Node<"vec3">) {
  const { hash, shown } = herbGrowth(instance, foliage);
  const mark = vertexColor().a;
  const threshold = clamp(mark.add(hash.sub(0.5).mul(0.2)), 0.001, 0.999);
  const keep = shown.greaterThan(0.01).and(mark.greaterThan(0.9).or(threshold.lessThan(blossom)));
  // Collapse in local space so inverse transforms cannot leave slivers in depth or shadows.
  const local = (material.positionNode as Node<"vec3"> | null) ?? positionLocal;
  material.positionNode = select(keep, local, vec3(0));
  const scale = select(keep, shown, float(0));
  motionScale.set(instance, scale);
  const shrink = instance.basis.mul(instance.template).mul(select(keep, shown.sub(1), float(0)));
  return { hash, worldOffset: sway ? sway.mul(scale).add(shrink) : shrink };
}

// The geometry's attributes are part of the program key, as for vertex sway.
const windHeight = Fn((builder) => (builder.geometry?.getAttribute("_wind") ? attribute("_wind", "vec4").x : float(0)));

/** Keep light and dark paint visible through the straw colour. */
export function dryTarget(painted: Node<"vec3">, dryColor: Node<"vec3">): Node<"vec3"> {
  const luma = dot(painted, vec3(0.2126, 0.7152, 0.0722));
  return dryColor.mul(clamp(luma.div(0.17), 0.5, 1.4));
}

export function herbColor(
  material: NodeMaterial, painted: Node<"vec4">, look: HerbColorNodes, hash: Node<"float">,
  snow: { readonly color: Node<"vec3">; readonly clumps: Node<"float">; readonly place: Node<"vec3"> }, rootTint: ((rgb: Node<"vec3">) => Node<"vec3">) | null,
): void {
  const { dry, dryColor, tint, snowLeaf, wet } = look;
  const spread = varying(hash).sub(0.5).mul(0.3 * 4).mul(dry).mul(float(1).sub(dry));
  const amount = clamp(dry.add(spread), 0, 1);
  const dried = dryTarget(painted.rgb, dryColor);
  const tinted = mix(painted.rgb, dried, amount).mul(tint);
  const rgb = rootTint ? rootTint(tinted) : tinted;

  const up = smoothstep(0.1, 0.5, max(normalWorld.y, 0));
  const height = varying(windHeight() as unknown as Node<"float">);
  const cover = plantSnow({ amount: snowLeaf.mul(max(up, height.mul(height).mul(0.55))), place: snow.place, clumps: snow.clumps, kind: "herb" });
  material.colorNode = vec4(underSnow(rgb.mul(float(1).sub(wet.mul(0.45))), snow.color, cover, snow.clumps), painted.a);
  const lit = material as NodeMaterial & { roughnessNode?: Node<"float"> | null };
  if (lit.roughnessNode) lit.roughnessNode = lit.roughnessNode.mul(float(1).sub(wet.mul(0.4)));
}
