import type { Vec3 } from "../vector.ts";

export type StructureMaterial = "stone" | "masonry" | "timber" | "post" | "steel" | "concrete" | "fill" | "dark";

export interface StructurePart {
  material: StructureMaterial;
  positions: Float32Array;
  normals: Float32Array;
  uvs: Float32Array;
  indices: Uint32Array;
  /** Per vertex 0..1: blends into the terrain's own colour there ("fill" and wall feet). */
  groundBlend: Float32Array;
}

export interface StructureMesh {
  parts: StructurePart[];
  /** Simplified, closed enough to stop a truck. */
  collision: { points: number[]; indices: number[] };
}

/** Front line. Out points away from the road. Distance runs along the line in metres. */
export interface LinePoint {
  position: Vec3;
  out: readonly [number, number];
  distance: number;
}

export type GroundAt = (x: number, z: number) => number | null;

/** +1 is road right (up cross tangent). Limit the inward projection before it reverses a segment. */
export function sideLine(centre: readonly { position: Vec3; offset: number }[], side: -1 | 1): LinePoint[] {
  const samples = centre.filter(({ position }, i) => {
    const prev = centre[i - 1]?.position;
    return !prev || Math.hypot(position[0] - prev[0], position[2] - prev[2]) > 1e-6;
  });
  if (samples.length < 2) return [];
  const edges = samples.slice(1).map(({ position }, i) => {
    const prev = samples[i]!.position;
    const x = position[0] - prev[0], z = position[2] - prev[2];
    const length = Math.hypot(x, z);
    return { x: x / length, z: z / length, length };
  });
  const offsets = samples.map(p => p.offset);
  const normals = samples.map((_, i): LinePoint["out"] => {
    const a = edges[Math.max(0, i - 1)]!, b = edges[Math.min(i, edges.length - 1)]!;
    const x = a.z + b.z, z = -a.x - b.x;
    const length = Math.hypot(x, z);
    return length > 1e-6 ? [side * x / length, side * z / length] : [side * b.z, -side * b.x];
  });
  // Each endpoint can consume at most 48% of the segment in a turn.
  for (const [i, edge] of edges.entries()) {
    for (let j = i; j <= i + 1; j++) {
      const [x, z] = normals[j]!;
      const inward = (x * edge.x + z * edge.z) * (j === i ? 1 : -1);
      if (inward > 0) offsets[j] = Math.min(offsets[j]!, 0.48 * edge.length / inward);
    }
  }
  const line: LinePoint[] = [];
  for (const [i, { position: [x, y, z] }] of samples.entries()) {
    const out = normals[i]!, offset = offsets[i]!;
    const position: Vec3 = [x + offset * out[0], y, z + offset * out[1]];
    const prev = line.at(-1);
    const distance = prev ? prev.distance + Math.hypot(position[0] - prev.position[0],
      y - prev.position[1], position[2] - prev.position[2]) : 0;
    line.push({ position, out, distance });
  }
  return line;
}
