// How ground takes the water's light (phase 7): the terrain and the lake bed surface (PLE-06a) both apply the
// `terrainWaterLighting` node (render/water/terrainWaterEffects.ts: x ocean wetness, y caustics, z shore
// wetness) the same way, so where the bed ends over the terrain the two read alike.

import type { Node } from "three/webgpu";
import { float, max, min, mix, vec3 } from "three/tsl";

type AnyNode = any;

/** Wet ground darkens and turns glossy; caustics add light. */
export function waterLitSurface(color: AnyNode, roughness: AnyNode, lighting: Node<"vec3">): { color: AnyNode; roughness: AnyNode; emissive: AnyNode } {
  const live = lighting as AnyNode;
  const darkened = color.mul(float(1).sub(max(live.x.mul(0.3), live.z.mul(0.38))));
  const oceanRough = mix(roughness, 0.38, live.x.mul(0.55));
  return {
    color: darkened,
    roughness: mix(oceanRough, min(oceanRough, 0.32), live.z),
    emissive: vec3(0.19, 0.31, 0.24).mul(live.y),
  };
}
