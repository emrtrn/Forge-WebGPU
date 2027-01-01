import type { Vec3 } from "./vector.ts";

/** Ear clipping in a counterclockwise projection. Keeps collinear boundary vertices for adjoining faces. */
export function triangulatePolygon(points: readonly Vec3[], u: number, v: number): number[] {
  const epsilon = 1e-10;
  const turn = (a: number, b: number, c: number) => {
    const p = points[a]!, q = points[b]!, r = points[c]!;
    return (q[u]! - p[u]!) * (r[v]! - p[v]!) - (q[v]! - p[v]!) * (r[u]! - p[u]!);
  };
  const remaining = points.map((_, i) => i);
  const result: number[] = [];
  while (remaining.length > 2) {
    const ear = remaining.findIndex((b, i) => {
      const a = remaining[(i + remaining.length - 1) % remaining.length]!, c = remaining[(i + 1) % remaining.length]!;
      return turn(a, b, c) > epsilon && !remaining.some(k => k !== a && k !== b && k !== c &&
        turn(a, b, k) >= -epsilon && turn(b, c, k) >= -epsilon && turn(c, a, k) >= -epsilon);
    });
    if (ear < 0) return [];
    result.push(remaining[(ear + remaining.length - 1) % remaining.length]!, remaining[ear]!, remaining[(ear + 1) % remaining.length]!);
    remaining.splice(ear, 1);
  }
  return result;
}

/**
 * Turns the inner edges of a triangulation until every triangle joins near corners (Delaunay): ear clipping fans
 * across a whole strip, and its long chords cut through the heights between them. Writes into `indices`.
 */
export function shortenDiagonals(points: readonly Vec3[], indices: number[], u: number, v: number): void {
  const turn = (a: number, b: number, c: number) => (points[b]![u]! - points[a]![u]!) * (points[c]![v]! - points[a]![v]!)
    - (points[b]![v]! - points[a]![v]!) * (points[c]![u]! - points[a]![u]!);
  const encloses = (a: number, b: number, c: number, d: number) => {
    const row = (i: number) => {
      const x = points[i]![u]! - points[d]![u]!, y = points[i]![v]! - points[d]![v]!;
      return [x, y, x * x + y * y] as const;
    };
    const [p, q, r] = [row(a), row(b), row(c)];
    return p[0] * (q[1] * r[2] - q[2] * r[1]) - p[1] * (q[0] * r[2] - q[2] * r[0]) + p[2] * (q[0] * r[1] - q[1] * r[0]) > 1e-9;
  };
  // Every turn brings the surface closer to the one Delaunay triangulation, so this ends; the limit only guards rounding.
  for (let left = points.length * points.length, turned = true; turned && left > 0;) {
    turned = false;
    const edges = new Map<string, number>();
    for (let at = 0; at < indices.length; at += 1) {
      const next = at - at % 3 + (at + 1) % 3, a = indices[at]!, b = indices[next]!, other = edges.get(`${b}:${a}`);
      if (other === undefined) { edges.set(`${a}:${b}`, at); continue; }
      const c = indices[at - at % 3 + (at + 2) % 3]!, d = indices[other - other % 3 + (other + 2) % 3]!;
      if (turn(a, d, c) <= 1e-10 || turn(d, b, c) <= 1e-10 || !encloses(a, b, c, d)) continue;
      indices.splice(at - at % 3, 3, a, d, c);
      indices.splice(other - other % 3, 3, d, b, c);
      left -= 1;
      turned = true;
      break;
    }
  }
}
