import type { WorldPoint } from "./normalize.ts";

export interface CorridorLine {
  /** Centre line in world XZ metres. */
  points: readonly WorldPoint[];
  /** Half carriageway width at each point, in metres. */
  halfWidths: readonly number[];
}

interface Bounds {
  minX: number;
  minZ: number;
  maxX: number;
  maxZ: number;
}

/**
 * Tests centre-line intersections and containment, then distance to the
 * boundary using the larger endpoint half width for each segment.
 * Negative clearance reduces the distance threshold, while a centre line
 * intersecting the polygon always counts.
 */
export function polygonHitsCorridor(
  polygon: readonly WorldPoint[],
  lines: readonly CorridorLine[],
  clearance = 0,
): boolean {
  return corridorTest(lines, clearance)(polygon);
}

/** The same test for many polygons against one set of lines. */
export function corridorTest(lines: readonly CorridorLine[], clearance = 0): (polygon: readonly WorldPoint[]) => boolean {
  const measured = lines.filter(({ points }) => points.length > 1).map(({ points, halfWidths }) => {
    let maxHalfWidth = 0;
    for (const halfWidth of halfWidths) maxHalfWidth = Math.max(maxHalfWidth, halfWidth);
    // Keep the centre line in the bounds even when clearance consumes the width.
    return { points, halfWidths, bounds: boundsOf(points), lineReach: Math.max(0, maxHalfWidth + clearance) };
  });
  return polygon => {
    if (polygon.length < 3) return false;
    const polygonBounds = boundsOf(polygon);
    for (const { points, halfWidths, bounds: line, lineReach } of measured) {
      if (missesBounds(polygonBounds, line.minX, line.minZ, line.maxX, line.maxZ, lineReach)) continue;

      for (let i = 1; i < points.length; i += 1) {
        const a = points[i - 1]!;
        const b = points[i]!;
        const reach = Math.max(0, Math.max(halfWidths[i - 1]!, halfWidths[i]!) + clearance);
        if (missesBounds(polygonBounds, Math.min(a[0], b[0]), Math.min(a[1], b[1]), Math.max(a[0], b[0]), Math.max(a[1], b[1]), reach)) continue;
        if (segmentHitsPolygon(a, b, polygon, reach * reach)) return true;
      }
    }
    return false;
  };
}

function boundsOf(points: readonly WorldPoint[]): Bounds {
  let minX = Infinity;
  let minZ = Infinity;
  let maxX = -Infinity;
  let maxZ = -Infinity;
  for (const [x, z] of points) {
    minX = Math.min(minX, x);
    minZ = Math.min(minZ, z);
    maxX = Math.max(maxX, x);
    maxZ = Math.max(maxZ, z);
  }
  return { minX, minZ, maxX, maxZ };
}

function missesBounds(box: Bounds, minX: number, minZ: number, maxX: number, maxZ: number, reach: number): boolean {
  return maxX + reach < box.minX || minX - reach > box.maxX || maxZ + reach < box.minZ || minZ - reach > box.maxZ;
}

function segmentHitsPolygon(a: WorldPoint, b: WorldPoint, polygon: readonly WorldPoint[], reachSq: number): boolean {
  let inside = false;
  let p = polygon[polygon.length - 1]!;
  for (const q of polygon) {
    if (segmentsIntersect(a, b, p, q)) return true;
    // For disjoint segments, the closest pair includes an endpoint of one of them.
    if (reachSq > 0 && (
      distanceToSegmentSq(a, p, q) < reachSq || distanceToSegmentSq(b, p, q) < reachSq
      || distanceToSegmentSq(p, a, b) < reachSq || distanceToSegmentSq(q, a, b) < reachSq
    )) return true;
    // If the segment misses every edge, testing one endpoint determines containment.
    if ((p[1] > a[1]) !== (q[1] > a[1]) && a[0] < p[0] + (q[0] - p[0]) * (a[1] - p[1]) / (q[1] - p[1])) {
      inside = !inside;
    }
    p = q;
  }
  return inside;
}

function segmentsIntersect(a: WorldPoint, b: WorldPoint, p: WorldPoint, q: WorldPoint): boolean {
  const pSide = cross(a, b, p);
  const qSide = cross(a, b, q);
  const aSide = cross(p, q, a);
  const bSide = cross(p, q, b);
  if (pSide * qSide < 0 && aSide * bSide < 0) return true;
  return (pSide === 0 && inSegmentBounds(p, a, b)) || (qSide === 0 && inSegmentBounds(q, a, b))
    || (aSide === 0 && inSegmentBounds(a, p, q)) || (bSide === 0 && inSegmentBounds(b, p, q));
}

function cross(a: WorldPoint, b: WorldPoint, p: WorldPoint): number {
  return (b[0] - a[0]) * (p[1] - a[1]) - (b[1] - a[1]) * (p[0] - a[0]);
}

function inSegmentBounds(p: WorldPoint, a: WorldPoint, b: WorldPoint): boolean {
  return p[0] >= Math.min(a[0], b[0]) && p[0] <= Math.max(a[0], b[0])
    && p[1] >= Math.min(a[1], b[1]) && p[1] <= Math.max(a[1], b[1]);
}

function distanceToSegmentSq(p: WorldPoint, a: WorldPoint, b: WorldPoint): number {
  const x = p[0] - a[0];
  const z = p[1] - a[1];
  const dx = b[0] - a[0];
  const dz = b[1] - a[1];
  const lengthSq = dx * dx + dz * dz;
  const t = lengthSq === 0 ? 0 : Math.max(0, Math.min(1, (x * dx + z * dz) / lengthSq));
  return (x - t * dx) ** 2 + (z - t * dz) ** 2;
}
