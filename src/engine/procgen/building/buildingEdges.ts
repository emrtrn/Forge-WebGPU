/** Signed distances to individual edge lines, before the faces are triangulated. */
import { cross, dot, sub, unit, type Vec3 } from "../vector.ts";

export const BUILDING_WEAR_KINDS = { none: 0, plaster: 1, masonry: 2, paint: 3, wood: 4, metal: 5, cloth: 6 } as const;
export type BuildingWearKind = keyof typeof BUILDING_WEAR_KINDS;

interface Face {
  readonly points: readonly Vec3[];
  readonly normal: Vec3;
  /** Facets of the same round pipe share this id, even at low segment counts. */
  readonly pipe?: number;
}
interface Edge { a: Vec3; b: Vec3; direction: Vec3; out: Vec3; length: number }
interface Polygon { face: Face; edges: Edge[]; seen: number }
/** How far `p` lies from `from` along `n`. */
const along = (p: Vec3, from: Vec3, n: Vec3): number => (p[0] - from[0]) * n[0] + (p[1] - from[1]) * n[1] + (p[2] - from[2]) * n[2];
type Span = [number, number];
const EPS = 0.001 + 1e-10, SMOOTH = Math.cos(20 * Math.PI / 180);

function polygon(face: Face): Polygon {
  const edges: Edge[] = [];
  face.points.forEach((a, i) => {
    const b = face.points[(i + 1) % face.points.length]!, delta = sub(b, a), length = Math.hypot(...delta);
    if (length < 1e-9) return;
    const direction = unit(delta);
    edges.push({ a, b, direction, length, out: unit(cross(direction, face.normal)) });
  });
  return { face, edges, seen: 0 };
}

/** Half-metre cells. Visit a neighbour once even along a long edge. */
function spatialIndex(polygons: Polygon[]) {
  const grid = new Map<number, Polygon[]>();
  const cell = (v: number): number => Math.floor(v * 2);
  const key = (x: number, y: number, z: number): number => (x * 65536 + y) * 65536 + z;
  for (const p of polygons) {
    if (!p.edges.length) continue;
    let x0 = Infinity, y0 = Infinity, z0 = Infinity, x1 = -Infinity, y1 = -Infinity, z1 = -Infinity;
    for (const [px, py, pz] of p.face.points) {
      const x = cell(px), y = cell(py), z = cell(pz);
      x0 = Math.min(x0, x); y0 = Math.min(y0, y); z0 = Math.min(z0, z);
      x1 = Math.max(x1, x); y1 = Math.max(y1, y); z1 = Math.max(z1, z);
    }
    for (let x = x0; x <= x1; x++) for (let y = y0; y <= y1; y++) for (let z = z0; z <= z1; z++) {
      const id = key(x, y, z), bucket = grid.get(id);
      if (bucket) bucket.push(p);
      else grid.set(id, [p]);
    }
  }
  let stamp = 0;
  return ({ a, b }: Edge, self: Polygon, visit: (p: Polygon) => void): void => {
    self.seen = ++stamp;
    const x1 = cell(Math.max(a[0], b[0]) + EPS), y1 = cell(Math.max(a[1], b[1]) + EPS), z1 = cell(Math.max(a[2], b[2]) + EPS);
    for (let x = cell(Math.min(a[0], b[0]) - EPS); x <= x1; x++)
      for (let y = cell(Math.min(a[1], b[1]) - EPS); y <= y1; y++)
        for (let z = cell(Math.min(a[2], b[2]) - EPS); z <= z1; z++) {
          const bucket = grid.get(key(x, y, z));
          if (!bucket) continue;
          for (const p of bucket) if (p.seen !== stamp) {
            p.seen = stamp;
            visit(p);
          }
        }
  };
}

/** Union, so overlapping trim cannot count the same stretch twice. */
function coverage(spans: Span[]): number {
  if (spans.length > 1) spans.sort((a, b) => a[0] - b[0]);
  let total = 0, end = 0;
  for (const [a, b] of spans) {
    total += Math.max(0, b - Math.max(a, end));
    end = Math.max(end, b);
  }
  return total;
}

/** Clip to the inside of a convex face. A foot may span several wall cells. */
function inside(edge: Edge, other: Polygon, spans: Span[]): void {
  let lo = 0, hi = edge.length;
  for (const { a, out } of other.edges) {
    const d = along(edge.a, a, out), slope = dot(edge.direction, out);
    if (Math.abs(slope) < 1e-9) {
      if (d >= -1e-9) return;
    } else if (slope > 0) hi = Math.min(hi, -d / slope);
    else lo = Math.max(lo, -d / slope);
    if (lo >= hi) return;
  }
  spans.push([lo, hi]);
}

function classify(edge: Edge, self: Polygon, nearby: ReturnType<typeof spatialIndex>): number {
  const convex: Span[] = [], contact: Span[] = [], seam: Span[] = [], support: Span[] = [];
  const { a, b, direction, length } = edge, { normal, pipe } = self.face;
  nearby(edge, self, other => {
    const n = other.face.normal, origin = other.face.points[0]!;
    if (Math.abs(along(a, origin, n)) > EPS || Math.abs(along(b, origin, n)) > EPS) return;
    for (const side of other.edges) {
      if (Math.abs(dot(direction, side.direction)) < 0.99) continue;
      const from = sub(side.a, a), to = sub(side.b, a);
      // Test the shorter segment against the longer one's line.
      const offset = length < side.length ? cross(from, side.direction) : cross(from, direction);
      const end = length < side.length ? cross(sub(side.a, b), side.direction) : cross(to, direction);
      if (dot(offset, offset) > EPS * EPS || dot(end, end) > EPS * EPS) continue;
      const u = dot(from, direction), v = dot(to, direction);
      const lo = Math.max(0, Math.min(u, v)), hi = Math.min(length, Math.max(u, v));
      if (hi <= lo) continue;
      // The neighbour extends inward, opposite its outward edge direction.
      const behind = dot(normal, side.out);
      const smooth = dot(normal, n) > SMOOTH || Math.abs(behind) < 1e-9 || (pipe !== undefined && pipe === other.face.pipe);
      (smooth ? seam : behind > 0 ? convex : contact).push([lo, hi]);
    }
    inside(edge, other, support);
  });
  const c = coverage(convex), t = coverage(contact), s = coverage(seam);
  if (Math.max(c, t, s) >= length / 2 - 1e-9) {
    if (s > Math.max(c, t)) return 0;
    return c >= t ? 1 : -1;
  }
  return coverage(support) >= length - Math.min(EPS, length / 2) ? -1 : 0;
}

function channel(n: Vec3, out: Vec3): number {
  const x = Math.abs(n[0]), y = Math.abs(n[1]), z = Math.abs(n[2]);
  const [u, v] = z >= x && z >= y ? [out[0], out[1]] : x >= y ? [out[2], out[1]] : [out[0], out[2]];
  return Math.abs(u) >= Math.abs(v) ? (u > 0 ? 0 : 1) : (v > 0 ? 2 : 3);
}

/** All slots together, in final coordinates. Four floats per corner, in face order. */
export function buildingEdges(faces: readonly Face[]): Float32Array[] {
  const polygons = faces.map(polygon), nearby = spatialIndex(polygons);
  return polygons.map(p => {
    const { points, normal } = p.face, values = new Float32Array(points.length * 4);
    const hits = p.edges.map(edge => ({ edge, sign: classify(edge, p, nearby) })).filter(hit => hit.sign);
    if (hits.length > 4) hits.sort((a, b) => b.edge.length - a.edge.length || b.sign - a.sign);
    let used = 0;
    for (const { edge, sign } of hits) {
      if (used === 15) break;
      let k = channel(normal, edge.out);
      while (used & (1 << k)) k = (k + 1) % 4;
      used |= 1 << k;
      points.forEach((point, i) => {
        const distance = Math.abs(along(point, edge.a, edge.out));
        if (distance > 1e-9) values[4 * i + k] = sign * distance;
      });
    }
    return values;
  });
}
