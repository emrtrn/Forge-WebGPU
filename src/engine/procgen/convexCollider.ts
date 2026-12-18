import { convexHull, simplifyHullPoints } from "./convexHull.ts";
import { cross, dot, pointAt, sub, unit } from "./vector.ts";
import type { Vec3 } from "./vector.ts";

export interface ConvexCollider {
  points: Float32Array;
  indices: Uint32Array;
}

/** The points the hull starts from: enough to span a volume, few enough to leave room for the ones that matter. */
const START_POINTS = 8;
/** Stop adding points once the hull needs less than this to enclose the shape. */
const CLOSE_ENOUGH = 1.005;

/** How much the samples' hull must grow about its centroid to enclose every position, and the position that asks for it. */
function reach(samples: readonly Vec3[], positions: Float32Array) {
  const indices = convexHull(samples);
  if (!indices) return null;
  const center: Vec3 = [0, 0, 0];
  for (const p of samples) for (let axis = 0; axis < 3; axis++) center[axis] = center[axis]! + p[axis]! / samples.length;
  let expansion = 1, farthest = -1;
  for (let i = 0; i < indices.length; i += 3) {
    const a = samples[indices[i]!]!, b = samples[indices[i + 1]!]!, c = samples[indices[i + 2]!]!;
    const normal = unit(cross(sub(b, a), sub(c, a)));
    const support = dot(normal, sub(a, center));
    if (support <= 0) return null;
    for (let v = 0; v < positions.length / 3; v++) {
      const ratio = dot(normal, sub(pointAt(positions, v), center)) / support;
      if (ratio > expansion) { expansion = ratio; farthest = v; }
    }
  }
  return { indices, center, expansion, farthest };
}

/**
 * Convex hull of at most `maxPoints` points that encloses all input vertices. Each added point is the one that
 * stands out of the hull the most, so the last step (growing the hull about its centroid until nothing stands
 * out) stays small: a body much larger than its model is an invisible wall, worst at the ends of a long log.
 */
export function convexHullCollider(positions: Float32Array, maxPoints = 32): ConvexCollider | null {
  const samples = simplifyHullPoints(positions, Math.min(START_POINTS, maxPoints));
  let best: { samples: Vec3[]; indices: Uint32Array; center: Vec3; expansion: number } | null = null;
  for (;;) {
    const now = reach(samples, positions);
    if (now && (!best || now.expansion < best.expansion)) best = { ...now, samples: [...samples] };
    if (samples.length >= maxPoints || (now && now.expansion <= CLOSE_ENOUGH)) break;
    // A flat start has no hull yet: widen the sampling until it has one.
    const next = now ? pointAt(positions, now.farthest) : simplifyHullPoints(positions, samples.length + 1)[samples.length];
    if (!next) break;
    samples.push(next);
  }
  if (!best) return null;
  const { center } = best, expansion = best.expansion * 1.00002;
  const points = new Float32Array(best.samples.length * 3);
  for (let i = 0; i < best.samples.length; i++) for (let axis = 0; axis < 3; axis++) {
    points[i * 3 + axis] = center[axis]! + (best.samples[i]![axis]! - center[axis]!) * expansion;
  }
  return { points, indices: best.indices };
}
