import { attribute, clamp, dot, float, Fn, fract, max, mix, normalWorld, sin, smoothstep, varying, vec2, vec3, vec4 } from "three/tsl";
import type { Node, NodeMaterial } from "three/webgpu";
import type { InstanceShadingNodes } from "../gpu/instanceShading.ts";

type HerbColorNodes = {
  readonly dry: Node<"float">;
  readonly dryColor: Node<"vec3">;
  readonly tint: Node<"vec3">;
  readonly snowLeaf: Node<"float">;
  readonly wet: Node<"float">;
};

export function herbVertex(material: NodeMaterial, instance: InstanceShadingNodes, foliage: Node<"float">, sway?: Node<"vec3">) {
  // Floating and submerged plants store depth in the seed. Use the wind's origin hash.
  const hash = fract(sin(dot(instance.origin.xz, vec2(12.9898, 78.233))).mul(43758.5453));
  const shown = smoothstep(0, 1, clamp(foliage.sub(hash.mul(0.9)).div(0.1), 0, 1));
  const keep = varying(shown).greaterThan(0.01);
  material.maskNode = material.maskNode ? (material.maskNode as Node<"bool">).and(keep) : keep;
  material.maskShadowNode = material.maskShadowNode ? (material.maskShadowNode as Node<"bool">).and(keep) : keep;

  const shrink = instance.basis.mul(instance.template).mul(shown.sub(1));
  return { hash, worldOffset: sway ? sway.mul(shown).add(shrink) : shrink };
}

// The geometry's attributes are part of the program key, as for vertex sway.
const windHeight = Fn((builder) => (builder.geometry?.getAttribute("_wind") ? attribute("_wind", "vec4").x : float(0)));

export function herbColor(
  material: NodeMaterial, painted: Node<"vec4">, look: HerbColorNodes, hash: Node<"float">,
  snowColor: Node<"vec3">, rootTint: ((rgb: Node<"vec3">) => Node<"vec3">) | null,
): void {
  const { dry, dryColor, tint, snowLeaf, wet } = look;
  const spread = varying(hash).sub(0.5).mul(0.3 * 4).mul(dry).mul(float(1).sub(dry));
  const amount = clamp(dry.add(spread), 0, 1);
  const luma = dot(painted.rgb, vec3(0.2126, 0.7152, 0.0722));
  const dried = dryColor.mul(clamp(luma.div(0.17), 0.5, 1.4));
  const tinted = mix(painted.rgb, dried, amount).mul(tint);
  const rgb = rootTint ? rootTint(tinted) : tinted;

  const up = smoothstep(0.1, 0.5, max(normalWorld.y, 0));
  const height = varying(windHeight() as unknown as Node<"float">);
  const snow = snowLeaf.mul(max(up, height.mul(height).mul(0.55)));
  material.colorNode = vec4(mix(rgb.mul(float(1).sub(wet.mul(0.45))), snowColor, clamp(snow, 0, 1)), painted.a);
  const lit = material as NodeMaterial & { roughnessNode?: Node<"float"> | null };
  if (lit.roughnessNode) lit.roughnessNode = lit.roughnessNode.mul(float(1).sub(wet.mul(0.4)));
}
