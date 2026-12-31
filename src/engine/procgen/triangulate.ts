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
