import type { Vec3 } from "../vector.ts";
import type { LinePoint, StructureMaterial, StructureMesh, StructurePart } from "./structureMesh.ts";

export function mix(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

// Random access: a clipped run must not restart a random stream.
export function variation(seed: number, index: number): number {
  let n = Math.imul(seed ^ index, 0x45d9f3b);
  n = Math.imul(n ^ (n >>> 16), 0x45d9f3b);
  return ((n ^ (n >>> 16)) >>> 0) / 4294967296;
}

export function sample(line: readonly LinePoint[], distance: number, heights?: readonly number[]) {
  let lo = 0, hi = line.length - 1;
  while (hi - lo > 1) {
    const mid = (lo + hi) >> 1;
    if (line[mid]!.distance < distance) lo = mid;
    else hi = mid;
  }
  const a = line[lo]!, b = line[hi]!;
  const t = (distance - a.distance) / (b.distance - a.distance);
  const x = mix(a.out[0], b.out[0], t), z = mix(a.out[1], b.out[1], t);
  const length = Math.hypot(x, z) || 1;
  const position: Vec3 = [mix(a.position[0], b.position[0], t), mix(a.position[1], b.position[1], t),
    mix(a.position[2], b.position[2], t)];
  const out: LinePoint["out"] = [x / length, z / length];
  return { position, out, distance, height: heights ? mix(heights[lo]!, heights[hi]!, t) : 0 };
}

export function reversed(line: readonly LinePoint[]): boolean {
  const a = line[0]!, b = line[1]!;
  return (b.position[2] - a.position[2]) * a.out[0] < (b.position[0] - a.position[0]) * a.out[1];
}

// Local X points out, local Z follows the right-handed frame. Heights are absolute.
export function at(p: Pick<LinePoint, "position" | "out">, x: number, y: number, z = 0): Vec3 {
  return [p.position[0] + x * p.out[0] - z * p.out[1], y, p.position[2] + x * p.out[1] + z * p.out[0]];
}

export function length(a: Vec3, b: Vec3): number {
  return Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
}

function grow<T extends Float32Array | Uint32Array>(array: T): T {
  const result = new (array.constructor as new (size: number) => T)(array.length * 2);
  result.set(array);
  return result;
}

// Keep sharp edges, but share the two triangles of a panel. Reserve long runs up front.
export class Surface {
  private data: StructurePart;
  private vertices = 0;
  private count = 0;

  constructor(material: StructureMaterial, panels = 32) {
    const n = Math.max(4, Math.ceil(panels));
    this.data = {
      material, positions: new Float32Array(n * 12), normals: new Float32Array(n * 12),
      uvs: new Float32Array(n * 8), groundBlend: new Float32Array(n * 4), indices: new Uint32Array(n * 6),
    };
  }

  // a -> b is U, a -> d is V. For a triangle repeat c as d.
  panel(a: Vec3, b: Vec3, c: Vec3, d: Vec3, flip = false, u = 0, end = u + length(a, b),
    v = 0, top = v + length(a, d), blend = 0, upper = 0, heightUV = false, grain = false,
    endTop = top): void {
    const data = this.data;
    const i = this.vertices;
    if (i + 4 > data.groundBlend.length || this.count + 6 > data.indices.length) {
      data.positions = grow(data.positions);
      data.normals = grow(data.normals);
      data.uvs = grow(data.uvs);
      data.groundBlend = grow(data.groundBlend);
      data.indices = grow(data.indices);
    }
    const { positions, normals, uvs, groundBlend, indices } = data;
    const x = c[0] - a[0], y = c[1] - a[1], z = c[2] - a[2];
    const dx = d[0] - b[0], dy = d[1] - b[1], dz = d[2] - b[2];
    const nx = y * dz - z * dy, ny = z * dx - x * dz, nz = x * dy - y * dx;
    const scale = (flip ? -1 : 1) / Math.sqrt(nx * nx + ny * ny + nz * nz);
    const size = c === d ? 3 : 4;
    for (let k = 0; k < size; k++) {
      const p = k === 0 ? a : k === 1 ? b : k === 2 ? c : d;
      const j = i + k;
      positions[j * 3] = p[0];
      positions[j * 3 + 1] = p[1];
      positions[j * 3 + 2] = p[2];
      normals[j * 3] = nx * scale;
      normals[j * 3 + 1] = ny * scale;
      normals[j * 3 + 2] = nz * scale;
      uvs[j * 2 + (grain ? 1 : 0)] = k === 1 || k === 2 ? end : u;
      uvs[j * 2 + (grain ? 0 : 1)] = heightUV ? p[1] : k < 2 ? v : k === 2 ? endTop : top;
      groundBlend[j] = k < 2 ? blend : upper;
    }
    indices[this.count++] = i;
    indices[this.count++] = flip ? i + 2 : i + 1;
    indices[this.count++] = flip ? i + 1 : i + 2;
    if (size === 4) {
      indices[this.count++] = i;
      indices[this.count++] = flip ? i + 3 : i + 2;
      indices[this.count++] = flip ? i + 2 : i + 3;
    }
    this.vertices += size;
  }

  /** Override flat shading with two section normals along each edge of the last panel. */
  shade(a: Vec3, b: Vec3, c: Vec3, d: Vec3): void {
    const offset = (this.vertices - 4) * 3;
    const normals = this.data.normals;
    normals.set(a, offset);
    normals.set(b, offset + 3);
    normals.set(c, offset + 6);
    normals.set(d, offset + 9);
  }

  finish(): StructurePart {
    const { material, positions, normals, uvs, groundBlend, indices } = this.data;
    const n = this.vertices;
    return { material, positions: positions.subarray(0, n * 3), normals: normals.subarray(0, n * 3),
      uvs: uvs.subarray(0, n * 2), groundBlend: groundBlend.subarray(0, n), indices: indices.subarray(0, this.count) };
  }
}

export type Ring = [Vec3, Vec3, Vec3, Vec3];

// Clockwise XY cross sections, from low front to high front to high back to low back.
export function box(surface: Surface, a: Ring, b: Ring, flip = false, start = true, end = true,
  distance = 0, until = distance + length(a[0], b[0]), grain = false, blend = 0): void {
  for (let i = 0; i < 4; i++) {
    const j = (i + 1) % 4;
    surface.panel(a[i]!, b[i]!, b[j]!, a[j]!, flip, distance, until, 0, length(a[i]!, a[j]!), blend, blend, false, grain);
  }
  if (start) surface.panel(...a, flip);
  if (end) surface.panel(...b, !flip);
}

/** `faces`: every how manieth of the ring's four sides, from the first. */
export function solid(mesh: StructureMesh, a: Ring, b: Ring, flip = false, start = true, end = true, faces: 1 | 2 | 4 = 1): void {
  const { points, indices } = mesh.collision;
  const base = points.length / 3;
  for (const ring of [a, b]) for (const p of ring) points.push(p[0], p[1], p[2]);
  function face(i: number, j: number, k: number, l: number): void {
    if (flip) indices.push(base + i, base + k, base + j, base + i, base + l, base + k);
    else indices.push(base + i, base + j, base + k, base + i, base + k, base + l);
  }
  for (let i = 0; i < 4; i += faces) {
    const j = (i + 1) % 4;
    face(i, i + 4, j + 4, j);
  }
  if (start) face(0, 1, 2, 3);
  if (end) face(4, 7, 6, 5);
}

export function emptyMesh(): StructureMesh {
  return { parts: [], collision: { points: [], indices: [] } };
}
