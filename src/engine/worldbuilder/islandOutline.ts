import { insidePolygon } from "./field.ts";
import type { WorldPoint } from "./normalize.ts";

/** A single simple ring, with a dry origin for the shore-ray query. */
export function validIslandOutline(points: readonly WorldPoint[], center: WorldPoint): boolean {
  if (!insidePolygon(...center, points)) return false;
  const cross = (a: WorldPoint, b: WorldPoint, c: WorldPoint) =>
    (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);
  const between = (a: number, b: number, p: number) => p >= Math.min(a, b) && p <= Math.max(a, b);
  const on = (a: WorldPoint, b: WorldPoint, p: WorldPoint) =>
    cross(a, b, p) === 0 && between(a[0], b[0], p[0]) && between(a[1], b[1], p[1]);
  for (let i = 0; i < points.length; i++) {
    const a = points[i]!, b = points[(i + 1) % points.length]!, prev = points[(i + points.length - 1) % points.length]!;
    if (on(a, b, center) || on(prev, a, b) || on(a, b, prev)) return false;
    for (let j = i + 2; j < points.length; j++) {
      if (i === 0 && j === points.length - 1) continue;
      const c = points[j]!, d = points[(j + 1) % points.length]!;
      if (on(a, b, c) || on(a, b, d) || on(c, d, a) || on(c, d, b)) return false;
      if (cross(a, b, c) * cross(a, b, d) < 0 && cross(c, d, a) * cross(c, d, b) < 0) return false;
    }
  }
  return true;
}

/** The first land-to-shore distance from the ring's interior origin. */
export function firstShoreRadius(points: readonly WorldPoint[], center: WorldPoint, angle: number): number {
  const dx = Math.cos(angle), dy = Math.sin(angle);
  let first = Infinity;
  for (let i = 0; i < points.length; i++) {
    const a = points[i]!, b = points[(i + 1) % points.length]!;
    const ex = b[0] - a[0], ey = b[1] - a[1], det = dx * ey - dy * ex;
    if (Math.abs(det) < 1e-10) continue;
    const ax = a[0] - center[0], ay = a[1] - center[1];
    const t = (ax * ey - ay * ex) / det, along = (ax * dy - ay * dx) / det;
    if (t >= 0 && along >= -1e-10 && along <= 1 + 1e-10) first = Math.min(first, t);
  }
  return first;
}
