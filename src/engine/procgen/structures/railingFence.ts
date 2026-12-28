// The iron railing (buildings plan PB4): on a low wall with masonry pillars, or on posts of its own as a terrace's
// balustrade. A bay's bars are counted from its length. Masonry covers the joints of the iron.
import type { Vec3 } from "../vector.ts";
import type { BuildingKit, Pair } from "../building/buildingKit.ts";
import { courses, FENCE_FOOT, panelPoint, under, UP, type FenceDraw, type Panel, type Post } from "./fenceLine.ts";

/** A post of iron between two pillars. */
export const IRON_POST = 0.05;
const BAR = 0.016, RAIL = 0.036, LOW_RAIL = 0.09, SPIKE = 0.11, TIP = 0.05;

const ringAt = (at: Vec3, y: number, [x, z]: readonly [Vec3, Vec3], half: number): Vec3[] =>
  ([[-1, 1], [1, 1], [1, -1], [-1, -1]] as const).map(([s, t]) => [at[0] + (x[0] * s + z[0] * t) * half, y, at[2] + (x[2] * s + z[2] * t) * half]);

/** Four slopes from a ring to a point over its middle. */
export function pyramid(kit: BuildingKit, name: string, ring: readonly Vec3[], tip: Vec3, wide: number): void {
  ring.forEach((a, i) => kit.polygon(name, [a, ring[(i + 1) % 4]!, tip], (_, k) => [k === 1 ? wide : k ? wide / 2 : 0, k > 1 ? wide / 2 : 0]));
}

/** An upright bar with a point. */
export function spike(kit: BuildingKit, name: string, foot: Vec3, axes: readonly [Vec3, Vec3], length: number, size = BAR): void {
  kit.box(name, [foot[0], foot[1] + length / 2, foot[2]], [UP, axes[1], axes[0]], [length, size, size], "a+ a-");
  pyramid(kit, name, ringAt(foot, foot[1] + length, axes, size / 2), [foot[0], foot[1] + length + TIP * size / BAR * 0.8, foot[2]], 0);
}

/** A square block of masonry up to `top` with level courses, and a shallow pyramid of coping. */
export function masonryPillar({ kits, style: { pillar, coping }, far }: FenceDraw, { at, axes: [x, z], u: start }: Post, top: number, width = pillar.width): void {
  const half = width / 2, { band, overhang, height } = coping;
  let u = start;
  for (const [a, n] of [[x, z], [[-z[0], 0, -z[2]], x], [[-x[0], 0, -x[2]], [-z[0], 0, -z[2]]], [z, [-x[0], 0, -x[2]]]] as ReadonlyArray<readonly [Vec3, Vec3]>) {
    // Seen from outside `a` runs to the right.
    courses(kits.wall, pillar.band, [[-half, at[1] - FENCE_FOOT], [half, at[1] - FENCE_FOOT], [half, top], [-half, top]],
      (s, y) => [at[0] + a[0] * s + n[0] * half, y, at[2] + a[2] * s + n[2] * half], u, top);
    u += width;
  }
  const wide = half + overhang + 0.01, slab = Math.max(0.03, height);
  kits.trim.box(band, [at[0], top + slab / 2, at[2]], [x, UP, z], [2 * wide, slab, 2 * wide], far ? "b-" : "b+", kits.trim.wears && !far ? 0.008 : 0);
  if (!far) pyramid(kits.trim, band, ringAt(at, top + slab, [x, z], wide), [at[0], top + slab + 0.07, at[2]], 2 * wide);
}

export function railingPost(draw: FenceDraw, post: Post): void {
  const { kits: { trim }, style: { wall, pillar, infill }, height, far } = draw, { at: [x, y, z], axes } = post;
  if (post.pillar && pillar.band) return masonryPillar(draw, post, y + height + pillar.rise);
  if (far) return;
  const foot = y + wall.base - (wall.base > 0 ? 0.02 : 0.05), size = post.pillar ? pillar.width : IRON_POST;
  if (pillar.band) return spike(trim, infill.surface, [x, foot, z], axes, y + height + 0.05 - foot, size);
  // A balustrade's own post: a capped tube on a plate.
  const top = y + height + (post.pillar ? pillar.rise : 0.012);
  trim.box(infill.surface, [x, (foot + top) / 2, z], [UP, axes[1], axes[0]], [top - foot, size, size], "a+ a-", 0.004);
  trim.box(infill.surface, [x, top + 0.012, z], [axes[0], UP, axes[1]], [size + 0.03, 0.024, size + 0.03], "", 0.004);
  trim.box(infill.surface, [x, y + wall.base + 0.006, z], [axes[0], UP, axes[1]], [size + 0.08, 0.012, size + 0.08], "b-");
}

export function railingPanel({ kits, style: { wall, coping, infill }, height: total, depth, far }: FenceDraw, panel: Panel): void {
  const { span, posts, u } = panel, { from, along, out, length: L, slope } = span;
  const ground = (s: number): number => from[1] + slope * s, at = panelPoint(panel);
  if (wall.base > 0) {
    const half = depth / 2, top = wall.base - coping.height;
    for (const d of [half, -half]) {
      const corners: Pair[] = [[0, ground(0) - FENCE_FOOT], [L, ground(L) - FENCE_FOOT], [L, ground(L) + top], [0, ground(0) + top]];
      // The other face is seen from the other side.
      courses(kits.wall, wall.band, d > 0 ? corners : [...corners].reverse(), (s, y) => at(s, y, d), u, (p) => under(span, p) + top);
    }
    const wide = half + coping.overhang, { height } = coping;
    const strip = (d0: number, h0: number, d1: number, h1: number): void => {
      const width = Math.hypot(d1 - d0, h1 - h0);
      kits.trim.polygon(coping.band, [at(0, ground(0) + h0, d0), at(L, ground(L) + h0, d0), at(L, ground(L) + h1, d1), at(0, ground(0) + h1, d1)],
        (_, i) => [u + (i === 1 || i === 2 ? L : 0), i > 1 ? width : 0]);
    };
    if (!far) strip(half, top, wide, top);
    strip(wide, top, wide, top + height); strip(wide, top + height, -wide, top + height); strip(-wide, top + height, -wide, top);
    if (!far) strip(-wide, top, -half, top);
  }
  if (far) return;

  // ---- the iron, from post to post; its ends are let into them
  const kit = kits.trim, metal = infill.surface, [a, b] = [posts[0], L - posts[1]], LET_IN = 0.02, tall = total - wall.base;
  const on = (s: number, h: number): Vec3 => [from[0] + along[0] * s, ground(s) + wall.base + h, from[2] + along[2] * s];
  const rail = (h: number, thick: number): void => kit.beam(metal, on(a - LET_IN, h), on(b + LET_IN, h), RAIL, thick, UP, "a+ a-");
  rail(tall, RAIL); rail(LOW_RAIL, RAIL * 0.7);
  const count = Math.max(1, Math.round((b - a) / infill.gap)), step = (b - a) / count;
  if (infill.pattern === "bars") {
    for (let i = 1; i < count; i += 1) spike(kit, metal, on(a + step * i, LOW_RAIL), [along, out], tall - LOW_RAIL + SPIKE);
    return;
  }
  // Flat under the handrail, a second rail below it, and a diamond on the middle bar.
  const high = tall - 0.11;
  rail(high, RAIL * 0.6);
  for (let i = 1; i < count; i += 1) {
    const s = a + step * i, foot = on(s, LOW_RAIL), length = high - LOW_RAIL;
    kit.box(metal, [foot[0], foot[1] + length / 2, foot[2]], [UP, out, along], [length, BAR, BAR], "a+ a-");
  }
  const middle = a + step * Math.max(0.5, Math.round(count / 2)), wide = Math.min(0.07, step * 0.62), half = 0.12, centre = (high + LOW_RAIL) / 2;
  const corner = [[0, half], [wide, 0], [0, -half], [-wide, 0]].map(([s, h]) => on(middle + s!, centre + h!));
  corner.forEach((p, i) => kit.beam(metal, p, corner[(i + 1) % 4]!, BAR * 0.8, BAR * 0.8, out, "a+ a-"));
}
