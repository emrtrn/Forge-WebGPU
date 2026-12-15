import type { RoadMeshPart } from "./roadMesh.ts";
import type { TerrainSplineMeshSource } from "./terrainSplineMeshes.ts";

type Ground = NonNullable<TerrainSplineMeshSource["ground"]>;
type Vertex = number[];

/** Clip in XZ while interpolating height, UVs and blend weights along the same edge. */
function clip(vertices: readonly Vertex[], distance: (vertex: Vertex) => number): Vertex[] {
  if (vertices.length < 3) return [];
  const inside: Vertex[] = [];
  let previous = vertices.at(-1)!;
  let previousDistance = distance(previous);
  for (const vertex of vertices) {
    const currentDistance = distance(vertex);
    if (currentDistance * previousDistance < 0) {
      const t = previousDistance / (previousDistance - currentDistance);
      inside.push(previous.map((value, i) => value + (vertex[i]! - value) * t));
    }
    if (currentDistance >= 0) inside.push(vertex);
    previous = vertex;
    previousDistance = currentDistance;
  }
  return inside;
}

/**
 * Project a bent recipe module onto the exact heightfield. A road triangle can
 * cross several terrain triangles, so sampling just its corners can still let
 * terrain protrude through it. Split at the shared edges and the b–c diagonal
 * used by terrainHeightAt. Keep the module's profile height above that surface.
 */
export function fitRoadPartToGround(part: RoadMeshPart, ground: Ground): RoadMeshPart {
  const { position, profileHeight, ...rest } = part.attributes;
  const attributes = Object.entries(rest);
  const written = attributes.map(() => [] as number[]);
  const positions: number[] = [];
  const indices: number[] = [];
  const { spacing, originX, originZ } = ground;
  const count = part.indices?.length ?? position!.values.length / 3;

  function vertexAt(corner: number): Vertex {
    const i = part.indices?.[corner] ?? corner;
    return [position!.values[3 * i]!, position!.values[3 * i + 1]!, position!.values[3 * i + 2]!,
      profileHeight!.values[i]!, ...attributes.flatMap(([, { size, values }]) => Array.from(values.subarray(i * size, (i + 1) * size)))];
  }

  function append(polygon: readonly Vertex[]): void {
    if (polygon.length < 3) return;
    const projected = polygon.map((vertex) => {
      const [x, y, z, lift] = vertex as [number, number, number, number];
      const height = ground.heightAt(x, z);
      return [x, height === null ? y : height + lift, z];
    });
    const remap: number[] = [];
    function appendVertex(index: number): number {
      const existing = remap[index];
      if (existing !== undefined) return existing;
      const id = positions.length / 3;
      remap[index] = id;
      positions.push(...projected[index]!);
      const vertex = polygon[index]!;
      let offset = 4;
      for (const [attribute, [, { size }]] of attributes.entries()) {
        written[attribute]!.push(...vertex.slice(offset, offset + size));
        offset += size;
      }
      return id;
    }
    for (let i = 1; i + 1 < polygon.length; i++) {
      const [a, b, c] = [projected[0]!, projected[i]!, projected[i + 1]!];
      const x = b[0]! - a[0]!, y = b[1]! - a[1]!, z = b[2]! - a[2]!;
      const dx = c[0]! - a[0]!, dy = c[1]! - a[1]!, dz = c[2]! - a[2]!;
      // Use 3D area so vertical kerb faces survive clipping along a grid line.
      if (Math.hypot(y * dz - z * dy, z * dx - x * dz, x * dy - y * dx) <= 1e-8) continue;
      indices.push(appendVertex(0), appendVertex(i), appendVertex(i + 1));
    }
  }

  for (let i = 0; i + 2 < count; i += 3) {
    const triangle = [vertexAt(i), vertexAt(i + 1), vertexAt(i + 2)];
    const xs = triangle.map((vertex) => (vertex[0]! - originX) / spacing);
    const zs = triangle.map((vertex) => (vertex[2]! - originZ) / spacing);
    const minX = Math.floor(Math.min(...xs)), minZ = Math.floor(Math.min(...zs));
    const maxX = Math.max(minX, Math.ceil(Math.max(...xs)) - 1);
    const maxZ = Math.max(minZ, Math.ceil(Math.max(...zs)) - 1);
    for (let x = minX; x <= maxX; x++) {
      const west = originX + spacing * x, east = west + spacing;
      const band = clip(clip(triangle, (v) => v[0]! - west), (v) => east - v[0]!);
      if (band.length < 3) continue;
      for (let z = minZ; z <= maxZ; z++) {
        const south = originZ + spacing * z, north = south + spacing;
        const cell = clip(clip(band, (v) => v[2]! - south), (v) => north - v[2]!);
        if (cell.length < 3) continue;
        const diagonal = (v: Vertex) => spacing - ((v[0]! - west) + (v[2]! - south));
        const distances = cell.map(diagonal);
        if (distances.some((distance) => distance > 0) && distances.some((distance) => distance < 0)) {
          append(clip(cell, diagonal));
          append(clip(cell, (v) => -diagonal(v)));
        } else append(cell);
      }
    }
  }

  return {
    attributes: {
      position: { size: 3, values: Float32Array.from(positions) },
      ...Object.fromEntries(attributes.map(([name, { size }], index) => [name, { size, values: Float32Array.from(written[index]!) }])),
    },
    indices: Uint32Array.from(indices),
  };
}
