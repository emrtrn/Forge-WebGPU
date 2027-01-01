// The lamp shares a single trim draw with its post. Select the extra nodes at
// program build time so other users of the street atlas keep their usual shader.
import { attribute, dot, float, Fn, If, mix, normalViewGeometry, normalWorldGeometry, positionViewDirection, positionWorld, smoothstep, vec3 } from "three/tsl";
import type { BufferGeometry, Node } from "three/webgpu";
import { sceneClock } from "./interiorWindow.ts";
import { EDGE_ATTRIBUTE, LAMP_ATTRIBUTE } from "./placementColor.ts";
import { hash12Node, valueNoiseNode } from "./waterRipples.ts";

const isLamp = (builder: unknown): boolean =>
  (builder as { geometry?: BufferGeometry }).geometry?.hasAttribute(LAMP_ATTRIBUTE) === true;

export function lampEmission(emission: Node<"vec3">): Node<"vec3"> {
  return Fn(([base]: [Node<"vec3">], builder: unknown) => {
    if (!isLamp(builder)) return base;
    const glass = attribute<"float">(LAMP_ATTRIBUTE, "float");
    const night = smoothstep(-5, 3, sceneClock().y).oneMinus();
    // Opposite edge distances give a centred coordinate even on a tapered pane.
    const edge = attribute<"vec4">(EDGE_ATTRIBUTE, "vec4");
    const p = edge.xz.sub(edge.yw).div(edge.xz.add(edge.yw).max(0.001));
    const falloff = p.x.mul(p.x).mul(0.58).oneMinus().mul(p.y.mul(p.y).mul(0.86).oneMinus());
    const facing = dot(normalViewGeometry, positionViewDirection).saturate();
    const light = mix(vec3(1.6, 0.72, 0.12), vec3(8, 4.1, 0.62), falloff.mul(falloff));
    const frost = mix(0.85, 1.15, hash12Node(edge.xz.mul(680).floor()));
    return base.add(light.mul(night).mul(glass).mul(mix(0.28, 1, facing)).mul(frost));
  })(emission) as unknown as Node<"vec3">;
}

/** The existing weather film supplies the snow colour, grain, slope and shelter.
 * Break it up on the scale of the lamp and leave the eaves and finial exposed. */
export function lampSnow(accept: Node<"float">): Node<"float"> {
  return Fn((builder) => {
    if (!isLamp(builder)) return accept;
    const edge = attribute<"vec4">(EDGE_ATTRIBUTE, "vec4");
    const mask = float(0).toVar();
    If(normalWorldGeometry.y.greaterThan(0.6), () => {
      const at = positionWorld.xz;
      const powder = mix(valueNoiseNode(at.mul(34)), hash12Node(at.mul(520).floor()), 0.36);
      // On the sloped panels the first edge is the lower lip.
      const margin = smoothstep(0, 0.054, edge.x).mul(0.38);
      mask.assign(smoothstep(0.62, 0.76, margin.add(powder)));
    });
    return accept.mul(mask);
  })() as unknown as Node<"float">;
}
