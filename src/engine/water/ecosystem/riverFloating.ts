import type { RiverWaterRibbonData } from "../riverRibbon.ts";
import type { RiverSurfaceQuery } from "../riverSurface.ts";
import { riverCalmSpeed } from "../riverCalm.ts";

export type RiverSurfaceAnchor = NonNullable<ReturnType<typeof riverSurfaceAnchor>>;

/** The first wet triangle, as in RiverSurfaceQuery.sampleAt. Gradients are per world metre in X, Z. */
export function riverSurfaceAnchor(ribbon: RiverWaterRibbonData, query: RiverSurfaceQuery, x: number, z: number, calm?: Float32Array) {
  const [ox, oy, oz] = query.origin, u = x - ox, v = z - oz;
  const { positions: p, indices } = ribbon;
  for (const t of query.candidates(u, v, u, v)) {
    const weights = query.barycentric(t, u, v);
    if (!weights || weights.some(w => w < -1e-7)) continue;
    const a = indices[3 * t]!, b = indices[3 * t + 1]!, c = indices[3 * t + 2]!;
    const bx = p[3 * b]! - p[3 * a]!, bz = p[3 * b + 2]! - p[3 * a + 2]!;
    const cx = p[3 * c]! - p[3 * a]!, cz = p[3 * c + 2]! - p[3 * a + 2]!;
    const det = bx * cz - bz * cx; // barycentric already rejected degenerate triangles
    const plane = (va: number, vb: number, vc: number) => {
      const db = vb - va, dc = vc - va;
      return {
        value: weights[0] * va + weights[1] * vb + weights[2] * vc,
        grad: [(db * cz - dc * bz) / det, (bx * dc - cx * db) / det] as const,
      };
    };
    const channel = (values: ArrayLike<number>) => plane(values[a]!, values[b]!, values[c]!);
    const depth = channel(ribbon.bedDepths);
    if (depth.value <= 1e-5) continue;
    const level = plane(p[3 * a + 1]!, p[3 * b + 1]!, p[3 * c + 1]!);
    const travel = channel(ribbon.travel), lateral = channel(ribbon.lateralOffsets);
    // Match waterFoam.y: slow each vertex before interpolating the triangle.
    const velocity = (i: number) => calm ? Math.fround(riverCalmSpeed(ribbon.flowSpeedMultipliers[i]!, calm[i]!)) : ribbon.flowSpeedMultipliers[i]!;
    const speed = plane(velocity(a), velocity(b), velocity(c));
    return {
      x, z, level: oy + level.value, travel: travel.value, lateral: lateral.value, depth: depth.value, speed: speed.value,
      ...(calm ? { calm: channel(calm).value } : {}),
      grad: {
        level: level.grad, travel: travel.grad, lateral: lateral.grad, depth: depth.grad,
        // Local flow or a profile transition can change speed between adjacent rows.
        ...(speed.grad[0] || speed.grad[1] ? { speed: speed.grad } : {}),
      },
    };
  }
  return null;
}
