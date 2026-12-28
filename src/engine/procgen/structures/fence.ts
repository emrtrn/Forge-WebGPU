// A low wall with an iron railing on it, round a lot, with its gate (buildings plan PB4, §6.3). It is made from the
// feet of its posts and nothing is stretched: a bay's bars are counted from its length. Every upright stands plumb; the
// wall's foot, its coping and the rails follow the ground from post to post, and the wall's courses stay level.
// Masonry pillars stand at the ends, the corners, both sides of a gate and at every second post, and cover the joints.
import { cross, dot, sub, type Vec3 } from "../vector.ts";
import type { BuildingKit, Pair } from "../building/buildingKit.ts";

/** What stands between a post and the next one. */
export type FenceSpan = "panel" | "gate" | "open";
export interface FencePoint { readonly at: Vec3; readonly next: FenceSpan }

export interface RailingFence {
  /** The low wall: its height over the ground, its thickness and what it is made of. */
  readonly wall: { readonly height: number; readonly depth: number; readonly band: string };
  readonly pillar: { readonly width: number; /** Over the railing's top rail. */ readonly rise: number };
  readonly coping: { readonly height: number; readonly overhang: number; readonly band: string };
  /** The iron: the top rail's height over the coping, and the room between bars. */
  readonly railing: { readonly height: number; readonly gap: number; readonly metal: string };
  /** How far the gate's leaves stand open, degrees; they turn into the lot. */
  readonly gateOpen: number;
}

/** The wall, its coping and the iron may come from styles of their own; they may also be one kit. */
export interface FenceKits { readonly wall: BuildingKit; readonly coping: BuildingKit; readonly metal: BuildingKit }

const UP: Vec3 = [0, 1, 0];
/** The wall reaches this far below the ground between its posts, metres. */
export const FENCE_FOOT = 0.4;
/** A turn sharper than this gets a pillar. */
const CORNER = Math.cos(15 * Math.PI / 180);
const POST = 0.05, BAR = 0.016, RAIL = 0.036, LOW_RAIL = 0.09, SPIKE = 0.11, TIP = 0.05;
/** A gate wider than this has two leaves. */
const TWO_LEAVES = 1.6;
const FRAME = 0.045, SHEET = 0.42, GATE_CLEARANCE = 0.06, HINGE_ROOM = 0.03;

interface Span {
  readonly from: Vec3;
  /** Along the ground plan, and to the outside of a lot whose outline runs with the lot on its left. */
  readonly along: Vec3;
  readonly out: Vec3;
  readonly length: number;
  readonly slope: number;
  readonly kind: FenceSpan;
}

const flat = (a: Vec3, b: Vec3): number => Math.hypot(b[0] - a[0], b[2] - a[2]);

/** The spans from post to post; the last one closes the outline unless it is open. */
function spansOf(points: readonly FencePoint[]): Span[] {
  return points.map(({ at, next }, i) => {
    const to = points[(i + 1) % points.length]!.at, length = flat(at, to);
    const along: Vec3 = length > 0 ? [(to[0] - at[0]) / length, 0, (to[2] - at[2]) / length] : [1, 0, 0];
    return { from: at, along, out: [-along[2], 0, along[0]], length, slope: length > 0 ? (to[1] - at[1]) / length : 0, kind: length > 0 ? next : "open" };
  });
}

/** The ground under a point beside a span. */
const under = ({ from, along, slope }: Span, p: Vec3): number => from[1] + slope * dot(sub(p, from), along);

/** Which posts are masonry: ends, corners and gate sides, then every second one along a run. */
export function fencePillars(points: readonly FencePoint[]): boolean[] {
  const spans = spansOf(points), n = points.length;
  const fixed = spans.map((after, i) => {
    const before = spans[(i + n - 1) % n]!;
    if (before.kind === "open" && after.kind === "open") return false;
    return before.kind !== "panel" || after.kind !== "panel" || dot(before.along, after.along) < CORNER;
  });
  const pillars = [...fixed];
  const start = Math.max(0, fixed.indexOf(true));
  for (let k = 0, since = 0; k < n; k += 1) {
    const i = (start + k) % n;
    since = fixed[i] ? 0 : since + 1;
    // Not the one beside a pillar that has to be there.
    if (!fixed[i] && spans[i]!.kind === "panel" && since % 2 === 0 && !fixed[(i + 1) % n]) pillars[i] = true;
  }
  return pillars;
}

/** The part of a convex polygon between two heights; corners are [along, height]. */
function between(points: readonly Pair[], low: number, high: number): Pair[] {
  const cut = (from: readonly Pair[], inside: (y: number) => boolean, y: number): Pair[] => from.flatMap((a, i) => {
    const b = from[(i + 1) % from.length]!, out: Pair[] = inside(a[1]) ? [a] : [];
    if (inside(a[1]) !== inside(b[1])) out.push([a[0] + (b[0] - a[0]) * (y - a[1]) / (b[1] - a[1]), y]);
    return out;
  });
  return cut(cut(points, (y) => y >= low, low), (y) => y <= high, high);
}

/** An upright face whose courses are level: cut where the band repeats. `place` puts [along, height] in space. */
function courses(kit: BuildingKit, name: string, corners: readonly Pair[], place: (along: number, y: number) => Vec3, u: number, top: number | ((point: Vec3) => number)): void {
  const wall = { top, opening: null, across: [0, 0] as const };
  const surface = kit.surface(name), period = "row" in surface ? Infinity : surface.band.metres;
  const ys = corners.map(([, y]) => y), low = Math.min(...ys), high = Math.max(...ys);
  if (period === Infinity) return kit.polygon(name, corners.map(([s, y]) => place(s, y)), () => [0, 0], wall);
  for (let row = Math.floor(low / period + 1e-6); row * period < high - 1e-6; row += 1) {
    const part = between(corners, row * period, (row + 1) * period);
    if (part.length > 2) kit.polygon(name, part.map(([s, y]) => place(s, y)), (_, i) => [u + part[i]![0], part[i]![1] - row * period], wall);
  }
}

/** A square block of masonry with level courses, and a shallow pyramid of coping. */
function pillar({ wall, coping }: FenceKits, fence: RailingFence, at: Vec3, [x, z]: readonly [Vec3, Vec3], top: number, u: number): void {
  const half = fence.pillar.width / 2, { band, overhang, height } = fence.coping;
  for (const [a, n] of [[x, z], [[-z[0], 0, -z[2]], x], [[-x[0], 0, -x[2]], [-z[0], 0, -z[2]]], [z, [-x[0], 0, -x[2]]]] as ReadonlyArray<readonly [Vec3, Vec3]>) {
    // Seen from outside `a` runs to the right.
    courses(wall, fence.wall.band, [[-half, at[1] - FENCE_FOOT], [half, at[1] - FENCE_FOOT], [half, top], [-half, top]],
      (s, y) => [at[0] + a[0] * s + n[0] * half, y, at[2] + a[2] * s + n[2] * half], u, top);
    u += 2 * half;
  }
  const wide = half + overhang + 0.01;
  coping.box(band, [at[0], top + height / 2, at[2]], [x, UP, z], [2 * wide, height, 2 * wide], "b+", coping.wears ? 0.008 : 0);
  const corner = (s: number, t: number): Vec3 => [at[0] + (x[0] * s + z[0] * t) * wide, top + height, at[2] + (x[2] * s + z[2] * t) * wide];
  const ring = [corner(-1, 1), corner(1, 1), corner(1, -1), corner(-1, -1)], tip: Vec3 = [at[0], top + height + 0.07, at[2]];
  ring.forEach((a, i) => coping.polygon(band, [a, ring[(i + 1) % 4]!, tip], (_, k) => [k === 1 ? 2 * wide : k ? wide : 0, k > 1 ? wide : 0]));
}

/** An upright bar with a point. */
function spike(kit: BuildingKit, name: string, foot: Vec3, [x, z]: readonly [Vec3, Vec3], length: number, size = BAR): void {
  kit.box(name, [foot[0], foot[1] + length / 2, foot[2]], [UP, z, x], [length, size, size], "a+ a-");
  const half = size / 2, y = foot[1] + length;
  const corner = (s: number, t: number): Vec3 => [foot[0] + (x[0] * s + z[0] * t) * half, y, foot[2] + (x[2] * s + z[2] * t) * half];
  const ring = [corner(-1, 1), corner(1, 1), corner(1, -1), corner(-1, -1)], tip: Vec3 = [foot[0], y + TIP * size / BAR * 0.8, foot[2]];
  ring.forEach((a, i) => kit.polygon(name, [a, ring[(i + 1) % 4]!, tip], () => [0, 0]));
}

function panel(kits: FenceKits, fence: RailingFence, span: Span, ends: readonly [Vec3, Vec3], posts: Pair, u: number): void {
  const { from, along, out, length, slope } = span, { wall, coping, railing } = fence, { metal } = railing;
  const ground = (s: number): number => from[1] + slope * s;
  const at = (s: number, y: number, d: number): Vec3 => {
    // At a joint without a pillar both walls end on the line between them.
    const side = s < 1e-6 ? ends[0] : s > length - 1e-6 ? ends[1] : out;
    return [from[0] + along[0] * s + side[0] * d, y, from[2] + along[2] * s + side[2] * d];
  };
  const half = wall.depth / 2, top = wall.height - coping.height, L = length;
  for (const d of [half, -half]) {
    const corners: Pair[] = [[0, ground(0) - FENCE_FOOT], [L, ground(L) - FENCE_FOOT], [L, ground(L) + top], [0, ground(0) + top]];
    // The other face is seen from the other side.
    courses(kits.wall, wall.band, d > 0 ? corners : [...corners].reverse(), (s, y) => at(s, y, d), u, (p) => under(span, p) + top);
  }
  const wide = half + coping.overhang, { height } = coping;
  const strip = (d0: number, h0: number, d1: number, h1: number): void => {
    const width = Math.hypot(d1 - d0, h1 - h0);
    kits.coping.polygon(coping.band, [at(0, ground(0) + h0, d0), at(L, ground(L) + h0, d0), at(L, ground(L) + h1, d1), at(0, ground(0) + h1, d1)],
      (_, i) => [u + (i === 1 || i === 2 ? L : 0), i > 1 ? width : 0]);
  };
  strip(half, top, wide, top); strip(wide, top, wide, top + height); strip(wide, top + height, -wide, top + height);
  strip(-wide, top + height, -wide, top); strip(-wide, top, -half, top);

  // ---- the iron, from post to post
  const kit = kits.metal, [a, b] = [posts[0], L - posts[1]];
  // Their ends are let into the posts.
  const LET_IN = 0.02;
  const on = (s: number, h: number): Vec3 => [from[0] + along[0] * s, ground(s) + wall.height + h, from[2] + along[2] * s];
  kit.beam(metal, on(a - LET_IN, railing.height), on(b + LET_IN, railing.height), RAIL, RAIL, UP, "a+ a-");
  kit.beam(metal, on(a - LET_IN, LOW_RAIL), on(b + LET_IN, LOW_RAIL), RAIL, RAIL * 0.7, UP, "a+ a-");
  const count = Math.max(1, Math.round((b - a) / railing.gap));
  for (let i = 1; i < count; i += 1) spike(kit, metal, on(a + (b - a) * i / count, LOW_RAIL), [along, out], railing.height - LOW_RAIL + SPIKE);
}

/** The gate's leaves, level whatever the ground does under them. */
function gate(kit: BuildingKit, fence: RailingFence, { from, along, out, length, slope }: Span): void {
  const { metal, gap } = fence.railing, inset = fence.pillar.width / 2 + HINGE_ROOM, clear = length - 2 * inset;
  const foot = Math.max(from[1], from[1] + slope * length) + GATE_CLEARANCE, high = fence.wall.height + fence.railing.height - GATE_CLEARANCE;
  const two = length - fence.pillar.width > TWO_LEAVES, width = two ? clear / 2 - 0.008 : clear, angle = fence.gateOpen * Math.PI / 180;
  for (const sign of two ? [1, -1] : [1]) {
    const s = sign > 0 ? inset : length - inset;
    const hinge: Vec3 = [from[0] + along[0] * s, foot, from[2] + along[2] * s];
    // Along the leaf from its hinge, and across it.
    const [c, i] = [Math.cos(angle) * sign, -Math.sin(angle)];
    const x: Vec3 = [along[0] * c + out[0] * i, 0, along[2] * c + out[2] * i], z = cross(x, UP);
    const p = (u: number, y: number, d = 0): Vec3 => [hinge[0] + x[0] * u + z[0] * d, foot + y, hinge[2] + x[2] * u + z[2] * d];
    const level = (u0: number, u1: number, y: number, tall: number, thick: number): void => kit.box(metal, p((u0 + u1) / 2, y), [x, UP, z], [u1 - u0, tall, thick]);
    for (const u of [FRAME / 2, width - FRAME / 2]) kit.box(metal, p(u, high / 2), [UP, z, x], [high, FRAME, FRAME]);
    for (const y of [FRAME / 2, SHEET, high - FRAME / 2]) level(FRAME, width - FRAME, y, FRAME, FRAME * 0.8);
    level(FRAME, width - FRAME, (SHEET + FRAME / 2) / 2, SHEET - FRAME, 0.008);
    const count = Math.max(2, Math.round((width - FRAME) / gap));
    for (let k = 1; k < count; k += 1) spike(kit, metal, p(FRAME / 2 + (width - FRAME) * k / count, SHEET), [x, z], high - SHEET + SPIKE);
    for (const y of [0.2, high - 0.2]) kit.box(metal, p(-HINGE_ROOM / 2, y), [x, UP, z], [HINGE_ROOM + 0.02, 0.05, 0.03]);
    // The lock and a handle on both faces, on the leaf that opens first.
    if (sign < 0) continue;
    kit.box("dark", p(width - FRAME * 1.6, 0.98 - GATE_CLEARANCE), [UP, z, x], [0.16, FRAME * 1.15, 0.08]);
    for (const d of [-1, 1]) kit.box("metal", p(width - FRAME * 2.2, 1.02 - GATE_CLEARANCE, d * 0.05), [x, UP, z], [0.11, 0.018, 0.018]);
  }
}

/**
 * Draws the fence through `points`, the feet of its posts on the ground, in order round the lot with the lot on the
 * left; the last span joins the first point again unless it is `open`.
 */
export function drawFence(kits: FenceKits, fence: RailingFence, points: readonly FencePoint[]): void {
  const spans = spansOf(points), pillars = fencePillars(points), n = points.length;
  const railTop = fence.wall.height + fence.railing.height;
  let u = 0;
  const stand = (ground: BuildingKit["ground"]): void => { for (const kit of [kits.wall, kits.coping, kits.metal]) kit.ground = ground; };
  spans.forEach((span, i) => {
    const before = spans[(i + n - 1) % n]!, after = spans[(i + 1) % n]!, stands = span.kind !== "open" || before.kind !== "open";
    stand(() => span.from[1]);
    if (stands && pillars[i]) {
      const axis = before.kind === "open" || dot(before.along, span.along) < CORNER ? span : before;
      pillar(kits, fence, span.from, [axis.kind === "open" ? before.along : axis.along, axis.kind === "open" ? before.out : axis.out], span.from[1] + railTop + fence.pillar.rise, u);
    } else if (stands) {
      const [x, y, z] = span.from, foot = y + fence.wall.height - 0.02;
      kits.metal.as("addition", () => spike(kits.metal, fence.railing.metal, [x, foot, z], [span.along, span.out], fence.railing.height + 0.07, POST));
    }
    stand((p) => under(span, p));
    if (span.kind === "gate") kits.metal.as("door", () => gate(kits.metal, fence, span));
    if (span.kind === "panel") {
      const joint = (a: Span, b: Span): Vec3 => {
        const sum: Vec3 = [a.out[0] + b.out[0], 0, a.out[2] + b.out[2]], scale = 2 / dot(sum, sum);
        return [sum[0] * scale, 0, sum[2] * scale];
      };
      const next = (i + 1) % n, half = (pillarHere: boolean): number => (pillarHere ? fence.pillar.width : POST) / 2;
      kits.metal.as("addition", () => panel(kits, fence, span,
        [pillars[i] ? span.out : joint(before, span), pillars[next] ? span.out : joint(span, after)], [half(pillars[i]!), half(pillars[next]!)], u));
    }
    u += span.length;
  });
  stand(null);
}

/** Feet of posts along straight sides: each side is cut in equal bays of about `bay` metres. */
export function fenceBays(from: Vec3, to: Vec3, bay: number, ground: (x: number, z: number) => number): Vec3[] {
  const length = flat(from, to), count = Math.max(1, Math.round(length / bay));
  return Array.from({ length: count }, (_, i): Vec3 => {
    const [x, , z] = sub(to, from).map((d, axis) => from[axis]! + d * i / count) as [number, number, number];
    return [x, ground(x, z), z];
  });
}
