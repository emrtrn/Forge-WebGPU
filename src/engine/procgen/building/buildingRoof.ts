/**
 * Roofs over a rectangle (buildings plan §6.2): flat with a parapet, one slope,
 * gable and hip, with their eaves, gutters, tile edges and chimneys. The rise is
 * a closed formula of the rectangle, so a roof cannot fail to close.
 */
import type { RandomStream } from "../random.ts";
import { unit, sub, type Vec3 } from "../vector.ts";
import { add, AXES, FACE_NAMES, Side, type BuildingKit, type FaceName, type Pair, type Rect } from "./buildingKit.ts";
import { isAttached, type BuildingRecipeDocument, type RoofType } from "./buildingRecipe.ts";

/** The covering's thickness, metres. */
export const THICK = 0.13;
export const PARAPET = 0.2;
/** A roof passes the wall of a neighbour by this much, so its edge board does not lie in the wall. */
const ATTACHED_VERGE = 0.02;
/** The box behind the edge of a hip roof's eaves drops this far to the outside. */
export const EAVE_DROP = 0.08;
export const RIDGE_RADIUS = 0.115;

export interface RoofPlan {
  readonly type: RoofType;
  /** The walls it stands on: x0, x1, z0, z1, and their top. */
  readonly walls: Rect;
  readonly top: number;
  /** The upper wall's surface and where its band starts, for what the roof leaves open. */
  readonly band: string;
  readonly phase: number;
}

/** The plane of a face of a rectangle. */
export function sideOf(name: FaceName, [x0, x1, z0, z1]: Rect): { side: Side; half: number } {
  const [x, z] = [(x0 + x1) / 2, (z0 + z1) / 2], wide = name === "front" || name === "back";
  const origin: Vec3 = name === "front" ? [x, 0, z1] : name === "back" ? [x, 0, z0] : name === "right" ? [x1, 0, z] : [x0, 0, z];
  return { side: new Side(name, origin), half: (wide ? x1 - x0 : z1 - z0) / 2 };
}

const grow = ([x0, x1, z0, z1]: Rect, by: number): Rect => [x0 - by, x1 + by, z0 - by, z1 + by];

/** Whether the ridge runs along x: always between neighbours, so no eave drips on them. */
export function ridgeAlongWidth({ roof, attached = "none" }: BuildingRecipeDocument, [x0, x1, z0, z1]: Rect): boolean {
  return attached !== "none" || roof.ridge === "width" || (roof.ridge === "auto" && x1 - x0 >= z1 - z0);
}

/** Draws the roof; returns the height of its highest point. */
export function drawRoof(kit: BuildingKit, doc: BuildingRecipeDocument, plan: RoofPlan, random: RandomStream): number {
  kit.random = random.fork("edges");
  const height = plan.type === "flat" ? flat(kit, doc, plan) : plan.type === "hip" ? hip(kit, doc, plan) : slopes(kit, doc, plan);
  chimneys(kit, doc, plan, height, random.fork("chimneys"));
  return height;
}

export const slopeOf = ({ roof }: BuildingRecipeDocument): number => Math.tan(roof.pitch * Math.PI / 180);

function flat(kit: BuildingKit, doc: BuildingRecipeDocument, { walls, top, band, phase }: RoofPlan): number {
  const crown = top + Math.max(0.1, doc.roof.parapet), inner = grow(walls, -PARAPET), { slab } = doc.walls;
  for (const name of FACE_NAMES) {
    const { side, half } = sideOf(name, walls);
    kit.quad(side, band, [-half, half, top, crown], 0, phase);
    const within = sideOf(name, inner);
    // Seen from the roof.
    kit.as("roof", () => kit.polygon(slab, [within.side.p(within.half, top, 0), within.side.p(-within.half, top, 0), within.side.p(-within.half, crown, 0), within.side.p(within.half, crown, 0)], ([, y], i) => [i === 0 || i === 3 ? 0 : 2 * within.half, y - top]), { inner: true });
    // The skipped ends of the side copings butt into the square front and back.
    const long = name === "front" || name === "back", length = 2 * half + (long ? 0.1 : -2 * PARAPET - 0.1);
    kit.as("addition", () => kit.box(slab, side.p(0, crown + 0.04, -PARAPET / 2), [side.u, AXES[1], side.n], [length, 0.08, PARAPET + 0.1], long ? "" : "a+ a-", kit.wears && !long ? 0.015 : 0));
  }
  kit.as("roof", () => kit.level(slab, inner, top + 0.02, true));
  return crown + 0.08;
}

/** Four planes to a ridge, on boxed eaves. */
function hip(kit: BuildingKit, doc: BuildingRecipeDocument, { walls, top }: RoofPlan): number {
  const { eave, soffitBand } = doc.roof, slope = slopeOf(doc), low = top - EAVE_DROP, edge = top + 0.05, outer = grow(walls, eave);
  kit.as("addition", () => {
    for (const name of FACE_NAMES) {
      const a = sideOf(name, walls), b = sideOf(name, outer);
      const points = [b.side.p(-b.half, low), a.side.p(-a.half, top), a.side.p(a.half, top), b.side.p(b.half, low)];
      kit.polygon(soffitBand, points, (_, i) => [i === 0 ? -b.half : i === 1 ? -a.half : i === 2 ? a.half : b.half, i === 1 || i === 2 ? eave : 0]);
    }
  }, { inner: true });
  for (const name of FACE_NAMES) {
    const { side, half } = sideOf(name, outer);
    eaveEdge(kit, doc, side, -half, half, low, edge, slope, -half - 0.05);
    rafters(kit, doc, sideOf(name, walls).side, sideOf(name, walls).half, top - EAVE_DROP / 2 - 0.09, eave, 0);
  }
  const [x0, x1, z0, z1] = grow(outer, 0.05), w = x1 - x0, l = z1 - z0, h = Math.min(w, l) / 2, y = edge + slope * h, x = (x0 + x1) / 2, z = (z0 + z1) / 2;
  const [r0, r1]: [Vec3, Vec3] = w >= l ? [[x0 + h, y, z], [x1 - h, y, z]] : [[x, y, z1 - h], [x, y, z0 + h]];
  const [a, b, c, d]: Vec3[] = [[x0, edge, z1], [x1, edge, z1], [x1, edge, z0], [x0, edge, z0]] as Vec3[];
  // r0 is the ridge's left or front end.
  const planes = w >= l ? [[a, b, r1, r0], [b, c, r1], [c, d, r0, r1], [d, a, r0]] : [[a, b, r0], [b, c, r1, r0], [c, d, r1], [d, a, r0, r1]];
  for (const points of planes) kit.slope(points as Vec3[]);
  const hips: Array<[Vec3, Vec3]> = w >= l ? [[a!, r0], [b!, r1], [c!, r1], [d!, r0]] : [[a!, r0], [b!, r0], [c!, r1], [d!, r1]];
  if (doc.roof.ridgeTiles > 0) for (const [from, to] of [...hips, [r0, r1] as [Vec3, Vec3]]) if (Math.hypot(...sub(to, from)) > 0.2) kit.ridgeTiles(from, to, doc.roof.ridgeTiles, RIDGE_RADIUS);
  return y;
}

/** One or two planes over open eaves; the end walls go up to them. */
function slopes(kit: BuildingKit, doc: BuildingRecipeDocument, { type, walls, top, band, phase }: RoofPlan): number {
  const { eave, soffitBand, fasciaBand } = doc.roof, slope = slopeOf(doc), shed = type === "shed", along = !shed && ridgeAlongWidth(doc, walls);
  /** How far the roof passes the wall at the left (-1) or right (1) end of a face: over a neighbour not at all. */
  const vergeAt = (name: FaceName, s: number): number => (isAttached(doc, (name === "back" ? -s : s) < 0 ? "left" : "right") ? ATTACHED_VERGE : Math.min(eave, 0.45));
  // The faces the planes run down to, and the ends. A shed falls to the back.
  const falls: FaceName[] = shed ? ["back"] : along ? ["front", "back"] : ["right", "left"], ends: FaceName[] = along ? ["right", "left"] : shed ? ["right", "left"] : ["front", "back"];
  const across = along || shed ? walls[3] - walls[2] : walls[1] - walls[0], reach = shed ? across : across / 2, peak = top + slope * reach;
  for (const name of falls) {
    const { side, half } = sideOf(name, walls), u0 = -half - vergeAt(name, -1), u1 = half + vergeAt(name, 1), low = top - slope * eave, over = shed ? eave : 0;
    // From the eave up to the ridge, or past the high wall of a shed.
    const at = (uu: number, inward: number, lift: number): Vec3 => side.p(uu, top + slope * inward + lift, -inward);
    kit.slope([at(u0, -eave - 0.04, THICK), at(u1, -eave - 0.04, THICK), at(u1, reach + over, THICK), at(u0, reach + over, THICK)]);
    kit.as("addition", () => {
      const length = (reach + over + eave) * Math.hypot(1, slope), strips = Math.ceil(length / 0.4);
      for (let i = 0; i < strips; i += 1) {
        const [p, q] = [-eave + (reach + over + eave) * i / strips, -eave + (reach + over + eave) * (i + 1) / strips];
        // Inside the walls nobody sees it.
        if (p > 0.05 && q < reach) {
          if (vergeAt(name, -1) > ATTACHED_VERGE) under(u0, -half + 0.02, p, q);
          if (vergeAt(name, 1) > ATTACHED_VERGE) under(half - 0.02, u1, p, q);
        } else under(u0, u1, p, q);
      }
      function under(a: number, b: number, p: number, q: number): void {
        kit.polygon(soffitBand, [at(b, p, 0), at(a, p, 0), at(a, q, 0), at(b, q, 0)], (_, i) => [i === 0 || i === 3 ? b : a, i > 1 ? (q - p) * Math.hypot(1, slope) : 0]);
      }
    }, { inner: true });
    eaveEdge(kit, doc, side.out(eave), u0, u1, low, low + THICK, slope);
    rafters(kit, doc, side, half, top - 0.07, eave, slope);
    kit.as("addition", () => {
      for (const s of [-1, 1]) {
        const u = s < 0 ? u0 : u1, board = (from: number, to: number): void => {
          const points = [at(u, from, -0.03), at(u, to, -0.03), at(u, to, THICK), at(u, from, THICK)];
          kit.polygon(fasciaBand, s > 0 ? points : points.reverse(), (_, i) => { const k = s > 0 ? i : 3 - i; return [k === 0 || k === 3 ? 0 : (to - from) * Math.hypot(1, slope), k > 1 ? THICK + 0.03 : 0]; });
        };
        board(-eave - 0.04, reach + over);
      }
    });
  }
  if (shed) {
    const { side, half } = sideOf("front", walls);
    kit.quad(side, band, [-half, half, top, peak], 0, phase);
    const high = peak + slope * eave;
    kit.as("addition", () => kit.quad(side.out(eave), fasciaBand, [-half - vergeAt("front", -1), half + vergeAt("front", 1), high - 0.03, high + THICK]));
  }
  for (const name of ends) {
    const { side, half } = sideOf(name, walls);
    const line: Pair[] = !shed ? [[-half, top], [0, peak], [half, top]]
      : name === "right" ? [[-half, top], [-half, peak], [half, top]] : [[-half, top], [half, peak], [half, top]];
    kit.gable(side, band, top, line, phase);
  }
  const ridge = peak + THICK;
  if (!shed && doc.roof.ridgeTiles > 0) {
    const fall = falls[0]!, { side, half } = sideOf(fall, walls);
    kit.ridgeTiles(side.p(-half - vergeAt(fall, -1), ridge, -reach), side.p(half + vergeAt(fall, 1), ridge, -reach), doc.roof.ridgeTiles, RIDGE_RADIUS);
  }
  return ridge;
}

/** What closes the edge of a plane: a board, then tiles or a gutter. `from`: where the plane's first corner lies along it. */
export function eaveEdge(kit: BuildingKit, doc: BuildingRecipeDocument, side: Side, u0: number, u1: number, low: number, edge: number, slope: number, from = u0): void {
  const { fasciaBand, gutter, tileEnds } = doc.roof;
  kit.as("addition", () => kit.bar(fasciaBand, side, [u0, u1, low - 0.003, edge + 0.004], -0.04, 0.03, "t"));
  if (tileEnds > 0) {
    kit.as("roof", () => kit.polygon("void", [side.p(u1 + 0.04, edge - 0.015, 0), side.p(u0 - 0.04, edge - 0.015, 0), side.p(u0 - 0.04, edge - 0.015, 0.06), side.p(u1 + 0.04, edge - 0.015, 0.06)].reverse(), () => [0, 0]), { inner: true });
    kit.tileEnds(side.out(0.05), [u0 - 0.04, u1 + 0.04], from, edge, tileEnds, slope, "void");
  }
  if (!gutter) return;
  // A half-round trough, seen from the ground and, at its lip, from above.
  const ring: Pair[] = [[0.03, -0.08], [0.09, -0.1], [0.14, -0.06], [0.15, 0]];
  const strip = ([d0, v0]: Pair, [d1, v1]: Pair): void => kit.polygon("metal", [side.p(u0, edge + v0, d0), side.p(u1, edge + v0, d0), side.p(u1, edge + v1, d1), side.p(u0, edge + v1, d1)], () => [0, 0]);
  kit.as("addition", () => {
    for (let i = 1; i < ring.length; i += 1) strip(ring[i - 1]!, ring[i]!);
    strip([0.15, 0], [0.13, -0.05]); strip([0.13, -0.05], [0.03, -0.05]);
    for (const [u, s] of [[u0, -1], [u1, 1]] as const) {
      const points = ([[0.03, 0], ...ring] as Pair[]).map(([d, v]) => side.p(u, edge + v, d));
      kit.polygon("metal", s < 0 ? points : points.reverse(), () => [0, 0]);
    }
  });
}

export function rafters(kit: BuildingKit, doc: BuildingRecipeDocument, side: Side, half: number, y: number, eave: number, slope: number): void {
  const spacing = doc.roof.rafters;
  if (spacing <= 0 || eave < 0.25) return;
  const count = Math.max(1, Math.round(2 * half / spacing)), along = unit(add(side.n, AXES[1], -slope));
  kit.as("addition", () => {
    for (let i = 0; i <= count; i += 1) {
      const u = -half + 2 * half * i / count, reach = eave - 0.06;
      const centre = side.p(u, y - slope * reach / 2, reach / 2);
      kit.box(doc.timber.band, centre, [along, side.u, AXES[1]], [reach * Math.hypot(1, slope), 0.1, 0.13], "a-");
    }
  });
}

/** A pipe from the gutter at a corner of the front down the wall to the ground. */
export function drawDownpipe(kit: BuildingKit, wall: Side, u: number, top: number, eave: number): void {
  const path: Vec3[] = [wall.p(u, top - 0.02, eave + 0.07), wall.p(u, top - 0.22, eave * 0.9), wall.p(u, top - 0.75, 0.09), wall.p(u, 0.1, 0.09)];
  kit.as("addition", () => { for (let i = 1; i < path.length; i += 1) kit.pipe("metal", path[i - 1]!, path[i]!, 0.05, 6, wall.u); });
}

export function chimneys(kit: BuildingKit, doc: BuildingRecipeDocument, { type, walls, top }: RoofPlan, height: number, random: RandomStream): void {
  const { chimneys: [least, most], chimneyBand } = doc.roof, count = random.int(least, most), [x0, x1, z0, z1] = walls;
  const along = type === "gable" ? ridgeAlongWidth(doc, walls) : x1 - x0 >= z1 - z0;
  kit.random = random.fork("grain");
  kit.as("addition", () => {
    for (let i = 0; i < count; i += 1) {
      // Beside the ridge, each on its own part of it.
      const p = (i + random.range(0.25, 0.75)) / count, q = random.range(0.3, 0.42) * (random.next() < 0.5 ? 1 : -1) + 0.5;
      const lerp = (a: number, b: number, t: number): number => a + 0.8 + (b - a - 1.6) * t;
      const [x, z] = along ? [lerp(x0, x1, 0.15 + p * 0.7), lerp(z0, z1, q)] : [lerp(x0, x1, q), lerp(z0, z1, 0.15 + p * 0.7)];
      const crown = height + (type === "flat" ? 0.7 : 0.45), foot = type === "flat" ? top : top - 0.05, [w, d] = [random.range(0.55, 0.75), 0.6];
      kit.box(chimneyBand, [x, (crown + foot) / 2, z], [AXES[1], AXES[2], AXES[0]], [crown - foot, d, w], "a+ a-");
      kit.box("void", [x, crown - 0.01, z], AXES, [w, 0.02, d], "b- a+ a- c+ c-");
      for (const sx of [-1, 1]) for (const sz of [-1, 1]) kit.box(chimneyBand, [x + sx * (w / 2 - 0.08), crown + 0.1, z + sz * (d / 2 - 0.08)], [AXES[1], AXES[2], AXES[0]], [0.2, 0.16, 0.16], "a+ a-");
      kit.box(doc.walls.slab, [x, crown + 0.24, z], AXES, [w + 0.2, 0.08, d + 0.2], "", kit.wears ? 0.015 : 0);
    }
  });
}
