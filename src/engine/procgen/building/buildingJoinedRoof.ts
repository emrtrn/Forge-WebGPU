/**
 * Roofs over a plan that is not one free rectangle (buildings plan §6.2, PB5): an
 * L, T or U, a lower wing against the body's wall, a porch. The planes are the
 * straight skeleton's (`roofSkeleton.ts`); here they get their eaves, gables,
 * tiles, valleys and the flashing where they meet a wall.
 */
import { cross, dot, sub, type Vec3 } from "../vector.ts";
import { AXES, Side, type BuildingKit, type Pair, type Rect } from "./buildingKit.ts";
import type { RoofEnd } from "./buildingMasses.ts";
import type { BuildingRecipeDocument, RoofType } from "./buildingRecipe.ts";
import { eaveEdge, EAVE_DROP, PARAPET, rafters, RIDGE_RADIUS, slopeOf, THICK } from "./buildingRoof.ts";
import { convexStart, growOutline, planDifference, type PlanEdge } from "./planOutline.ts";
import { planeTriangles, roofSkeleton, type RoofPoint } from "./roofSkeleton.ts";

export interface JoinedRoof {
  readonly type: RoofType;
  /** The walls' outline, and which of its edges have no eave. */
  readonly edges: readonly PlanEdge[];
  readonly ends: ReadonlyMap<number, RoofEnd>;
  readonly rects: readonly Rect[];
  readonly top: number;
  /** The wall that fills a gable; a porch has none and shows its underside. */
  readonly band: string | null;
  readonly phase: number;
  /** What the roof leans on. */
  readonly against: readonly Rect[];
}

/** The plane of an outline's edge; `a` lies at -half and `b` at +half. */
export function edgeSide({ name, a, b }: PlanEdge): { side: Side; half: number } {
  return { side: new Side(name, [(a[0] + b[0]) / 2, 0, (a[1] + b[1]) / 2]), half: (Math.abs(b[0] - a[0]) + Math.abs(b[1] - a[1])) / 2 };
}

/** Whether the roof has level, boxed eaves: a hip roof without gables; others show the underside of their slopes. */
const boxed = ({ type, ends }: Pick<JoinedRoof, "type" | "ends">): boolean => type === "hip" && ![...ends.values()].includes("gable");
/** How far the planes reach past the eaves' board. */
const past = (box: boolean): number => (box ? 0.05 : 0.04);
/** Height of the planes over the walls' line. */
const coverOf = (doc: BuildingRecipeDocument, roof: JoinedRoof): number => (boxed(roof) ? roof.top + 0.05 + slopeOf(doc) * (doc.roof.eave + 0.05) : roof.top + THICK);

/** The roof's line on the wall it leans on: places along that edge (-half to half) and heights, left to right, eaves included. */
export function roofOnWall(doc: BuildingRecipeDocument, roof: JoinedRoof, wall: number): Pair[] {
  const { edges, ends, top } = roof, { half } = edgeSide(edges[wall]!), n = edges.length, slope = slopeOf(doc);
  if (roof.type === "flat") return [[-half, top + 0.02], [half, top + 0.02]];
  const over = coverOf(doc, roof), { eave } = doc.roof, before = ends.get((wall + n - 1) % n), after = ends.get((wall + 1) % n), deep = 2 * edgeSide(edges[(wall + 1) % n]!).half;
  if (before && after) return [[-half - Math.min(eave, 0.45), over + slope * deep], [half + Math.min(eave, 0.45), over + slope * deep]];
  return [[-half - eave, over - slope * eave], [0, over + slope * half], [half + eave, over - slope * eave]];
}

/** Draws the roof; returns the height of its highest point. */
export function drawJoinedRoof(kit: BuildingKit, doc: BuildingRecipeDocument, roof: JoinedRoof): number {
  if (roof.type === "flat") return flat(kit, doc, roof);
  const { edges, ends, top, band, phase, against } = roof, { eave, soffitBand, fasciaBand, ridgeTiles } = doc.roof;
  const n = edges.length, slope = slopeOf(doc), box = boxed(roof), over = past(box), verge = Math.min(eave, 0.45);
  const cover = coverOf(doc, roof), foot = cover - slope * (eave + over), low = box ? top - EAVE_DROP : top - slope * eave, edge = box ? top + 0.05 : low + THICK;
  const kind = (i: number): RoofEnd | "eave" => ends.get((i + n) % n) ?? "eave";
  const covered = ([x, , z]: Vec3): boolean => against.some(([x0, x1, z0, z1]) => x > x0 - 1e-3 && x < x1 + 1e-3 && z > z0 - 1e-3 && z < z1 + 1e-3);
  /** A flat piece turned to face `toward`. */
  const piece = (name: string, corners: ReadonlyArray<readonly [Vec3, Pair]>, toward: Vec3): void => {
    const [p, q, r] = corners.map(([point]) => point) as [Vec3, Vec3, Vec3], ordered = dot(cross(sub(q, p), sub(r, p)), toward) < 0 ? [...corners].reverse() : corners;
    kit.polygon(name, ordered.map(([point]) => point), (_, i) => ordered[i]![1]);
  };
  const DOWN: Vec3 = [0, -1, 0], long = Math.hypot(1, slope);

  const outline = growOutline(edges, (i) => (kind(i) === "eave" ? eave + over : kind(i) === "gable" ? verge : 0)), { planes, creases } = roofSkeleton(outline, new Set(ends.keys()));
  const at = ([x, z, h]: RoofPoint, lift = 0): Vec3 => [x, foot + slope * h + lift, z];
  for (const { points } of planes) kit.slope(points.map((point) => at(point)), [0, 0], points.length > 4 ? planeTriangles(points) : undefined);
  const height = Math.max(...planes.flatMap(({ points }) => points.map((point) => at(point)[1])));
  for (const { kind: crease, a, b, edges: pair } of creases) {
    if (crease !== "valley") {
      if (ridgeTiles > 0 && Math.hypot(...sub(at(b), at(a))) > 0.2) kit.ridgeTiles(at(a), at(b), ridgeTiles, RIDGE_RADIUS);
      continue;
    }
    // A strip of metal, level across on each of the two planes.
    kit.as("addition", () => pair.forEach((index) => {
      const { a: p, b: q } = outline[index]!, ends = [p, q].map((c) => Math.hypot(c[0] - a[0], c[1] - a[1]) < 1e-3), size = Math.hypot(q[0] - p[0], q[1] - p[1]);
      if (!ends[0] && !ends[1]) return;
      const w = (ends[1] ? -0.13 : 0.13) / size, aside: Vec3 = [(q[0] - p[0]) * w, 0, (q[1] - p[1]) * w], from = at(a, 0.014), to = at(b, 0.014);
      const beside = (v: Vec3): Vec3 => [v[0] + aside[0], v[1], v[2] + aside[2]];
      piece("metal", [[from, [0, 0]], [to, [0, 0]], [beside(to), [0, 0]], [beside(from), [0, 0]]], [0, 1, 0]);
    }));
  }

  edges.forEach((plan, i) => {
    const { side, half } = edgeSide(plan), what = kind(i);
    if (what === "eave") {
      /** How far the eave goes on past the wall at each end. */
      const reach = (corner: number, neighbour: number): number => (kind(neighbour) === "wall" ? 0 : kind(neighbour) === "gable" ? verge : convexStart(edges, corner % n) ? eave : -eave);
      const [l, r] = [reach(i, i - 1), reach(i + 1, i + 1)], [sl, sr] = [kind(i - 1) === "gable" ? 0 : l, kind(i + 1) === "gable" ? 0 : r];
      kit.as("addition", () => piece(soffitBand, [[side.p(-half - sl, low, eave), [-half - sl, 0]], [side.p(-half, top), [-half, eave]], [side.p(half, top), [half, eave]], [side.p(half + sr, low, eave), [half + sr, 0]]], DOWN), { inner: true });
      const start = outline[i]!.a, from = (start[0] - (plan.a[0] + plan.b[0]) / 2) * side.u[0] + (start[1] - (plan.a[1] + plan.b[1]) / 2) * side.u[2];
      eaveEdge(kit, doc, side.out(eave), -half - l, half + r, low, edge, slope, from);
      rafters(kit, doc, side, half, box ? top - EAVE_DROP / 2 - 0.09 : top - 0.07, eave, box ? 0 : slope);
      return;
    }
    // The slopes that rise along this edge, from its left and its right.
    const rises = ([[1, i - 1], [-1, i + 1]] as const).filter(([, neighbour]) => kind(neighbour) === "eave").map(([from]) => from), run = rises.length === 2 ? half : 2 * half;
    const place = (from: number, s: number): number => from * (s - half);
    if (what === "gable") {
      kit.as("addition", () => rises.forEach((from) => {
        const under = (s: number, d: number, lift = 0): Vec3 => side.p(place(from, s), top + slope * s + lift, d), metres = (run + eave) * long;
        piece(soffitBand, [[under(-eave, 0), [0, 0]], [under(run, 0), [metres, 0]], [under(run, verge), [metres, verge]], [under(-eave, verge), [0, verge]]], DOWN);
        const board = (s: number, lift: number): readonly [Vec3, Pair] => [under(s, verge, lift), [(s + eave) * long, lift + 0.03]];
        piece(fasciaBand, [board(-eave - over, -0.03), board(run, -0.03), board(run, THICK), board(-eave - over, THICK)], side.n);
      }));
      const peak = top + slope * run;
      if (band !== null) kit.gable(side, band, top, rises.length === 2 ? [[-half, top], [0, peak], [half, top]] : rises[0] === 1 ? [[-half, top], [half, peak], [half, top]] : [[-half, top], [-half, peak], [half, top]], phase);
      return;
    }
    // Against a wall: flashing on it, and the eaves' open ends where the wall is not there to close them.
    const line = roofOnWall(doc, roof, i), away: Vec3 = [-side.n[0], 0, -side.n[2]];
    kit.as("addition", () => {
      for (let k = 1; k < line.length; k += 1) {
        const clip = (p: Pair, q: Pair): Pair => (Math.abs(p[0]) <= half || covered(side.p(p[0], 0, 0.05)) ? p : [Math.sign(p[0]) * half, p[1] + (q[1] - p[1]) * (Math.abs(p[0]) - half) / Math.abs(q[0] - p[0])]);
        const [p, q] = [clip(line[k - 1]!, line[k]!), clip(line[k]!, line[k - 1]!)];
        piece("metal", ([[p, -0.02], [q, -0.02], [q, 0.08], [p, 0.08]] as const).map(([[u, y], lift]) => [side.p(u, y + lift, -0.015), [0, 0]]), away);
      }
      for (const from of rises) if (!covered(side.p(place(from, -eave / 2), 0, 0.05))) {
        const u = (s: number): number => place(from, s);
        piece(fasciaBand, [[side.p(u(0), top), [0, 0]], [side.p(u(-eave), low), [eave, 0]], [side.p(u(-eave - over), foot), [eave, 0.1]], [side.p(u(0), cover), [0, 0.2]]], side.n);
      }
    });
  });
  if (band === null) underside(kit, doc, roof, height - THICK);
  return height;
}

/** What one sees from under a porch: the boards between its rafters. */
function underside(kit: BuildingKit, doc: BuildingRecipeDocument, { edges, ends, top }: JoinedRoof, high: number): void {
  const i = edges.findIndex((_, index) => !ends.has(index)), { side, half } = edgeSide(edges[i]!), deep = 2 * edgeSide(edges[(i + 1) % edges.length]!).half, strips = Math.ceil(deep / 0.4);
  const at = (u: number, s: number): Vec3 => side.p(u, top + (high - top) * s / deep, -s);
  kit.as("addition", () => {
    for (let k = 0; k < strips; k += 1) {
      const [p, q] = [deep * k / strips, deep * (k + 1) / strips];
      kit.polygon(doc.roof.soffitBand, [at(half, p), at(-half, p), at(-half, q), at(half, q)], (_, c) => [c === 0 || c === 3 ? half : -half, c > 1 ? q - p : 0]);
    }
  }, { inner: true });
}

/** A level roof behind a parapet; none stands against a wall. */
function flat(kit: BuildingKit, doc: BuildingRecipeDocument, { edges, ends, rects, top, band, phase }: JoinedRoof): number {
  const crown = top + Math.max(0.1, doc.roof.parapet), { slab } = doc.walls, n = edges.length, wall = (i: number): boolean => ends.get((i + n) % n) === "wall";
  const within = growOutline(edges, (i) => (wall(i) ? 0 : -PARAPET));
  edges.forEach((edge, i) => {
    if (wall(i)) return;
    const { side, half } = edgeSide(edge), inner = edgeSide(within[i]!);
    kit.quad(side, band ?? slab, [-half, half, top, crown], 0, phase);
    kit.as("roof", () => kit.polygon(slab, [inner.side.p(inner.half, top), inner.side.p(-inner.half, top), inner.side.p(-inner.half, crown), inner.side.p(inner.half, crown)], ([, y], k) => [k === 0 || k === 3 ? 0 : 2 * inner.half, y - top]), { inner: true });
    // The front's and back's copings run through the corners, the sides' butt into them.
    const wide = edge.name === "front" || edge.name === "back", past = (corner: number, neighbour: number): number => (wall(neighbour) ? 0 : convexStart(edges, corner % n) ? (wide ? 0.05 : -PARAPET - 0.05) : wide ? PARAPET + 0.05 : -0.05);
    const [l, r] = [past(i, i - 1), past(i + 1, i + 1)];
    kit.as("addition", () => kit.box(slab, side.p((r - l) / 2, crown + 0.04, -PARAPET / 2), [side.u, AXES[1], side.n], [2 * half + l + r, 0.08, PARAPET + 0.1], wide ? "" : "a+ a-", kit.wears && !wide ? 0.015 : 0));
  });
  kit.as("roof", () => { for (const rect of planDifference(rects, [])) kit.level(slab, rect, top + 0.02, true); });
  return crown + 0.08;
}
