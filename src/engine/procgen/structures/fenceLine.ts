// What every kind of fence shares (buildings plan PB4, §6.3): the points a fence runs through, the spans between its
// posts, and level masonry on ground that is not. A fence is made from the feet of its posts and nothing is stretched.
// Uprights stand plumb; what runs along follows the ground from post to post.
import { dot, sub, type Vec3 } from "../vector.ts";
import type { BuildingKit, Pair } from "../building/buildingKit.ts";

export const FENCE_SPANS = ["panel", "gate", "open"] as const;
/** What stands between a point and the next one. */
export type FenceSpan = (typeof FENCE_SPANS)[number];
export interface FencePoint {
  /** On the ground. */
  readonly at: Vec3;
  readonly next: FenceSpan;
  /** False where the fence ends in something else (a neighbour's pillar): nothing of its own stands there. */
  readonly post?: boolean;
}

export const FENCE_KINDS = ["railing", "rails", "planks", "wall"] as const;
export type FenceKind = (typeof FENCE_KINDS)[number];
export const FENCE_GATES = ["none", "iron", "boards", "courtyard"] as const;

/** How a fence is built (`forge.fenceStyle`). Bands and swatches are names of its building styles. Metres, degrees. */
export interface FenceStyle {
  readonly kind: FenceKind;
  /** About this far from post to post; a side is cut in equal bays. */
  readonly bay: number;
  /** Masonry: `base` is the low wall's height under a railing, 0 without one. */
  readonly wall: { readonly band: string; readonly base: number };
  /** The post at ends, corners, gates and every second bay; `band` "" makes it of the infill's own material. */
  readonly pillar: { readonly band: string; readonly width: number; /** Over the fence's top. */ readonly rise: number };
  readonly coping: { readonly kind: "slab" | "tiles"; readonly band: string; readonly height: number; readonly overhang: number };
  /** The bars, rails or boards. */
  readonly infill: { readonly surface: string; readonly gap: number; readonly pattern: "bars" | "diamonds" };
  readonly gate: { readonly kind: (typeof FENCE_GATES)[number]; readonly surface: string; /** How far its leaves stand open; they turn into the lot. */ readonly open: number };
}

/** `wall`: masonry and roof tiles; `trim`: iron, wood and the slab coping. They may be one kit. */
export interface FenceKits { readonly wall: BuildingKit; readonly trim: BuildingKit }

export interface FenceDraw {
  readonly kits: FenceKits;
  readonly style: FenceStyle;
  /** Of the fence over the ground, without what `pillar.rise` adds, and of its masonry. */
  readonly height: number;
  readonly depth: number;
  /** For a proxy seen from hundreds of metres: masonry alone, plain. */
  readonly far: boolean;
}

export const UP: Vec3 = [0, 1, 0];
/** Masonry reaches this far below the ground between its posts, metres. */
export const FENCE_FOOT = 0.4;
/** A turn sharper than this gets a pillar. */
export const CORNER = Math.cos(15 * Math.PI / 180);

export interface Span {
  readonly from: Vec3;
  /** Along the ground plan, and to the outside of a lot whose outline runs with the lot on its left. */
  readonly along: Vec3;
  readonly out: Vec3;
  readonly length: number;
  /** Rise per metre along the ground plan. */
  readonly slope: number;
  readonly kind: FenceSpan;
}

/** A panel between two posts, as each kind draws it. */
export interface Panel {
  readonly span: Span;
  /** At each end: the unit-thickness side of the joint there. A point `d` out of the middle lies at `side * d`. */
  readonly ends: readonly [Vec3, Vec3];
  /** How much of each end the post there takes. */
  readonly posts: Pair;
  /** Where the texture begins, metres along the fence. */
  readonly u: number;
}

/** A post: `x` along the fence and `z` out of the lot. */
export interface Post { readonly at: Vec3; readonly axes: readonly [Vec3, Vec3]; readonly pillar: boolean; readonly u: number }

const flat = (a: Vec3, b: Vec3): number => Math.hypot(b[0] - a[0], b[2] - a[2]);

/** The spans from point to point; the last one closes the outline unless it is open. */
export function spansOf(points: readonly FencePoint[]): Span[] {
  return points.map(({ at, next }, i) => {
    const to = points[(i + 1) % points.length]!.at, length = flat(at, to);
    const along: Vec3 = length > 0 ? [(to[0] - at[0]) / length, 0, (to[2] - at[2]) / length] : [1, 0, 0];
    return { from: at, along, out: [-along[2], 0, along[0]], length, slope: length > 0 ? (to[1] - at[1]) / length : 0, kind: length > 0 ? next : "open" };
  });
}

/** The ground under a point beside a span. */
export const under = ({ from, along, slope }: Span, p: Vec3): number => from[1] + slope * dot(sub(p, from), along);

/** Feet of posts along a straight side: equal bays of about `bay` metres, `to` left out. */
export function fenceBays(from: Vec3, to: Vec3, bay: number, ground?: (x: number, z: number) => number): Vec3[] {
  const count = Math.max(1, Math.round(flat(from, to) / bay));
  return Array.from({ length: count }, (_, i): Vec3 => {
    const [x, y, z] = sub(to, from).map((d, axis) => from[axis]! + d * i / count) as [number, number, number];
    return [x, ground ? ground(x, z) : y, z];
  });
}

/** The points with a post at every bay: a panel longer than one and a half bays is cut. */
export function fencePosts(points: readonly FencePoint[], bay: number): FencePoint[] {
  return points.flatMap((point, i) => {
    const to = points[(i + 1) % points.length]!.at;
    if (point.next !== "panel" || flat(point.at, to) < bay * 1.5) return [point];
    return fenceBays(point.at, to, bay).map((at, k): FencePoint => (k ? { at, next: "panel" } : point));
  });
}

/** Which posts are pillars: ends, corners and gate sides, then every second one along a run. */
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
  return pillars.map((pillar, i) => pillar && points[i]!.post !== false);
}

/** Where a panel's point lies: `s` along it, at height `y`, `d` out of its middle. Both walls end on the joint's line. */
export const panelPoint = ({ span: { from, along, out, length }, ends }: Panel) => (s: number, y: number, d: number): Vec3 => {
  const side = s < 1e-6 ? ends[0] : s > length - 1e-6 ? ends[1] : out;
  return [from[0] + along[0] * s + side[0] * d, y, from[2] + along[2] * s + side[2] * d];
};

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
export function courses(kit: BuildingKit, name: string, corners: readonly Pair[], place: (along: number, y: number) => Vec3, u: number, top: number | ((point: Vec3) => number)): void {
  const wall = { top, opening: null, across: [0, 0] as const };
  const surface = kit.surface(name), period = "row" in surface ? Infinity : surface.band.metres;
  const ys = corners.map(([, y]) => y), low = Math.min(...ys), high = Math.max(...ys);
  if (period === Infinity) return kit.polygon(name, corners.map(([s, y]) => place(s, y)), () => [0, 0], wall);
  for (let row = Math.floor(low / period + 1e-6); row * period < high - 1e-6; row += 1) {
    const part = between(corners, row * period, (row + 1) * period);
    if (part.length > 2) kit.polygon(name, part.map(([s, y]) => place(s, y)), (_, i) => [u + part[i]![0], part[i]![1] - row * period], wall);
  }
}
