/**
 * The lake bed surface (docs/planned/PLE_PROCEDURAL_LAKE_ECOSYSTEM_PLAN.md, PLE-06a; K-PLE-3, user 2026-12-01):
 * a mesh over the terrain faces a lake covers, a few centimetres above them, that carries its own mix of up
 * to four bed materials (cobble, rippled sand, silt, gravel) as vertex weights. The terrain is not cut, takes
 * no paint layer and nothing is saved: the mesh is rebuilt with the lake's shape (moved, re-levelled, terrain
 * edited) from the shape the water binding publishes and the ecosystem's water field (PLE-01).
 *
 * - Faces: the lake's connected wet terrain triangles (the b-c diagonal of `LakeWaterFieldInput.wet`) with
 *   at least one corner deeper than `edgeStart`. The drawn edge is the material's: it cuts each pixel
 *   shallower than a noisy depth between `edgeStart` and `edgeEnd`, so the bed ends just under the water
 *   line with a ragged, world-fixed border, under the shallow-water transition and the foam.
 * - Height: the terrain's own heights plus `lift`, plus where the terrain's coarser LOD grids (stride 2, 4,
 *   … up to `lodLevels`) pass above the fine surface, that excess, so a coarse terrain patch does not pierce
 *   the bed. The extra lift is capped (`maxLodLift`, and half the depth) so the bed never leaves the water.
 * - Depth: per vertex, the lake level minus the terrain height (not lifted): the material's edge reads it.
 * - Weights: per slot, the product of its depth / shore distance / shelter / slope bands times a value noise
 *   factor, normalised to a sum of 1 (all zero: the first slot). Channels from the field (PLE-01).
 * - Chunks: `chunkCells` × `chunkCells` grid cells each, so a large lake culls by part; a World Builder lake
 *   is one chunk. Every kept triangle is in exactly one chunk.
 *
 * Pure and deterministic, Node-loadable; built off the frame through `CooperativeWork` like the field.
 */
import { terrainMaskBand, terrainMaskNoise } from "../../terrain/terrainMask.ts";
import { finishWork } from "../../work/cooperativeWork.ts";
import type { LakeWaterField, LakeWaterFieldInput } from "./lakeWaterField.ts";

export const LAKE_BED_MAX_SLOTS = 4;

export interface LakeBedBand {
  readonly enabled: boolean;
  readonly min: number;
  readonly max: number;
  readonly falloff: number;
}

export interface LakeBedSlot {
  /** Overall multiplier of the slot's weight. */
  readonly weight: number;
  /** Metres below the lake level. */
  readonly depth: LakeBedBand;
  /** Signed shore distance, metres, positive in water. */
  readonly distance: LakeBedBand;
  /** 0 exposed .. 1 sheltered. */
  readonly shelter: LakeBedBand;
  /** Degrees. */
  readonly slope: { readonly min: number; readonly max: number; readonly falloff: number };
  /** The weight times 1 + amount × noise (−1..1), clamped at 0; patches `scale` metres across. */
  readonly noise: { readonly amount: number; readonly scale: number };
}

export interface LakeBedParams {
  /** Faces whose every corner is shallower than this (metres) are left out. */
  readonly edgeStart: number;
  /** Metres above the terrain. Default {@link LAKE_BED_LIFT}. */
  readonly lift?: number;
  /** Coarse terrain grids the lift covers (stride 2^1 .. 2^n). Default {@link LAKE_BED_LOD_LEVELS}. */
  readonly lodLevels?: number;
  /** Most extra lift for the coarse grids, metres. Default {@link LAKE_BED_MAX_LOD_LIFT}. */
  readonly maxLodLift?: number;
  /** World X / Z of the terrain grid's vertex (0, 0): coarse grids align to it. Default: the lake grid's own. */
  readonly gridOrigin?: readonly [number, number];
  /** Grid cells per chunk side. Default {@link LAKE_BED_CHUNK_CELLS}. */
  readonly chunkCells?: number;
  /** 1 to 4 slots. */
  readonly slots: readonly LakeBedSlot[];
}

export interface LakeBedChunk {
  /** World positions, three per vertex. */
  readonly positions: Float32Array;
  /** World normals of the terrain (smooth), three per vertex. */
  readonly normals: Float32Array;
  /** Slot weights, four per vertex, summing to 1. */
  readonly weights: Float32Array;
  /** Lake level minus terrain height, metres, one per vertex. */
  readonly depths: Float32Array;
  readonly indices: Uint32Array;
  readonly min: readonly [number, number, number];
  readonly max: readonly [number, number, number];
}

export interface LakeBedMesh {
  readonly chunks: readonly LakeBedChunk[];
  readonly triangles: number;
  readonly vertices: number;
  readonly bytes: number;
}

export const LAKE_BED_LIFT = 0.03;
export const LAKE_BED_LOD_LEVELS = 2;
export const LAKE_BED_MAX_LOD_LIFT = 0.25;
export const LAKE_BED_CHUNK_CELLS = 128;
const BATCH = 4096;

const band = (b: LakeBedBand, value: number): number => (b.enabled ? terrainMaskBand(value, b.min, b.max, b.falloff) : 1);

/** One vertex's slot weights (normalised, the first slot when all are zero) into `out` at `offset`. */
export function lakeBedWeights(slots: readonly LakeBedSlot[], sample: { depth: number; distance: number; shelter: number; slope: number; x: number; z: number },
  seed: number, out: Float32Array, offset = 0): void {
  let total = 0;
  for (let i = 0; i < LAKE_BED_MAX_SLOTS; i++) {
    const slot = slots[i];
    let w = 0;
    if (slot && slot.weight > 0) {
      w = slot.weight * band(slot.depth, sample.depth) * band(slot.distance, sample.distance) * band(slot.shelter, sample.shelter)
        * terrainMaskBand(sample.slope, slot.slope.min, slot.slope.max, slot.slope.falloff);
      if (w > 0 && slot.noise.amount > 0) w *= Math.max(0, 1 + slot.noise.amount * terrainMaskNoise(sample.x, sample.z, slot.noise.scale, (seed + i * 7_919) >>> 0));
    }
    out[offset + i] = w;
    total += w;
  }
  if (total > 0) for (let i = 0; i < LAKE_BED_MAX_SLOTS; i++) out[offset + i] = out[offset + i]! / total;
  else { out.fill(0, offset, offset + LAKE_BED_MAX_SLOTS); out[offset] = 1; }
}

export function* lakeBedMeshSteps(input: LakeWaterFieldInput, field: LakeWaterField, params: LakeBedParams, seed: number): Generator<void, LakeBedMesh> {
  const { nx, nz, spacing, heights: h, level, wet, min } = input;
  if (field.nx !== nx || field.nz !== nz || field.spacing !== spacing || field.min[0] !== min[0] || field.min[1] !== min[1]) {
    throw new Error("Lake bed: the field's grid is not the shape's");
  }
  if (params.slots.length < 1 || params.slots.length > LAKE_BED_MAX_SLOTS) throw new Error(`Lake bed: 1 to ${LAKE_BED_MAX_SLOTS} slots`);
  const width = nx + 1, count = width * (nz + 1);
  const lift = params.lift ?? LAKE_BED_LIFT, levels = Math.max(0, Math.floor(params.lodLevels ?? LAKE_BED_LOD_LEVELS));
  const maxLodLift = params.maxLodLift ?? LAKE_BED_MAX_LOD_LIFT, chunkCells = Math.max(1, Math.floor(params.chunkCells ?? LAKE_BED_CHUNK_CELLS));
  const origin = params.gridOrigin ?? min;
  // The lake grid's vertex (0, 0) in the terrain's grid.
  const ox = Math.round((min[0] - origin[0]) / spacing), oz = Math.round((min[1] - origin[1]) / spacing);
  const depthAt = (v: number): number => level - h[v]!;
  let work = 0;

  // Faces kept, and the vertices they use.
  const kept = new Uint8Array(nx * nz * 2), used = new Uint8Array(count);
  for (let t = 0; t < kept.length; t++) {
    if (wet[t]) {
      const cell = t >> 1, a = Math.floor(cell / nx) * width + cell % nx;
      const v0 = t & 1 ? a + 1 : a, v1 = a + width, v2 = t & 1 ? a + width + 1 : a + 1;
      if (Math.max(depthAt(v0), depthAt(v1), depthAt(v2)) > params.edgeStart) {
        kept[t] = 1; used[v0] = 1; used[v1] = 1; used[v2] = 1;
      }
    }
    if (++work % BATCH === 0) yield;
  }

  // Per used vertex: lifted height, normal, weights.
  const lifted = new Float32Array(count), normals = new Float32Array(count * 3), weights = new Float32Array(count * 4);
  const sample = { depth: 0, distance: 0, shelter: 0, slope: 0, x: 0, z: 0 };
  // Height of the terrain's coarse grid (stride s) at lake vertex (x, z): the larger of the cell's two triangulations; null off the grid.
  const coarse = (x: number, z: number, s: number): number | null => {
    const gx = ox + x, gz = oz + z;
    const x0 = Math.floor(gx / s) * s - ox, z0 = Math.floor(gz / s) * s - oz;
    const x1 = x0 + s, z1 = z0 + s;
    if (x0 < 0 || z0 < 0 || x1 > nx || z1 > nz) return null;
    const fx = (x - x0) / s, fz = (z - z0) / s;
    const a = h[z0 * width + x0]!, b = h[z0 * width + x1]!, c = h[z1 * width + x0]!, d = h[z1 * width + x1]!;
    const bc = fx + fz <= 1 ? a + (b - a) * fx + (c - a) * fz : d + (c - d) * (1 - fx) + (b - d) * (1 - fz);
    const ad = fx >= fz ? a + (b - a) * fx + (d - b) * fz : a + (c - a) * fz + (d - c) * fx;
    return Math.max(bc, ad);
  };
  for (let v = 0; v < count; v++) {
    if (used[v]) {
      const x = v % width, z = Math.floor(v / width), height = h[v]!;
      let excess = 0;
      for (let level = 1; level <= levels; level++) {
        const top = coarse(x, z, 1 << level);
        if (top !== null && top - height > excess) excess = top - height;
      }
      const depth = depthAt(v);
      lifted[v] = height + lift + Math.max(0, Math.min(excess, maxLodLift, depth * 0.5 - lift));
      const xl = Math.max(0, x - 1), xr = Math.min(nx, x + 1), zl = Math.max(0, z - 1), zr = Math.min(nz, z + 1);
      const hx = (h[z * width + xr]! - h[z * width + xl]!) / ((xr - xl) * spacing);
      const hz = (h[zr * width + x]! - h[zl * width + x]!) / ((zr - zl) * spacing);
      const inv = 1 / Math.hypot(hx, 1, hz);
      normals[v * 3] = -hx * inv; normals[v * 3 + 1] = inv; normals[v * 3 + 2] = -hz * inv;
      sample.depth = depth; sample.distance = field.distance[v]!; sample.shelter = field.shelter[v]!;
      sample.slope = Math.atan(Math.hypot(hx, hz)) * 180 / Math.PI;
      sample.x = min[0] + x * spacing; sample.z = min[1] + z * spacing;
      lakeBedWeights(params.slots, sample, seed, weights, v * 4);
    }
    if (++work % BATCH === 0) yield;
  }

  // Chunks by cell.
  const chunksX = Math.ceil(nx / chunkCells), chunksZ = Math.ceil(nz / chunkCells);
  const chunks: LakeBedChunk[] = [];
  const remap = new Int32Array(count).fill(-1);
  let triangles = 0, vertices = 0, bytes = 0;
  for (let cz = 0; cz < chunksZ; cz++) for (let cx = 0; cx < chunksX; cx++) {
    const order: number[] = [], indices: number[] = [];
    for (let z = cz * chunkCells; z < Math.min(nz, (cz + 1) * chunkCells); z++) {
      for (let x = cx * chunkCells; x < Math.min(nx, (cx + 1) * chunkCells); x++) {
        const cell = z * nx + x, a = z * width + x;
        for (let t = 0; t < 2; t++) {
          if (!kept[cell * 2 + t]) continue;
          const tri = t ? [a + 1, a + width, a + width + 1] : [a, a + width, a + 1];
          for (const v of tri) {
            if (remap[v]! < 0) { remap[v] = order.length; order.push(v); }
            indices.push(remap[v]!);
          }
        }
        if (++work % BATCH === 0) yield;
      }
    }
    for (const v of order) remap[v] = -1;
    if (indices.length === 0) continue;
    const n = order.length;
    const positions = new Float32Array(n * 3), chunkNormals = new Float32Array(n * 3), chunkWeights = new Float32Array(n * 4), depths = new Float32Array(n);
    const lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity];
    order.forEach((v, i) => {
      const p = [min[0] + (v % width) * spacing, lifted[v]!, min[1] + Math.floor(v / width) * spacing];
      positions.set(p, i * 3);
      for (let k = 0; k < 3; k++) { lo[k] = Math.min(lo[k]!, p[k]!); hi[k] = Math.max(hi[k]!, p[k]!); }
      chunkNormals.set(normals.subarray(v * 3, v * 3 + 3), i * 3);
      chunkWeights.set(weights.subarray(v * 4, v * 4 + 4), i * 4);
      depths[i] = depthAt(v);
    });
    const chunk: LakeBedChunk = {
      positions, normals: chunkNormals, weights: chunkWeights, depths, indices: Uint32Array.from(indices),
      min: lo as [number, number, number], max: hi as [number, number, number],
    };
    chunks.push(chunk);
    triangles += indices.length / 3; vertices += n;
    bytes += positions.byteLength + chunkNormals.byteLength + chunkWeights.byteLength + depths.byteLength + chunk.indices.byteLength;
    yield;
  }
  return { chunks, triangles, vertices, bytes };
}

export function buildLakeBedMesh(input: LakeWaterFieldInput, field: LakeWaterField, params: LakeBedParams, seed: number): LakeBedMesh {
  return finishWork(lakeBedMeshSteps(input, field, params, seed));
}
