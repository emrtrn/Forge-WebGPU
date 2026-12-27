// The line a generated road module follows. A planned road keeps the router's points (smoothness 0), so its
// spline turns 10-30 degrees at a point; bent over that, the module's inner edge would fold onto itself.
import type { Vec3 } from "../../core/index.ts";
import type { LandscapeSplineMeshChain, LandscapeSplineMeshChainSegment } from "./landscape.ts";

/** Half of the averaging window in metres: a 30 degree turn gets a radius of about 11 m and moves 0.4 m inwards. */
const REACH = 3;
/** Spacing of the rounded line's points in metres. */
const STEP = 0.5;

/**
 * The chain with its corners rounded: each point becomes the line's mean over a window centred on it, so the
 * direction turns evenly across the window. The window shrinks towards an open chain's ends, which stay where
 * they are (junctions, an older level's bridges). Mesh, collision and plant clearance share it; the terrain does not read it.
 */
export function roundedRoadChain(chain: LandscapeSplineMeshChain): LandscapeSplineMeshChain {
  const line = chain.segments.flatMap(({ points }, i) => (i ? points.slice(1) : points));
  // Measured on the ground plan, so raising a point does not move the line sideways.
  const distances = [0];
  /** The line integrated from its start to each point. */
  const integrals: Vec3[] = [[0, 0, 0]];
  for (let i = 1; i < line.length; i++) {
    const a = line[i - 1]!, b = line[i]!, sum = integrals[i - 1]!;
    const length = Math.hypot(b[0] - a[0], b[2] - a[2]);
    distances.push(distances[i - 1]! + length);
    integrals.push([sum[0] + (a[0] + b[0]) / 2 * length, sum[1] + (a[1] + b[1]) / 2 * length, sum[2] + (a[2] + b[2]) / 2 * length]);
  }
  const total = distances.at(-1)!;
  if (!(total > 0)) return chain;

  /** Position and integral at a distance inside the line. */
  const at = (distance: number): { point: Vec3; integral: Vec3 } => {
    let low = 1, high = line.length - 1;
    while (low < high) {
      const middle = (low + high) >> 1;
      if (distances[middle]! < distance) low = middle + 1;
      else high = middle;
    }
    const a = line[low - 1]!, b = line[low]!, sum = integrals[low - 1]!;
    const span = distances[low]! - distances[low - 1]!;
    const x = distance - distances[low - 1]!, t = span > 0 ? x / span : 0;
    const point: Vec3 = [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
    return { point, integral: [sum[0] + (a[0] + point[0]) / 2 * x, sum[1] + (a[1] + point[1]) / 2 * x, sum[2] + (a[2] + point[2]) / 2 * x] };
  };
  const lap = integrals.at(-1)!;
  const integral = (distance: number): Vec3 => {
    const laps = chain.closed ? Math.floor(distance / total) : 0;
    const inside = at(distance - laps * total).integral;
    return [inside[0] + lap[0] * laps, inside[1] + lap[1] * laps, inside[2] + lap[2] * laps];
  };
  const rounded = (distance: number): Vec3 => {
    const reach = Math.min(REACH, ...(chain.closed ? [total / 2] : [distance, total - distance]));
    if (reach < 1e-3) return at(distance).point;
    const from = integral(distance - reach), to = integral(distance + reach);
    return [(to[0] - from[0]) / (2 * reach), (to[1] - from[1]) / (2 * reach), (to[2] - from[2]) / (2 * reach)];
  };

  let distanceStart = 0, start = 0, index = 0;
  const segments = chain.segments.map((segment): LandscapeSplineMeshChainSegment => {
    index += segment.points.length - 1;
    const end = distances[index]!;
    const steps = Math.max(1, Math.ceil((end - start) / STEP));
    const points: Vec3[] = [];
    // The shared end is sampled at one exact distance from both sides.
    for (let i = 0; i <= steps; i++) points.push(rounded(i === steps ? end : start + (end - start) * i / steps));
    let distanceEnd = distanceStart;
    for (let i = 1; i <= steps; i++) {
      const a = points[i - 1]!, b = points[i]!;
      distanceEnd += Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2]);
    }
    const result = { ...segment, points, distanceStart, distanceEnd };
    distanceStart = distanceEnd;
    start = end;
    return result;
  });
  const points = segments.flatMap((segment, i) => (i ? segment.points.slice(1) : segment.points));
  if (chain.closed) points.pop();
  return { ...chain, segments, points, totalLength: distanceStart };
}
