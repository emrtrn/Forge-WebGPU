/**
 * The pieces a generated building is made of (buildings plan §6.2): wall grids
 * cut where an atlas band repeats, the inner faces of openings, boxes, tubes and
 * roof planes, in metres (+X right, +Y up, +Z the street). One mesh per material
 * slot, vertices welded, hard edges; what lies behind another surface is written
 * after what may cover it. UVs are for the style's atlases; V runs up the image
 * (the textures are stored for a `flipY` material).
 */
import type { ProcMesh } from "../mesh.ts";
import type { RandomStream } from "../random.ts";
import { cross, dot, sub, unit, type Vec3 } from "../vector.ts";
import { buildingEdges, BUILDING_WEAR_KINDS, type BuildingWearKind } from "./buildingEdges.ts";
import type { AtlasBand, BuildingStyle, TrimBand, WallBand } from "./buildingRecipe.ts";

export { BUILDING_WEAR_KINDS, type BuildingWearKind } from "./buildingEdges.ts";

export const WALL = 0, ROOF = 1, TRIM = 2;
export type Slot = typeof WALL | typeof ROOF | typeof TRIM;

/** What a vertex belongs to (`_PART`), for shaders, masks and tools. */
export const BUILDING_PARTS = { wall: 1, foundation: 2, roof: 3, frame: 4, glass: 5, door: 6, addition: 7 } as const;
export type BuildingPart = keyof typeof BUILDING_PARTS;

export type FaceName = "front" | "right" | "back" | "left";
export const FACE_NAMES: readonly FaceName[] = ["front", "right", "back", "left"];
const NORMALS: Record<FaceName, Vec3> = { front: [0, 0, 1], back: [0, 0, -1], right: [1, 0, 0], left: [-1, 0, 0] };
const ALONG: Record<FaceName, Vec3> = { front: [1, 0, 0], back: [-1, 0, 0], right: [0, 0, -1], left: [0, 0, 1] };
const UP: Vec3 = [0, 1, 0];
export const AXES: readonly [Vec3, Vec3, Vec3] = [[1, 0, 0], [0, 1, 0], [0, 0, 1]];

export type Pair = readonly [number, number];
/** u0, u1, y0, y1 on a side. */
export type Rect = readonly [number, number, number, number];

export const add = (p: Vec3, d: Vec3, k = 1): Vec3 => [p[0] + d[0] * k, p[1] + d[1] * k, p[2] + d[2] * k];
export const mid = (a: Vec3, b: Vec3): Vec3 => [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2];
const span = (a: Vec3, b: Vec3): number => Math.hypot(...sub(a, b));

/** One wall plane seen from outside: u to the right, y up, d outward. */
export class Side {
  readonly name: FaceName;
  readonly n: Vec3;
  readonly u: Vec3;
  private readonly origin: Vec3;
  constructor(name: FaceName, origin: Vec3) {
    this.name = name;
    this.n = NORMALS[name];
    this.u = ALONG[name];
    this.origin = origin;
  }
  p(u: number, y: number, d = 0): Vec3 {
    const at = add(add(this.origin, this.u, u), this.n, d);
    return [at[0], y, at[2]];
  }
  /** The same plane moved outward. */
  out(d: number): Side { return new Side(this.name, add(this.origin, this.n, d)); }
}

interface WallHeights {
  /** Where it ends: a height, or one over each point under a sloping coping. */
  readonly top: number | ((point: Vec3) => number);
  readonly opening: number | null;
  /** Where the cell's left and right end lie under the opening, -1 to 1 across it. */
  readonly across: Pair;
}
interface Surface {
  readonly name?: string;
  readonly wall?: WallHeights | undefined;
  readonly grain?: number;
  readonly pipe?: number;
  readonly normals?: readonly Vec3[];
  /** In place of the surface's own kind. */
  readonly kind?: BuildingWearKind;
  /** By point: how far the wind moves it along its normal, -1 to 1; 0 is held. Cloth only. */
  readonly sway?: readonly number[];
}
interface Face extends Surface {
  readonly slot: Slot;
  readonly points: readonly Vec3[];
  readonly uv: readonly Pair[];
  readonly part: number;
  readonly window: number;
  readonly tint: number;
  readonly inner: boolean;
  /** By point: metres below the wall's top, and metres over a ground that is not at y = 0. */
  readonly below: readonly number[] | undefined;
  readonly above: readonly number[] | undefined;
}
type Band = { readonly slot: typeof WALL; readonly band: WallBand } | { readonly slot: typeof TRIM; readonly band: TrimBand } | { readonly slot: typeof TRIM; readonly row: number };

/** One material slot's mesh. */
export interface BuildingSlotMesh {
  readonly slot: Slot;
  readonly mesh: ProcMesh;
  readonly uvs: Float32Array;
  /** Part and window id, two per vertex. */
  readonly parts: Float32Array;
  /** Optional room coordinates on the trim slot (buildingRooms.ts). */
  readonly rooms?: Float32Array;
  /** 1 where the placement's colour shows; the wall slot only. */
  readonly tint: Float32Array | null;
  /** Signed distances to up to four edge lines, in metres. */
  readonly edges: Float32Array | null;
  /** Kind, metres below an opening (or -1 minus the metres over the kit's `ground`) and the wall top; then the place across that opening, -1 to 1, 1 for a piece's vertical grain, or how far the wind moves cloth. */
  readonly wear: Float32Array | null;
}

/** Vertices by their fields: `index` finds the one equal to `key`, or adds it. */
class VertexTable {
  readonly key: Float64Array;
  size = 0;
  private readonly stored: number[] = [];
  private readonly heads = new Map<number, number>();
  private readonly next: number[] = [];
  constructor(width: number) { this.key = new Float64Array(width); }
  index(): number {
    const { key, stored, next } = this, width = key.length;
    let hash = 0;
    for (let i = 0; i < width; i += 1) hash = Math.imul(hash ^ (key[i]! * 4096), 16777619);
    const head = this.heads.get(hash) ?? -1;
    for (let at = head; at >= 0; at = next[at]!) {
      let i = 0;
      while (i < width && stored[at * width + i] === key[i]) i += 1;
      if (i === width) return at;
    }
    for (let i = 0; i < width; i += 1) stored.push(key[i]!);
    next.push(head);
    this.heads.set(hash, this.size);
    return this.size++;
  }
}

export class BuildingKit {
  private readonly faces: Face[] = [];
  private readonly bands = new Map<string, Band>();
  private readonly style: BuildingStyle;
  private readonly wearKinds: ReadonlyMap<string, number>;
  readonly wears: boolean;
  /** Set around the pieces of a part, a window, or what an opening hides. */
  part: BuildingPart = "wall";
  window = 0;
  inner = false;
  /** The ground's height under a point where it is not 0: a piece on a slope takes its dirt from there. */
  ground: ((point: Vec3) => number) | null = null;
  /** Grain offsets; replaced per cell, so one cell's pieces do not move another's. */
  random: RandomStream;

  constructor(style: BuildingStyle, random: RandomStream) {
    this.style = style;
    this.random = random;
    for (const band of style.trimBands) this.bands.set(band.name, { slot: TRIM, band });
    for (const { name, row } of style.swatches) this.bands.set(name, { slot: TRIM, row });
    for (const band of style.wallBands) this.bands.set(band.name, { slot: WALL, band });
    const surfaces = [...style.trimBands, ...style.swatches, ...style.wallBands];
    this.wearKinds = new Map(surfaces.map(({ name, wear }) => [name, BUILDING_WEAR_KINDS[wear ?? "none"]]));
    this.wears = surfaces.some(({ wear }) => (wear ?? "none") !== "none");
  }

  /** The style's first plain colour. */
  get plain(): string { return this.style.swatches[0]!.name; }

  surface(name: string): Band {
    const found = this.bands.get(name);
    if (!found) throw new Error(`the building style has no surface "${name}" (it has ${[...this.bands.keys()].join(", ")})`);
    return found;
  }
  /** Runs `draw` with the part, window and order it sets, then puts them back. */
  as(part: BuildingPart, draw: () => void, { window = this.window, inner = this.inner }: { window?: number; inner?: boolean } = {}): void {
    const before = [this.part, this.window, this.inner] as const;
    [this.part, this.window, this.inner] = [part, window, inner];
    draw();
    [this.part, this.window, this.inner] = before;
  }

  face(slot: Slot, points: readonly Vec3[], uv: readonly Pair[], tint = 0, surface?: Surface): void {
    const { ground } = this, top = surface?.wall?.top;
    this.faces.push({
      slot, points, uv, tint, part: BUILDING_PARTS[this.part], window: this.window, inner: this.inner, ...surface,
      below: top === undefined ? undefined : points.map((p) => (typeof top === "number" ? top : top(p)) - p[1]),
      above: ground ? points.map((p) => p[1] - ground(p)) : undefined,
    });
  }

  // ---- texture coordinates

  /** `u`, `v` in metres, `v` within one repeat. */
  bandUv(band: AtlasBand, u: number, v: number): Pair {
    const { width, height, gutter } = this.style.atlas;
    const density = (band.rows - 2 * gutter) / band.metres;
    return [u * density / width, 1 - (band.row + band.rows - gutter - v * density) / height];
  }
  private swatchUv(row: number): Pair {
    return [0.5, 1 - (row + this.style.swatchRows / 2) / this.style.atlas.height];
  }
  /** Across a piece `width` wide at `q` 0..1, `u` along it; `lane` picks the strip of the band. */
  private pieceUv(surface: Band, u: number, q: number, width: number, lane: number): Pair {
    if ("row" in surface) return this.swatchUv(surface.row);
    const { band } = surface, { width: w, height } = this.style.atlas;
    if ("fit" in band && band.fit) return [u * 0.5 * 1024 / w, 1 - (band.row + band.rows - 3 - q * (band.rows - 6)) / height];
    const used = Math.min(width, band.metres);
    return this.bandUv(band, u, lane * (band.metres - used) + q * used);
  }
  private tintOf(surface: Band): number {
    return surface.slot === WALL && surface.band.tint ? 1 : 0;
  }

  // ---- flat pieces

  /** A flat polygon of one surface; `at` gives each corner's place on it in metres, folded into the band. */
  polygon(name: string, points: readonly Vec3[], at: (point: Vec3, index: number) => Pair, wall?: WallHeights): void {
    const surface = this.surface(name);
    const metres = "row" in surface ? 1 : surface.band.metres;
    const uv = points.map((point, index): Pair => {
      const [u, v] = at(point, index);
      return "row" in surface ? this.swatchUv(surface.row) : this.bandUv(surface.band, u, Math.max(0, Math.min(metres, v)));
    });
    this.face(surface.slot, points, uv, this.tintOf(surface), { name, wall });
  }

  /** A wall rectangle, cut where its band repeats; `phase` is a height where one starts. */
  quad(side: Side, name: string, [u0, u1, y0, y1]: Rect, d = 0, phase = y0, wall?: WallHeights): void {
    const surface = this.surface(name), period = "row" in surface ? Infinity : surface.band.metres;
    for (let y = y0; y < y1 - 1e-6;) {
      const from = period === Infinity ? y0 : phase + Math.floor((y - phase) / period + 1e-6) * period;
      const top = Math.min(y1, from + period);
      this.polygon(name, [side.p(u0, y, d), side.p(u1, y, d), side.p(u1, top, d), side.p(u0, top, d)], ([, py], i) => [i === 0 || i === 3 ? u0 : u1, py - from], wall);
      y = top;
    }
  }

  /** A level surface, seen from above or below, cut where its band repeats; the grain runs along x unless `turned`. */
  level(name: string, [x0, x1, z0, z1]: Rect, y: number, up: boolean, turned = false): void {
    const surface = this.surface(name), period = "row" in surface ? Infinity : surface.band.metres;
    const [a0, a1, b0, b1] = turned ? [z0, z1, x0, x1] : [x0, x1, z0, z1];
    for (let b = b0; b < b1 - 1e-6;) {
      const next = Math.min(b1, b + period), from = b;
      const points = ([[a0, b], [a1, b], [a1, next], [a0, next]] as Pair[]).map(([p, q]): Vec3 => (turned ? [q, y, p] : [p, y, q]));
      if (up !== turned) points.reverse();
      this.polygon(name, points, (point) => (turned ? [point[2], point[0] - from] : [point[0], point[2] - from]));
      b = next;
    }
  }

  /** A whole wall: rows of bands around holes, on one grid, so neighbours share every corner. */
  wall(side: Side, u0: number, u1: number, rows: ReadonlyArray<{ name: string; y0: number; y1: number; phase?: number; part?: BuildingPart }>, holes: readonly Rect[], d = 0): void {
    const inside = (value: number, lo: number, hi: number): boolean => value > lo + 1e-6 && value < hi - 1e-6;
    const sorted = (values: number[]): number[] => values.sort((a, b) => a - b).filter((value, i, all) => i === 0 || value - all[i - 1]! > 1e-6);
    const us = sorted([u0, u1, ...holes.flatMap((hole) => [hole[0], hole[1]]).filter((u) => inside(u, u0, u1))]);
    const top = Math.max(...rows.map(row => row.y1));
    for (const { name, y0, y1, phase = y0, part = this.part } of rows) {
      const surface = this.surface(name), period = "row" in surface ? Infinity : surface.band.metres;
      const ys = [y0, y1, ...holes.flatMap((hole) => [hole[2], hole[3]]).filter((y) => inside(y, y0, y1))];
      for (let y = phase + Math.ceil((y0 - phase) / period) * period; period < Infinity && y < y1; y += period) if (inside(y, y0, y1)) ys.push(y);
      this.as(part, () => {
        const cuts = sorted(ys);
        for (let i = 1; i < us.length; i += 1) for (let j = 1; j < cuts.length; j += 1) {
          const [a, b, c, e] = [us[i - 1]!, us[i]!, cuts[j - 1]!, cuts[j]!];
          const u = (a + b) / 2, y = (c + e) / 2;
          if (holes.some((hole) => u > hole[0] && u < hole[1] && y > hole[2] && y < hole[3])) continue;
          let opening: number | null = null, across: Pair = [0, 0];
          for (const [left, right, bottom] of holes) {
            if (a < left - 1e-6 || b > right + 1e-6 || e > bottom + 1e-6 || (opening !== null && bottom >= opening)) continue;
            opening = bottom;
            across = [2 * (a - left) / (right - left) - 1, 2 * (b - left) / (right - left) - 1];
          }
          this.quad(side, name, [a, b, c, e], d, phase, { top, opening, across });
        }
      });
    }
  }

  /** The inner faces of an opening `depth` deep: jambs, head and, unless `open`, the bottom. */
  reveal(side: Side, name: string, [u0, u1, y0, y1]: Rect, depth: number, open = false, d = 0): void {
    if (depth <= 0) return;
    const surface = this.surface(name), period = "row" in surface ? Infinity : surface.band.metres;
    const e = d - depth;
    this.as(this.part, () => {
      for (let y = y0; y < y1 - 1e-6;) {
        const t = Math.min(y1, y + period);
        this.polygon(name, [side.p(u0, y, d), side.p(u0, y, e), side.p(u0, t, e), side.p(u0, t, d)], (_, i) => [i === 1 || i === 2 ? 0 : depth, i > 1 ? t - y : 0]);
        this.polygon(name, [side.p(u1, y, e), side.p(u1, y, d), side.p(u1, t, d), side.p(u1, t, e)], (_, i) => [i === 1 || i === 2 ? depth : 0, i > 1 ? t - y : 0]);
        y = t;
      }
      this.polygon(name, [side.p(u0, y1, e), side.p(u1, y1, e), side.p(u1, y1, d), side.p(u0, y1, d)], (_, i) => [i === 0 || i === 3 ? u0 : u1, i > 1 ? 0 : depth]);
      if (!open) this.polygon(name, [side.p(u0, y0, d), side.p(u1, y0, d), side.p(u1, y0, e), side.p(u0, y0, e)], (_, i) => [i === 0 || i === 3 ? u0 : u1, i > 1 ? depth : 0]);
    }, { inner: true });
  }

  /** The wall under a sloping roof: from `y0` up to a roof line given by its corners, left to right. */
  gable(side: Side, name: string, y0: number, line: ReadonlyArray<Pair>, phase = y0): void {
    const surface = this.surface(name), period = "row" in surface ? Infinity : surface.band.metres;
    const top = Math.max(...line.map(([, y]) => y));
    // The span under the line at a height: the line rises then falls.
    const at = (y: number): Pair => {
      const cut = (points: ReadonlyArray<Pair>): number => {
        for (let i = 1; i < points.length; i += 1) {
          const [a, b] = [points[i - 1]!, points[i]!];
          if (y <= b[1] + 1e-9 && b[1] > a[1]) return a[0] + (b[0] - a[0]) * Math.max(0, (y - a[1]) / (b[1] - a[1]));
        }
        return points[points.length - 1]![0];
      };
      const peak = line.findIndex((point) => point[1] === top), last = line.length - 1 - [...line].reverse().findIndex((point) => point[1] === top);
      return [cut(line.slice(0, peak + 1)), cut(line.slice(last).reverse())];
    };
    const ys = [...new Set([y0, top, ...line.map(([, y]) => y)])].filter((y) => y >= y0);
    for (let y = phase + Math.ceil((y0 - phase) / period) * period; period < Infinity && y < top; y += period) ys.push(y);
    ys.sort((a, b) => a - b);
    for (let i = 1; i < ys.length; i += 1) {
      const [lo, hi] = [ys[i - 1]!, ys[i]!];
      if (hi - lo < 1e-6) continue;
      const [a, b] = at(lo), [c, d] = at(hi), from = period === Infinity ? lo : phase + Math.floor((lo - phase) / period + 1e-6) * period;
      const corners: Pair[] = [[a, lo], [b, lo], [d, hi], ...(d - c > 1e-6 ? [[c, hi] as Pair] : [])];
      this.polygon(name, corners.map(([u, y]) => side.p(u, y)), (_, k) => [corners[k]![0], corners[k]![1] - from]);
    }
  }

  /** What stands behind a pane: a picture filling it, or a plain surface. */
  pane(side: Side, picture: number | string, [u0, u1, y0, y1]: Rect, d: number, flip = false): void {
    this.as("glass", () => {
      const points = [side.p(u0, y0, d), side.p(u1, y0, d), side.p(u1, y1, d), side.p(u0, y1, d)];
      const cell = typeof picture === "number" ? this.style.curtains[picture] : undefined;
      if (!cell) return this.polygon(typeof picture === "string" ? picture : this.style.swatches[0]!.name, points, () => [0, 0]);
      const { width, height } = this.style.atlas, edge = cell.size / 64, room = cell.size - 2 * edge;
      const w = u1 - u0, h = y1 - y0, most = Math.max(w, h);
      // Narrow panes take the middle, wide ones the upper part: the picture keeps its shape.
      const [a, b] = [Math.max(0.6, w / most) * room, Math.max(0.6, h / most) * room];
      const x0 = cell.x + edge + (room - a) / 2, top = cell.y + edge;
      const [l, r] = flip ? [x0 + a, x0] : [x0, x0 + a];
      this.face(TRIM, points, [[l / width, 1 - (top + b) / height], [r / width, 1 - (top + b) / height], [r / width, 1 - top / height], [l / width, 1 - top / height]]);
    });
  }

  /** A piece of cloth, seen from both sides; `normals` and `sway` by point (`Surface`). */
  cloth(name: string, points: readonly Vec3[], at: (index: number) => Pair, normals: readonly Vec3[], sway: readonly number[]): void {
    const surface = this.surface(name), uv = points.map((_, i) => ("row" in surface ? this.swatchUv(surface.row) : this.bandUv(surface.band, ...at(i))));
    const tint = this.tintOf(surface), back = normals.map(([x, y, z]): Vec3 => [-x, -y, -z]);
    this.face(surface.slot, points, uv, tint, { name, kind: "cloth", normals, sway });
    this.face(surface.slot, [...points].reverse(), [...uv].reverse(), tint, { name, kind: "cloth", normals: back.reverse(), sway: sway.map((move) => -move).reverse() });
  }

  // ---- boxes

  /** An oriented box, `axes[0]` along the grain; `skip` lists faces by axis and end: `a+ a- b+ b- c+ c-`. */
  box(name: string, centre: Vec3, [a, b, given]: readonly [Vec3, Vec3, Vec3], size: Vec3, skip = "", bevel = 0): void {
    const surface = this.surface(name);
    const axes = [a, b, dot(cross(a, b), given) < 0 ? [-given[0], -given[1], -given[2]] as Vec3 : given] as const;
    const offset = this.random.range(0, 4), lane = this.random.next();
    const finish = { name, grain: Math.abs(a[1]) > Math.max(Math.abs(a[0]), Math.abs(a[2])) ? 1 : 0 };
    const inset = Math.min(bevel, 0.45 * Math.min(...size));
    const drawn = (i: number, sign: number): boolean => !skip.includes(`${"abc"[i]}${sign > 0 ? "+" : "-"}`);
    for (let i = 0; i < 3; i += 1) for (const sign of [1, -1]) {
      if (!drawn(i, sign)) continue;
      const [j, k] = sign > 0 ? [(i + 1) % 3, (i + 2) % 3] : [(i + 2) % 3, (i + 1) % 3];
      const middle = add(centre, axes[i]!, sign * size[i]! / 2);
      // U follows the grain, or the longer edge of an end.
      const along = j === 0 || (k !== 0 && size[j]! >= size[k]!);
      const [length, width] = along ? [size[j]!, size[k]!] : [size[k]!, size[j]!];
      const corners: Pair[] = [[-1, -1], [1, -1], [1, 1], [-1, 1]];
      const uv = ([s, t]: Pair): Pair => {
        const [p, q] = along ? [(s + 1) / 2, (t + 1) / 2] : [(t + 1) / 2, 1 - (s + 1) / 2];
        return this.pieceUv(surface, p * length + offset, q, width, lane);
      };
      if (inset <= 0) {
        this.face(surface.slot, corners.map(([s, t]) => add(add(middle, axes[j]!, s * size[j]! / 2), axes[k]!, t * size[k]! / 2)),
          corners.map(uv), this.tintOf(surface), finish);
        continue;
      }

      // One point per drawn face at a corner. Skipped ends stay flush.
      const point = ([s, t]: Pair, face: number): Vec3 => {
        const p: [number, number, number] = [0, 0, 0];
        const at = (axis: number, end: number): number => end * (size[axis]! / 2 - (axis !== face && drawn(axis, end) ? inset : 0));
        p[i] = at(i, sign); p[j] = at(j, s); p[k] = at(k, t);
        return p;
      };
      // Project the bevel onto the adjoining face for continuous UVs.
      const emit = (local: Vec3[]): void => {
        const normal = cross(sub(local[1]!, local[0]!), sub(local[2]!, local[0]!));
        if (normal[i]! * sign < 0) local.reverse();
        this.face(surface.slot, local.map(p => add(add(add(centre, axes[0], p[0]), axes[1], p[1]), axes[2], p[2])),
          local.map(p => uv([2 * p[j]! / size[j]!, 2 * p[k]! / size[k]!])), this.tintOf(surface), finish);
      };
      emit(corners.map(c => point(c, i)));
      corners.forEach((c, index) => {
        const next = corners[(index + 1) % 4]!;
        const [axis, end] = c[0] === next[0] ? [j, c[0]] : [k, c[1]];
        if (i < axis && drawn(axis, end)) emit([point(c, i), point(next, i), point(next, axis), point(c, axis)]);
        if (i === 0 && drawn(j, c[0]) && drawn(k, c[1])) emit([point(c, i), point(c, j), point(c, k)]);
      });
    }
  }

  /** A box in a wall's frame, without its back; `skip`: l r b t, `upright` turns the grain. */
  bar(name: string, side: Side, [u0, u1, y0, y1]: Rect, d0: number, d1: number, skip = "", upright = u1 - u0 < y1 - y0, bevel = 0): void {
    if (u1 - u0 < 1e-4 || y1 - y0 < 1e-4) return;
    const centre = side.p((u0 + u1) / 2, (y0 + y1) / 2, (d0 + d1) / 2);
    const names = upright ? { l: "c-", r: "c+", b: "a-", t: "a+" } : { l: "a-", r: "a+", b: "b-", t: "b+" };
    const faces = [...skip].map((end) => names[end as "l" | "r" | "b" | "t"]).join(" ");
    if (upright) this.box(name, centre, [UP, side.n, side.u], [y1 - y0, d1 - d0, u1 - u0], `b- ${faces}`, bevel);
    else this.box(name, centre, [side.u, UP, side.n], [u1 - u0, y1 - y0, d1 - d0], `c- ${faces}`, bevel);
  }

  beam(name: string, a: Vec3, b: Vec3, width: number, height: number, up: Vec3 = UP, skip = "", bevel = 0): void {
    const grain = unit(sub(b, a)), across = unit(cross(up, grain));
    this.box(name, mid(a, b), [grain, across, cross(grain, across)], [span(a, b), width, height], skip, bevel);
  }

  /** A pipe, or with `arc` part of one, of a trim surface. */
  pipe(name: string, a: Vec3, b: Vec3, radius: number, segments: number, up: Vec3): void {
    const uv = this.pieceUv(this.surface(name), 0, 0.5, 0.1, 0);
    this.tube(TRIM, a, b, radius, radius, segments, [0, 2 * Math.PI], up, () => uv, false, name);
  }

  /** A trim profile turned bottom to top round +Y; an end on the axis closes it. */
  lathe(name: string, foot: Vec3, profile: readonly Pair[], segments: number, { phase = 0 }: { phase?: number } = {}): void {
    const trim = this.surface(name);
    if (trim.slot !== TRIM) throw new Error(`lathe needs a trim surface, got "${name}"`);
    const uv = this.pieceUv(trim, 0, 0.5, 0.1, 0), pipe = this.faces.length, step = 2 * Math.PI / segments;
    const line = profile.filter(([r, y], i) => i === 0 || r !== profile[i - 1]![0] || y !== profile[i - 1]![1]);
    const slopes = line.slice(1).map(([r, y], i) => unit([y - line[i]![1], line[i]![0] - r, 0]));
    const direction = (i: number): Pair => [Math.cos(phase + i * step), Math.sin(phase + i * step)];
    const radial = Array.from({ length: segments }, (_, i) => direction(i));
    const rings = line.map(([r, y]) => radial.map(([x, z]): Vec3 => [foot[0] + r * x, foot[1] + y, foot[2] + r * z]));
    // Keep collar shoulders sharp without flat-shading the turn between facets.
    const crease = Math.cos(35 * Math.PI / 180);
    const smooth = (a: Vec3, b?: Vec3): Vec3 => b && dot(a, b) >= crease ? unit(add(a, b)) : a;
    const turn = ([r, y]: Vec3, [x, z]: Pair): Vec3 => [r * x, y, r * z];
    slopes.forEach((normal, j) => {
      const low = line[j]![0], high = line[j + 1]![0];
      if (low === 0 && high === 0) return;
      const from = rings[j]!, to = rings[j + 1]!;
      const below = low === 0 ? normal : smooth(normal, slopes[j - 1]);
      const above = high === 0 ? normal : smooth(normal, slopes[j + 1]);
      for (let i = 0; i < segments; i += 1) {
        const next = (i + 1) % segments, a = radial[i]!, b = radial[next]!;
        const points = [from[i]!, to[i]!], normals = [turn(below, low === 0 ? direction(i + 0.5) : a), turn(above, high === 0 ? direction(i + 0.5) : a)];
        if (high !== 0) { points.push(to[next]!); normals.push(turn(above, b)); }
        if (low !== 0) { points.push(from[next]!); normals.push(turn(below, b)); }
        this.face(TRIM, points, points.map(() => uv), 0, { name, pipe, normals });
      }
    });
  }

  tube(slot: Slot, a: Vec3, b: Vec3, r0: number, r1: number, segments: number, arc: Pair, up: Vec3, uv: (across: number, along: number) => Pair, cap = false, pipeName?: string): void {
    const surface = pipeName === undefined ? undefined : { name: pipeName, pipe: this.faces.length };
    const grain = unit(sub(b, a)), across = unit(cross(up, grain)), rise = cross(grain, across), length = span(a, b);
    const ring = (centre: Vec3, r: number): Vec3[] => Array.from({ length: segments + 1 }, (_, i) => {
      const angle = arc[0] + (arc[1] - arc[0]) * i / segments;
      return add(add(centre, across, r * Math.cos(angle)), rise, r * Math.sin(angle));
    });
    const [from, to] = [ring(a, r0), ring(b, r1)];
    for (let i = 0; i < segments; i += 1) {
      const corners: Array<[Vec3, number, number]> = [[from[i]!, i, 0], [to[i]!, i, 1], [to[i + 1]!, i + 1, 1], [from[i + 1]!, i + 1, 0]];
      const normal = cross(sub(corners[1]![0], corners[0]![0]), sub(corners[3]![0], corners[0]![0]));
      if (dot(normal, sub(mid(from[i]!, from[i + 1]!), a)) < 0) corners.reverse();
      this.face(slot, corners.map(([point]) => point), corners.map(([, x, y]) => uv(x / segments, y * length)), 0, surface);
    }
    if (cap) {
      const points = [...from];
      if (dot(cross(sub(points[1]!, points[0]!), sub(points[2]!, points[0]!)), grain) > 0) points.reverse();
      this.face(slot, points, points.map(() => uv(0.5, 0)));
    }
  }

  // ---- roof

  /** A roof plane; its first edge is the eave, U runs along it and V up the slope. One that is not convex comes with its triangles. */
  slope(points: readonly Vec3[], shift: Pair = [0, 0], triangles?: ReadonlyArray<readonly number[]>): void {
    const along = unit(sub(points[1]!, points[0]!)), normal = unit(cross(along, sub(points[2]!, points[0]!))), up = cross(normal, along);
    const metres = this.style.roofMetres;
    const uv = points.map((point): Pair => {
      const rel = sub(point, points[0]!);
      return [(dot(rel, along) + shift[0]) / metres, (dot(rel, up) + shift[1]) / metres];
    });
    this.as("roof", () => (triangles ?? [points.map((_, i) => i)]).forEach((corners) => this.face(ROOF, corners.map((i) => points[i]!), corners.map((i) => uv[i]!))));
  }

  /** Half-round tiles along a ridge or hip, `step` long. */
  ridgeTiles(a: Vec3, b: Vec3, step: number, radius: number): void {
    const length = span(a, b), count = Math.max(1, Math.round(length / step)), grain = unit(sub(b, a)), sink = radius * 0.35;
    for (let i = 0; i < count; i += 1) {
      const p = add(a, grain, length * i / count), q = add(a, grain, length * Math.min(1, (i + 1.12) / count));
      this.coverTile([p[0], p[1] - sink, p[2]], [q[0], q[1] - sink, q[2]], radius, radius * 0.84);
    }
  }

  /** One half-round tile from its open end `a` to `b`. */
  coverTile(a: Vec3, b: Vec3, r0: number, r1: number): void {
    const { roofMetres: metres, roofColumns = 0, roofColumnStart = 0 } = this.style, tone = 0.2, lane = this.random.int(0, 9);
    // One tile shows one row of the texture's.
    const place = (across: number): number => (roofColumns > 0 ? roofColumnStart + (lane + (across - 0.5) * 0.9) / roofColumns : ((across - 0.5) * tone + lane * tone) / metres);
    this.as("roof", () => this.tube(ROOF, a, b, r0, r1, 4, [0, Math.PI], UP, (across, along) => [place(across), (along + lane * 0.2) / metres], true));
  }

  /**
   * The lowest row of cover tiles along an eave: half-round, `pitch` apart, their thickness and the dark under them seen
   * from the ground, their backs going into the plane behind. They stand on the texture's own rows, counted from `from`,
   * where the plane begins; without rows to follow they share the eave out evenly.
   */
  tileEnds(side: Side, [u0, u1]: Pair, from: number, y: number, pitch: number, slope: number, hollow: string): void {
    const { roofMetres: metres, roofColumns = 0, roofColumnStart = 0 } = this.style, column = roofColumns > 0 ? metres / roofColumns : 0;
    const step = column > 0 ? column * Math.max(1, Math.round(pitch / column)) : (u1 - u0) / Math.max(1, Math.floor((u1 - u0) / pitch));
    const r = step * 0.47, high = r * 0.82, rim = Math.min(0.018, r * 0.2), back = 0.3, foot = y - 0.015, behind = high * 0.4, lift = y + back * slope + 0.012 - behind;
    const first = column > 0 ? from + roofColumnStart * metres : u0 + step / 2, long = Math.hypot(1, slope), N = 4;
    const arc = (c: number, base: number, w: number, h: number): Pair[] => Array.from({ length: N + 1 }, (_, k): Pair => [c + w * Math.cos(k * Math.PI / N), base + h * Math.sin(k * Math.PI / N)]);
    // The tile's own up, square to its back's fall.
    const rise = (lift + behind - foot - high) / back, up = unit(add(UP, side.n, rise));
    const round = Array.from({ length: N + 1 }, (_, k) => unit(add([side.u[0] * high * Math.cos(k * Math.PI / N), 0, side.u[2] * high * Math.cos(k * Math.PI / N)], up, r * Math.sin(k * Math.PI / N))));
    const uv = (u: number, inward: number): Pair => [(u - from) / metres, inward * long / metres];
    for (let i = Math.ceil((u0 + r - first) / step - 1e-6); first + i * step + r <= u1 + 1e-6; i += 1) {
      const c = first + i * step, outer = arc(c, foot, r, high), inner = arc(c, foot, r - rim, high - rim), end = arc(c, lift, r * 0.94, behind);
      this.as("roof", () => {
        for (let k = 1; k <= N; k += 1) {
          const [p, q] = [outer[k - 1]!, outer[k]!], [s, t] = [end[k - 1]!, end[k]!], [v, w] = [inner[k - 1]!, inner[k]!], [m, n] = [round[k - 1]!, round[k]!];
          this.face(ROOF, [side.p(p[0], p[1]), side.p(s[0], s[1], -back), side.p(t[0], t[1], -back), side.p(q[0], q[1])], [uv(p[0], 0), uv(s[0], back), uv(t[0], back), uv(q[0], 0)], 0, { normals: [m, m, n, n] });
          this.face(ROOF, [side.p(p[0], p[1]), side.p(q[0], q[1]), side.p(w[0], w[1]), side.p(v[0], v[1])], [uv(p[0], 0), uv(q[0], 0), uv(q[0], rim), uv(p[0], rim)]);
        }
        this.polygon(hollow, inner.map(([u, h]) => side.p(u, h)), () => [0, 0]);
      });
    }
  }

  // ---- output

  /** The slots that have faces; `mirror` turns the building over left to right. */
  build(mirror = false, wear = false): BuildingSlotMesh[] {
    const prepared = this.faces.map((face, index) => {
      const points = mirror ? face.points.map(([x, y, z]): Vec3 => [-x, y, z]).reverse() : face.points;
      const uv = mirror ? [...face.uv].reverse() : face.uv;
      const normals = mirror && face.normals ? { normals: face.normals.map(([x, y, z]): Vec3 => [-x, y, z]).reverse() } : {};
      const [below, above] = [face.below, face.above].map((by) => (mirror && by ? [...by].reverse() : by)), moves = face.sway ? { sway: mirror ? [...face.sway].reverse() : face.sway } : {};
      // Newell's: right for a corner that lies on an edge too.
      const sum: [number, number, number] = [0, 0, 0];
      points.forEach((p, i) => {
        const n = points[(i + 1) % points.length]!;
        sum[0] += (p[1] - n[1]) * (p[2] + n[2]); sum[1] += (p[2] - n[2]) * (p[0] + n[0]); sum[2] += (p[0] - n[0]) * (p[1] + n[1]);
      });
      return { ...face, ...normals, ...moves, below, above, points: Math.hypot(...sum) < 1e-8 ? [] : points, uv, index, normal: unit(sum) };
    });
    // Cloth has hems, not edges that wear.
    const distances = wear ? buildingEdges(prepared.map((face) => (face.sway ? { ...face, points: [] } : face))) : null;
    return ([WALL, ROOF, TRIM] as const).flatMap((slot) => {
      const own = prepared.filter((face) => face.slot === slot);
      const faces = [...own.filter((face) => !face.inner), ...own.filter((face) => face.inner)];
      if (faces.length === 0) return [];
      const positions: number[] = [], normals: number[] = [], uvs: number[] = [], parts: number[] = [], tint: number[] = [], indices: number[] = [];
      const edges: number[] = [], weathering: number[] = [];
      const known = new VertexTable(wear ? 19 : 11), { key } = known;
      const vertex = (point: Vec3, normal: Vec3, uv: Pair, face: Face, corner: number, kind: number, lines?: Float32Array): number => {
        for (let i = 0; i < 3; i += 1) { key[i] = Math.round(point[i]! * 1e4); key[3 + i] = Math.round(normal[i]! * 1e3); }
        key[6] = Math.round(uv[0] * 1e5); key[7] = Math.round(uv[1] * 1e5);
        key[8] = face.part; key[9] = face.window; key[10] = face.tint;
        const { wall, below, above } = face, right = corner === 1 || corner === 2;
        const data = lines && [
          kind,
          wall && wall.opening !== null ? Math.fround(Math.max(0, wall.opening - point[1])) : above ? Math.fround(Math.min(-1e-3, -1 - above[corner]!)) : 0,
          below ? Math.fround(below[corner]!) : 0, wall ? Math.fround(wall.across[right ? 1 : 0]) : Math.fround(face.sway?.[corner] ?? face.grain ?? 0),
        ];
        if (lines && data) for (let i = 0; i < 4; i += 1) { key[11 + i] = lines[i]!; key[15 + i] = data[i]!; }
        const count = known.size, index = known.index();
        if (index === count) {
          positions.push(...point); normals.push(...normal); uvs.push(...uv); parts.push(face.part, face.window); tint.push(face.tint);
          if (lines && data) {
            edges.push(...lines);
            weathering.push(...data);
          }
        }
        return index;
      };
      for (const face of faces) {
        const lines = distances && (face.sway ? new Float32Array(face.points.length * 4) : distances[face.index]);
        const kind = !lines ? 0 : face.kind ? BUILDING_WEAR_KINDS[face.kind] : face.name ? this.wearKinds.get(face.name) ?? 0 : 0;
        const ids = face.points.map((point, i) => vertex(point, face.normals?.[i] ?? face.normal, face.uv[i]!, face, i, kind, lines?.subarray(i * 4, i * 4 + 4)));
        for (let i = 2; i < ids.length; i += 1) if (ids[0] !== ids[i - 1] && ids[0] !== ids[i] && ids[i - 1] !== ids[i]) indices.push(ids[0]!, ids[i - 1]!, ids[i]!);
      }
      return [{
        slot,
        mesh: { positions: new Float32Array(positions), normals: new Float32Array(normals), indices: new Uint32Array(indices) },
        uvs: new Float32Array(uvs), parts: new Float32Array(parts), tint: slot === WALL ? new Float32Array(tint) : null,
        edges: wear ? new Float32Array(edges) : null, wear: wear ? new Float32Array(weathering) : null,
      }];
    });
  }
}
