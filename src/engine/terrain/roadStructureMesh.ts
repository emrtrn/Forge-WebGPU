// The walls, barriers and culvert mouths beside a terrain's roads and the steps of its footpaths as geometry (PRI.10g): made with the road's own mesh
// from the same splines and ground, cut into its cells and joined per material. `near` is the full model, `far` what is
// left of it from a distance. Local frame: the terrain's centre.
import { buildBarrier } from "../procgen/structures/barrier.ts";
import { buildCulvertMouth, CULVERT_COVER, culvertReach, culvertShell } from "../procgen/structures/culvert.ts";
import { sideLine, type GroundAt, type LinePoint, type StructureMaterial, type StructureMesh } from "../procgen/structures/structureMesh.ts";
import { buildSteps } from "../procgen/structures/steps.ts";
import { buildWall } from "../procgen/structures/wall.ts";
import { sample } from "../procgen/structures/geometry.ts";
import type { Vec3 } from "../procgen/vector.ts";
import type { RoadMeshAttribute } from "./roadMesh.ts";
import { hasRoadStructures, roadStructureLines, type CulvertPlace, type StructureRun } from "./roadStructureLines.ts";
import type { TerrainSplineMeshSource } from "./terrainSplineMeshes.ts";

export type StructureDetail = "near" | "far";

export interface RoadStructureChunk {
  readonly cell: string;
  readonly detail: StructureDetail;
  readonly material: StructureMaterial;
  readonly attributes: Readonly<Record<string, RoadMeshAttribute>>;
  readonly indices: Uint32Array;
}

export interface RoadStructureCollider {
  /** The engine's physical material. */
  readonly material: "stone" | "metal" | "wood";
  readonly positions: Float32Array;
  readonly indices: Uint32Array;
}

export interface RoadStructureBuild {
  readonly chunks: readonly RoadStructureChunk[];
  readonly colliders: readonly RoadStructureCollider[];
}

/** A run leaves a cell only for a stretch at least this long, metres: a road along a border would cut it to pieces. */
const CELL_STRETCH = 12;
/** A culvert's opening, metres. Under a low road it is less high, to stay below the ground. */
const PIPE = { width: 1.5, height: 1.1, depth: 0.8 }, PIPE_LOW = 0.6;

type Part = StructureMesh["parts"][number];

function merge(parts: readonly Part[]): Pick<RoadStructureChunk, "attributes" | "indices"> {
  const vertices = parts.reduce((sum, { groundBlend }) => sum + groundBlend.length, 0);
  const position = new Float32Array(3 * vertices), normal = new Float32Array(3 * vertices), uv = new Float32Array(2 * vertices), blend = new Float32Array(vertices);
  const indices = new Uint32Array(parts.reduce((sum, part) => sum + part.indices.length, 0));
  let vertex = 0, index = 0;
  for (const part of parts) {
    position.set(part.positions, 3 * vertex);
    normal.set(part.normals, 3 * vertex);
    uv.set(part.uvs, 2 * vertex);
    blend.set(part.groundBlend, vertex);
    for (const corner of part.indices) indices[index++] = corner + vertex;
    vertex += part.groundBlend.length;
  }
  return {
    attributes: { position: { size: 3, values: position }, normal: { size: 3, values: normal }, uv: { size: 2, values: uv },
      ...(blend.some((value) => value > 0) ? { _groundblend: { size: 1, values: blend } } : {}) },
    indices,
  };
}

/** Distances where a run goes on in another cell, and the cell of each piece. */
function cellPieces(line: readonly LinePoint[], cellOf: (x: number, z: number) => string): { from: number; to: number; cell: string }[] {
  const pieces: { from: number; to: number; cell: string }[] = [];
  for (let i = 1; i < line.length; i++) {
    const a = line[i - 1]!, b = line[i]!, cell = cellOf((a.position[0] + b.position[0]) / 2, (a.position[2] + b.position[2]) / 2), last = pieces.at(-1);
    if (last?.cell === cell) last.to = b.distance;
    else pieces.push({ from: a.distance, to: b.distance, cell });
  }
  for (let i = 0; pieces.length > 1 && i < pieces.length;) {
    const piece = pieces[i]!;
    if (piece.to - piece.from >= CELL_STRETCH) { i++; continue; }
    if (i) pieces[i - 1]!.to = piece.to;
    else pieces[1]!.from = piece.from;
    pieces.splice(i, 1);
    // Its neighbours may now be one piece.
    if (i && pieces[i]?.cell === pieces[i - 1]!.cell) { pieces[i - 1]!.to = pieces[i]!.to; pieces.splice(i, 1); }
    i = Math.max(0, i - 1);
  }
  return pieces;
}

/** The line between two of its distances, which stay as they are; `heights` follow. */
function cut(line: readonly LinePoint[], heights: readonly number[], from: number, to: number): { line: LinePoint[]; heights: number[] } {
  const ends = [from, to].map((distance) => sample(line, distance, heights));
  const inside = line.flatMap((point, i) => (point.distance > from + 1e-6 && point.distance < to - 1e-6 ? [{ ...point, height: heights[i]! }] : []));
  const all = [ends[0]!, ...inside, ends[1]!];
  return { line: all.map(({ position, out, distance }) => ({ position, out, distance })), heights: all.map(({ height }) => height) };
}

/** Ground over a flight's line that earth on a tread still explains, metres: in the middle and at its two sides. */
const EARTH = [0.2, 0.3] as const;

/** Another bank or a pad has covered this flight: treads would only show in pieces, so the path stays a ramp. */
function buried(from: Vec3, to: Vec3, width: number, ground: GroundAt): boolean {
  const dx = to[0] - from[0], dz = to[2] - from[2], run = Math.hypot(dx, dz), count = Math.ceil(run / 0.25);
  for (let i = 0; i <= count; i++) for (const side of [-1, 0, 1]) {
    const t = i / count, out = side * width * 0.45 / run, y = from[1] + (to[1] - from[1]) * t;
    if ((ground(from[0] + dx * t + dz * out, from[2] + dz * t - dx * out) ?? y) - y > EARTH[side ? 1 : 0]) return true;
  }
  return false;
}

export function buildRoadStructures(source: TerrainSplineMeshSource, options: { readonly cellSize: number; readonly ownFill?: boolean }): RoadStructureBuild | null {
  if (!source.splines.some(hasRoadStructures)) return null;
  const { cellSize } = options;
  const cellOf = (x: number, z: number): string => `${Math.floor(x / cellSize)}_${Math.floor(z / cellSize)}`;
  const ground: GroundAt = (x, z) => source.ground?.heightAt(x, z) ?? null;
  const groups = new Map<string, { cell: string; detail: StructureDetail; material: StructureMaterial; parts: Part[] }>();
  const solids = new Map<string, { material: RoadStructureCollider["material"]; points: number[]; indices: number[] }>();
  const add = (cell: string, detail: StructureDetail, { parts }: StructureMesh): void => {
    for (const part of parts) {
      if (!part.indices.length) continue;
      // Without a material of its own the backfill is all ground surface; from afar it can share the stone's draw.
      const fill = part.material === "fill" && !options.ownFill;
      // From far the coping is stone and a post is timber: one draw instead of two.
      const material = (fill && detail === "far") || (detail === "far" && part.material === "masonry") ? "stone" : detail === "far" && part.material === "post" ? "timber" : part.material;
      const own = fill ? { ...part, groundBlend: new Float32Array(part.groundBlend.length).fill(1) } : part;
      const key = `${cell}|${detail}|${material}`, group = groups.get(key);
      if (group) group.parts.push(own);
      else groups.set(key, { cell, detail, material, parts: [own] });
    }
  };
  const solid = (cell: string, material: RoadStructureCollider["material"], { collision }: StructureMesh): void => {
    const key = `${cell}|${material}`;
    let all = solids.get(key);
    if (!all) solids.set(key, (all = { material, points: [], indices: [] }));
    const base = all.points.length / 3;
    for (const value of collision.points) all.points.push(value);
    for (const index of collision.indices) all.indices.push(base + index);
  };

  const run = ({ kind, style, side, samples }: StructureRun, seed: number): void => {
    // The road lies on the terrain: its height there, not the authored one, is what stands beside it.
    const centre = samples.map(({ position: [x, y, z], offset, height }) => ({ position: [x, ground(x, z) ?? y, z] as const, offset, height }));
    const line = sideLine(centre.map(({ position: [x, y, z], offset }) => ({ position: [x, y, z], offset })), side);
    if (line.length < 2) return;
    // sideLine leaves out points that repeat; heights go by the points it kept.
    const heights: number[] = [];
    let last: readonly number[] | null = null;
    for (const { position, height } of centre) {
      if (last && Math.hypot(position[0] - last[0]!, position[2] - last[2]!) <= 1e-6) continue;
      heights.push(height);
      last = position;
    }
    const total = line.at(-1)!.distance;
    for (const { from, to, cell } of cellPieces(line, cellOf)) {
      const piece = cut(line, heights, from, to);
      const build = (detail: StructureDetail): StructureMesh => (kind === "wall"
        ? buildWall(piece.line, piece.heights, { ground, seed, detail, ends: [from === 0, to === total] })
        : buildBarrier(piece.line, { style: style === "timber" ? "timber" : "steel", ground, seed, detail, extent: [0, total] }));
      const near = build("near");
      add(cell, "near", near);
      add(cell, "far", build("far"));
      solid(cell, kind === "wall" ? "stone" : style === "timber" ? "wood" : "metal", near);
    }
  };

  const culvert = ({ position: [cx, cy, cz], right, mouths }: CulvertPlace, seed: number): void => {
    const road = ground(cx, cz) ?? cy;
    const ends = mouths.map(({ offset, level }, index) => {
      const side = index ? 1 : -1, out = [side * right[0], side * right[1]] as const;
      const at = (distance: number): number => ground(cx + out[0] * distance, cz + out[1] * distance) ?? road + level;
      const floor = at(offset);
      const front = offset + PIPE.depth, mouth = [cx + out[0] * front, Math.min(floor, at(front)) + 0.05, cz + out[1] * front] as const;
      const height = Math.max(PIPE_LOW, Math.min(PIPE.height, road - mouth[1] - culvertShell(PIPE.width) - CULVERT_COVER - 0.1));
      return { position: [...mouth] as Vec3, out, height };
    });
    // One pipe from mouth to mouth: both halves are as high as the lower one and meet halfway between the banks.
    const pipe = { ...PIPE, height: Math.min(...ends.map(({ height }) => height)), ground };
    const inner = ends.map((end) => { const reach = culvertReach(end, pipe); return [end.position[0] - end.out[0] * reach, end.position[1], end.position[2] - end.out[1] * reach] as const; });
    const link = [0, 1, 2].map((axis) => (inner[0]![axis]! + inner[1]![axis]!) / 2) as Vec3;
    ends.forEach(({ position, out }, index) => {
      const mesh = buildCulvertMouth({ position, out }, { ...pipe, link, seed: seed + index });
      const cell = cellOf(position[0], position[2]);
      add(cell, "near", mesh);
      solid(cell, "stone", mesh);
    });
  };

  for (const spline of source.splines) {
    const { runs, culverts, flights } = roadStructureLines(spline);
    runs.forEach((one, index) => run(one, index * 7 + 3));
    culverts.forEach((one, index) => culvert(one, index * 7 + 5));
    flights.forEach(({ from, to, width, style }, index) => {
      if (buried(from, to, width, ground)) return;
      // Clear of the flight below, which ends one landing away.
      const room = Math.min(2.4, ...flights.flatMap((other, i) => i === index ? [] : [other.from, other.to].map((p) => Math.hypot(p[0] - from[0], p[2] - from[2]) - 0.6)));
      const cell = cellOf((from[0] + to[0]) / 2, (from[2] + to[2]) / 2), mesh = buildSteps({ from, to, width }, { style, ground, seed: index * 7 + 1, room });
      add(cell, "near", mesh);
      solid(cell, style === "timber" ? "wood" : "stone", mesh);
    });
  }
  return {
    chunks: [...groups.values()].map(({ parts, ...group }) => ({ ...group, ...merge(parts) })),
    colliders: [...solids.values()].map(({ material, points, indices }) => ({ material, positions: Float32Array.from(points), indices: Uint32Array.from(indices) })),
  };
}
