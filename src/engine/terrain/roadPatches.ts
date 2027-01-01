// The surfaces that join generated roads (roadJunctions.ts, roadTransitions.ts): grids of vertices over a mouth, a
// road's end or a change of section, and the strips swept along their edges.
import type { Vec3 } from "../../core/index.ts";
import type { RoadSection, RoadSectionPiece } from "../procgen/road/roadSection.ts";
import type { RoadJunctionModule } from "./roadChains.ts";
import { add, mix, type Vec2 } from "./roadPath.ts";

export type RoadSide = -1 | 1;

/** A surface of a road module: its asset and the index into its section's materials. */
export interface RoadSurfaceRef { readonly assetId: string; readonly material: number }

/** Generated surface in the terrain's local frame; `lift` is the height above the ground under each vertex. */
export interface RoadPatch {
  readonly assetId: string;
  /** Index into the module section's materials. */
  readonly material: number;
  readonly positions: number[];
  readonly lifts: number[];
  readonly uvs: number[];
  /** Swept kerbs and walks can share the paved surface's material. */
  readonly strip?: boolean;
  readonly swappedUv?: boolean;
  /** A strip turned round a mouth's corner or standing out into the road: its texture metres are not the section's. */
  corner?: boolean;
  /** Its texture metres are the road's own, across and along: lanes and wheel tracks run on over it. */
  lanes?: boolean;
  /** The painted lines at every vertex (`ROAD_MARK_ATTRIBUTE`), where a patch carries a road's on. */
  marks?: readonly [centre: number, left: number, right: number];
  readonly groundBlend: number[];
  readonly indices: number[];
  /** A second surface strewn over this one (roadCover.ts); `cover` holds its share and its own UV per vertex. */
  readonly over?: RoadSurfaceRef;
  readonly cover: number[];
}

/** Where another road's surface runs out over one: its share (1 to 0) and its own UV at a point of the ground plane. */
export interface RoadCoverField {
  readonly under: RoadSurfaceRef;
  readonly over: RoadSurfaceRef;
  at(p: Vec2): Vec3;
}

export interface SideStrip {
  readonly kind: string;
  readonly assetId: string;
  readonly material: number;
  /** Outward distance from the carriageway edge, height and ground blend, at the curve's start and end. */
  readonly points: readonly { readonly d: Vec2; readonly y: Vec2; readonly blend: Vec2; readonly kerb?: boolean }[];
}

interface SidePoint { readonly d: number; readonly y: number; readonly blend: number; /** Moves with the kerb: all up to the strip behind it. */ readonly kerb?: boolean }

/** The pieces beyond the carriageway on one side, outwards. */
export function sidePieces({ section }: RoadJunctionModule, side: RoadSide): { piece: RoadSectionPiece; points: SidePoint[] }[] {
  const half = section.carriagewayWidth / 2;
  const pieces = section.pieces.filter((piece) => piece.kind !== "carriageway" && piece.points.every(({ x }) => x * side >= half - 1e-6));
  const outward = side === 1 ? pieces : [...pieces].reverse();
  const kerb = outward.findIndex(({ kind }) => kind === "kerb");
  return outward.map((piece, index) => {
    const points = piece.points.map(({ x, y, groundBlend }) => ({ d: x * side - half, y, blend: groundBlend }));
    if (side === -1) points.reverse();
    return { piece, points: points.map((point, i) => (index <= kerb || (kerb >= 0 && index === kerb + 1 && i === 0) ? { ...point, kerb: true } : point)) };
  });
}

/** Height of the carriageway where its strips begin. */
export const surfaceEdge = ({ pieces }: RoadSection): number => pieces.filter(({ kind }) => kind === "carriageway").at(-1)!.points.at(-1)!.y;

/** Both roads' side strips as one profile: a strip only one road has narrows to nothing at the other. */
export function cornerStrips(a: { asset: string; module: RoadJunctionModule; side: RoadSide }, b: { asset: string; module: RoadJunctionModule; side: RoadSide }): SideStrip[] {
  const from = sidePieces(a.module, a.side), to = sidePieces(b.module, b.side);
  const strips: SideStrip[] = [];
  let i = 0, j = 0;
  // A strip with none beside it yet narrows to the carriageway's edge, not to the top of a kerb that stands there.
  let edgeA = { d: 0, y: surfaceEdge(a.module.section) }, edgeB = { d: 0, y: surfaceEdge(b.module.section) };
  while (i < from.length || j < to.length) {
    const one = from[i], other = to[j];
    const same = one && other && one.piece.kind === other.piece.kind && one.points.length === other.points.length;
    // A strip the other road also has, farther out, waits for it: kerb meets kerb past a gutter only one road has.
    const waits = one !== undefined && other !== undefined && to.slice(j).some(({ piece }) => piece.kind === one.piece.kind)
      && !from.slice(i).some(({ piece }) => piece.kind === other.piece.kind);
    // The embedded edge is last on both sides, so an unmatched strip is always taken before it.
    const takeA = same || !other || (!waits && one !== undefined && one.piece.kind !== "edge");
    const takeB = same || !takeA;
    const source = takeA ? { asset: a.asset, entry: one! } : { asset: b.asset, entry: other! };
    strips.push({
      kind: source.entry.piece.kind, assetId: source.asset, material: source.entry.piece.material,
      points: source.entry.points.map((point, k) => {
        const start = takeA ? one!.points[k]! : { ...edgeA, blend: point.blend };
        const end = takeB ? other!.points[k]! : { ...edgeB, blend: point.blend };
        return { d: [start.d, end.d], y: [start.y, end.y], blend: [start.blend, end.blend], ...(point.kerb ? { kerb: true } : {}) };
      }),
    });
    if (takeA) { edgeA = one!.points.at(-1)!; i++; }
    if (takeB) { edgeB = other!.points.at(-1)!; j++; }
  }
  return strips;
}

const sameSurface = (a: RoadSurfaceRef | undefined, b: RoadSurfaceRef | undefined): boolean => a?.assetId === b?.assetId && a?.material === b?.material;

/** An empty patch of a surface; a cover field that lies over that surface comes with it. */
export const patch = (assetId: string, material: number, field?: RoadCoverField): RoadPatch => ({
  assetId, material, positions: [], lifts: [], uvs: [], groundBlend: [], indices: [], cover: [],
  ...(field && sameSurface(field.under, { assetId, material }) ? { over: field.over } : {}),
});

/** A grid of vertices as triangles that face up; those of a step face the way `facing` gives for their row. */
export function grid(target: RoadPatch, rows: number, columns: number, vertex: (row: number, column: number) => { p: Vec2; y: number; lift: number; uv: Vec2; blend: number }, facing?: (row: number) => Vec2, field?: RoadCoverField): void {
  const first = target.lifts.length;
  for (let row = 0; row <= rows; row++) for (let column = 0; column <= columns; column++) {
    const { p, y, lift, uv, blend } = vertex(row, column);
    target.positions.push(p[0], y, p[1]);
    target.lifts.push(lift);
    target.uvs.push(...uv);
    target.groundBlend.push(blend);
    if (target.over && field) target.cover.push(...field.at(p));
  }
  const at = (i: number): Vec3 => [target.positions[3 * i]!, target.positions[3 * i + 2]!, target.positions[3 * i + 1]! + target.lifts[i]!];
  let area = 0;
  const quads: number[][] = [];
  for (let row = 0; row < rows; row++) for (let column = 0; column < columns; column++) {
    const a = first + row * (columns + 1) + column, b = a + 1, c = a + columns + 1, d = c + 1;
    quads.push([a, c, b], [b, c, d]);
  }
  const turn = ([i, j, k]: number[]): number => {
    const [a, b, c] = [at(i!), at(j!), at(k!)];
    return (b[1] - a[1]) * (c[0] - a[0]) - (b[0] - a[0]) * (c[1] - a[1]);
  };
  /** How far a step's triangle faces along a direction. */
  const step = ([i, j, k]: number[], [x, z]: Vec2): number => {
    const [a, b, c] = [at(i!), at(j!), at(k!)];
    return ((b[2] - a[2]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[2] - a[2])) * x + ((b[0] - a[0]) * (c[2] - a[2]) - (b[2] - a[2]) * (c[0] - a[0])) * z;
  };
  quads.forEach((quad, i) => { area += facing ? step(quad, facing(Math.floor(i / (2 * columns)))) : turn(quad); });
  for (const [a, b, c] of quads) target.indices.push(...(area >= 0 ? [a!, b!, c!] : [a!, c!, b!]));
}

export const carriagewayMaterial = ({ section }: RoadJunctionModule): number => section.pieces.find(({ kind }) => kind === "carriageway")!.material;

/** Height of a carriageway above the ground at a lateral distance. */
export function carriagewayHeight({ section }: RoadJunctionModule, x: number): number {
  for (const { kind, points } of section.pieces) {
    if (kind !== "carriageway") continue;
    for (let i = 1; i < points.length; i++) {
      const a = points[i - 1]!, b = points[i]!;
      if (x >= a.x - 1e-9 && x <= b.x + 1e-9) return mix(a.y, b.y, (x - a.x) / (b.x - a.x || 1));
    }
  }
  return section.pieces.find(({ kind }) => kind === "carriageway")!.points[0]!.y;
}

/**
 * `t`: how far the strips are from their first profile to their second one; absent: as far as along the curve.
 * `out`: how far the kerb stands out into the road, the strip behind it widening, and the road's height there.
 */
export interface CurvePoint { readonly p: Vec2; readonly outward: Vec2; readonly y: number; readonly along: number; readonly t?: number; readonly out?: { readonly by: number; readonly rise: number } }

/** Strips swept along a curve whose points carry the outward direction. */
export function sweepStrips(strips: readonly SideStrip[], curve: readonly CurvePoint[], uv: (along: number, d: number) => Vec2, patches: RoadPatch[], field?: RoadCoverField): void {
  const length = curve.at(-1)!.along || 1;
  const lines: { strip: SideStrip; points: SideStrip["points"]; facing?: (row: number) => Vec2; low?: number }[] = strips.map((strip) => ({ strip, points: strip.points }));
  for (let i = 1; i < strips.length; i++) {
    const a = strips[i - 1]!.points.at(-1)!, b = strips[i]!.points[0]!;
    if (Math.abs(a.y[0] - b.y[0]) <= 1e-6 && Math.abs(a.y[1] - b.y[1]) <= 1e-6) continue;
    // A step belongs to its higher strip and faces the lower one.
    const falls = a.y[0] + a.y[1] > b.y[0] + b.y[1], sign = falls ? 1 : -1;
    lines.push({ strip: falls ? strips[i - 1]! : strips[i]!, points: [a, b], low: falls ? 1 : 0, facing: (row) => [curve[row]!.outward[0] * sign, curve[row]!.outward[1] * sign] });
  }
  for (const { strip, points, facing, low } of lines) {
    // The kerb keeps its texture where it stands out; the strip behind it is laid wider.
    const moves = points.every(({ kerb }) => kerb);
    let target = patches.find((one) => sameSurface(one, strip) && one !== patches[0]);
    if (!target) patches.push((target = { ...patch(strip.assetId, strip.material, field), strip: true }));
    grid(target, curve.length - 1, points.length - 1, (row, column) => {
      const { p, outward, y, along, t = along / length, out } = curve[row]!;
      const point = points[column]!, by = point.kerb && out ? out.by : 0;
      const d = mix(...point.d, t) - by;
      // A step's texture runs on from the edge of its top down the face, as the module's does.
      const drop = column === low ? Math.abs(mix(...points[0]!.y, t) - mix(...points[1]!.y, t)) * (low ? 1 : -1) : 0;
      return { p: add(p, outward, d), y, lift: mix(...point.y, t) + (by > 0 ? out!.rise : 0), uv: uv(along, d + drop + (moves ? by : 0)), blend: mix(...point.blend, t) };
    }, facing, field);
  }
}
