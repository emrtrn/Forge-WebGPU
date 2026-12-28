// A garden wall (buildings plan PB4): masonry with level courses and a level top, stepped down a slope, under roof
// tiles or a slab.
import type { BuildingKit, Pair } from "../building/buildingKit.ts";
import type { Vec3 } from "../vector.ts";
import { courses, FENCE_FOOT, panelPoint, spansOf, type FenceDraw, type FencePoint, type Panel, type Post } from "./fenceLine.ts";
import { masonryPillar } from "./railingFence.ts";

const PITCH = Math.tan(24 * Math.PI / 180), TILE = 0.2, RIDGE_TILE = 0.34;

/** The level top of each span's wall (its body, under the coping), world height; 0 for a span that is no panel. */
export function wallTops({ height, style: { coping } }: FenceDraw, points: readonly FencePoint[]): number[] {
  const spans = spansOf(points), tops = spans.map(() => 0), start = Math.max(0, spans.findIndex(({ kind }) => kind !== "panel"));
  const target = height - coping.height;
  let level: number | null = null;
  for (let k = 0; k < spans.length; k += 1) {
    const i = (start + k) % spans.length, { kind, from, slope, length } = spans[i]!;
    if (kind !== "panel") { level = null; continue; }
    const a = from[1], b = a + slope * length, low = Math.min(a, b), high = Math.max(a, b);
    const min = high + target - 0.25, max = low + target + 0.12;
    const ideal = (a + b) / 2 + target;
    // A steep bay may need to share the error between its ends.
    if (level === null || level < min - 1e-6 || level > max + 1e-6) {
      level = Math.max(high - FENCE_FOOT + 0.01, min <= max ? Math.max(min, Math.min(max, ideal)) : ideal + coping.height / 2);
    }
    tops[i] = level;
  }
  return tops;
}

/** `tops`: of the span before the post and after it; null where there is no wall. */
export function wallPost(draw: FenceDraw, post: Post, [before, after]: readonly [number | null, number | null]): void {
  const { pillar } = draw.style, top = before ?? after;
  if (post.pillar && pillar.band && top !== null && (before === null || after === null)) masonryPillar(draw, post, top + pillar.rise);
}

/** The eave and ridge share the panel's mitres, including on the inside of a turn. */
export function pantileRoof(kit: BuildingKit, panel: Panel, wide: number, eave: number, rise: number, far: boolean): void {
  const at = panelPoint(panel), { length } = panel.span, ridge = eave + rise;
  for (const side of [1, -1]) {
    const [a, b] = side > 0 ? [0, length] : [length, 0], d = side * wide;
    const edge = [at(a, eave, d), at(b, eave, d)] as const;
    kit.slope([...edge, at(b, ridge, 0), at(a, ridge, 0)], [side * panel.u, 0]);
    if (far) continue;
    // Seen from arm's length: half-round cover tiles from the eave up under the ridge, over the channels of the slope.
    const count = Math.max(1, Math.round(length / TILE)), r = Math.min(length / count, TILE) * 0.45;
    const lie = (t: number, up: number, out: number): Vec3 => {
      const [p, q] = [at(0, eave + rise * up - r * 0.45, out), at(length, eave + rise * up - r * 0.45, out)];
      return [p[0] + (q[0] - p[0]) * t, p[1], p[2] + (q[2] - p[2]) * t];
    };
    for (let i = 0; i < count; i += 1) {
      const t = (i + 0.5) / count, low = kit.random.range(-0.012, 0.004);
      kit.coverTile(lie(t, low, d * (1 - low)), lie(t, 0.86, d * 0.14), r, r * 0.86);
    }
  }
  if (!far) kit.ridgeTiles(at(0, ridge, 0), at(length, ridge, 0), RIDGE_TILE, Math.min(0.085, wide * 0.48));
}

/** Keep the part of an end face on one side of a straight roof edge. */
function clip(points: readonly Pair[], distance: (d: number, y: number) => number): Pair[] {
  const eps = 1e-6;
  return points.flatMap((a, i) => {
    const b = points[(i + 1) % points.length]!, da = distance(...a), db = distance(...b), out: Pair[] = da >= -eps ? [a] : [];
    if ((da > eps && db < -eps) || (da < -eps && db > eps)) {
      const t = da / (da - db);
      out.push([a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t]);
    }
    return out;
  });
}

/** `tops`: of the span before, this one and the next; null where there is no wall. */
export function wallPanel({ kits, style: { wall, coping }, depth, far }: FenceDraw, panel: Panel, [before, top, after]: readonly [number | null, number, number | null]): void {
  const { span: { from, slope, length }, u } = panel, at = panelPoint(panel), half = depth / 2, wide = half + coping.overhang;
  const foot = from[1] - FENCE_FOOT, endFoot = foot + length * slope;
  const tiled = coping.kind === "tiles", rise = tiled ? wide * PITCH : 0;
  const lip = tiled ? Math.max(0.025, coping.height - rise) : coping.height;
  const roof = (d: number): number => lip + rise * (1 - Math.abs(d) / wide);
  const capKit = tiled ? kits.wall : kits.trim, band = tiled ? wall.band : coping.band;

  for (const d of [half, -half]) {
    const corners: Pair[] = [[0, foot], [length, endFoot], [length, top], [0, top]];
    const a = at(0, 0, d), b = at(length, 0, d);
    courses(kits.wall, wall.band, d > 0 ? corners : corners.reverse(), (s, y) => [a[0] + (b[0] - a[0]) * s / length, y, a[2] + (b[2] - a[2]) * s / length], u, top);
  }
  kits.wall.polygon(wall.band, [at(0, foot, -half), at(length, endFoot, -half), at(length, endFoot, half), at(0, foot, half)],
    (_, i) => [u + (i === 1 || i === 2 ? length : 0), i > 1 ? depth : 0]);
  const strip = (d0: number, y0: number, d1: number, y1: number): void => {
    capKit.polygon(band, [at(0, y0, d0), at(length, y0, d0), at(length, y1, d1), at(0, y1, d1)],
      (_, i) => [u + (i === 1 || i === 2 ? length : 0), i > 1 ? Math.hypot(d1 - d0, y1 - y0) : 0]);
  };
  if (wide > half) strip(half, top, wide, top);
  strip(wide, top, wide, top + lip);
  if (tiled) pantileRoof(kits.wall, panel, wide, top + lip, rise, far);
  else strip(wide, top + lip, -wide, top + lip);
  strip(-wide, top + lip, -wide, top);
  if (wide > half) strip(-wide, top, -half, top);

  for (const [s, bottom, neighbour] of [[0, foot, before], [length, endFoot, after]] as const) {
    if (neighbour === top) continue;
    const place = (d: number, y: number) => at(s, y, d), start = s === 0;
    const section = (a: number, b: number, y0: number, ya: number, yb: number): Pair[] => [[a, y0], [b, y0], [b, yb], [a, ya]];
    const face = (part: Pair[]): void => {
      if (part.length < 3) return;
      if (!start) part.reverse();
      capKit.polygon(band, part.map(([d, y]) => place(d, y)), (_, i) => [part[i]![0] + wide, part[i]![1] - top]);
    };
    if (neighbour === null) {
      const body = section(-half, half, bottom, top, top);
      courses(kits.wall, wall.band, start ? body : body.reverse(), place, u, top);
      const cap = section(-wide, wide, top, top + lip, top + lip);
      if (tiled) cap.splice(3, 0, [0, top + lip + rise]);
      face(cap);
      continue;
    }
    const above = (d: number, y: number): number => y - neighbour - roof(d);
    const splits = tiled ? [-half, 0, half] : [-half, half];
    // Clip away the neighbouring solid on the joint plane so a step has only exposed faces.
    for (let i = 1; i < splits.length; i += 1) {
      const a = splits[i - 1]!, b = splits[i]!;
      const exposed = clip(section(a, b, bottom, top, top), above);
      if (exposed.length > 2) courses(kits.wall, wall.band, start ? exposed : exposed.reverse(), place, u, top);
      const cap = section(a, b, top, top + roof(a), top + roof(b));
      face(clip(cap, above));
    }
    if (wide > half) for (const [a, b] of [[-wide, -half], [half, wide]] as const) {
      const cap = section(a, b, top, top + roof(a), top + roof(b));
      face(clip(cap, above)); face(clip(cap, (_, y) => neighbour - y));
    }
  }
}
