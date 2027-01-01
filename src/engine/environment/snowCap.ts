// The snow that lies on a static model (KAR-04): a shell over its upward faces, which the renderer lifts by the local
// snow depth (render/materials/snowCap.ts). The model itself is never deformed: raising a box's top corners would
// stretch its sides, and a big floor has no corner under the roof that keeps part of it dry.
//
// - Faces are chosen and measured at the size they are placed at. Long edges are split, so the depth can end under a
//   roof's edge; an edge is split by its own length alone, so neighbours stay closed.
// - Where the shell ends it gets a skirt down to the model, rounded by `SNOW_CAP_RINGS`.
// - Snow piles no higher than its footing is wide (`limit`): a fence rail holds a few centimetres, a roof all of it.

import { SNOW_DRIFT_DEPTH_SHARE } from "./snowSurface.ts";

type Vec3 = readonly [number, number, number];

export interface SnowCapPart {
  readonly positions: ArrayLike<number>;
  readonly indices: ArrayLike<number> | null;
  /** Column-major matrix into the template's space. */
  readonly local: ArrayLike<number>;
  /** The material's `snowAccept`. */
  readonly accept: number;
}

export interface SnowCapPlacement {
  /** Size of the placement along the template's axes, positive. */
  readonly scale: Vec3;
  /** World up in the template's turned axes, unit. */
  readonly up: Vec3;
  /** The placement mirrors the template: its triangles are wound the other way. */
  readonly mirrored: boolean;
}

export interface SnowCapMesh {
  /** `SNOW_CAP_STRIDE` floats a vertex: position (template space), normal, outward xyz + ring, accept, limit. */
  readonly vertices: Float32Array;
  readonly indices: Uint32Array;
}

export const SNOW_CAP_STRIDE = 12;
/** The skirt's rings: its foot, then from the upright side (`SNOW_CAP_SIDE`) round the edge's arc to the top itself. */
export const SNOW_CAP_SIDE = 0.25;
export const SNOW_CAP_RINGS = [0, SNOW_CAP_SIDE, 0.5, 0.75, 1] as const;
/** Steeper faces (cosine to up, about 66 degrees) hold no snow whatever the World Environment's slopes say. */
const UP_MIN = 0.4;
/** Metres an edge may have before it is split; grows where the area asks for more than `MAX_TRIANGLES`. */
const EDGE = 0.5;
const MAX_TRIANGLES = 12_000;
/** The deepest pile over 1 m² of square footing is 0.75 m; a long strip holds 1.5 times its width. */
const LIMIT_SHARE = 3;
/** Footings that hold less (m), or are smaller (m²), get no shell. */
const LIMIT_MIN = 0.03;
const AREA_MIN = 0.01;
/** A footing that holds less than this (m), a sill or a beam, has a plain slanted edge: a house has hundreds of them. */
const PLAIN_BELOW = 0.15;
const WELD = 1e-3;

/** Snow on models grows no deeper than this (m), its drifts' crests included; the ground's goes on to `snowMaxDepth`. */
export const SNOW_CAP_MAX_DEPTH = 0.3;
/** Share of the ground's snow a model carries. Scaled rather than cut off, so deep snow keeps its drifts. */
export const snowCapShare = (depth: number): number => Math.min(1, SNOW_CAP_MAX_DEPTH / (Math.max(depth, 1e-3) * (1 + SNOW_DRIFT_DEPTH_SHARE)));

/** The deepest pile a footing of this area and outline holds. */
export function snowCapLimit(area: number, perimeter: number): number {
  return perimeter > 0 ? (LIMIT_SHARE * area) / perimeter : Infinity;
}

/** How far behind an edge the snow's roundness reaches (m); a long footing is two thirds of `limit` wide. */
export const SNOW_CAP_REACH = 0.36;
export const snowCapReach = (limit: number): number => Math.min(limit / 3, SNOW_CAP_REACH);

/** One number for three whole ones; apart by less than 131,072 they never collide. */
const cellKey = (a: number, b: number, c: number): number => ((a & 0x1ffff) * 0x20000 + (b & 0x1ffff)) * 0x20000 + (c & 0x1ffff);

/** The border edges (index of their first point) that may lie within `SNOW_CAP_REACH` of a point. */
function edgesNear(border: readonly number[], x: readonly number[], y: readonly number[], z: readonly number[]): (px: number, py: number, pz: number) => Iterable<number> {
  const cells = new Map<number, number[]>();
  const cell = (v: number): number => Math.floor(v / EDGE);
  for (let i = 0; i < border.length; i += 2) {
    const a = border[i]!, b = border[i + 1]!;
    const span = (v: readonly number[]): [number, number] => [cell(Math.min(v[a]!, v[b]!) - SNOW_CAP_REACH), cell(Math.max(v[a]!, v[b]!) + SNOW_CAP_REACH)];
    const [x0, x1] = span(x), [y0, y1] = span(y), [z0, z1] = span(z);
    for (let cx = x0; cx <= x1; cx += 1) for (let cy = y0; cy <= y1; cy += 1) for (let cz = z0; cz <= z1; cz += 1) {
      const key = cellKey(cx, cy, cz), held = cells.get(key);
      if (held) held.push(i); else cells.set(key, [i]);
    }
  }
  return (px, py, pz) => cells.get(cellKey(cell(px), cell(py), cell(pz))) ?? [];
}

const pairKey = (a: number, b: number): number => a * 0x4000000 + b;

/** The shell over `parts` as placed; null when nothing on it faces up. */
export function buildSnowCap(parts: readonly SnowCapPart[], { scale, up, mirrored }: SnowCapPlacement): SnowCapMesh | null {
  const x: number[] = [], y: number[] = [], z: number[] = [], accepts: number[] = [];
  const weldedBy = new Map<number, Map<number, number>>();
  const vertex = (px: number, py: number, pz: number, accept: number): number => {
    let welded = weldedBy.get(accept);
    if (!welded) weldedBy.set(accept, (welded = new Map()));
    const key = cellKey(Math.round(px / WELD), Math.round(py / WELD), Math.round(pz / WELD));
    const known = welded.get(key);
    if (known !== undefined) return known;
    welded.set(key, x.length);
    x.push(px); y.push(py); z.push(pz);
    return accepts.push(accept) - 1;
  };

  let triangles: number[] = [];
  let total = 0;
  for (const { positions, indices, local: m, accept } of parts) {
    if (accept <= 0) continue;
    const flip = m[0]! * (m[5]! * m[10]! - m[6]! * m[9]!) - m[4]! * (m[1]! * m[10]! - m[2]! * m[9]!) + m[8]! * (m[1]! * m[6]! - m[2]! * m[5]!) < 0;
    const corner = (at: number): [number, number, number] => {
      const i = (indices ? indices[at]! : at) * 3, a = positions[i]!, b = positions[i + 1]!, c = positions[i + 2]!;
      return [
        (m[0]! * a + m[4]! * b + m[8]! * c + m[12]!) * scale[0],
        (m[1]! * a + m[5]! * b + m[9]! * c + m[13]!) * scale[1],
        (m[2]! * a + m[6]! * b + m[10]! * c + m[14]!) * scale[2],
      ];
    };
    const count = indices?.length ?? positions.length / 3;
    for (let i = 0; i + 2 < count; i += 3) {
      const a = corner(i), b = corner(flip ? i + 2 : i + 1), c = corner(flip ? i + 1 : i + 2);
      const e: Vec3 = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], f: Vec3 = [c[0] - a[0], c[1] - a[1], c[2] - a[2]];
      const nx = e[1] * f[2] - e[2] * f[1], ny = e[2] * f[0] - e[0] * f[2], nz = e[0] * f[1] - e[1] * f[0];
      const length = Math.hypot(nx, ny, nz);
      if (!(length > 1e-9) || (nx * up[0] + ny * up[1] + nz * up[2]) / length < UP_MIN) continue;
      const ia = vertex(...a, accept), ib = vertex(...b, accept), ic = vertex(...c, accept);
      if (ia === ib || ib === ic || ic === ia) continue;
      triangles.push(ia, ib, ic);
      total += length / 2;
    }
  }
  if (triangles.length === 0) return null;

  // Halves, thirds or quarters of a triangle by which of its edges are long: the same choice on both sides of an edge.
  const edge = Math.max(EDGE, Math.sqrt((total * 3) / MAX_TRIANGLES));
  for (let split = true; split;) {
    split = false;
    const middles = new Map<number, number>();
    const middle = (a: number, b: number): number => {
      if (Math.hypot(x[a]! - x[b]!, y[a]! - y[b]!, z[a]! - z[b]!) <= edge) return -1;
      const key = a < b ? pairKey(a, b) : pairKey(b, a);
      let at = middles.get(key);
      if (at === undefined) {
        at = x.length;
        x.push((x[a]! + x[b]!) / 2); y.push((y[a]! + y[b]!) / 2); z.push((z[a]! + z[b]!) / 2);
        accepts.push(accepts[a]!);
        middles.set(key, at);
      }
      split = true;
      return at;
    };
    const next: number[] = [];
    for (let i = 0; i < triangles.length; i += 3) {
      let a = triangles[i]!, b = triangles[i + 1]!, c = triangles[i + 2]!;
      let ab = middle(a, b), bc = middle(b, c), ca = middle(c, a);
      const cuts = Number(ab >= 0) + Number(bc >= 0) + Number(ca >= 0);
      if (cuts === 0) next.push(a, b, c);
      else if (cuts === 3) next.push(a, ab, ca, ab, b, bc, ca, bc, c, ab, bc, ca);
      else {
        // Turned until `ab` is cut, and `ca` is not.
        while (ab < 0 || ca >= 0) [a, b, c, ab, bc, ca] = [b, c, a, bc, ca, ab];
        if (cuts === 1) next.push(a, ab, c, ab, b, c);
        else next.push(ab, b, bc, a, ab, bc, a, bc, c);
      }
    }
    triangles = next;
  }

  // Islands: what each one is wide enough to hold.
  const island = Array.from(x, (_, i) => i);
  const root = (i: number): number => {
    while (island[i] !== i) i = island[i] = island[island[i]!]!;
    return i;
  };
  const directed = new Set<number>();
  for (let i = 0; i < triangles.length; i += 3) {
    const [a, b, c] = [triangles[i]!, triangles[i + 1]!, triangles[i + 2]!];
    island[root(a)] = root(b);
    island[root(b)] = root(c);
    directed.add(pairKey(a, b)).add(pairKey(b, c)).add(pairKey(c, a));
  }
  const area = new Float64Array(x.length), perimeter = new Float64Array(x.length);
  const normals = new Float64Array(x.length * 3);
  for (let i = 0; i < triangles.length; i += 3) {
    const [a, b, c] = [triangles[i]!, triangles[i + 1]!, triangles[i + 2]!];
    const ex = x[b]! - x[a]!, ey = y[b]! - y[a]!, ez = z[b]! - z[a]!, fx = x[c]! - x[a]!, fy = y[c]! - y[a]!, fz = z[c]! - z[a]!;
    const n = [ey * fz - ez * fy, ez * fx - ex * fz, ex * fy - ey * fx];
    area[root(a)]! += Math.hypot(...n) / 2;
    for (const at of [a, b, c]) for (let k = 0; k < 3; k += 1) normals[at * 3 + k]! += n[k]!;
  }
  const border: number[] = [];
  for (let i = 0; i < triangles.length; i += 1) {
    const a = triangles[i]!, b = triangles[i % 3 === 2 ? i - 2 : i + 1]!;
    if (directed.has(pairKey(b, a))) continue;
    border.push(a, b);
    perimeter[root(a)]! += Math.hypot(x[a]! - x[b]!, y[a]! - y[b]!, z[a]! - z[b]!);
  }
  const limitOf = (i: number): number => {
    const own = root(i), limit = snowCapLimit(area[own]!, perimeter[own]!);
    return area[own]! >= AREA_MIN && limit >= LIMIT_MIN ? Math.min(limit, 1e3) : 0;
  };

  // Which way is out, along the ground: whole at the edge, less and less up to `snowCapReach` behind it. What the edge
  // draws back by, the points close behind it draw back too, or the edge would fold over them. Near a corner both sides count.
  const out = new Float64Array(x.length * 3);
  const nearby = edgesNear(border, x, y, z);
  const found: { share: number; o: Vec3 }[] = [];
  for (let i = 0; i < x.length; i += 1) {
    const reach = snowCapReach(limitOf(i));
    if (reach <= 0) continue;
    found.length = 0;
    for (const at of nearby(x[i]!, y[i]!, z[i]!)) {
      const a = border[at]!, b = border[at + 1]!;
      if (root(a) !== root(i)) continue;
      const dx = x[b]! - x[a]!, dy = y[b]! - y[a]!, dz = z[b]! - z[a]!, px = x[i]! - x[a]!, py = y[i]! - y[a]!, pz = z[i]! - z[a]!;
      const o: Vec3 = [dy * up[2] - dz * up[1], dz * up[0] - dx * up[2], dx * up[1] - dy * up[0]], length = Math.hypot(...o);
      if (length <= 1e-9) continue;
      const t = Math.min(1, Math.max(0, (px * dx + py * dy + pz * dz) / (dx * dx + dy * dy + dz * dz)));
      const share = 1 - Math.hypot(px - dx * t, py - dy * t, pz - dz * t) / reach;
      if (share > 0) found.push({ share, o: [o[0] / length, o[1] / length, o[2] / length] });
    }
    found.sort((a, b) => b.share - a.share);
    let ox = 0, oy = 0, oz = 0;
    for (const { share, o } of found) {
      const more = share - (ox * o[0] + oy * o[1] + oz * o[2]);
      if (more > 0) { ox += o[0] * more; oy += o[1] * more; oz += o[2] * more; }
    }
    const by = Math.min(1, 1.5 / (Math.hypot(ox, oy, oz) || 1));
    out[i * 3] = ox * by; out[i * 3 + 1] = oy * by; out[i * 3 + 2] = oz * by;
  }

  const vertices: number[] = [], indices: number[] = [];
  const placed = new Map<number, number>();
  /** Vertex `at` on ring `ring` of the skirt; the last ring is the top's own vertex. */
  const place = (at: number, ring: number): number => {
    const key = at * SNOW_CAP_RINGS.length + ring;
    const known = placed.get(key);
    if (known !== undefined) return known;
    const length = Math.hypot(normals[at * 3]!, normals[at * 3 + 1]!, normals[at * 3 + 2]!) || 1;
    placed.set(key, vertices.length / SNOW_CAP_STRIDE);
    vertices.push(
      x[at]! / scale[0], y[at]! / scale[1], z[at]! / scale[2],
      normals[at * 3]! / length, normals[at * 3 + 1]! / length, normals[at * 3 + 2]! / length,
      out[at * 3]!, out[at * 3 + 1]!, out[at * 3 + 2]!, SNOW_CAP_RINGS[ring]!,
      accepts[at]!, limitOf(at),
    );
    return vertices.length / SNOW_CAP_STRIDE - 1;
  };
  const push = (a: number, b: number, c: number): void => { indices.push(a, mirrored ? c : b, mirrored ? b : c); };
  const top = SNOW_CAP_RINGS.length - 1;
  for (let i = 0; i < triangles.length; i += 3) {
    if (limitOf(triangles[i]!) > 0) push(place(triangles[i]!, top), place(triangles[i + 1]!, top), place(triangles[i + 2]!, top));
  }
  for (let i = 0; i < border.length; i += 2) {
    const a = border[i]!, b = border[i + 1]!;
    if (limitOf(a) === 0) continue;
    const plain = limitOf(a) < PLAIN_BELOW;
    for (let ring = 0; ring < top;) {
      const next = plain && ring === 1 ? top : ring + 1;
      push(place(a, ring), place(b, ring), place(b, next));
      push(place(a, ring), place(b, next), place(a, next));
      ring = next;
    }
  }
  return indices.length > 0 ? { vertices: new Float32Array(vertices), indices: new Uint32Array(indices) } : null;
}

/** World up in the turned axes of a placement matrix (column-major), its size and whether it mirrors. */
export function snowCapPlacement(m: ArrayLike<number>): SnowCapPlacement {
  const size = [0, 4, 8].map((c) => Math.hypot(m[c]!, m[c + 1]!, m[c + 2]!) || 1e-6) as [number, number, number];
  const det = m[0]! * (m[5]! * m[10]! - m[6]! * m[9]!) - m[4]! * (m[1]! * m[10]! - m[2]! * m[9]!) + m[8]! * (m[1]! * m[6]! - m[2]! * m[5]!);
  return { scale: size, up: [m[1]! / size[0], m[5]! / size[1], m[9]! / size[2]], mirrored: det < 0 };
}

const snap = (value: number, step: number): number => Math.round(value / step) * step + 0;

/** Placements alike enough to share a shell: sizes by quarter octaves, tilts by about 15 degrees. */
export function sharedSnowCapPlacement({ scale, up, mirrored }: SnowCapPlacement): SnowCapPlacement & { readonly key: string } {
  const size = scale.map((s) => 2 ** snap(Math.log2(s), 0.25)) as [number, number, number];
  const tilt = up.map((u) => snap(u, 0.25)) as [number, number, number];
  const length = Math.hypot(...tilt) || 1;
  return {
    scale: size, up: [tilt[0] / length, tilt[1] / length, tilt[2] / length], mirrored,
    key: `${size.map((s) => s.toFixed(4)).join()}|${tilt.join()}|${mirrored ? 1 : 0}`,
  };
}
