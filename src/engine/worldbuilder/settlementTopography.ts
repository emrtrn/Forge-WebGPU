import { cellCenter, createField, distanceField, heightField, slopeField, type Field, type GridSpec } from "./field.ts";
import { protectedMask, waterSources } from "./masks.ts";
import { oceanLandDistance } from "./island.ts";
import type { WorldPoint } from "./normalize.ts";
import type { RouteContext } from "./route.ts";

export const PARCEL_SLOPE_LIMIT_DEG = 14;
export const CONTOUR_MIN_SLOPE_DEG = 3;
const CARDINAL_STEPS = [[1, 0], [-1, 0], [0, 1], [0, -1]] as const;

export const DEFAULT_FLOOD_MARGIN = 3;
/** Water within this distance of a centre can flood it, metres (rivers and unknown kinds). */
export const FLOOD_REACH = 200;
/** Flood reach and margin by plan water kind; other kinds flood as a river. */
export const FLOOD_BY_KIND: Readonly<Record<string, { reach: number; margin: number }>> = {
  stream: { reach: 30, margin: 1 },
  creek: { reach: 30, margin: 1 },
  lake: { reach: 100, margin: 2 },
  pond: { reach: 30, margin: 1 },
};
/** Spacing of the level samples along a water's centre line, metres. */
const LEVEL_STEP = 8;

export type GroundExclusion = "steep" | "water" | "flood" | "protected" | "offTerrain";
const EXCLUSIONS = ["steep", "water", "flood", "protected", "offTerrain"] as const;

export function groundExclusion(code: number): GroundExclusion | undefined {
  return EXCLUSIONS[code - 1];
}

/** Shared natural-ground limits for site scoring and connected core growth. */
export function settlementGround(context: RouteContext, spec: GridSpec, maxParcelSlope = PARCEL_SLOPE_LIMIT_DEG, floodMargin?: number) {
  const heights = heightField(spec, context.sampleHeight);
  const slopes = slopeField(heights);
  const parcelSlopes = coreMeans(slopes, 1).mean;
  const water = waterLevels(spec, context);
  const guarded = protectedMask(spec, context).field.values;
  const blocked = new Uint8Array(heights.values.length);
  const waterDistance = new Float32Array(blocked.length).fill(Infinity);
  const code = (reason: GroundExclusion) => EXCLUSIONS.indexOf(reason) + 1;
  for (let cell = 0; cell < blocked.length; cell++) {
    const height = heights.values[cell]!;
    if (!Number.isFinite(height)) {
      blocked[cell] = code("offTerrain");
      continue;
    }
    if (guarded[cell]! >= 0.5) {
      blocked[cell] = code("protected");
      continue;
    }
    for (const source of water) {
      const distance = source.distance.values[cell]!;
      waterDistance[cell] = Math.min(waterDistance[cell]!, distance);
      if (distance <= 10) {
        blocked[cell] = code("water");
        break;
      }
      if (distance < source.reach && height < source.level[cell]! + (floodMargin ?? source.margin)) blocked[cell] = code("flood");
    }
    if (!blocked[cell] && !(parcelSlopes[cell]! <= maxParcelSlope)) blocked[cell] = code("steep");
  }
  return { spec, heights, slopes, blocked, waterDistance };
}

/** Area of the dry, parcel-suitable component of each cell. Corner contact
 * alone cannot join two buildable pockets. */
export function connectedParcelArea(spec: GridSpec, blocked: Uint8Array): Float64Array {
  const areas = new Float64Array(blocked.length);
  const visited = new Uint8Array(blocked.length);
  const cellArea = spec.cellSize ** 2;
  for (let start = 0; start < blocked.length; start++) {
    if (visited[start] || blocked[start]) continue;
    const component = [start];
    visited[start] = 1;
    for (let at = 0; at < component.length; at++) {
      for (const next of adjacentCells(spec, component[at]!)) {
        if (visited[next] || blocked[next]) continue;
        visited[next] = 1;
        component.push(next);
      }
    }
    for (const cell of component) areas[cell] = component.length * cellArea;
  }
  return areas;
}

/** Share of cardinal approach legs below the road's longitudinal grade limit.
 * A steep parcel cell can still have an almost level approach across its face. */
export function roadApproachShare(ground: ReturnType<typeof settlementGround>, maxSlopeDeg: number): Field {
  const { spec, heights, blocked } = ground;
  const field = createField(spec);
  const rise = slopeGrade(maxSlopeDeg) * spec.cellSize;
  const dry = (cell: number) => !blocked[cell] || groundExclusion(blocked[cell]!) === "steep";
  for (let cell = 0; cell < blocked.length; cell++) {
    if (!dry(cell)) continue;
    const y = heights.values[cell]!;
    for (const next of adjacentCells(spec, cell)) {
      if (dry(next) && Math.abs(heights.values[next]! - y) <= rise) field.values[cell]! += 0.25;
    }
  }
  return field;
}

function* adjacentCells({ width, depth }: GridSpec, cell: number): Generator<number> {
  const i = cell % width, j = Math.floor(cell / width);
  for (const [di, dj] of CARDINAL_STEPS) {
    const a = i + di, b = j + dj;
    if (a >= 0 && b >= 0 && a < width && b < depth) yield b * width + a;
  }
}

export type TerrainHeight = (x: number, z: number) => number | null;
export const slopeDegrees = (grade: number): number => Math.atan(grade) * 180 / Math.PI;
export const slopeGrade = (degrees: number): number => Math.tan(degrees * Math.PI / 180);

export function terrainGradient([x, z]: WorldPoint, height: TerrainHeight, step: number): WorldPoint | null {
  const east = height(x + step, z), west = height(x - step, z);
  const north = height(x, z + step), south = height(x, z - step);
  if (east === null || west === null || north === null || south === null) return null;
  return [(east - west) / (2 * step), (north - south) / (2 * step)];
}

export function sampleLocalTopography(point: WorldPoint, height: TerrainHeight, step = 8) {
  const elevation = height(...point);
  const gradient = terrainGradient(point, height, step);
  if (elevation === null || !gradient) return null;
  const grade = Math.hypot(...gradient);
  const [x, z] = point;
  const roughnessM = Math.max(
    Math.abs((height(x + step, z)! + height(x - step, z)!) / 2 - elevation),
    Math.abs((height(x, z + step)! + height(x, z - step)!) / 2 - elevation),
  );
  const downhill: WorldPoint | null = grade > 1e-6 ? [-gradient[0] / grade, -gradient[1] / grade] : null;
  return { elevation, slopeDeg: slopeDegrees(grade), roughnessM, downhill };
}

/** Mean of a field over a (2k+1)² window and the window's no-data share, by summed-area tables. */
export function coreMeans(field: Field, k: number): { mean: Float32Array; offShare: Float32Array } {
  const { width, depth, values } = field;
  const sums = new Float64Array((width + 1) * (depth + 1));
  const gaps = new Float64Array((width + 1) * (depth + 1));
  for (let j = 0; j < depth; j += 1) {
    for (let i = 0; i < width; i += 1) {
      const value = values[j * width + i]!;
      const at = (j + 1) * (width + 1) + (i + 1);
      const up = j * (width + 1) + (i + 1);
      const left = (j + 1) * (width + 1) + i;
      const diagonal = j * (width + 1) + i;
      sums[at] = (Number.isNaN(value) ? 0 : value) + sums[up]! + sums[left]! - sums[diagonal]!;
      gaps[at] = (Number.isNaN(value) ? 1 : 0) + gaps[up]! + gaps[left]! - gaps[diagonal]!;
    }
  }
  const box = (table: Float64Array, i0: number, j0: number, i1: number, j1: number): number =>
    table[(j1 + 1) * (width + 1) + (i1 + 1)]! - table[j0 * (width + 1) + (i1 + 1)]!
    - table[(j1 + 1) * (width + 1) + i0]! + table[j0 * (width + 1) + i0]!;
  const mean = new Float32Array(width * depth);
  const offShare = new Float32Array(width * depth);
  for (let j = 0; j < depth; j += 1) {
    for (let i = 0; i < width; i += 1) {
      const i0 = i - k;
      const j0 = j - k;
      const i1 = i + k;
      const j1 = j + k;
      const window = (2 * k + 1) * (2 * k + 1);
      // Cells past the grid edge count as no data.
      const ci0 = Math.max(0, i0);
      const cj0 = Math.max(0, j0);
      const ci1 = Math.min(width - 1, i1);
      const cj1 = Math.min(depth - 1, j1);
      const inside = (ci1 - ci0 + 1) * (cj1 - cj0 + 1);
      const missing = box(gaps, ci0, cj0, ci1, cj1) + (window - inside);
      const known = window - missing;
      mean[j * width + i] = known > 0 ? box(sums, ci0, cj0, ci1, cj1) / known : Number.NaN;
      offShare[j * width + i] = missing / window;
    }
  }
  return { mean, offShare };
}

export interface WaterLevel {
  /** Distance to the water per cell, metres, capped at `FLOOD_REACH`. */
  distance: Field;
  /** Water surface level per cell within `reach`: a lake's lowest shore, a stream's nearest point. */
  level: Float32Array;
  /** Flood reach and margin of the water's kind (`FLOOD_BY_KIND`). */
  reach: number;
  margin: number;
}

/** Each plan water's distance field, local level and flood reach. */
export function waterLevels(spec: GridSpec, context: RouteContext): WaterLevel[] {
  const result: WaterLevel[] = [];
  if (context.ocean) {
    const distance = createField(spec);
    for (let j = 0; j < spec.depth; j++) for (let i = 0; i < spec.width; i++) {
      const [x, z] = cellCenter(spec, i, j);
      distance.values[j * spec.width + i] = oceanLandDistance(context.ocean, x, z) - spec.cellSize * Math.SQRT1_2;
    }
    result.push({ distance, level: new Float32Array(spec.width * spec.depth).fill(context.ocean.surfaceLevel), reach: FLOOD_REACH, margin: DEFAULT_FLOOD_MARGIN });
  }
  const sources = waterSources(context).sources;
  context.recipe.plan.water.forEach((water, index) => {
    const source = sources[index];
    if (!source) return;
    const flood = FLOOD_BY_KIND[water.kind] ?? { reach: FLOOD_REACH, margin: DEFAULT_FLOOD_MARGIN };
    const distance = distanceField(spec, [source], FLOOD_REACH);
    const level = new Float32Array(spec.width * spec.depth).fill(Number.NaN);
    if (source.kind === "polyline") {
      // Level samples along the centre line; each cell takes the nearest one's.
      const samples: Array<{ point: WorldPoint; height: number }> = [];
      for (let leg = 1; leg < source.points.length; leg += 1) {
        const a = source.points[leg - 1]!;
        const b = source.points[leg]!;
        const steps = Math.max(1, Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1]) / LEVEL_STEP));
        for (let step = leg === 1 ? 0 : 1; step <= steps; step += 1) {
          const point: WorldPoint = [a[0] + ((b[0] - a[0]) * step) / steps, a[1] + ((b[1] - a[1]) * step) / steps];
          const height = context.sampleHeight(point[0], point[1]);
          if (height !== null) samples.push({ point, height });
        }
      }
      if (samples.length === 0) return;
      for (let cell = 0; cell < level.length; cell += 1) {
        if (distance.values[cell]! >= flood.reach) continue;
        const [x, z] = cellCenter(spec, cell % spec.width, Math.floor(cell / spec.width));
        let best = Infinity;
        for (const sample of samples) {
          const d = (sample.point[0] - x) ** 2 + (sample.point[1] - z) ** 2;
          if (d < best) {
            best = d;
            level[cell] = sample.height;
          }
        }
      }
    } else {
      const points = source.kind === "polygon" ? source.polygon : [source.position];
      const heights = points.map(([x, z]) => context.sampleHeight(x, z)).filter((height): height is number => height !== null);
      if (heights.length === 0) return;
      level.fill(Math.min(...heights));
    }
    result.push({ distance, level, reach: flood.reach, margin: flood.margin });
  });
  return result;
}

export function cellIndex(spec: GridSpec, x: number, z: number): number {
  const i = Math.min(spec.width - 1, Math.max(0, Math.floor((x - spec.origin[0]) / spec.cellSize)));
  const j = Math.min(spec.depth - 1, Math.max(0, Math.floor((z - spec.origin[1]) / spec.cellSize)));
  return j * spec.width + i;
}
