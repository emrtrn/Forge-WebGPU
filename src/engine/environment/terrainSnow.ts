import { smoothstep, snowCoversTerrain, snowShare, type SurfacePattern, type SurfaceResponseSettings, type Vec3 } from "./surfaceResponse.ts";

/** Water depth in metres at which a submerged terrain surface sheds all snow. */
export const SNOW_WATER_DEPTH = 0.3;

export interface TerrainSnowPoint {
  readonly position: Vec3;
  readonly normalY: number;
  readonly snowAccept: number;
}

/** Sample the base slope across the mesh grid so a sharp terrain cut does not create a snow step. */
export const SNOW_SLOPE_RADIUS = 1.5;
export const SNOW_SLOPE_CENTRE_WEIGHT = 0.25;
export const SNOW_SLOPE_OFFSETS = [[-1, 0], [1, 0], [0, -1], [0, 1]] as const;

/** Depth at which fully accepting ground reaches the snow tyre profile. */
export const SNOW_FULL_GRIP_DEPTH = 0.1;
export const SNOW_TRACK_MIN_SHARE = 0.5;
export const SNOW_TRACK_BLEND_START = 0.25;
/** Keep a compacted layer above the collider even in the deepest rut. */
export const SNOW_RUT_DEPTH_SHARE = 0.85;
/** The most of its own depth the snow beside a rut is raised by. */
export const SNOW_BERM_DEPTH_SHARE = 0.4;

/** Broad, overlapping drifts in world X/Z. Their amplitude stays proportional to snow depth. */
export const SNOW_DRIFT_DEPTH_SHARE = 0.16;
export const SNOW_DRIFT_PRIMARY = [0.52, 0.34] as const;
export const SNOW_DRIFT_SECONDARY = [-0.28, 0.46] as const;
export const SNOW_DRIFT_BEND = [0.14, -0.18] as const;
export const SNOW_DRIFT_BEND_AMOUNT = 0.85;
export const SNOW_DRIFT_PRIMARY_WEIGHT = 0.66;

/** Nominal depth plus the local drift, before snow acceptance, slope and water masks. */
export function terrainSnowDriftDepth(depth: number, x: number, z: number): number {
  const phase = ([kx, kz]: readonly [number, number]) => kx * x + kz * z;
  const primary = Math.sin(phase(SNOW_DRIFT_PRIMARY) + SNOW_DRIFT_BEND_AMOUNT * Math.sin(phase(SNOW_DRIFT_BEND)));
  const secondary = Math.sin(phase(SNOW_DRIFT_SECONDARY));
  const wave = SNOW_DRIFT_PRIMARY_WEIGHT * primary + (1 - SNOW_DRIFT_PRIMARY_WEIGHT) * secondary;
  return depth * (1 + SNOW_DRIFT_DEPTH_SHARE * wave);
}

/** Snow ruts stay above the collider, and push up a berm. Deeper cover hides the older soil surface. */
export function terrainSnowTrackOffset(baseOffset: number, snowRut: number, snowRise: number, snowAccept: number, snowBerm = 0): number {
  const snowShare = smoothstep(0, SNOW_FULL_GRIP_DEPTH, snowRise) * snowAccept;
  const tracksOnSnow = smoothstep(SNOW_TRACK_BLEND_START, SNOW_TRACK_MIN_SHARE, snowShare);
  const offset = Math.min(snowBerm, snowRise * SNOW_BERM_DEPTH_SHARE) - Math.min(snowRut, snowRise * SNOW_RUT_DEPTH_SHARE);
  return baseOffset * (1 - tracksOnSnow) + offset * tracksOnSnow;
}

const clamp01 = (value: number): number => Math.min(1, Math.max(0, value));

/** W7's near-tile slope filter. It fades to the shared normal at tile seams. */
export function terrainSnowNormalY(
  x: number, z: number, edge: number, normalAt: (x: number, z: number) => readonly [number, number],
): number {
  const up = ([nx, nz]: readonly [number, number]) => Math.sqrt(Math.max(1 - nx * nx - nz * nz, 0));
  const centre = up(normalAt(x, z));
  if (edge <= 0) return centre;
  let average = centre * SNOW_SLOPE_CENTRE_WEIGHT;
  const weight = (1 - SNOW_SLOPE_CENTRE_WEIGHT) / SNOW_SLOPE_OFFSETS.length;
  for (const [dx, dz] of SNOW_SLOPE_OFFSETS) {
    average += up(normalAt(x + dx * SNOW_SLOPE_RADIUS, z + dz * SNOW_SLOPE_RADIUS)) * weight;
  }
  return centre + (average - centre) * smoothstep(0, SNOW_SLOPE_RADIUS, edge);
}

/** CPU twin of the terrain's snow share, sampled before W7 raises the surface. */
export function terrainSnowShare(coverage: number, settings: SurfaceResponseSettings & Partial<SurfacePattern>, point: TerrainSnowPoint): number {
  if (!snowCoversTerrain(coverage, settings.snowSpread)) return 0;
  return snowShare(point.normalY, point.position[1], settings)
    * clamp01(point.snowAccept);
}
