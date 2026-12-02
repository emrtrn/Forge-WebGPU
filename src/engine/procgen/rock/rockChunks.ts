import { convexHull, simplifyHullPoints } from "../convexHull.ts";
import { meshBounds, splitNormalsByAngle } from "../mesh.ts";
import type { MeshBounds, ProcMesh } from "../mesh.ts";
import { createStream } from "../random.ts";
import type { RandomStream } from "../random.ts";
import { meshStats } from "../stats.ts";
import type { MeshStats } from "../stats.ts";
import { pointAt } from "../vector.ts";
import type { Vec3 } from "../vector.ts";
import { rockCollider } from "./rockCollider.ts";
import type { RockCollider } from "./rockCollider.ts";
import { colorize } from "./rockGenerator.ts";

export interface RockChunkParams {
  seed: number;
  /** Main block's full extents in metres, before variance. */
  size: Vec3;
  variance: number;
  countMin: number;
  countMax: number;
  boxiness: number;
  spread: number;
  points: number;
  jitter: number;
  creaseAngle: number;
  embedDepth: number;
  /** Share of the rock's height sunk into the ground on top of `embedDepth` (worn shore rocks show no base). */
  embedShare: number;
  lods: number;
}

type ChunkResult =
  | { ok: true; lods: ProcMesh[]; collider: RockCollider; stats: MeshStats[]; blocks: number }
  | { ok: false; report: { code: "collider-failed" | "hull-failed"; message: string } };

function finite(value: unknown, fallback: number, min: number, max: number): number {
  return typeof value === "number" && Number.isFinite(value) ? Math.max(min, Math.min(max, value)) : fallback;
}

export function normalizeRockChunkParams(input: Readonly<Record<string, unknown>> = {}): RockChunkParams {
  const size = Array.isArray(input.size) ? input.size : [];
  const countMin = Math.floor(finite(input.countMin, 1, 1, 6));
  return {
    seed: Math.trunc(finite(input.seed, 1, -2147483648, 4294967295)) >>> 0,
    size: [finite(size[0], 2, 0.01, 1000), finite(size[1], 1.4, 0.01, 1000), finite(size[2], 1.7, 0.01, 1000)],
    variance: finite(input.variance, 0.25, 0, 0.6),
    countMin,
    countMax: Math.max(countMin, Math.floor(finite(input.countMax, 3, 1, 6))),
    boxiness: finite(input.boxiness, 0.7, 0, 1),
    spread: finite(input.spread, 0.6, 0, 1),
    points: Math.floor(finite(input.points, 28, 8, 96)),
    jitter: finite(input.jitter, 0.08, 0, 0.35),
    creaseAngle: finite(input.creaseAngle, 35, 0, 180),
    embedDepth: finite(input.embedDepth, 0.1, 0, 1000),
    embedShare: finite(input.embedShare, 0, 0, 0.9),
    lods: Math.floor(finite(input.lods, 3, 1, 4)),
  };
}

type Rotation = (point: Vec3) => Vec3;
interface Block { half: Vec3; center: Vec3; rotate: Rotation }

const turn = 2 * Math.PI;
const goldenAngle = Math.PI * (3 - Math.sqrt(5));

/** Tilt locally before yaw so the yaw preserves the upright axis of the block. */
function rotation(yaw: number, tiltX: number, tiltZ: number): Rotation {
  const cy = Math.cos(yaw), sy = Math.sin(yaw);
  const cx = Math.cos(tiltX), sx = Math.sin(tiltX);
  const cz = Math.cos(tiltZ), sz = Math.sin(tiltZ);
  return ([x, y, z]) => {
    const yTilt = cx * y - sx * z, zTilt = sx * y + cx * z;
    const xRoll = cz * x - sz * yTilt;
    return [cy * xRoll + sy * zTilt, sz * x + cz * yTilt, -sy * xRoll + cy * zTilt];
  };
}

function layoutBlocks(params: RockChunkParams): Block[] {
  const random = createStream(params.seed, "chunks/layout");
  const count = random.int(params.countMin, params.countMax);
  const vary = () => 1 + params.variance * random.range(-1, 1);
  const orientation = (degrees: number) => {
    const tilt = degrees * Math.PI / 180;
    return rotation(random.range(0, turn), random.range(-tilt, tilt), random.range(-tilt, tilt));
  };
  const main = params.size.map(axis => axis / 2 * vary()) as Vec3;
  const blocks: Block[] = [{ half: main, center: [0, 0, 0], rotate: orientation(6) }];
  for (let i = 1; i < count; i++) {
    // At least half the main block's height: a step or a tail, not a flat chip on the ground.
    const half = main.map((axis, j) => axis * (j === 1 ? random.range(0.5, 0.9) : random.range(0.4, 0.8)) * vary()) as Vec3;
    const angle = random.range(0, turn), x = Math.cos(angle), z = Math.sin(angle);
    const radius = 1 / Math.hypot(x / main[0], z / main[2]);
    const distance = radius * random.range(0.35, 0.35 + 0.6 * params.spread);
    const y = -main[1] + half[1] * random.range(0.85, 1.05);
    blocks.push({ half, center: [x * distance, y, z * distance], rotate: orientation(10) });
  }
  return blocks;
}

function sampleBlock(block: Block, params: RockChunkParams, random: RandomStream): Vec3[] {
  const orientSamples = rotation(random.range(0, turn), random.range(0, turn), random.range(0, turn));
  const exponent = 2 + 8 * params.boxiness ** 2;
  return Array.from({ length: params.points }, (_, i) => {
    const y = 1 - 2 * (i + 0.5) / params.points;
    const radius = Math.sqrt(1 - y * y), angle = i * goldenAngle;
    const d = orientSamples([radius * Math.cos(angle), y, radius * Math.sin(angle)]);
    const surface = (Math.abs(d[0]) ** exponent + Math.abs(d[1]) ** exponent + Math.abs(d[2]) ** exponent) ** (1 / exponent);
    const scale = (1 + params.jitter * random.range(-1, 1)) / surface;
    const rotated = block.rotate(d.map((axis, j) => axis * block.half[j]! * scale) as Vec3);
    return rotated.map((axis, j) => axis + block.center[j]!) as Vec3;
  });
}

function blockHull(points: Vec3[], creaseAngle: number): ProcMesh | null {
  const flat = new Float32Array(points.flat());
  const indices = convexHull(flat);
  if (!indices) return null;

  // Hull indices refer to the input cloud. Drop interior points from the mesh.
  const source = [...new Set(indices)].sort((a, b) => a - b);
  const remap = new Map(source.map((index, vertex) => [index, vertex]));
  const positions = Float32Array.from(source.flatMap(index => pointAt(flat, index)));
  return splitNormalsByAngle({
    positions,
    normals: new Float32Array(positions.length),
    indices: indices.map(index => remap.get(index)!),
  }, creaseAngle);
}

function nearBounds(x: number, y: number, z: number, { min, max }: MeshBounds): boolean {
  return Math.hypot(
    Math.max(0, min[0] - x, x - max[0]),
    Math.max(0, min[1] - y, y - max[1]),
    Math.max(0, min[2] - z, z - max[2]),
  ) <= 0.15;
}

function mergeBlocks(hulls: ProcMesh[]): ProcMesh {
  // Blocks have disjoint indices, so splitting normals per hull gives the same
  // smoothing groups as splitting after merging and retains vertex ownership.
  const positions = new Float32Array(hulls.reduce((length, hull) => length + hull.positions.length, 0));
  const normals = new Float32Array(positions.length);
  const indices = new Uint32Array(hulls.reduce((length, hull) => length + hull.indices.length, 0));
  let offset = 0, indexOffset = 0;
  for (const hull of hulls) {
    positions.set(hull.positions, offset * 3);
    normals.set(hull.normals, offset * 3);
    for (const index of hull.indices) indices[indexOffset++] = index + offset;
    offset += hull.positions.length / 3;
  }
  const mesh: ProcMesh = { positions, normals, indices };
  colorize(mesh);

  // Approximate the cavity at block joins: inside or within 15 cm of another
  // block's bounds, darken low vertices using the normalized height in blue.
  const bounds = hulls.map(meshBounds), colors = mesh.colors!;
  let vertex = 0;
  hulls.forEach((hull, block) => {
    for (let i = 0; i < hull.positions.length / 3; i++, vertex++) {
      const [x, y, z] = pointAt(positions, vertex);
      if (bounds.some((other, j) => j !== block && nearBounds(x, y, z, other))) {
        const c = vertex * 4;
        colors[c] = Math.max(colors[c]!, 0.6 * (1 - colors[c + 2]!));
      }
    }
  });
  return mesh;
}

export function generateRockChunks(input: Readonly<Record<string, unknown>> = {}): ChunkResult {
  const params = normalizeRockChunkParams(input);
  const random = createStream(params.seed, "chunks/block");
  const blocks = layoutBlocks(params).map((block, i) => sampleBlock(block, params, random.fork(String(i))));
  const heights = blocks.flatMap(points => points.map(p => p[1]));
  const lowest = Math.min(...heights), embed = params.embedDepth + params.embedShare * (Math.max(...heights) - lowest);
  for (const points of blocks) for (const point of points) {
    point[1] = Math.max(point[1] - lowest - embed, -embed);
  }

  const lods: ProcMesh[] = [];
  let blocksBuilt = 0;
  for (let lod = 0; lod < params.lods; lod++) {
    const limit = Math.max(6, Math.round(params.points / 2 ** lod));
    const hulls: ProcMesh[] = [];
    for (const points of blocks) {
      // The sampler starts at the lexicographic minimum. Give Y priority to
      // keep the ground contact without changing the distance metric.
      const samples = lod === 0 ? points : simplifyHullPoints(points.map(([x, y, z]): Vec3 => [y, x, z]), limit)
        .map(([y, x, z]): Vec3 => [x, y, z]);
      const hull = blockHull(samples, params.creaseAngle);
      if (hull) hulls.push(hull);
    }
    if (!hulls.length) return { ok: false, report: { code: "hull-failed", message: `Could not construct any block hulls for LOD${lod}` } };
    if (lod === 0) blocksBuilt = hulls.length;
    lods.push(mergeBlocks(hulls));
  }
  const collider = rockCollider(lods[0]!.positions);
  if (!collider) return { ok: false, report: { code: "collider-failed", message: "Could not construct a volumetric collider" } };
  return { ok: true, lods, collider, stats: lods.map(meshStats), blocks: blocksBuilt };
}
