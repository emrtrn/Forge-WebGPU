// A road's centreline by distance: the frame a module's rings, its junctions and its ends share.
import type { Vec3 } from "../../core/index.ts";

const MIN_LENGTH = 1e-6;

function normalize(vector: Vec3): Vec3 {
  const inverseLength = 1 / (Math.sqrt(vector[0] * vector[0] + vector[1] * vector[1] + vector[2] * vector[2]) || 1);
  return [vector[0] * inverseLength, vector[1] * inverseLength, vector[2] * inverseLength];
}

interface PathPiece {
  start: Vec3;
  delta: Vec3;
  length: number;
  endDistance: number;
}

export interface SampledPath {
  pieces: PathPiece[];
  total: number;
}

export function pathSegmentLengths(points: readonly Vec3[]): SampledPath {
  const pieces: PathPiece[] = [];
  let total = 0;
  for (let i = 1; i < points.length; i += 1) {
    const start = points[i - 1]!;
    const end = points[i]!;
    const delta: Vec3 = [end[0] - start[0], end[1] - start[1], end[2] - start[2]];
    const length = Math.hypot(...delta);
    total += length;
    pieces.push({ start, delta, length, endDistance: total });
  }
  return { pieces, total };
}

export function samplePathAtDistance(path: SampledPath, requestedDistance: number): { position: Vec3; tangent: Vec3 } | null {
  const { pieces, total } = path;
  const distance = Math.min(total, Math.max(0, requestedDistance));
  let low = 0;
  let high = pieces.length - 1;
  // Exact joins use the incoming frame so adjacent end rings agree.
  while (low < high) {
    const middle = Math.floor((low + high) / 2);
    if (distance > pieces[middle]!.endDistance) low = middle + 1;
    else high = middle;
  }
  let consumed = pieces[low - 1]?.endDistance ?? 0;
  for (let i = low; i < pieces.length; i += 1) {
    const { length, start, delta } = pieces[i]!;
    // Match Forge's scan when the selected piece is too short to give a frame.
    if (distance > consumed + length && i < pieces.length - 1) {
      consumed += length;
      continue;
    }
    if (length <= MIN_LENGTH) continue;
    const local = (distance - consumed) / length;
    const position: Vec3 = [start[0] + delta[0] * local, start[1] + delta[1] * local, start[2] + delta[2] * local];
    return { position, tangent: normalize(delta) };
  }
  return null;
}

// ---- the ground plane ----

export type Vec2 = readonly [number, number];

export const flat = (p: Vec3): Vec2 => [p[0], p[2]];
export const distance = (a: Vec2, b: Vec2): number => Math.hypot(a[0] - b[0], a[1] - b[1]);
/** The module's +X for a direction: the side its positive section points lie on. */
export const rightOf = ([x, z]: Vec2): Vec2 => [z, -x];
export const add = (a: Vec2, b: Vec2, t: number): Vec2 => [a[0] + b[0] * t, a[1] + b[1] * t];
export const mix = (a: number, b: number, t: number): number => a + (b - a) * t;
export const dot = (a: Vec2, b: Vec2): number => a[0] * b[0] + a[1] * b[1];
export function unit([x, z]: Vec2): Vec2 {
  const length = Math.hypot(x, z) || 1;
  return [x / length, z / length];
}

export function frameAt(path: SampledPath, at: number): { point: Vec2; y: number; tangent: Vec2 } {
  const sample = samplePathAtDistance(path, at)!;
  return { point: flat(sample.position), y: sample.position[1], tangent: unit(flat(sample.tangent)) };
}

/** The nearest place on a path in the ground plane, between two distances. */
export function nearest(path: SampledPath, [x, z]: Vec2, from = 0, to = path.total): { gap: number; at: number; lateral: number } {
  let best = { gap: Infinity, at: 0, lateral: 0 };
  for (const { start, delta, length, endDistance } of path.pieces) {
    if (endDistance < from || endDistance - length > to) continue;
    const square = delta[0] * delta[0] + delta[2] * delta[2];
    if (square <= 1e-12) continue;
    const t = Math.max(0, Math.min(1, ((x - start[0]) * delta[0] + (z - start[2]) * delta[2]) / square));
    const dx = x - start[0] - delta[0] * t, dz = z - start[2] - delta[2] * t;
    const gap = Math.hypot(dx, dz);
    if (gap >= best.gap) continue;
    // The sign of the module's +X.
    const lateral = (dx * delta[2] - dz * delta[0]) >= 0 ? gap : -gap;
    best = { gap, at: endDistance - length + length * t, lateral };
  }
  return best;
}
