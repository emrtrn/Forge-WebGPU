// Ported from Forge WebGL engine/scene/lakeBed.ts (lakeBedDistance, lakeBedTarget, BedPoint) @ forge-webgl-final (04b5fb23); docs/PORT_LOG.md §2.
// Pure lake-bed profile math World Builder carves with; the lake model itself waits for Faz 7.


export type BedPoint = [number, number];

/** Negative outside, positive inside; boundary = 0. Local differences preserve large origins. */
export function lakeBedDistance(poly: readonly BedPoint[], x: number, z: number): number {
  let inside = false, distance = Infinity;
  for (let i = 0; i < poly.length; i++) {
    const a = poly[i]!, b = poly[(i + 1) % poly.length]!;
    const dx = b[0] - a[0], dz = b[1] - a[1], t = Math.max(0, Math.min(1, ((x - a[0]) * dx + (z - a[1]) * dz) / (dx * dx + dz * dz)));
    distance = Math.min(distance, Math.hypot(x - a[0] - t * dx, z - a[1] - t * dz));
    if ((a[1] > z) !== (b[1] > z) && x - a[0] < (z - a[1]) * dx / dz) inside = !inside;
  }
  return inside ? distance : -distance;
}

/**
 * A shallow shore shelf (littoral, docs/planned/PLE_PROCEDURAL_LAKE_ECOSYSTEM_PLAN.md): from the shore the
 * bed falls gently to `depth` metres over `width` metres, then at the lake's own slope to its depth. The
 * bank outside rises at the shelf's slope too, so the shore is a low wet margin rather than a cut bank.
 */
export interface LakeShelf {
  readonly width: number;
  readonly depth: number;
}

/**
 * Bed height at `distance` from the shore (positive inside): falls at
 * `slopeDegrees` to `depth` below `level` (after the `shelf`, when given); outside, rises from `level`
 * (at the shelf's slope with one) and reaches infinity (no change) `width` out.
 */
export function lakeBedTarget(level: number, depth: number, slopeDegrees: number, width: number, distance: number, shelf?: LakeShelf): number {
  const m = Math.tan(slopeDegrees * Math.PI / 180);
  const shelfDepth = shelf && shelf.width > 0 ? Math.min(Math.max(0, shelf.depth), depth) : 0;
  const shelfSlope = shelfDepth > 0 ? shelfDepth / shelf!.width : 0;
  if (distance >= 0) {
    if (shelfSlope <= 0) return level - Math.min(depth, distance * m);
    const fall = distance <= shelf!.width ? distance * shelfSlope : shelfDepth + (distance - shelf!.width) * m;
    return level - Math.min(depth, fall);
  }
  const bank = shelfSlope > 0 ? Math.min(m, shelfSlope) : m;
  const r = -distance; if (r >= width) return Infinity;
  const t = r / width, blend = t * t * (3 - 2 * t);
  return level + bank * r / (1 - blend);
}
