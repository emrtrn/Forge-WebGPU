import { stepRisers } from "../procgen/structures/steps.ts";
import type { Vec3 } from "../procgen/vector.ts";
import type { ForgeLandscapeSpline } from "./landscape.ts";

export function trailFlights(spline: ForgeLandscapeSpline) {
  const points = new Map(spline.points.map(point => [point.id, point]));
  return spline.segments.flatMap(({ startPointId, endPointId, steps }) => {
    if (!steps) return [];
    const a = points.get(startPointId), b = points.get(endPointId);
    if (!a || !b) return [];
    const [low, high] = a.position[1] <= b.position[1] ? [a.position, b.position] : [b.position, a.position];
    const risers = stepRisers(high[1] - low[1]);
    if (!risers) return [];
    // The first tread ends at the foot of the baked ramp.
    const from: Vec3 = [low[0] + (low[0] - high[0]) / risers, low[1], low[2] + (low[2] - high[2]) / risers];
    return [{ from, to: [...high] as Vec3, width: (a.width + b.width) / 2, style: steps.style }];
  });
}
