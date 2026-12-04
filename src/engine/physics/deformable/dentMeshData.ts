// Plan phase 8g, the dent mesh writer's math.
import { cross, dot } from "../../math/affine.ts";
import type { DentSurface } from "./impactDeform.ts";

/** Mesh vertex space → dent space: the node transform to the model root, then the actor's scale. */
export interface DentMeshSpace {
  /** Column-major 4×4 (three.js Matrix4.elements order): mesh vertex space → model root. */
  readonly meshToRoot: ArrayLike<number>;
  /** The actor's scale; dent space = root × scale. */
  readonly scale: readonly [number, number, number];
}

export interface DentMeshData {
  /** Mesh-local positions, xyz per vertex. */
  readonly positions: Float32Array;
  /** Mesh-local unit normals, xyz per vertex. */
  readonly normals: Float32Array;
  /** Per-vertex push length as a share of wearDepth, clamped to 1. Null when disabled. */
  readonly wear: Float32Array | null;
}

/**
 * Adds the inverse-transformed dent displacement to each original local position.
 * Normals return through the transpose of the same linear transform.
 * With `out`, writes into its existing buffers and returns it. With `vertices`,
 * writes only the listed vertices. Singular transforms keep rest positions and
 * any supplied normals, or use the transpose where it gives a direction.
 */
export function dentMeshData(
  surface: Pick<DentSurface, "vertexCount" | "rest" | "positions" | "normals" | "pushes">,
  restLocal: ArrayLike<number>,
  space: DentMeshSpace,
  wearDepth: number | null,
  out?: DentMeshData,
  vertices?: ArrayLike<number>,
): DentMeshData {
  const { vertexCount, rest, positions, normals, pushes } = surface;
  const { meshToRoot: m, scale: [sx, sy, sz] } = space;
  // The position difference cancels translation. Actor scale multiplies each row.
  const columnX = [sx * m[0]!, sy * m[1]!, sz * m[2]!] as const;
  const columnY = [sx * m[4]!, sy * m[5]!, sz * m[6]!] as const;
  const columnZ = [sx * m[8]!, sy * m[9]!, sz * m[10]!] as const;
  // Cross products give the rows of the adjugate. Keep the determinant's sign for mirrors.
  const [xx, xy, xz] = cross(columnY, columnZ);
  const [yx, yy, yz] = cross(columnZ, columnX);
  const [zx, zy, zz] = cross(columnX, columnY);
  const inverseDet = 1 / dot(columnX, [xx, xy, xz]);
  const invertible = Number.isFinite(inverseDet) && inverseDet !== 0;
  const writeNormals = invertible || out === undefined;
  const wearEnabled = wearDepth !== null && wearDepth > 0;
  const data = out ?? {
    positions: new Float32Array(vertexCount * 3),
    normals: new Float32Array(vertexCount * 3),
    wear: wearEnabled ? new Float32Array(vertexCount) : null,
  };

  const count = vertices?.length ?? vertexCount;
  for (let i = 0; i < count; i += 1) {
    const vertex = vertices ? vertices[i]! : i;
    const offset = vertex * 3;
    let x = restLocal[offset]!;
    let y = restLocal[offset + 1]!;
    let z = restLocal[offset + 2]!;
    if (invertible) {
      const dx = positions[offset]! - rest[offset]!;
      const dy = positions[offset + 1]! - rest[offset + 1]!;
      const dz = positions[offset + 2]! - rest[offset + 2]!;
      x += (xx * dx + xy * dy + xz * dz) * inverseDet;
      y += (yx * dx + yy * dy + yz * dz) * inverseDet;
      z += (zx * dx + zy * dy + zz * dz) * inverseDet;
    }
    data.positions[offset] = x;
    data.positions[offset + 1] = y;
    data.positions[offset + 2] = z;

    if (writeNormals) {
      const normal = [normals[offset]!, normals[offset + 1]!, normals[offset + 2]!] as const;
      const nx = dot(columnX, normal);
      const ny = dot(columnY, normal);
      const nz = dot(columnZ, normal);
      const length = Math.hypot(nx, ny, nz);
      if (length > 0) {
        data.normals[offset] = nx / length;
        data.normals[offset + 1] = ny / length;
        data.normals[offset + 2] = nz / length;
      }
    }
    if (wearEnabled && data.wear) {
      const push = Math.hypot(pushes[offset]!, pushes[offset + 1]!, pushes[offset + 2]!);
      data.wear[vertex] = Math.min(1, push / wearDepth);
    }
  }
  return data;
}
