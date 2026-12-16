// What leaves a river's falls: water torn loose from the sheet and the mist over its foot. Only where each particle
// starts is worked out here, once; the shader moves it (render/water/riverFallSpray.ts).
import type { Vec3 } from "../../core/index.ts";

/** A fall as the ribbon drew it, in ribbon-local metres (riverRibbon.ts). */
export interface RiverFall {
  readonly height: number;
  readonly lip: Vec3;
  readonly foot: Vec3;
  /** The sheet's reach to either side of its centre. */
  readonly left: number;
  readonly right: number;
  /** From lip to foot. */
  readonly seconds: number;
  /** Metres of the height the water falls by the slope it had at the lip, the rest is gravity's. */
  readonly initialDrop: number;
}

export interface RiverFallSpray {
  readonly count: number;
  /** xyz where the particle starts, w its phase 0..1. */
  readonly start: Float32Array;
  /** xz from lip to foot, y the fall's height, w its initial drop. */
  readonly path: Float32Array;
  /** x seconds of fall, y place across -1..1, zw random 0..1. */
  readonly seed: Float32Array;
}

/** Most particles of one river, however many falls it has. */
export const RIVER_FALL_SPRAY_LIMITS = { strands: 900, mist: 160 } as const;

export function riverFallSprayCount(kind: keyof typeof RIVER_FALL_SPRAY_LIMITS, { height, left, right }: RiverFall): number {
  return kind === "strands" ? Math.round(Math.min(320, 16 + height * 7 + (left + right) * 5)) : Math.round(Math.min(48, 5 + height * 1.8));
}

/** Every prefix of the result holds each fall's share, so drawing fewer thins them all alike. */
export function riverFallSpray(falls: readonly RiverFall[], kind: keyof typeof RIVER_FALL_SPRAY_LIMITS): RiverFallSpray {
  const wanted = falls.map((fall) => riverFallSprayCount(kind, fall));
  const scale = Math.min(1, RIVER_FALL_SPRAY_LIMITS[kind] / Math.max(1, wanted.reduce((sum, value) => sum + value, 0)));
  const particles = falls.flatMap((fall, at) => {
    const count = Math.floor(wanted[at]! * scale);
    return Array.from({ length: count }, (_, index) => ({ fall, index, order: (index + 0.5) / count }));
  }).sort((a, b) => a.order - b.order);
  const start = new Float32Array(particles.length * 4), path = new Float32Array(particles.length * 4), seed = new Float32Array(particles.length * 4);
  const fraction = (value: number) => value - Math.floor(value);
  for (const [i, { fall, index }] of particles.entries()) {
    const { lip, foot, height, left, right, seconds, initialDrop } = fall;
    const dx = foot[0] - lip[0], dz = foot[2] - lip[2], run = Math.hypot(dx, dz);
    // The ribbon's own side axis; a vertical sheet's is its fallback.
    const sideX = run > 1e-6 ? -dz / run : -1, sideZ = run > 1e-6 ? dx / run : 0;
    // Independent low-discrepancy sequences: even cover at any count, the same at every build.
    const unit = fraction((index + 1) * 0.6180339887) * 2 - 1, a = fraction((index + 1) * 0.7548776662), b = fraction((index + 1) * 0.5698402910);
    // Water comes loose at the sheet's borders first.
    const across = kind === "strands" ? Math.sign(unit) * Math.abs(unit) ** 0.6 : unit * 0.9;
    const offset = across * (across < 0 ? left : right);
    const from = kind === "strands" ? lip : foot;
    start.set([from[0] + sideX * offset, from[1], from[2] + sideZ * offset, fraction((index + 1) * 0.8191725134)], i * 4);
    path.set([dx, height, dz, initialDrop], i * 4);
    seed.set([seconds, across, a, b], i * 4);
  }
  return { count: particles.length, start, path, seed };
}
