// A rock's base outline for its foliage type (`footprint`, PLE-03): the distance from the model origin to the
// edge of the rock's top-down silhouette at even azimuths from +X (atan2(z, x)), metres. The silhouette is the
// convex hull of every vertex projected to XZ: conservative, so what keeps out of it never grows inside the rock.
import { convexHullXZ } from "../../physics/rotatedBox.ts";

export function rockFootprint(positions: ArrayLike<number>, directions = 16): number[] {
  const points: [number, number][] = [];
  for (let i = 0; i + 2 < positions.length; i += 3) points.push([positions[i]!, positions[i + 2]!]);
  const hull = convexHullXZ(points);
  if (!hull) return [];
  const out: number[] = [];
  for (let k = 0; k < directions; k += 1) {
    const angle = k / directions * 2 * Math.PI, dx = Math.cos(angle), dz = Math.sin(angle);
    let far = 0;
    for (let i = 0; i < hull.length; i += 1) {
      const [px, pz] = hull[i]!, [qx, qz] = hull[(i + 1) % hull.length]!;
      const ex = qx - px, ez = qz - pz;
      const denominator = dx * ez - dz * ex;
      if (Math.abs(denominator) < 1e-12) continue;
      const t = (px * ez - pz * ex) / denominator, u = (px * dz - pz * dx) / denominator;
      if (t >= 0 && u >= -1e-9 && u <= 1 + 1e-9) far = Math.max(far, t);
    }
    out.push(Math.round(far * 1000) / 1000);
  }
  return out;
}
