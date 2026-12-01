import { cross, dot, pointAt, sub, unit } from "./vector.ts";
import type { Vec3 } from "./vector.ts";

export interface ProcMesh {
  positions: Float32Array;
  normals: Float32Array;
  /** Optional linear RGBA, four components per vertex. */
  colors?: Float32Array;
  indices: Uint32Array;
}
export interface MeshBounds { min: Vec3; max: Vec3 }

/** Indexed builder. Missing normals are computed on build; missing colors become white. */
export class MeshBuilder {
  private readonly positions: number[] = [];
  private readonly normals: number[] = [];
  private readonly colors: number[] = [];
  private readonly indices: number[] = [];
  private hasNormals = true;
  private hasColors = false;

  addVertex(position: Vec3, normal?: Vec3, color?: readonly [number, number, number, number]): number {
    const index = this.positions.length / 3;
    this.positions.push(...position);
    this.normals.push(...(normal ?? [0, 0, 0]));
    this.colors.push(...(color ?? [1, 1, 1, 1]));
    this.hasNormals &&= normal !== undefined;
    this.hasColors ||= color !== undefined;
    return index;
  }
  addTriangle(a: number, b: number, c: number): void { this.indices.push(a, b, c); }
  build(): ProcMesh {
    const mesh: ProcMesh = {
      positions: new Float32Array(this.positions), normals: new Float32Array(this.normals),
      indices: new Uint32Array(this.indices),
    };
    if (this.hasColors) mesh.colors = new Float32Array(this.colors);
    if (!this.hasNormals) computeVertexNormals(mesh);
    return mesh;
  }
}

/** Mutates mesh.normals and returns it. Cross products accumulate triangle area weights. */
export function computeVertexNormals(mesh: ProcMesh): Float32Array {
  const sums = new Float64Array(mesh.positions.length);
  for (let i = 0; i + 2 < mesh.indices.length; i += 3) {
    const a = mesh.indices[i]!, b = mesh.indices[i + 1]!, c = mesh.indices[i + 2]!;
    const n = cross(sub(pointAt(mesh.positions, b), pointAt(mesh.positions, a)),
      sub(pointAt(mesh.positions, c), pointAt(mesh.positions, a)));
    for (const index of [a, b, c]) for (let axis = 0; axis < 3; axis++) {
      sums[index * 3 + axis] = sums[index * 3 + axis]! + n[axis]!;
    }
  }
  mesh.normals = new Float32Array(mesh.positions.length);
  for (let i = 0; i < sums.length / 3; i++) mesh.normals.set(unit(pointAt(sums, i)), i * 3);
  return mesh.normals;
}

/** Empty meshes have a zero-sized bound at the origin. */
export function meshBounds(mesh: Pick<ProcMesh, "positions">): MeshBounds {
  const min: Vec3 = [Infinity, Infinity, Infinity], max: Vec3 = [-Infinity, -Infinity, -Infinity];
  if (mesh.positions.length === 0) return { min: [0, 0, 0], max: [0, 0, 0] };
  for (let i = 0; i < mesh.positions.length; i++) {
    const axis = i % 3;
    min[axis] = Math.min(min[axis]!, mesh.positions[i]!);
    max[axis] = Math.max(max[axis]!, mesh.positions[i]!);
  }
  return { min, max };
}

/** First matching vertex wins (including its color). Euclidean epsilon, not quantization.
 * Collapsed triangles are removed; normals are recomputed after welding.
 */
export function weldVertices(mesh: ProcMesh, epsilon: number): ProcMesh {
  const tolerance = Number.isFinite(epsilon) && epsilon > 0 ? epsilon : 0;
  const cells = new Map<string, number[]>(), positions: number[] = [], colors: number[] = [];
  const remap: number[] = [];
  for (let i = 0; i < mesh.positions.length / 3; i++) {
    const p = pointAt(mesh.positions, i);
    const cell = tolerance > 0 ? p.map(v => Math.floor(v / tolerance)) : p;
    let match: number | undefined;
    const radius = tolerance > 0 ? 1 : 0;
    for (let x = -radius; x <= radius; x++) for (let y = -radius; y <= radius; y++) {
      for (let z = -radius; z <= radius; z++) {
        const candidates = cells.get(`${cell[0]! + x},${cell[1]! + y},${cell[2]! + z}`) ?? [];
        for (const index of candidates) {
          if (Math.hypot(...sub(p, pointAt(positions, index))) <= tolerance && (match === undefined || index < match)) match = index;
        }
      }
    }
    if (match === undefined) {
      match = positions.length / 3;
      positions.push(...p);
      if (mesh.colors) colors.push(...mesh.colors.slice(i * 4, i * 4 + 4));
      const key = cell.join(",");
      const bucket = cells.get(key) ?? [];
      bucket.push(match); cells.set(key, bucket);
    }
    remap.push(match);
  }
  const indices: number[] = [];
  for (let i = 0; i < mesh.indices.length; i += 3) {
    const a = remap[mesh.indices[i]!]!, b = remap[mesh.indices[i + 1]!]!, c = remap[mesh.indices[i + 2]!]!;
    if (a !== b && b !== c && c !== a) indices.push(a, b, c);
  }
  const result: ProcMesh = { positions: new Float32Array(positions), normals: new Float32Array(positions.length), indices: new Uint32Array(indices) };
  if (mesh.colors) result.colors = new Float32Array(colors);
  computeVertexNormals(result);
  return result;
}

export function validateMesh(mesh: ProcMesh): string[] {
  const problems: string[] = [], vertices = mesh.positions.length / 3;
  if (!Number.isInteger(vertices)) problems.push("positions length is not a multiple of 3");
  if (mesh.normals.length !== mesh.positions.length) problems.push("normal count differs from vertex count");
  if (mesh.colors && mesh.colors.length !== vertices * 4) problems.push("color count differs from vertex count");
  if (mesh.indices.length % 3) problems.push("indices length is not a multiple of 3");
  for (const [name, values] of [["positions", mesh.positions], ["normals", mesh.normals], ["colors", mesh.colors]] as const) {
    if (values?.some(value => !Number.isFinite(value))) problems.push(`${name} contains NaN or Infinity`);
  }
  const badIndex = mesh.indices.some(index => index >= vertices);
  if (badIndex) problems.push("index out of range");
  let degenerate = 0, nonUnit = 0;
  for (let i = 0; i < mesh.normals.length / 3; i++) {
    if (Math.abs(Math.hypot(...pointAt(mesh.normals, i)) - 1) > 1e-3) nonUnit++;
  }
  if (!badIndex) for (let i = 0; i + 2 < mesh.indices.length; i += 3) {
    const a = pointAt(mesh.positions, mesh.indices[i]!);
    const b = pointAt(mesh.positions, mesh.indices[i + 1]!);
    const c = pointAt(mesh.positions, mesh.indices[i + 2]!);
    const ab = sub(b, a), ac = sub(c, a);
    const lengthProduct = Math.hypot(...ab) * Math.hypot(...ac);
    if (lengthProduct === 0 || Math.hypot(...cross(ab, ac)) <= lengthProduct * 1e-10) degenerate++;
  }
  if (degenerate) problems.push(`degenerate triangles: ${degenerate}`);
  if (nonUnit) problems.push(`non-unit normals: ${nonUnit}`);
  return problems;
}

/** Split indexed vertices at hard edges. Only triangles sharing an edge can
 * join a smoothing group, and their unnormalized cross products weight normals by area.
 */
export function splitNormalsByAngle(mesh: ProcMesh, degrees: number): ProcMesh {
  if (degrees >= 180) {
    const result = { ...mesh };
    computeVertexNormals(result);
    return result;
  }

  const { indices } = mesh;
  const threshold = Math.cos(Math.max(0, degrees) * Math.PI / 180);
  const parent = Uint32Array.from(indices, (_, corner) => corner);
  const root = (corner: number): number => {
    while (parent[corner] !== corner) {
      parent[corner] = parent[parent[corner]!]!;
      corner = parent[corner]!;
    }
    return corner;
  };
  const areas: Vec3[] = [], faceNormals: Vec3[] = [];
  const edges = new Map<string, [number, number][]>();
  for (let i = 0; i < indices.length; i += 3) {
    const a = pointAt(mesh.positions, indices[i]!);
    const area = cross(sub(pointAt(mesh.positions, indices[i + 1]!), a), sub(pointAt(mesh.positions, indices[i + 2]!), a));
    const normal = unit(area);
    areas.push(area);
    faceNormals.push(normal);
    for (let j = 0; j < 3; j++) {
      let from = i + j, to = i + (j + 1) % 3;
      if (indices[from]! > indices[to]!) [from, to] = [to, from];
      const key = `${indices[from]},${indices[to]}`;
      const adjacent = edges.get(key) ?? [];
      for (const [otherFrom, otherTo] of adjacent) {
        if (dot(normal, faceNormals[Math.floor(otherFrom / 3)]!) >= threshold - 1e-12) {
          parent[root(from)] = root(otherFrom);
          parent[root(to)] = root(otherTo);
        }
      }
      adjacent.push([from, to]);
      edges.set(key, adjacent);
    }
  }

  const positions = Array.from(mesh.positions);
  const colors = mesh.colors && Array.from(mesh.colors);
  const sums: Vec3[] = Array.from({ length: positions.length / 3 }, () => [0, 0, 0]);
  const used = new Set<number>(), groups = new Map<number, number>();
  const split = indices.map((original, corner) => {
    const group = root(corner);
    let vertex = groups.get(group);
    if (vertex === undefined) {
      vertex = original;
      if (used.has(original)) {
        vertex = sums.length;
        positions.push(...pointAt(mesh.positions, original));
        if (mesh.colors && colors) colors.push(...mesh.colors.subarray(original * 4, original * 4 + 4));
        sums.push([0, 0, 0]);
      }
      used.add(original);
      groups.set(group, vertex);
    }
    const sum = sums[vertex]!, area = areas[Math.floor(corner / 3)]!;
    for (let axis = 0; axis < 3; axis++) sum[axis] = sum[axis]! + area[axis]!;
    return vertex;
  });
  const result: ProcMesh = {
    positions: Float32Array.from(positions),
    normals: Float32Array.from(sums.flatMap(unit)),
    indices: split,
  };
  if (colors) result.colors = Float32Array.from(colors);
  return result;
}
