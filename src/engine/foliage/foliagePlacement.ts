// Three-independent transforms for procedural foliage instances.
import type { Vec3 } from "../../core/schema/fields.ts";
import { shoreInwardYaw } from "../water/ecosystem/lakeWaterField.ts";
import type { FoliageTypeParams } from "./foliageTypeParams.ts";
import type { FoliageSurface, FoliageWaterBand, FoliageWaterSample } from "./proceduralFoliage.ts";

export const UP: Vec3 = [0, 1, 0];

export function foliageYaw(
  type: FoliageTypeParams, turn: number, surface: FoliageSurface, x: number, z: number,
  band: FoliageWaterBand | undefined, sample: FoliageWaterSample | null,
): number {
  const defaultYaw = type.randomYaw ? turn * 2 * Math.PI : 0;
  if (band?.alignToFlow && sample?.flowX !== undefined && sample.flowZ !== undefined) {
    return Math.atan2(-sample.flowZ, sample.flowX) + (type.randomYaw ? (turn - 0.5) * 0.16 : 0);
  }
  if (!band?.orientation || !sample) return defaultYaw;
  const inward = shoreInwardYaw(x, z, sample.distance, (px, pz) => surface.water?.(band.body, px, pz)?.distance);
  if (inward === null) return defaultYaw;
  const shoreYaw = band.orientation === "alongShore" ? inward + Math.PI / 2 : inward;
  // Reuse the turn for a spread of +/- 20 degrees.
  return shoreYaw + (type.randomYaw ? (turn - 0.5) * (2 * Math.PI / 9) : 0);
}

export function writeMatrix(matrices: Float32Array, at: number, x: number, y: number, z: number,
  normal: Vec3, align: boolean, yaw: number, scale: number, offset: number): void {
  let [ux, uy, uz]: Vec3 = align ? normal : [0, 1, 0];
  const length = Math.hypot(ux, uy, uz);
  if (length * length < 1e-8) { ux = 0; uy = 1; uz = 0; }
  else { ux = ux / length; uy = uy / length; uz = uz / length; }
  // setFromUnitVectors((0,1,0), up), including three.js's antiparallel branch.
  let ax = uz;
  let ay = 0;
  let az = -ux;
  let aw = uy + 1;
  if (aw < Number.EPSILON) { ax = 0; ay = -uz; az = uy; aw = 0; }
  const inverse = 1 / Math.hypot(ax, ay, az, aw);
  ax *= inverse; ay *= inverse; az *= inverse; aw *= inverse;
  const sy = Math.sin(yaw / 2);
  const cy = Math.cos(yaw / 2);
  const qx = ax * cy - az * sy;
  const qy = ay * cy + aw * sy;
  const qz = az * cy + ax * sy;
  const qw = aw * cy - ay * sy;
  const x2 = qx + qx, y2 = qy + qy, z2 = qz + qz;
  const xx = qx * x2, xy = qx * y2, xz = qx * z2;
  const yy = qy * y2, yz = qy * z2, zz = qz * z2;
  const wx = qw * x2, wy = qw * y2, wz = qw * z2;
  matrices[at] = (1 - (yy + zz)) * scale;
  matrices[at + 1] = (xy + wz) * scale;
  matrices[at + 2] = (xz - wy) * scale;
  matrices[at + 3] = 0;
  matrices[at + 4] = (xy - wz) * scale;
  matrices[at + 5] = (1 - (xx + zz)) * scale;
  matrices[at + 6] = (yz + wx) * scale;
  matrices[at + 7] = 0;
  matrices[at + 8] = (xz + wy) * scale;
  matrices[at + 9] = (yz - wx) * scale;
  matrices[at + 10] = (1 - (xx + yy)) * scale;
  matrices[at + 11] = 0;
  matrices[at + 12] = x + ux * offset;
  matrices[at + 13] = y + uy * offset;
  matrices[at + 14] = z + uz * offset;
  matrices[at + 15] = 1;
}

/** The seat drop never exceeds this share of the instance's widest outline radius (a rock on a crest stays visible). */
const SEAT_MAX_DROP = 0.5;

/**
 * How far an instance with a base outline (`type.footprint`) drops so its rim meets the ground (PLE-03
 * revision B): the outline, turned and scaled with the instance, is laid round its seat on the base plane
 * (tilted with the normal when the type aligns to it), and the instance drops by the most the ground falls below
 * that plane at the outline — the trunk `groundRadius` idea along a whole outline. 0 without an outline.
 */
export function foliageSeatDrop(
  type: Pick<FoliageTypeParams, "footprint" | "alignToNormal">, surface: Pick<FoliageSurface, "heightAt">,
  x: number, y: number, z: number, normal: Vec3, yaw: number, scale: number,
): number {
  const outline = type.footprint;
  if (!outline?.length) return 0;
  const n = type.alignToNormal ? normal : UP, ny = Math.max(n[1], 0.2);
  let drop = 0, widest = 0;
  for (let k = 0; k < outline.length; k += 1) {
    // A model azimuth φ faces world azimuth φ − yaw (foliageAnchorEdge).
    const angle = k / outline.length * 2 * Math.PI - yaw, radius = outline[k]! * scale;
    widest = Math.max(widest, radius);
    const dx = Math.cos(angle) * radius, dz = Math.sin(angle) * radius;
    const ground = surface.heightAt(x + dx, z + dz);
    if (ground === null) continue;
    drop = Math.max(drop, y - (n[0] * dx + n[2] * dz) / ny - ground);
  }
  return Math.min(drop, SEAT_MAX_DROP * widest);
}
