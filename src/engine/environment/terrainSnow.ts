import { smoothstep } from "./surfaceResponse.ts";
import { snowBermLimit, snowGripShare, snowRutLimit } from "./snowSurface.ts";
export {
  SNOW_DRIFT_DEPTH_SHARE, SNOW_DRIFT_PRIMARY,
  SNOW_DRIFT_SECONDARY, SNOW_DRIFT_BEND, SNOW_DRIFT_BEND_AMOUNT, SNOW_DRIFT_PRIMARY_WEIGHT,
  SNOW_BERM_DEPTH_SHARE, SNOW_FULL_GRIP_DEPTH, SNOW_RUT_DEPTH_SHARE, SNOW_WATER_DEPTH,
  terrainSnowDriftDepth, terrainSnowShare, type TerrainSnowPoint,
} from "./snowSurface.ts";

/** Sample the base slope across the mesh grid so a sharp terrain cut does not create a snow step. */
export const SNOW_SLOPE_RADIUS = 1.5;
/** Metres per unit of negative normal divergence for snow gathering. */
export const SNOW_HOLLOW_CURVATURE = 10;
export const SNOW_SLOPE_CENTRE_WEIGHT = 0.25;
export const SNOW_SLOPE_OFFSETS = [[-1, 0], [1, 0], [0, -1], [0, 1]] as const;

export const SNOW_TRACK_MIN_SHARE = 0.5;
export const SNOW_TRACK_BLEND_START = 0.25;

/** Snow ruts stay above the collider, and push up a berm. Deeper cover hides the older soil surface. */
export function terrainSnowTrackOffset(baseOffset: number, snowRut: number, snowRise: number, snowAccept: number, snowBerm = 0): number {
  const snowShare = snowGripShare(snowRise) * snowAccept;
  const tracksOnSnow = smoothstep(SNOW_TRACK_BLEND_START, SNOW_TRACK_MIN_SHARE, snowShare);
  const offset = Math.min(snowBerm, snowBermLimit(snowRise)) - Math.min(snowRut, snowRutLimit(snowRise));
  return baseOffset * (1 - tracksOnSnow) + offset * tracksOnSnow;
}

/** The same four taps filter the slope and measure concavity. At seams only the shared normal survives. */
export function terrainSnowSlope(
  x: number, z: number, edge: number, spacing: number, normalAt: (x: number, z: number) => readonly [number, number],
): { normalY: number; hollow: number } {
  const up = ([nx, nz]: readonly [number, number]) => Math.sqrt(Math.max(1 - nx * nx - nz * nz, 0));
  const centre = up(normalAt(x, z));
  if (edge <= 0) return { normalY: centre, hollow: 0 };
  let average = centre * SNOW_SLOPE_CENTRE_WEIGHT;
  let difference = 0;
  const weight = (1 - SNOW_SLOPE_CENTRE_WEIGHT) / SNOW_SLOPE_OFFSETS.length;
  for (const [dx, dz] of SNOW_SLOPE_OFFSETS) {
    const normal = normalAt(x + dx * SNOW_SLOPE_RADIUS, z + dz * SNOW_SLOPE_RADIUS);
    average += up(normal) * weight;
    difference += dx * normal[0] + dz * normal[1];
  }
  const fade = smoothstep(0, SNOW_SLOPE_RADIUS, edge);
  const divergence = difference / (2 * SNOW_SLOPE_RADIUS * spacing);
  const hollow = Math.max(0, Math.min(1, -divergence * SNOW_HOLLOW_CURVATURE)) * fade;
  return { normalY: centre + (average - centre) * fade, hollow };
}
