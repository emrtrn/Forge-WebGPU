// What the adapter makes of a TreeGen rock beyond the generator's own shape
// (treegenOutputs.ts): the geology formations' pivot and columns standing in a
// cluster.

import { isJsonObject } from "../../src/core/index.ts";
import type { GlbPrimitive } from "../../src/engine/procgen/glb.ts";
import { stableHex } from "../../src/engine/forgeImport/ids.ts";

type RockLods = readonly { readonly factor: number; readonly primitives: GlbPrimitive[] }[];

/**
 * The geology formations' pivot: the +Z face's top centre, with the body below and behind it. The height is the mean of the
 * rock's uneven top, so it stands level with the ground behind. LOD 0 measures for every level.
 */
export function originAtTopFront(lods: RockLods): void {
  let low = Infinity, high = -Infinity, front = -Infinity, total = 0, count = 0;
  const meshes = lods[0]!.primitives.map(({ mesh }) => mesh);
  for (const { positions } of meshes) for (let i = 0; i < positions.length; i += 3) {
    low = Math.min(low, positions[i + 1]!);
    high = Math.max(high, positions[i + 1]!);
    front = Math.max(front, positions[i + 2]!);
  }
  for (const { positions, normals } of meshes) for (let i = 0; i < positions.length; i += 3) {
    if (normals[i + 1]! < 0.7 || positions[i + 1]! < (low + high) / 2) continue;
    total += positions[i + 1]!;
    count += 1;
  }
  const top = count ? total / count : high;
  for (const { primitives } of lods) for (const { mesh } of primitives) {
    const positions = mesh.positions as Float32Array;
    for (let i = 0; i < positions.length; i += 3) {
      positions[i + 1]! -= top;
      positions[i + 2]! -= front;
    }
  }
}

/** Columns packed side by side into a block of `size` metres, `pitch` apart: columnar basalt stands like this, never alone. */
export interface RockCluster { readonly size: readonly [number, number, number]; readonly pitch: number }

export function readRockCluster(value: unknown): RockCluster | null {
  if (value === undefined) return null;
  const size = isJsonObject(value) ? value.size : null, pitch = isJsonObject(value) ? value.pitch : null;
  const metres = (n: unknown): n is number => typeof n === "number" && n >= 0.1 && n <= 64;
  if (!Array.isArray(size) || size.length !== 3 || !size.every(metres) || !metres(pitch) || Math.max(Number(size[0]), Number(size[2])) / pitch > 24) {
    throw new Error("TreeGen cluster needs a size of three metres and a pitch, at most 24 columns a side.");
  }
  return { size: [size[0]!, size[1]!, size[2]!], pitch };
}

interface Column { readonly at: readonly [number, number, number]; readonly turn: number; readonly width: number }

/**
 * The pieces of a cluster: a honeycomb of columns, the back ones standing highest, each a stack of the rock's own height from
 * its top down. A joint is hidden where the columns before it stand higher, so only the ones that show are kept.
 */
export function clusterColumns({ size: [width, height, depth], pitch }: RockCluster, segment: number, seed: number): Column[] {
  const random = (key: string): number => Number.parseInt(stableHex(`cluster/${seed}/${key}`).slice(0, 8), 16) / 4294967296;
  const row = pitch * Math.sqrt(3) / 2, rows = Math.max(1, Math.round(depth / row)), across = Math.max(1, Math.round(width / pitch));
  const tops = new Map<string, number>();
  for (let r = 0; r < rows; r += 1) for (let c = 0; c < across - (r % 2); c += 1) {
    const side = Math.abs((c + (r % 2) / 2) / Math.max(1, across - 1) * 2 - 1);
    // Corners fall away; the front rows step down, unevenly along the face.
    if (side > 0.8 && random(`corner/${r}/${c}`) < 0.35) continue;
    const step = (1 - r / Math.max(1, rows - 1)) * (0.1 + 0.3 * random(`run/${Math.floor(c / 2)}`));
    tops.set(`${r}/${c}`, height * (1 - Math.min(0.75, step + 0.12 * side + 0.12 * random(`top/${r}/${c}`))));
  }
  const columns: Column[] = [];
  for (const [key, top] of tops) {
    const [r, c] = key.split("/").map(Number) as [number, number];
    const around = [[0, -1], [0, 1], [-1, -(1 - r % 2)], [-1, r % 2]].map(([dr, dc]) => tops.get(`${r + dr!}/${c + dc!}`) ?? 0);
    const cover = Math.min(...around);
    for (let y = top - segment, joint = 0; ; y -= segment * 0.97, joint += 1) {
      const base = Math.max(y, -segment * 0.4);
      columns.push({
        at: [(c + (r % 2) / 2 - (across - 1) / 2) * pitch + (random(`x/${key}`) - 0.5) * 0.08 * pitch, base,
          (r - (rows - 1) / 2) * -row + (random(`z/${key}`) - 0.5) * 0.08 * pitch],
        turn: Math.floor(random(`turn/${key}/${joint}`) * 6) * Math.PI / 3 + (random(`skew/${key}/${joint}`) - 0.5) * 0.12,
        width: 0.97 + 0.08 * random(`width/${key}/${joint}`),
      });
      if (y <= 0 || y < cover) break;
    }
  }
  return columns;
}

/** Every level of a column as the cluster's, one mesh a level. */
export function clusterRock(lods: RockLods, cluster: RockCluster, seed: number): { factor: number; primitives: GlbPrimitive[] }[] {
  let segment = 0;
  for (const { mesh } of lods[0]!.primitives) for (let i = 1; i < mesh.positions.length; i += 3) segment = Math.max(segment, mesh.positions[i]!);
  const columns = clusterColumns(cluster, segment, seed);
  return lods.map(({ factor, primitives }) => ({
    factor,
    primitives: primitives.map((part) => {
      const { positions, normals, colors, indices } = part.mesh, vertices = positions.length / 3, times = columns.length;
      const tiled = <T extends Float32Array>(source: ArrayLike<number>, make: (length: number) => T): T => {
        const out = make(source.length * times);
        for (let i = 0; i < times; i += 1) out.set(source, i * source.length);
        return out;
      };
      const floats = (length: number): Float32Array => new Float32Array(length);
      const at = tiled(positions, floats), normal = tiled(normals, floats), index = new Uint32Array(indices.length * times);
      columns.forEach(({ at: [x, y, z], turn, width }, column) => {
        const cos = Math.cos(turn), sin = Math.sin(turn), first = column * vertices;
        for (let v = first; v < first + vertices; v += 1) {
          const px = at[v * 3]! * width, pz = at[v * 3 + 2]! * width, nx = normal[v * 3]!, nz = normal[v * 3 + 2]!;
          at[v * 3] = px * cos + pz * sin + x;
          at[v * 3 + 1]! += y;
          at[v * 3 + 2] = pz * cos - px * sin + z;
          normal[v * 3] = nx * cos + nz * sin;
          normal[v * 3 + 2] = nz * cos - nx * sin;
        }
        for (let i = 0; i < indices.length; i += 1) index[column * indices.length + i] = indices[i]! + first;
      });
      return {
        ...part,
        mesh: { ...part.mesh, positions: at, normals: normal, indices: index, ...(colors ? { colors: tiled(colors, floats) } : {}) },
        ...(part.uvs ? { uvs: tiled(part.uvs, floats) } : {}),
      };
    }),
  }));
}
