import { abs, output, vec4 } from "three/tsl";
import type { Node, NodeMaterial } from "three/webgpu";

// Exact in the half-float scene colour, rounded to 254/255 on an 8-bit target.
export const WATER_PLANT_ALPHA = 255 / 256;
const plantOutput = vec4(output.rgb, WATER_PLANT_ALPHA);

export function markWaterPlant(material: NodeMaterial) {
  if (!material.transparent && material.outputNode === null) material.outputNode = plantOutput;
}

export function isWaterPlant(alpha: Node<"float">) {
  return abs(alpha.sub(WATER_PLANT_ALPHA)).lessThan(1 / 1024);
}
