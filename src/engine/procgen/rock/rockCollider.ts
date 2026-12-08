import { convexHullCollider, type ConvexCollider } from "../convexCollider.ts";

export type RockCollider = ConvexCollider;

/** Conservative convex hull collider of at most 32 points enclosing all LOD0 vertices. */
export function rockCollider(positions: Float32Array): RockCollider | null {
  return convexHullCollider(positions, 32);
}
