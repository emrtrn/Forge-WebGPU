import type { RiverWaterRibbonData } from "../riverRibbon.ts";
import type { RiverSurfaceQuery } from "../riverSurface.ts";

export type RiverSurfaceAnchor = NonNullable<ReturnType<typeof riverSurfaceAnchor>>;

/** The first wet triangle, as in RiverSurfaceQuery.sampleAt. Gradients are per world metre in X, Z. */
export function riverSurfaceAnchor(ribbon: RiverWaterRibbonData, query: RiverSurfaceQuery, x: number, z: number) {
  const [ox, oy, oz] = query.origin, u = x - ox, v = z - oz;
  const { positions: p, indices } = ribbon;
  for (const t of query.candidates(u, v, u, v)) {
    const weights = query.barycentric(t, u, v);
    if (!weights || weights.some(w => w < -1e-7)) continue;
    const a = indices[3 * t]!, b = indices[3 * t + 1]!, c = indices[3 * t + 2]!;
    const bx = p[3 * b]! - p[3 * a]!, bz = p[3 * b + 2]! - p[3 * a + 2]!;
    const cx = p[3 * c]! - p[3 * a]!, cz = p[3 * c + 2]! - p[3 * a + 2]!;
    const det = bx * cz - bz * cx; // barycentric already rejected degenerate triangles
    const plane = (values: number[], stride = 1, start = 0) => {
      const va = values[a * stride + start]!, vb = values[b * stride + start]!, vc = values[c * stride + start]!;
      const db = vb - va, dc = vc - va;
      return {
        value: weights[0] * va + weights[1] * vb + weights[2] * vc,
        grad: [(db * cz - dc * bz) / det, (bx * dc - cx * db) / det] as const,
      };
    };
    const depth = plane(ribbon.bedDepths);
    if (depth.value <= 1e-5) continue;
    const level = plane(p, 3, 1), travel = plane(ribbon.travel), lateral = plane(ribbon.lateralOffsets);
    // riverFoamState writes this channel unchanged to waterFoam.y.
    const speed = plane(ribbon.flowSpeedMultipliers);
    return {
      x, z, level: oy + level.value, travel: travel.value, lateral: lateral.value, depth: depth.value, speed: speed.value,
      grad: {
        level: level.grad, travel: travel.grad, lateral: lateral.grad, depth: depth.grad,
        // Local flow or a profile transition can change speed between adjacent rows.
        ...(speed.grad[0] || speed.grad[1] ? { speed: speed.grad } : {}),
      },
    };
  }
  return null;
}
