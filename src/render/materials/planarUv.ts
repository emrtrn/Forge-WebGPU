// Where a surface reads its planar capture (water reflection interval, 2026-12-02).
// `reflector()` samples at the current camera's mirrored screen UV, which is right
// only on the frame the capture was drawn. With the capture's own view-projection
// (`PuddleReflection.projection`, unchanged on frames that skip the capture) the
// surface's world position finds its pixel in the held image, so a stale capture
// stays fixed to the world while the camera moves. On the capture's frame both give
// the same UV: the mirrored camera's NDC x is the main camera's, negated, and its
// NDC y the same; screen UV runs y down (`screenUV` follows WebGPU).

import * as TSLTyped from "three/tsl";
import type { PuddleReflection } from "./puddle.ts";

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const TSL = TSLTyped as unknown as Record<string, any>;

/** The capture-space UV of the shaded point (before any ripple distortion), or of another world point. */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export function planarReflectionUv(reflection: PuddleReflection, at: any = TSL.positionWorld): any {
  const { projection, node } = reflection;
  if (!projection) return node.uvNode ?? TSL.screenUV.flipX();
  const clip = projection.mul(TSL.vec4(at, 1));
  return clip.xy.div(TSL.max(0.0001, clip.w)).mul(TSL.vec2(0.5, -0.5)).add(0.5);
}
