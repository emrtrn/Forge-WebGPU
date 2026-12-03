import type { Transform, Vec3 } from "../../core/index.ts";
import { quatFromAxisAngle } from "../math/affine.ts";
import { buildSplineCurveCache, sampleSplineAtDistance } from "./splineCurve.ts";

export function gameplaySplineCurve(points: readonly Vec3[], closed: boolean) {
  return buildSplineCurveCache({
    closed, reparamStepsPerSegment: 1,
    points: points.map((position, index) => ({ id: String(index), pointType: "linear", position })),
  });
}

/** Deterministic placements of rigid models along a route, in metres. */
export function roadDecorationPlacements(points: readonly Vec3[], closed: boolean, spacing: number, lateralOffset: number, scale: Vec3): Transform[] {
  const curve = gameplaySplineCurve(points, closed);
  if (curve.totalLength <= 1e-8 || !(spacing > 0)) return [];
  const placements: Transform[] = [];
  for (let distance = 0; distance <= curve.totalLength + 1e-8 && placements.length < 10_000; distance += spacing) {
    if (closed && distance >= curve.totalLength - 1e-8) break;
    const sample = sampleSplineAtDistance(curve, distance);
    const [x, , z] = sample.direction;
    const yaw = Math.atan2(x, z);
    const p: Vec3 = [
      sample.position[0] + Math.cos(yaw) * lateralOffset,
      sample.position[1],
      sample.position[2] - Math.sin(yaw) * lateralOffset,
    ];
    placements.push({ p, r: quatFromAxisAngle([0, 1, 0], yaw), s: [...scale] });
  }
  return placements;
}
