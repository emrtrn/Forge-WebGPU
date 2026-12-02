/**
 * Floating plants on a lake's waves (docs/planned/PLE_PROCEDURAL_LAKE_ECOSYSTEM_PLAN.md, PLE-04). A floating
 * instance stands on the lake's level (the rule's `surface` anchor); the render lifts each of its vertices by the
 * lake's own surface wave at that vertex (engine/water/lakeWaves.ts `lakeWaveOffset`, which the water's GPU twin
 * draws), so pads ride the water in phase and tilt with it.
 *
 * The wave fades in shallow water, so a vertex needs the water's depth. The instance carries it in its seed,
 * which foliage does not otherwise use: of the seed's 24 bits, the high 8 are the depth at the instance's origin
 * in FLOATING_DEPTH_STEP steps (0 .. 5.1 m; deeper water reads 5.1 m, where any wave is at full height) and the
 * low 16 the depth's slope along X and Z (8 bits each, ±FLOATING_SLOPE_MAX), so a vertex away from the origin
 * (a pad's rim) reads the depth under itself. Both are read off the lake's shape the way the water's surface
 * mesh interpolates it (two triangles per cell). Pure; Node-loadable.
 */
import { lakeWaveOffset, type LakeWaveParameters } from "../lakeWaves.ts";
import type { LakeWaterFieldInput } from "./lakeWaterField.ts";

export const FLOATING_DEPTH_STEP = 0.02;
/** The steepest bed slope a floating seed keeps (metres per metre); steeper reads this. */
export const FLOATING_SLOPE_MAX = 1;
const DEPTH_LEVELS = 255;
/**
 * Metres every floating vertex stands over the water's surface, and the share of the lake's wave height added to
 * it: the water's mesh interpolates its waves linearly between its vertices (1–2 m apart), the pad follows them
 * exactly, and the two part by up to a few millimetres at 2 cm waves (lakeFloating.test.ts).
 */
export const FLOATING_LIFT = 0.003;
export const FLOATING_LIFT_PER_HEIGHT = 0.1;

/** How far over the water a floating vertex stands on a lake whose waves are `height` high. */
export const floatingLift = (height: number): number => FLOATING_LIFT + FLOATING_LIFT_PER_HEIGHT * Math.max(0, height);

const slopeBits = (slope: number) => Math.max(0, Math.min(255, Math.round((slope / FLOATING_SLOPE_MAX + 1) * 127.5)));
const slopeOf = (bits: number) => (bits / 127.5 - 1) * FLOATING_SLOPE_MAX;

/** The seed of a floating instance with water `depth` under its origin, deepening by `slope` (d depth / d X, Z). */
export function encodeFloatingSeed(depth: number, slope: readonly [number, number] = [0, 0]): number {
  const level = Math.max(0, Math.min(DEPTH_LEVELS, Math.round(depth / FLOATING_DEPTH_STEP)));
  return ((level << 16) | (slopeBits(slope[0]) << 8) | slopeBits(slope[1])) >>> 0;
}

/** The depth a floating instance's seed carries, metres. */
export function floatingSeedDepth(seed: number): number {
  return ((seed >>> 16) & 0xff) * FLOATING_DEPTH_STEP;
}

/** The depth's slope a floating instance's seed carries (d depth / d X, d depth / d Z). */
export function floatingSeedSlope(seed: number): [number, number] {
  return [slopeOf((seed >>> 8) & 0xff), slopeOf(seed & 0xff)];
}

/** The depth under a floating vertex at world X/Z of an instance at the origin X/Z: the seed's plane, never negative. */
export function floatingVertexDepth(seed: number, originX: number, originZ: number, x: number, z: number): number {
  const [sx, sz] = floatingSeedSlope(seed);
  return Math.max(0, floatingSeedDepth(seed) + sx * (x - originX) + sz * (z - originZ));
}

type LakeGrid = Pick<LakeWaterFieldInput, "min" | "nx" | "nz" | "spacing" | "heights" | "level">;

/** The water's depth at world X/Z and its slope as the lake's surface mesh interpolates it (unclamped), or null off its grid. */
export function lakeDepthPlane(input: LakeGrid, x: number, z: number): { depth: number; slope: [number, number] } | null {
  const gx = (x - input.min[0]) / input.spacing, gz = (z - input.min[1]) / input.spacing;
  if (!(gx >= 0 && gz >= 0 && gx <= input.nx && gz <= input.nz)) return null;
  const i = Math.min(input.nx - 1, Math.floor(gx)), j = Math.min(input.nz - 1, Math.floor(gz));
  const fx = gx - i, fz = gz - j, w = input.nx + 1, a = j * w + i;
  const h = input.heights, s = input.spacing;
  // Cell (a, a + w, a + 1) and (a + 1, a + w, a + w + 1), as the lake's coverage and mesh number them.
  if (fx + fz <= 1) {
    const dx = h[a + 1]! - h[a]!, dz = h[a + w]! - h[a]!;
    return { depth: input.level - (h[a]! + dx * fx + dz * fz), slope: [-dx / s, -dz / s] };
  }
  const dx = h[a + w + 1]! - h[a + w]!, dz = h[a + w + 1]! - h[a + 1]!;
  return { depth: input.level - (h[a + w + 1]! - dx * (1 - fx) - dz * (1 - fz)), slope: [-dx / s, -dz / s] };
}

/** The lake's depth at world X/Z as its surface mesh interpolates it, or null off its grid. Never negative. */
export function lakeDepthAt(input: LakeGrid, x: number, z: number): number | null {
  const plane = lakeDepthPlane(input, x, z);
  return plane ? Math.max(0, plane.depth) : null;
}

/** The seeds of `count` floating instances (16 column-major floats each) on a lake. */
export function floatingSeeds(input: LakeGrid, matrices: ArrayLike<number>, count: number): Uint32Array {
  const seeds = new Uint32Array(count);
  for (let index = 0; index < count; index++) {
    const plane = lakeDepthPlane(input, matrices[index * 16 + 12]!, matrices[index * 16 + 14]!);
    seeds[index] = plane ? encodeFloatingSeed(Math.max(0, plane.depth), plane.slope) : 0;
  }
  return seeds;
}

/** A lake's waves as a floating plant reads them: its parameters and the world X/Z they are anchored at. */
export interface LakeFloatingWaves {
  readonly parameters: LakeWaveParameters;
  readonly origin: readonly [number, number];
}

/** CPU twin of the render's lift: how far a floating vertex at world X/Z of an instance at the origin X/Z rises at `seconds`. */
export function floatingWaveOffset(waves: LakeFloatingWaves, seed: number, origin: readonly [number, number], x: number, z: number, seconds: number): number {
  const depth = floatingVertexDepth(seed, origin[0], origin[1], x, z);
  return lakeWaveOffset(x - waves.origin[0], z - waves.origin[1], depth, seconds, waves.parameters) + floatingLift(waves.parameters.height);
}
