// A road recipe's straight module (roads plan PRI.2, PRI-K6): the section swept along +Z, metre UVs, the edge
// strip's ground blend weight per vertex. `forge generate` writes it as a GLB a road spline repeats.

import { computeVertexNormals } from "../mesh.ts";
import type { ProcMesh } from "../mesh.ts";
import { roadSection } from "./roadSection.ts";
import type { RoadProfilePoint, RoadRecipeInput, RoadSection } from "./roadSection.ts";

export interface RoadModulePart {
  /** Index into section.materials. */
  readonly material: number;
  readonly mesh: ProcMesh;
  /** TEXCOORD_0 in metres, (x, z + length / 2); a step's face runs on from the edge of its top by its height. */
  readonly uvs: Float32Array;
  /** One terrain blend weight per vertex. */
  readonly groundBlend: Float32Array;
}

export interface RoadModule {
  readonly section: RoadSection;
  readonly length: number;
  /** Includes both ends. */
  readonly rings: number;
  readonly parts: readonly RoadModulePart[];
  /** Model-space triangles in part order. */
  readonly collision: { readonly points: number[]; readonly indices: number[] };
  readonly vertices: number;
  readonly triangles: number;
}

/** `u`: the texture's lateral metres where they are not the point's own X. */
type Profile = readonly (RoadProfilePoint & { readonly u?: number })[];

function profilesByMaterial(section: RoadSection): Profile[][] {
  const groups = section.materials.map((): Profile[] => []);
  for (const piece of section.pieces) groups[piece.material]!.push(piece.points);

  // Append steps after the tops, keeping left-to-right order even at a drop.
  for (let i = 1; i < section.pieces.length; i++) {
    const left = section.pieces[i - 1]!;
    const right = section.pieces[i]!;
    const a = left.points.at(-1)!;
    const b = right.points[0]!;
    if (a.x !== b.x || Math.abs(a.y - b.y) <= 1e-6) continue;
    if (a.y > b.y) groups[left.material]!.push([a, { ...b, u: b.x + a.y - b.y }]);
    else groups[right.material]!.push([{ ...a, u: a.x - b.y + a.y }, b]);
  }
  return groups;
}

function buildPart(profiles: Profile[], material: number, rings: number, length: number): RoadModulePart {
  const perRing = profiles.reduce((count, profile) => count + profile.length, 0);
  const vertices = perRing * rings;
  const positions = new Float32Array(vertices * 3);
  const uvs = new Float32Array(vertices * 2);
  const groundBlend = new Float32Array(vertices);
  const indices = new Uint32Array((perRing - profiles.length) * (rings - 1) * 6);
  const half = length / 2;
  let vertex = 0;
  let index = 0;
  for (const profile of profiles) {
    const stride = profile.length;
    for (let ring = 0; ring < rings; ring++) {
      const v = length * (ring / (rings - 1));
      const z = v - half;
      for (let p = 0; p < stride; p++, vertex++) {
        const point = profile[p]!;
        positions[3 * vertex] = point.x;
        positions[3 * vertex + 1] = point.y;
        positions[3 * vertex + 2] = z;
        uvs[2 * vertex] = point.u ?? point.x;
        uvs[2 * vertex + 1] = v;
        groundBlend[vertex] = point.groundBlend;
        if (ring === 0 || p === 0) continue;

        // +Z cross (dx, dy, 0) points up on tops and toward the low side on steps.
        const a = vertex - stride - 1;
        const b = vertex - 1;
        indices[index++] = a;
        indices[index++] = b;
        indices[index++] = a + 1;
        indices[index++] = a + 1;
        indices[index++] = b;
        indices[index++] = vertex;
      }
    }
  }
  const mesh: ProcMesh = { positions, normals: new Float32Array(0), indices };
  computeVertexNormals(mesh);
  return { material, mesh, uvs, groundBlend };
}

export function generateRoadModule(input: RoadRecipeInput): RoadModule {
  const section = roadSection(input);
  const { length, ringSpacing } = input.module;
  const rings = Math.max(2, Math.ceil(length / ringSpacing) + 1);
  const parts = profilesByMaterial(section).map((profiles, material) => buildPart(profiles, material, rings, length));
  const points: number[] = [];
  const indices: number[] = [];
  for (const { mesh } of parts) {
    const offset = points.length / 3;
    for (const value of mesh.positions) points.push(value);
    for (const index of mesh.indices) indices.push(offset + index);
  }
  return {
    section, length, rings, parts, collision: { points, indices },
    vertices: points.length / 3, triangles: indices.length / 3,
  };
}
