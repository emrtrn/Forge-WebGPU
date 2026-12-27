import type { RiverWaterRibbonData } from "../riverRibbon.ts";
import { RiverSurfaceQuery } from "../riverSurface.ts";
import { riverCalmPockets, riverCalmSpeed } from "../riverCalm.ts";
import type { Vec3 } from "../../../core/index.ts";
import type { RiverHabitatPatch } from "./riverHabitat.ts";
import type { FoliageTrace } from "../../foliage/foliageTrace.ts";
import type { FoliageSurface, FoliageCellRequest, GeneratedFoliageCell } from "../../foliage/proceduralFoliage.ts";
import type { RiverCover } from "./riverSurfaceCover.ts";

export type RiverSurfaceAnchor = NonNullable<ReturnType<typeof riverSurfaceAnchor>>;

/** The first wet triangle, as in RiverSurfaceQuery.sampleAt. Gradients are per world metre in X, Z. */
export function riverSurfaceAnchor(ribbon: RiverWaterRibbonData, query: RiverSurfaceQuery, x: number, z: number,
  calm?: Float32Array, labels?: Uint32Array) {
  const [ox, oy, oz] = query.origin, u = x - ox, v = z - oz;
  const { positions: p, indices } = ribbon;
  for (const t of query.candidates(u, v, u, v)) {
    const weights = query.barycentric(t, u, v);
    if (!weights || weights.some(w => w < -1e-7)) continue;
    const a = indices[3 * t]!, b = indices[3 * t + 1]!, c = indices[3 * t + 2]!;
    const bx = p[3 * b]! - p[3 * a]!, bz = p[3 * b + 2]! - p[3 * a + 2]!;
    const cx = p[3 * c]! - p[3 * a]!, cz = p[3 * c + 2]! - p[3 * a + 2]!;
    const det = bx * cz - bz * cx; // barycentric already rejected degenerate triangles
    const plane = (va: number, vb: number, vc: number) => {
      const db = vb - va, dc = vc - va;
      return {
        value: weights[0] * va + weights[1] * vb + weights[2] * vc,
        grad: [(db * cz - dc * bz) / det, (bx * dc - cx * db) / det] as const,
      };
    };
    const channel = (values: ArrayLike<number>) => plane(values[a]!, values[b]!, values[c]!);
    const depth = channel(ribbon.bedDepths);
    if (depth.value <= 1e-5) continue;
    const level = plane(p[3 * a + 1]!, p[3 * b + 1]!, p[3 * c + 1]!);
    const travel = channel(ribbon.travel), lateral = channel(ribbon.lateralOffsets);
    // Match waterFoam.y: slow each vertex before interpolating the triangle.
    const velocity = (i: number) => calm ? Math.fround(riverCalmSpeed(ribbon.flowSpeedMultipliers[i]!, calm[i]!)) : ribbon.flowSpeedMultipliers[i]!;
    const speed = plane(velocity(a), velocity(b), velocity(c));
    const direction = (axis: number) => weights[0] * ribbon.flowDirections[a * 2 + axis]!
      + weights[1] * ribbon.flowDirections[b * 2 + axis]! + weights[2] * ribbon.flowDirections[c * 2 + axis]!;
    const fx = direction(0), fz = direction(1), length = Math.hypot(fx, fz);
    return {
      flowX: length > 1e-6 ? fx / length : 0, flowZ: length > 1e-6 ? fz / length : 0,
      x, z, level: oy + level.value, travel: travel.value, lateral: lateral.value, depth: depth.value, speed: speed.value,
      ...(calm ? { calm: channel(calm).value } : {}),
      ...(labels ? { pocket: labels[[a, b, c][weights.indexOf(Math.max(...weights))]!]! } : {}),
      grad: {
        level: level.grad, travel: travel.grad, lateral: lateral.grad, depth: depth.grad,
        // Local flow or a profile transition can change speed between adjacent rows.
        ...(speed.grad[0] || speed.grad[1] ? { speed: speed.grad } : {}),
      },
    };
  }
  return null;
}

export const RIVER_FLOAT_CELL = 0.5;
export const riverFloatKey = (x: number, z: number) => Math.floor(x / RIVER_FLOAT_CELL) + "_" + Math.floor(z / RIVER_FLOAT_CELL);

export interface RiverFloatGrid {
  readonly index: Map<string, number>;
  readonly anchors: RiverSurfaceAnchor[];
  readonly areas: number[];
}

export function riverFloatAnchor(grid: RiverFloatGrid | undefined, x: number, z: number) {
  const index = grid?.index.get(riverFloatKey(x, z));
  return index === undefined ? undefined : grid!.anchors[index];
}

export function riverFloatSeeds(grid: RiverFloatGrid, matrices: Float32Array, count: number) {
  const seeds = new Uint32Array(count);
  for (let i = 0; i < count; i++) {
    const key = riverFloatKey(matrices[i * 16 + 12]!, matrices[i * 16 + 14]!);
    const index = grid.index.get(key);
    if (index === undefined) throw new Error("Missing river wave anchor " + key);
    seeds[i] = index;
  }
  return seeds;
}

// A single plane cannot follow a fold or a step. Check the adjoining metre before
// extending it across a cell and the rim of a pad.
function fitsPlane(query: RiverSurfaceQuery, a: RiverSurfaceAnchor) {
  const [gx, gz] = a.grad.level;
  for (let i = 0; i < 8; i++) {
    const dx = Math.cos(i * Math.PI / 4), dz = Math.sin(i * Math.PI / 4);
    const hit = query.sampleAt(a.x + dx, a.z + dz);
    if (hit && Math.abs(a.level + gx * dx + gz * dz - hit.level) > 0.002) return false;
  }
  return true;
}

/** Only sample metre squares where the bilinear habitat can reach the surface band. */
export function* riverFloatGridSteps(ribbon: RiverWaterRibbonData, origin: Vec3, calm: Float32Array,
  patches: Iterable<RiverHabitatPatch>): Generator<void, RiverFloatGrid> {
  const { labels, areas } = riverCalmPockets(ribbon, calm);
  const query = new RiverSurfaceQuery(ribbon.surface, origin);
  const index = new Map<string, number>(), anchors: RiverSurfaceAnchor[] = [];
  for (const patch of patches) {
    const values = patch.calm, stride = Math.sqrt(values.length);
    for (let j = 0; j < stride - 1; j++) {
      if (j % 8 === 0) yield;
      for (let i = 0; i < stride - 1; i++) {
        const k = j * stride + i;
        if (Math.max(values[k]!, values[k + 1]!, values[k + stride]!, values[k + stride + 1]!) < 0.35) continue;
        for (let dz = RIVER_FLOAT_CELL / 2; dz < 1; dz += RIVER_FLOAT_CELL) {
          for (let dx = RIVER_FLOAT_CELL / 2; dx < 1; dx += RIVER_FLOAT_CELL) {
            const x = patch.minX + i + dx, z = patch.minZ + j + dz;
            const anchor = riverSurfaceAnchor(ribbon, query, x, z, calm, labels);
            if (!anchor?.pocket || (anchor.calm ?? 0) < 0.35 || !fitsPlane(query, anchor)) continue;
            index.set(riverFloatKey(x, z), anchors.length);
            anchors.push(anchor);
          }
        }
      }
    }
  }
  return { index, anchors, areas };
}

export function applyRiverCover(cover: RiverCover, cell: GeneratedFoliageCell, surface: FoliageSurface,
  request: FoliageCellRequest, trace?: FoliageTrace): GeneratedFoliageCell {
  const remaining = { ...cover.budget[request.cellX + "_" + request.cellZ] };
  const m = cell.matrices;
  let count = 0;
  for (let i = 0; i < cell.count; i++) {
    const j = i * 16, x = m[j + 12]!, z = m[j + 14]!;
    const anchor = surface.floatingAt?.(cover.body, x, z), p = anchor?.pocket;
    if (!p || (surface.water?.(cover.body, x, z)?.calm ?? 0) < 0.35) { trace?.("habitat", x, z); continue; }
    const radius = cover.radius * Math.hypot(m[j]!, m[j + 1]!, m[j + 2]!);
    // At a shear line extrapolating the cell's speed across a leaf can turn a
    // ripple into a full wave. Keep the speed change under a quarter per leaf.
    const reach = radius + Math.hypot(x - anchor.x, z - anchor.z);
    if (anchor.grad.speed && Math.hypot(...anchor.grad.speed) * reach > 0.25) { trace?.("habitat", x, z); continue; }
    const area = Math.PI * radius ** 2;
    if (!(remaining[p]! >= area)) { trace?.("budget", x, z); continue; }
    remaining[p] = remaining[p]! - area;
    m[j + 13] = anchor.level;
    if (count !== i) m.copyWithin(count * 16, j, j + 16);
    count++;
  }
  return { matrices: m.subarray(0, count * 16), count };
}
