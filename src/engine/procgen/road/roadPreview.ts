// The road recipe panel's test strips (roads plan PRI.2 "taban sahne"): the straight module repeated along a
// straight, a curved and a sloped path by the same bend a road spline uses (`deformRoadPart`), so the preview
// shows what the world gets: metre UVs running on across copies and the section following the turn.

import type { Vec3 } from "../../../core/index.ts";
import { deformRoadPart, type RoadMeshPart } from "../../terrain/roadMesh.ts";
import { computeVertexNormals, type ProcMesh } from "../mesh.ts";
import type { RoadModule } from "./roadModule.ts";

export interface RoadPreviewStripPart {
  /** Index into the module's section materials. */
  readonly material: number;
  readonly mesh: ProcMesh;
  readonly uvs: Float32Array;
}

export interface RoadPreviewStrip {
  readonly name: "Straight" | "Curve" | "Slope";
  /** Copies of the module along the path. */
  readonly copies: number;
  readonly parts: readonly RoadPreviewStripPart[];
  readonly triangles: number;
}

/** Copies on the straight and the slope. */
const STRAIGHT_COPIES = 3;
/** Rise over run of the slope strip (the local class's limit is about 14 degrees, 25 %). */
const SLOPE_GRADE = 0.12;
const CURVE_DEGREES = 90;
const CURVE_SAMPLES = 48;
const UP: Vec3 = [0, 1, 0];

/** The three strips; the curve's centre-line radius is three road widths, at least 12 m. */
export function roadPreviewStrips(module: RoadModule): RoadPreviewStrip[] {
  const { length } = module;
  const width = module.section.meshExtent[1] - module.section.meshExtent[0];
  const straight = length * STRAIGHT_COPIES;
  const run = straight / Math.hypot(1, SLOPE_GRADE);
  const radius = Math.max(12, 3 * width);
  const arc: Vec3[] = [];
  for (let i = 0; i <= CURVE_SAMPLES; i++) {
    const angle = (i / CURVE_SAMPLES) * (CURVE_DEGREES * Math.PI) / 180;
    arc.push([radius - radius * Math.cos(angle), 0, radius * Math.sin(angle)]);
  }
  const arcLength = radius * (CURVE_DEGREES * Math.PI) / 180;
  return [
    bend(module, "Straight", [[0, 0, 0], [0, 0, straight]], STRAIGHT_COPIES),
    bend(module, "Curve", arc, Math.max(1, Math.round(arcLength / length))),
    bend(module, "Slope", [[0, 0, 0], [0, run * SLOPE_GRADE, run]], STRAIGHT_COPIES),
  ];
}

function bend(module: RoadModule, name: RoadPreviewStrip["name"], points: readonly Vec3[], copies: number): RoadPreviewStrip {
  let total = 0;
  for (let i = 1; i < points.length; i++) total += Math.hypot(...points[i]!.map((value, axis) => value - points[i - 1]![axis]!) as [number, number, number]);
  const step = total / copies;
  const extent = { min: -module.length / 2, max: module.length / 2 };
  const parts = module.parts.map((part): RoadPreviewStripPart => {
    const source: RoadMeshPart = {
      attributes: { position: { size: 3, values: part.mesh.positions }, uv: { size: 2, values: part.uvs } },
      indices: part.mesh.indices,
    };
    const pieces: Float32Array[][] = [];
    for (let copy = 0; copy < copies; copy++) {
      const bent = deformRoadPart(source, {
        points, scale: [1, 1, 1], offset: [0, 0, 0], yawOffset: 0, bank: 0, alignToTerrain: false,
        distanceStart: copy * step, pathDistanceStart: copy * step, pathDistanceEnd: (copy + 1) * step,
      }, () => UP, extent);
      if (!bent) throw new Error(`road preview ${name}: the module does not bend along the path`);
      pieces.push([bent.attributes.position!.values, bent.attributes.uv!.values]);
    }
    return { material: part.material, ...join(pieces, part.mesh.indices, ringMatches(part.mesh, module.length)) };
  });
  return { name, copies, parts, triangles: parts.reduce((sum, part) => sum + part.mesh.indices.length / 3, 0) };
}

/**
 * For each vertex of the module's start ring, its twin on the end ring: same section point (x, y, u) and the
 * nearest normal, so a hard edge of the section stays two vertices while a crown vertex, whose normal leans
 * a little differently at each end, still joins.
 */
function ringMatches(mesh: ProcMesh, length: number): Map<number, number> {
  const { positions, normals } = mesh;
  const ring = (z: number): number[] => Array.from({ length: positions.length / 3 }, (_, i) => i)
    .filter((i) => Math.abs(positions[i * 3 + 2]! - z) < 1e-6);
  const ends = ring(length / 2);
  const matches = new Map<number, number>();
  for (const start of ring(-length / 2)) {
    let best = -1, bestDot = -Infinity;
    for (const end of ends) {
      if (Math.abs(positions[end * 3]! - positions[start * 3]!) > 1e-6 || Math.abs(positions[end * 3 + 1]! - positions[start * 3 + 1]!) > 1e-6) continue;
      const dot = normals[end * 3]! * normals[start * 3]! + normals[end * 3 + 1]! * normals[start * 3 + 1]! + normals[end * 3 + 2]! * normals[start * 3 + 2]!;
      if (dot > bestDot) { best = end; bestDot = dot; }
    }
    if (best >= 0) matches.set(start, best);
  }
  return matches;
}

/** Joins the copies; each copy's start ring is the previous copy's end ring, so the shading runs on. */
function join(pieces: readonly Float32Array[][], indices: Uint32Array, matches: ReadonlyMap<number, number>): { mesh: ProcMesh; uvs: Float32Array } {
  const vertices = pieces[0]![0]!.length / 3;
  const positions: number[] = [], uvs: number[] = [], joined: number[] = [];
  let previous: number[] = [];
  for (const [copy, [bentPositions, bentUvs]] of pieces.entries()) {
    const remap: number[] = [];
    for (let vertex = 0; vertex < vertices; vertex++) {
      const twin = copy > 0 ? matches.get(vertex) : undefined;
      if (twin !== undefined) { remap.push(previous[twin]!); continue; }
      remap.push(positions.length / 3);
      positions.push(...bentPositions!.subarray(vertex * 3, vertex * 3 + 3));
      uvs.push(...bentUvs!.subarray(vertex * 2, vertex * 2 + 2));
    }
    for (const index of indices) joined.push(remap[index]!);
    previous = remap;
  }
  const mesh: ProcMesh = { positions: Float32Array.from(positions), normals: new Float32Array(0), indices: Uint32Array.from(joined) };
  computeVertexNormals(mesh);
  return { mesh, uvs: Float32Array.from(uvs) };
}
