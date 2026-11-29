// Motion vectors under a `positionNode`. three's velocity compares
// `positionLocal` with `positionPrevious`, both starting at the raw geometry.
// Skinning, instancing and batching move the two together;
// `material.positionNode` moves only `positionLocal`, so a vertex it places
// seems to jump from its raw geometry in every frame and TRAA keeps no history
// there: the jittered frame shows through as flicker. Every `positionNode` the
// scene pass draws goes through one of these.
//
// The HLOD landmarks are the exception (render/sync/hlodProxies.ts): they slide
// a vertex along its own view ray, which keeps its place on screen, so the raw
// position is already the right one to compare with.

import { Fn, positionPrevious } from "three/tsl";
import type { Node } from "three/webgpu";

/** True while the material is built for a pass that writes motion vectors. */
const writesVelocity = (builder: unknown): boolean => (builder as { needsPreviousData(): boolean }).needsPreviousData();

/**
 * `position` replaces the geometry (a patch grid laid on the terrain): the
 * vertex it places stood there in the previous frame too.
 */
export function placedPosition(position: Node<"vec3">): Node<"vec3"> {
  return Fn((_args: unknown[], builder: unknown) => {
    const placed = position.toVar();
    if (writesVelocity(builder)) positionPrevious.assign(placed);
    return placed;
  })() as unknown as Node<"vec3">;
}

/**
 * Moves the vertex at `base` (`positionLocal`, or an earlier `positionNode`) by
 * `offset`. The previous position takes the same offset, so what skinning and
 * instancing moved stays in the motion vector. The offset's own change between
 * two frames does not (wind sway: well under a pixel per frame as a rule).
 */
export function offsetPosition(base: Node<"vec3">, offset: Node<"vec3">): Node<"vec3"> {
  return Fn((_args: unknown[], builder: unknown) => {
    const moved = offset.toVar();
    if (writesVelocity(builder)) positionPrevious.addAssign(moved);
    return base.add(moved);
  })() as unknown as Node<"vec3">;
}
