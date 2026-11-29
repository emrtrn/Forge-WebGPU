// A grass clump (PG8): one mesh holding many small tufts over an elliptical
// footprint, so a meadow reads dense at a tenth of the instances of single tufts.
//
// - Tufts crowd the centre and thin at the rim; the dome makes rim tufts shorter
//   and leans them outward, so a clump reads as one mound.
// - Every blade carries the dome's normal rather than its own: the clump lights
//   as one volume instead of a speckle of ribbons. Both windings share the
//   vertices and the material is one-sided, so a back face keeps that normal
//   (a double-sided material would flip it).
// - `tone` (0 lush .. 1 olive) is the prototype's place in its recipe's tone
//   range; sub-tufts and a share of dry blades vary round it.

import { MeshBuilder, type ProcMesh } from "./mesh.ts";
import { createStream } from "./random.ts";
import type { Vec3 } from "./vector.ts";

export interface GrassClumpShape {
  readonly height: number;
  readonly width: number;
  readonly bend: number;
  readonly bladeCount: number;
  /** Mean footprint radius, metres. */
  readonly footprint?: number;
  /** Long over short axis of the footprint, ≥ 1. */
  readonly aspect?: number;
  readonly tufts?: number;
  /** How much shorter the rim's tufts are than the centre's, 0..1. */
  readonly dome?: number;
  /** Share of yellowed blades, 0..1. */
  readonly dryBlades?: number;
  /** Blade tip colours, sRGB `#rrggbb`: the lush end of the tone range, its far end, and yellowed blades. */
  readonly lushColor?: string;
  readonly toneColor?: string;
  readonly dryColor?: string;
}

const FULL_SECTIONS = [0, 0.34, 0.68];
const COARSE_SECTIONS = [0, 0.55];
/** Blades a coarse tuft keeps. */
const COARSE_BLADES = 2;
// Default tips, as bright as the single tufts' (`grass.ts`) so a clump does not read black.
const LUSH_TIP = "#7ca24b", TONE_TIP = "#9ea459", DRY_TIP = "#bcad7c";
/** Roots are the tips in the clump's shade. */
const ROOT = 0.27, DRY_ROOT = 0.24;

type Rgb = readonly [number, number, number];
const mix = (a: Rgb, b: Rgb, t: number): Rgb => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
const toLinear = (channel: number): number => channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4;
/** Linear RGB of an sRGB `#rrggbb` (a malformed one falls back). */
function linear(hex: string | undefined, fallback: string): Rgb {
  const value = /^#[0-9a-f]{6}$/i.test(hex ?? "") ? hex! : fallback;
  return [1, 3, 5].map((at) => toLinear(parseInt(value.slice(at, at + 2), 16) / 255)) as unknown as Rgb;
}
const scaled = (rgb: Rgb, factor: number): Rgb => [rgb[0] * factor, rgb[1] * factor, rgb[2] * factor];
function palette(shape: GrassClumpShape) {
  const lush = linear(shape.lushColor, LUSH_TIP), tone = linear(shape.toneColor, TONE_TIP), dry = linear(shape.dryColor, DRY_TIP);
  return { LUSH: { root: scaled(lush, ROOT), tip: lush }, OLIVE: { root: scaled(tone, ROOT), tip: tone }, DRY: { root: scaled(dry, DRY_ROOT), tip: dry } };
}

interface Blade {
  x: number; z: number; angle: number; height: number; width: number;
  reach: number; droop: number; phase: number; root: Rgb; tip: Rgb; shade: number; normal: Vec3;
}

function plan(shape: GrassClumpShape, seed: number, tone: number): Blade[][] {
  const stream = createStream(seed, "grass-clump");
  const footprint = shape.footprint ?? 0.45, aspect = Math.max(1, shape.aspect ?? 1.6);
  const rx = footprint * Math.sqrt(aspect), rz = footprint / Math.sqrt(aspect);
  const turn = stream.range(0, Math.PI * 2), cos = Math.cos(turn), sin = Math.sin(turn);
  const tufts = Math.max(1, Math.round(shape.tufts ?? 18)), perTuft = Math.max(3, Math.round(shape.bladeCount));
  const dome = shape.dome ?? 0.55, dry = shape.dryBlades ?? 0.1;
  const { LUSH, OLIVE, DRY } = palette(shape);
  const base = { root: mix(LUSH.root, OLIVE.root, tone), tip: mix(LUSH.tip, OLIVE.tip, tone) };
  return Array.from({ length: tufts }, (_, index) => {
    const rng = stream.fork(String(index));
    // A Vogel spiral, pulled towards the centre: the rim stays open.
    const rho = Math.min(1, Math.sqrt((index + 0.5) / tufts) ** 1.25 * rng.range(0.85, 1.08));
    const spin = index * 2.39996 + rng.range(-0.5, 0.5);
    const ex = Math.cos(spin) * rho * rx, ez = Math.sin(spin) * rho * rz;
    const x = ex * cos - ez * sin, z = ex * sin + ez * cos;
    const outward = Math.atan2(z, x);
    const tall = shape.height * (1 - dome * rho * rho) * rng.range(0.8, 1.12);
    // The dome's normal at the tuft: up at the centre, tilted out at the rim.
    const tilt = 0.9 * rho;
    const normalLength = Math.hypot(Math.cos(outward) * tilt, 1, Math.sin(outward) * tilt);
    const normal: Vec3 = [Math.cos(outward) * tilt / normalLength, 1 / normalLength, Math.sin(outward) * tilt / normalLength];
    const tuftTone = Math.min(1, Math.max(0, tone + rng.range(-0.18, 0.18)));
    const tuftRoot = mix(LUSH.root, OLIVE.root, tuftTone), tuftTip = mix(LUSH.tip, OLIVE.tip, tuftTone);
    // Inner roots sit in the clump's shade.
    const shade = 0.72 + 0.28 * rho;
    const phase = rng.next();
    return Array.from({ length: perTuft }, (_, blade): Blade => {
      const b = rng.fork(String(blade));
      const yellow = b.next() < dry;
      const lean = rho * 0.8;
      const angle = b.next() < lean ? outward + b.range(-0.9, 0.9) : b.range(0, Math.PI * 2);
      const height = tall * b.range(0.62, 1.12) * (yellow ? 0.85 : 1);
      const spread = shape.width * b.range(0.3, 2.2);
      return {
        x: x + Math.cos(angle) * spread, z: z + Math.sin(angle) * spread, angle, height,
        width: shape.width * b.range(0.7, 1.2),
        reach: shape.bend * height * b.range(0.3, 0.9) * (0.65 + 0.7 * rho),
        droop: shape.bend * b.range(0.08, 0.4) * (yellow ? 1.5 : 1),
        phase: (phase + b.range(-0.08, 0.08) + 1) % 1,
        root: yellow ? mix(tuftRoot, DRY.root, 0.7) : mix(base.root, tuftRoot, 0.5),
        tip: yellow ? DRY.tip : tuftTip, shade: shade * b.range(0.82, 1.15), normal,
      };
    });
  });
}

function build(tufts: Blade[][], sections: number[], widthScale: number): { mesh: ProcMesh; wind: Float32Array } {
  const builder = new MeshBuilder(), wind: number[] = [];
  const face = (a: number, b: number, c: number) => {
    builder.addTriangle(a, b, c);
    builder.addTriangle(a, c, b);
  };
  for (const blades of tufts) for (const blade of blades) {
    const dx = Math.cos(blade.angle), dz = Math.sin(blade.angle);
    const vertex = (t: number, side: number) => {
      const radial = blade.reach * t ** 1.8;
      const across = side * blade.width * widthScale * (0.45 + 1.1 * t) * (1 - t) ** 0.8 * 0.5;
      const y = blade.height * (t - blade.droop * t ** 3);
      const position: Vec3 = [blade.x + dx * radial - dz * across, y, blade.z + dz * radial + dx * across];
      const light = blade.shade * (0.62 + 0.38 * t);
      const rgb = mix(blade.root, blade.tip, t);
      wind.push(t * t, 0.32 * t * t, blade.phase, 0.15 * t ** 3);
      return builder.addVertex(position, blade.normal, [rgb[0] * light, rgb[1] * light, rgb[2] * light, 1]);
    };
    let left = vertex(0, -1), right = vertex(0, 1);
    for (const t of sections.slice(1)) {
      const nextLeft = vertex(t, -1), nextRight = vertex(t, 1);
      face(left, nextLeft, right);
      face(right, nextLeft, nextRight);
      left = nextLeft;
      right = nextRight;
    }
    face(left, vertex(1, 0), right);
  }
  return { mesh: builder.build(), wind: new Float32Array(wind) };
}

/** A clump's full mesh and a coarse one: every tuft keeps its place and tone, with fewer, wider blades. */
export function generateGrassClump(shape: GrassClumpShape, seed: number, tone = 0) {
  const tufts = plan(shape, seed, Math.min(1, Math.max(0, tone)));
  const perTuft = tufts[0]!.length;
  const coarse = tufts.map((blades) => Array.from({ length: Math.min(COARSE_BLADES, perTuft) }, (_, i) => blades[Math.floor(i * perTuft / COARSE_BLADES)]!));
  return [build(tufts, FULL_SECTIONS, 1), build(coarse, COARSE_SECTIONS, Math.min(3, perTuft / COARSE_BLADES * 0.5))] as const;
}

/** Where a prototype sits in its recipe's tone range: spread evenly from lush, in seed order. */
export function clumpTone(index: number, count: number, spread: number): number {
  return count > 1 ? Math.min(1, Math.max(0, spread)) * index / (count - 1) : 0;
}
