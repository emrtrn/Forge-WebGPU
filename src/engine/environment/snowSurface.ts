import {
  DRY_NOISE, DRY_NOISE_EDGE, patchSizeOf, patchySnow, smoothstep, snowShare, valueNoise,
  type SurfacePattern, type SurfaceResponseSettings, type Vec3,
} from "./surfaceResponse.ts";

/** The outer part of a patch whitens without lifting the ground. */
export const SNOW_PATCH_RIM = 0.1;
/** Fraction of the rising bank eased from a horizontal tangent to the original slope. */
export const SNOW_PATCH_FOOT = 0.15;

/** Water depth in metres at which a submerged terrain surface sheds all snow. */
export const SNOW_WATER_DEPTH = 0.3;

export const ROAD_SNOW_CLEARANCE = 0.02;
export const ROAD_SNOW_FULL_LIFT_DEPTH = 0.03;
/** Snow depth at which the bank against a kerb reaches its top. */
export const ROAD_SNOW_BANK_DEPTH = 0.06;
export const ROAD_SNOW_LATE = 0.45;
export const ROAD_SNOW_VARIATION = 0.16;
/** The shoulder mask over which open ground becomes road. All of the road's own pattern half a metre out, so no triangle at its edge mixes the two. */
export const ROAD_SNOW_PATTERN = [0.1, 0.5] as const;

/** Keep a thinning cover clear of the bare road, and its kerbs. This offset never contributes to rut depth. */
export function roadSnowOffset(lift: number, rise: number, bank = 0): number {
  return rise > 0 ? Math.max(0, lift - ROAD_SNOW_CLEARANCE * (1 - smoothstep(0, ROAD_SNOW_FULL_LIFT_DEPTH, rise)))
    + bank * smoothstep(0, ROAD_SNOW_BANK_DEPTH, rise) : 0;
}

export interface TerrainSnowPoint {
  readonly position: Vec3;
  readonly normalY: number;
  readonly snowAccept: number;
  /** Concavity of the base terrain, 0..1. Zero on roads and the far map. */
  readonly hollow?: number;
  /** How much of a road lies here, 0..1. Default 0. */
  readonly road?: number;
}

/** Depth at which fully accepting ground reaches the snow tyre profile. */
export const SNOW_FULL_GRIP_DEPTH = 0.1;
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

const clamp01 = (value: number): number => Math.min(1, Math.max(0, value));

export const snowAmount = (coverage: number, spread = 1): number => coverage * clamp01(spread);

/** Only the broad layer can be resolved by the terrain vertices. */
function snowPatchShare(coverage: number, pattern: Partial<SurfacePattern>, point: TerrainSnowPoint): number {
  const amount = snowAmount(coverage, pattern.snowSpread);
  if (amount >= 1) return 1;
  if (amount <= 0) return 0;
  const size = DRY_NOISE[0][0] * patchSizeOf(pattern);
  const [x, , z] = point.position;
  const patches = smoothstep(...DRY_NOISE_EDGE, valueNoise(x / size, z / size));
  const late = patches + (1 - patches) * clamp01(point.hollow ?? 0);
  const p = patchySnow(coverage, late, pattern.snowSpread);
  // Cubic Hermite at the foot only. Join the original height and slope at
  // SNOW_PATCH_FOOT without expanding the patch or changing its crest.
  const rise = Math.max(0, (p - SNOW_PATCH_RIM) / (1 - SNOW_PATCH_RIM));
  const t = Math.min(1, rise / SNOW_PATCH_FOOT);
  const ground = rise * t * (2 - t);
  const blend = smoothstep(...ROAD_SNOW_PATTERN, point.road ?? 0);
  if (blend === 0) return ground;
  const roadLate = ROAD_SNOW_LATE + (patches - 0.5) * ROAD_SNOW_VARIATION;
  const cover = patchySnow(coverage, roadLate, pattern.snowSpread);
  // The film whitens before it adds much depth.
  return ground * (1 - blend) + cover ** 3 * blend;
}

/** CPU twin of the terrain's snow share, sampled before W7 raises the surface. */
export function terrainSnowShare(coverage: number, settings: SurfaceResponseSettings & Partial<SurfacePattern>, point: TerrainSnowPoint): number {
  return snowShare(point.normalY, point.position[1], settings)
    * clamp01(point.snowAccept) * snowPatchShare(coverage, settings, point);
}

interface SnowState {
  readonly snowCoverage: number;
  readonly snowDepth: number;
}

export interface SnowSurfacePoint extends TerrainSnowPoint {
  /** Fraction open to precipitation, default 1. */
  readonly open?: number;
  /** Water above the surface in metres, default 0. */
  readonly waterDepth?: number;
}

export interface SnowSurfaceSample {
  /** Undisturbed local thickness in metres. */
  readonly depth: number;
  readonly snowAccept: number;
  readonly share: number;
  /** World height of the snow surface. */
  readonly top: number;
}

/** Nominal depth in the deepest patches, also the gate for a live snow layer. */
export function snowCoverDepth(state: SnowState, snowSpread?: number): number {
  return snowAmount(state.snowCoverage, snowSpread) > 0 ? state.snowDepth : 0;
}

/** Area-weighted snow depth for lake ice. */
export function snowMeanDepth(state: SnowState, snowSpread?: number): number {
  return state.snowDepth * snowAmount(state.snowCoverage, snowSpread);
}

export function snowGripShare(depth: number): number {
  return smoothstep(0, SNOW_FULL_GRIP_DEPTH, depth);
}

export function snowRutLimit(depth: number): number {
  return depth * SNOW_RUT_DEPTH_SHARE;
}

export function snowBermLimit(depth: number): number {
  return depth * SNOW_BERM_DEPTH_SHARE;
}

export function sampleSnowSurface(
  state: SnowState, settings: SurfaceResponseSettings & Partial<SurfacePattern>, point: SnowSurfacePoint,
): SnowSurfaceSample {
  const { position, snowAccept, open = 1, waterDepth = 0 } = point;
  const nominal = snowCoverDepth(state, settings.snowSpread);
  if (nominal === 0) return { depth: 0, snowAccept, share: 0, top: position[1] };
  const depth = terrainSnowDriftDepth(nominal, position[0], position[2])
    * terrainSnowShare(state.snowCoverage, settings, point) * open
    * (1 - smoothstep(0, SNOW_WATER_DEPTH, waterDepth));
  return { depth, snowAccept, share: snowGripShare(depth) * snowAccept, top: position[1] + depth };
}
