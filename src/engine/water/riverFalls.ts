import type { Vec3 } from "../../core/index.ts";
import type { ForgeLandscapeSpline } from "../terrain/landscape.ts";

export const RIVER_FALL_GRADE = 1;
export const RIVER_FALL_MIN_DROP = 0.5;

/** Metres below a fall's foot where the water runs out over the end of the terrain's ramp: two terrain quads. */
export const RIVER_FALL_RUNOUT = 4;
/** Rows there are this close, so the water follows the ramp's edge. */
const RUNOUT_SPACING = 0.4;

function horizontal(a: Vec3, b: Vec3): number {
  return Math.hypot(b[0] - a[0], b[2] - a[2]);
}

export function riverFallSegments(spline: ForgeLandscapeSpline): ReadonlySet<string> {
  const points = new Map(spline.points.map(point => [point.id, point.position]));
  const falls = new Set<string>();
  for (const segment of spline.segments) {
    const start = points.get(segment.startPointId);
    const end = points.get(segment.endPointId);
    if (!start || !end) continue;
    const drop = start[1] - end[1];
    if (drop >= RIVER_FALL_MIN_DROP && drop / Math.max(horizontal(start, end), 1e-6) >= RIVER_FALL_GRADE) {
      falls.add(segment.id);
    }
  }
  return falls;
}

export interface RiverFallShape {
  row: number;
  foot: number;
  height: number;
  run: number;
  seconds: number;
  /** Metres of the height the water falls by the slope it had at the lip. */
  initialDrop: number;
}

export function shapeRiverFalls<T extends { position: Vec3; width: number; falloff: number; segmentId: string }>(
  samples: readonly T[],
  fallSegments: ReadonlySet<string>,
): { samples: (T & { fallAge?: number })[]; falls: RiverFallShape[] } {
  const first = fallSegments.size ? samples.findIndex((sample, i) => i > 0 && fallSegments.has(sample.segmentId)) : -1;
  if (first < 0) return { samples: samples as T[], falls: [] };
  const falls: RiverFallShape[] = [];
  const shaped: (T & { fallAge?: number })[] = samples.slice(0, first);
  // Each edge belongs to its ending sample, including the first edge of a chain.
  let i = first, past = Infinity;
  while (i < samples.length) {
    if (!fallSegments.has(samples[i]!.segmentId)) {
      const a = samples[i - 1]!, b = samples[i++]!;
      const length = horizontal(a.position, b.position);
      const pieces = past < RIVER_FALL_RUNOUT ? Math.ceil(length / RUNOUT_SPACING) : 1;
      for (let piece = 1; piece < pieces; piece++) {
        const t = piece / pieces, mix = (from: number, to: number) => from + (to - from) * t;
        shaped.push({
          ...b, position: [mix(a.position[0], b.position[0]), mix(a.position[1], b.position[1]), mix(a.position[2], b.position[2])],
          width: mix(a.width, b.width), falloff: mix(a.falloff, b.falloff),
        });
      }
      shaped.push(b);
      past += length;
      continue;
    }
    const start = i - 1;
    const lip = samples[start]!.position;
    const distances = [0];
    let run = 0;
    while (i < samples.length && fallSegments.has(samples[i]!.segmentId)) {
      run += horizontal(samples[i - 1]!.position, samples[i]!.position);
      distances.push(run);
      i++;
    }
    const foot = samples[i - 1]!;
    const height = lip[1] - foot.position[1];
    const seconds = Math.sqrt(2 * height / 9.81);
    const count = Math.min(48, Math.max(10, Math.ceil(height * 1.5)));
    const previous = samples[start - 1]?.position;
    const grade = previous ? (previous[1] - lip[1]) / Math.max(horizontal(previous, lip), 1e-6) : 0;
    // Evaluate the parabola in normalized distance so even vertical drops reach the foot.
    const initialDrop = Math.min(0.6 * height, Math.max(0, grade) * Math.max(run, 0.05));
    const row = shaped.length - 1;
    let piece = 1;
    for (let step = 1; step < count; step++) {
      const t = step / count;
      const d = run * t;
      while (piece < distances.length - 1 && distances[piece]! < d) piece++;
      const a = samples[start + piece - 1]!;
      const b = samples[start + piece]!;
      const span = distances[piece]! - distances[piece - 1]!;
      const u = span > 0 ? (d - distances[piece - 1]!) / span : t;
      shaped.push({
        ...b,
        position: [
          a.position[0] + (b.position[0] - a.position[0]) * u,
          lip[1] - initialDrop * t - (height - initialDrop) * t * t,
          a.position[2] + (b.position[2] - a.position[2]) * u,
        ],
        width: a.width + (b.width - a.width) * u,
        falloff: a.falloff + (b.falloff - a.falloff) * u,
        fallAge: seconds * t,
      });
    }
    shaped.push({ ...foot, fallAge: seconds });
    past = 0;
    falls.push({ row, foot: shaped.length - 1, height, run, seconds, initialDrop });
  }
  return { samples: shaped, falls };
}
