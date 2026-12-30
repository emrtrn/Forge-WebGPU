/**
 * What stands in a bay of the facade (buildings plan §6.2): windows, doors with
 * their steps, balconies and stair windows. Each draws one cell on a wall side;
 * the wall's hole is the caller's.
 */
import { add, AXES, type BuildingKit, type Pair, type Rect, type Side } from "./buildingKit.ts";
import type { BuildingRecipeDocument, WindowSpec } from "./buildingRecipe.ts";
import type { Vec3 } from "../vector.ts";

const HOLLOW = "void", METAL = "dark", GLASS = "glass", IRON = "iron";
/** Height of a step at a door, metres, and its tread. */
const RISER = 0.18, TREAD = 0.3, LANDING = 0.45;
/** A door this wide has two leaves. */
const TWO_LEAVES = 1.3;
const RAIL = 0.98, BAR_GAP = 0.13;

type Doc = BuildingRecipeDocument;

/** Glass, frame, lights and bars in an opening, set back by `reveal`. */
function sashes(kit: BuildingKit, side: Side, [u0, u1, y0, y1]: Rect, spec: Pick<WindowSpec, "lights" | "bars" | "reveal">, { frame, curtains: share }: Pick<Doc["window"], "frame" | "curtains">, curtains: number, top = false): void {
  const d = -spec.reveal, f = 0.055, w = (u1 - u0) / spec.lights;
  kit.pane(side, curtains === 0 || kit.random.next() >= share ? GLASS : kit.random.int(0, curtains - 1), [u0, u1, y0, y1], d, kit.random.next() < 0.5);
  kit.as("frame", () => {
    kit.bar(frame, side, [u0, u1, y0, y0 + f], d, d + 0.05, "blr"); kit.bar(frame, side, [u0, u1, y1 - f, y1], d, d + 0.05, "tlr");
    kit.bar(frame, side, [u0, u0 + f, y0 + f, y1 - f], d, d + 0.05, "lbt"); kit.bar(frame, side, [u1 - f, u1, y0 + f, y1 - f], d, d + 0.05, "rbt");
    for (let i = 1; i < spec.lights; i += 1) kit.bar(frame, side, [u0 + i * w - 0.04, u0 + i * w + 0.04, y0 + f, y1 - f], d, d + 0.05, "bt");
    for (let i = 1; i <= spec.bars; i += 1) {
      const y = y0 + (y1 - y0) * i / (spec.bars + 1);
      for (let k = 0; k < spec.lights; k += 1) kit.bar(frame, side, [u0 + k * w + (k ? 0.04 : f), u0 + (k + 1) * w - (k < spec.lights - 1 ? 0.04 : f), y - 0.017, y + 0.017], d, d + 0.035, "lr");
    }
    // Wide windows open at the top of their outer lights.
    if (top) for (const k of [0, spec.lights - 1]) kit.bar(frame, side, [u0 + k * w + (k ? 0.04 : f), u0 + (k + 1) * w - (k ? f : 0.04), y1 - 0.4, y1 - 0.34], d, d + 0.05, "lr");
  });
}

/** A window; `band` is the wall around it. */
export function drawWindow(kit: BuildingKit, doc: Doc, side: Side, rect: Rect, spec: WindowSpec, band: string, curtains: number, shutters: boolean): void {
  const { frame, casing, sillBand, closed, shutterBand } = doc.window, [u0, u1, y0, y1] = rect, w = u1 - u0;
  const shut = shutters && kit.random.next() < closed;
  if (casing > 0) kit.as("frame", () => {
    const f = casing, back = -spec.reveal - 0.02;
    kit.bar(frame, side, [u0 - f, u1 + f, y1, y1 + f], back, 0.05);
    kit.bar(frame, side, [u0 - f - 0.03, u1 + f + 0.03, y0 - f, y0], back, 0.075);
    kit.bar(frame, side, [u0 - f, u0, y0, y1], back, 0.05, "bt"); kit.bar(frame, side, [u1, u1 + f, y0, y1], back, 0.05, "bt");
  });
  else kit.reveal(side, band, rect, spec.reveal);
  const strap = (place: (along: number, y: number) => Vec3, turn: boolean): void => kit.as("frame", () => {
    for (const y of [y0 + 0.2, y1 - 0.2]) {
      const points = ([[0.02, -0.02], [w / 2 - 0.06, -0.02], [w / 2 - 0.06, 0.02], [0.02, 0.02]] as Pair[]).map(([p, q]) => place(p, y + q));
      kit.polygon(METAL, turn ? points.reverse() : points, () => [0, 0]);
    }
  });
  if (shut) {
    kit.as("frame", () => {
      const m = (u0 + u1) / 2;
      kit.bar(shutterBand, side, [u0, m - 0.004, y0, y1], -0.02, 0.02, "bt", true); kit.bar(shutterBand, side, [m + 0.004, u1, y0, y1], -0.02, 0.02, "bt", true);
      if (casing <= 0) kit.polygon(HOLLOW, [side.p(u0, y0, -0.03), side.p(u1, y0, -0.03), side.p(u1, y1, -0.03), side.p(u0, y1, -0.03)], () => [0, 0]);
    });
    strap((p, y) => side.p(u0 + p, y, 0.024), false); strap((p, y) => side.p(u1 - p, y, 0.024), true);
    return;
  }
  kit.as(kit.part, () => sashes(kit, side, rect, spec, doc.window, curtains, spec.lights >= 3), { inner: true });
  if (casing <= 0) kit.as("frame", () => kit.bar(sillBand, side, [u0 - 0.06, u1 + 0.06, y0 - 0.045, y0], -spec.reveal, 0.06));
  if (!shutters) return;
  // Leaves folded back past the wall, not flat on it.
  for (const s of [-1, 1]) {
    const angle = kit.random.range(50, 62) * Math.PI / 180, hinge = side.p(s < 0 ? u0 - casing + 0.01 : u1 + casing - 0.01, 0, 0.055);
    const x = add([side.u[0] * s * Math.cos(angle), 0, side.u[2] * s * Math.cos(angle)], side.n, Math.sin(angle));
    const n = add([-side.u[0] * s * Math.sin(angle), 0, -side.u[2] * s * Math.sin(angle)], side.n, Math.cos(angle));
    const at = (along: number, off: number, y: number): Vec3 => { const p = add(add(hinge, x, along), n, off); return [p[0], y, p[2]]; };
    kit.as("frame", () => kit.box(shutterBand, at(w / 4, 0.0175, (y0 + y1) / 2), [[0, 1, 0], x, n], [y1 - y0 - 0.01, w / 2 - 0.01, 0.035]));
    strap((p, y) => at(p, 0.038, y), s < 0);
  }
}

export interface DoorPlace { readonly u: number; readonly width: number; readonly y0: number; readonly y1: number }

/** The door in its opening, its canopy, and the steps down to the ground. */
export function drawDoor(kit: BuildingKit, doc: Doc, side: Side, { u, width, y0, y1 }: DoorPlace, band: string, leaf: string, canopy: number): void {
  const { kind, frame, canopyBand, reveal } = doc.door, half = width / 2, two = width >= TWO_LEAVES;
  const leaves: Pair[] = two ? [[u - half, u], [u, u + half]] : [[u - half, u + half]];
  kit.as("door", () => {
    if (kind === "boards") {
      for (const s of [-1, 1]) kit.bar(frame, side, s < 0 ? [u - half - 0.18, u - half, y0, y1 + 0.2] : [u + half, u + half + 0.18, y0, y1 + 0.2], -0.1, 0.06, "t");
      kit.bar(frame, side, [u - half, u + half, y1, y1 + 0.2], -0.1, 0.05, "lr");
      kit.polygon(HOLLOW, [side.p(u - half, y0, -0.095), side.p(u + half, y0, -0.095), side.p(u + half, y1, -0.095), side.p(u - half, y1, -0.095)], () => [0, 0]);
      for (const [a, b] of leaves) {
        const n = Math.max(3, Math.round((b - a) / 0.34)), w = (b - a - 0.02) / n;
        for (let i = 0; i < n; i += 1) kit.bar(leaf, side, [a + 0.01 + i * w, a + 0.01 + (i + 1) * w, y0 + 0.03, y1], -0.09, -0.045 - 0.006 * (i % 2), "bt", true);
        for (const y of [y0 + 0.4, y1 - 0.4]) kit.bar(METAL, side, [a + 0.06, b - 0.06, y, y + 0.055], -0.05, -0.036, "lr");
        kit.bar(METAL, side, b === u && two ? [b - 0.17, b - 0.09, y0 + 1, y0 + 1.16] : [a + 0.09, a + 0.17, y0 + 1, y0 + 1.16], -0.05, -0.02);
      }
      return;
    }
    kit.reveal(side, band, [u - half, u + half, y0, y1], reveal, true);
    const plane = side.out(-reveal);
    if (kind === "sliding") {
      for (const [a, b] of leaves) {
        const n = Math.max(3, Math.round((b - a) / 0.3)), w = (b - a) / n;
        for (let i = 0; i < n; i += 1) kit.bar(leaf, plane, [a + i * w, a + (i + 1) * w, y0, y1], -0.05, i % 2 ? 0.03 : 0.012, "bt", true);
        for (const y of [y0, (y0 + y1) / 2 - 0.05, y1 - 0.12]) kit.bar(frame, plane, [a + 0.02, b - 0.02, y, y + 0.12], 0.03, 0.06);
      }
      kit.bar(METAL, side, [u - half - 0.15, u + half + 0.15, y1 + 0.02, y1 + 0.12], 0, 0.12);
      return;
    }
    kit.pane(plane, GLASS, [u - half, u + half, y0, y1], 0);
    const head = y1 - y0 > 2.25 ? y0 + 2.05 : y1 - 0.07;
    kit.bar(frame, plane, [u - half, u - half + 0.08, y0, y1], 0, 0.05, "lbt"); kit.bar(frame, plane, [u + half - 0.08, u + half, y0, y1], 0, 0.05, "rbt");
    kit.bar(frame, plane, [u - half + 0.08, u + half - 0.08, y1 - 0.07, y1], 0, 0.05, "tlr");
    if (head < y1 - 0.1) kit.bar(frame, plane, [u - half + 0.08, u + half - 0.08, head - 0.05, head + 0.05], 0, 0.05, "lr");
    if (two) kit.bar(frame, plane, [u - 0.06, u + 0.06, y0, head - 0.05], 0, 0.05, "bt");
    // The leaves: a panel below, glass above it.
    for (const [a, b] of leaves) {
      const [l, r] = [Math.max(a, u - half + 0.08) + (a === u ? 0.06 : 0), Math.min(b, u + half - 0.08) - (b === u && two ? 0.06 : 0)];
      kit.bar(leaf, plane, [l, r, y0, y0 + 0.85], 0, 0.03, "lrb");
      for (const y of [y0 + 0.85, y0 + 1.45]) kit.bar(frame, plane, [l, r, y, y + 0.07], 0, 0.045, "lr");
      const x = b === u ? r - 0.05 : l + 0.05;
      kit.bar(METAL, plane, [x - 0.015, x + 0.015, y0 + 0.9, y0 + 1.2], 0.045, 0.09);
    }
  });
  kit.as("addition", () => {
    if (canopy > 0) kit.bar(canopyBand, side, [u - half - 0.4, u + half + 0.4, y1 + 0.2, y1 + 0.34], 0, canopy);
  });
}

/** The threshold and the steps from the door down to the ground at y = 0. */
export function drawSteps(kit: BuildingKit, doc: Doc, side: Side, { u, width, y0 }: DoorPlace): void {
  const half = width / 2, { slab } = doc.walls, { reveal } = doc.door, count = Math.max(1, Math.ceil(y0 / RISER - 1e-6)), rise = y0 / count;
  kit.as("addition", () => {
    if (y0 < 0.05) return kit.bar(slab, side, [u - half - 0.15, u + half + 0.15, -0.08, 0.04], -Math.max(0.1, reveal), 0.16, "", undefined, kit.wears ? 0.015 : 0);
    const [l, r] = [u - half - 0.3, u + half + 0.3];
    // The landing reaches into the opening.
    kit.polygon(slab, [side.p(u - half, y0, 0), side.p(u + half, y0, 0), side.p(u + half, y0, -Math.max(0.1, reveal)), side.p(u - half, y0, -Math.max(0.1, reveal))], (_, i) => [i === 0 || i === 3 ? 0 : width, i > 1 ? 0.3 : 0]);
    for (let i = 0; i < count; i += 1) {
      const back = i === 0 ? 0 : LANDING + TREAD * (i - 1);
      // The next tread has no back face and needs the full riser behind it.
      kit.bar(slab, side, [l, r, -0.5, y0 - rise * i], back, LANDING + TREAD * i, "b", false, kit.wears && i === count - 1 ? 0.02 : 0);
    }
  });
}

/** How far a door's steps reach from the wall, metres. */
export const stepsReach = (sill: number): number => (sill < 0.05 ? 0.16 : LANDING + TREAD * (Math.max(1, Math.ceil(sill / RISER - 1e-6)) - 1));

/** A stair window over the door: one per half landing, or a strip of glass up the wall. */
export function drawStairWindow(kit: BuildingKit, doc: Doc, side: Side, rect: Rect, band: string): void {
  const [, , y0, y1] = rect, panes = Math.max(1, Math.round((y1 - y0) / 1.1));
  kit.reveal(side, band, rect, 0.13);
  kit.as("glass", () => sashes(kit, side, rect, { lights: 1, bars: panes - 1, reveal: 0.13 }, doc.window, 0), { inner: true });
}

export const BALCONY_DOOR: Pair = [1.36, 2.16];

/** Where a balcony's door stands, in the plane of its wall or recess. */
export function balconyDoor(u: number, width: number, floor: number): Rect {
  const half = Math.min(BALCONY_DOOR[0], width - 0.3) / 2;
  return [u - half, u + half, floor + 0.06, floor + BALCONY_DOOR[1]];
}

/** The hole a balcony leaves in the wall: its recess, or only its door. */
export function balconyHole({ balcony }: Doc, u: number, width: number, floor: number, height: number): Rect {
  const half = balcony.recess > 0 ? width / 2 : Math.min(BALCONY_DOOR[0], width - 0.3) / 2;
  return balcony.recess > 0 ? [u - half, u + half, floor, floor + height - 0.2] : [u - half, u + half, floor + 0.06, floor + BALCONY_DOOR[1]];
}

export function drawBalcony(kit: BuildingKit, doc: Doc, side: Side, u: number, width: number, floor: number, height: number, band: string, bars: boolean, curtains: number): void {
  const { balcony, walls } = doc, { recess, depth } = balcony, hole = balconyHole(doc, u, width, floor, height), wall = side.out(-recess), door = balconyDoor(u, width, floor);
  if (recess > 0) {
    kit.reveal(side, walls.recess, hole, recess, true);
    kit.wall(wall, hole[0], hole[1], [{ name: walls.recess, y0: hole[2], y1: hole[3], phase: floor }], [door]);
    kit.as("addition", () => kit.polygon(walls.slab, [side.p(hole[0], floor, 0), side.p(hole[1], floor, 0), side.p(hole[1], floor, -recess), side.p(hole[0], floor, -recess)], (_, i) => [i === 0 || i === 3 ? hole[0] : hole[1], i > 1 ? recess : 0]));
  }
  kit.reveal(wall, recess > 0 ? walls.recess : band, door, 0.1);
  kit.as(kit.part, () => sashes(kit, wall, door, { lights: 2, bars: 1, reveal: 0.1 }, doc.window, curtains), { inner: true });
  if (depth <= 0) return;
  const [l, r] = [u - width / 2 - 0.06, u + width / 2 + 0.06];
  const enclosed = kit.random.next() < balcony.enclosed;
  kit.as("addition", () => {
    // Solid rails and enclosures bear on the outside edge of the slab.
    kit.bar(walls.slab, side, [l, r, floor - 0.16, floor], 0, depth, "", false, kit.wears && bars && !enclosed ? 0.015 : 0);
    if (enclosed) enclosure(kit, doc, side, [l, r, floor, floor + height - 0.16], depth);
    else if (bars) railing(kit, side, l, r, floor, depth);
    else {
      const name = balcony.railBand, t = 0.09, top = floor + RAIL - 0.05;
      kit.bar(name, side, [l, r, floor, top], depth - t, depth, "b", false);
      // The parapet's inner face, then its two sides.
      kit.polygon(name, [side.p(r - t, floor, depth - t), side.p(l + t, floor, depth - t), side.p(l + t, top, depth - t), side.p(r - t, top, depth - t)], (point, i) => [i === 0 || i === 3 ? r : l, point[1] - floor]);
      for (const [from, to] of [[l, l + t], [r, r - t]] as const) {
        const [a, b, c, e] = [[from, 0], [from, depth - t], [to, depth - t], [to, 0]].map(([u, d]) => side.p(u!, floor, d)) as [Vec3, Vec3, Vec3, Vec3];
        const lift = ([x, , z]: Vec3): Vec3 => [x, top, z];
        const upright = (p: Vec3, q: Vec3): void => kit.polygon(name, [p, q, lift(q), lift(p)], (point, i) => [i === 0 || i === 3 ? 0 : depth, point[1] - floor]);
        if (from < to) { upright(a, b); upright(c, e); } else { upright(b, a); upright(e, c); }
        kit.polygon(name, (from < to ? [a, b, c, e] : [b, a, e, c]).map(lift), (_, i) => [i === 0 || i === 3 ? 0 : depth, i > 1 ? t : 0]);
      }
    }
  });
}

function railing(kit: BuildingKit, side: Side, l: number, r: number, y: number, depth: number): void {
  const top = y + RAIL, z = depth - 0.025, name = IRON;
  const rail = (yy: number, size: number, ends: string): void => {
    kit.box(name, side.p((l + r) / 2, yy, z), [side.u, AXES[1], side.n], [r - l, size, size], ends);
    for (const u of [l + 0.02, r - 0.02]) kit.box(name, side.p(u, yy, z / 2), [side.n, side.u, AXES[1]], [z, size, size], "a+ a-");
  };
  rail(top, 0.045, ""); rail(y + 0.1, 0.03, "a+ a-");
  const rod = (u: number, d: number, size: number): void => kit.box(name, side.p(u, (y + 0.1 + top) / 2, d), [AXES[1], side.n, side.u], [top - y - 0.1, size, size], "a+ a-");
  for (const u of [l + 0.02, r - 0.02]) rod(u, z, 0.045);
  const across = Math.floor((r - l) / BAR_GAP), out = Math.floor(z / BAR_GAP);
  for (let i = 1; i < across; i += 1) rod(l + (r - l) * i / across, z, 0.018);
  for (let i = 1; i < out; i += 1) for (const u of [l + 0.02, r - 0.02]) rod(u, z * i / out, 0.018);
}

/** A balcony somebody closed in: a panel up to the rail, sashes above. */
function enclosure(kit: BuildingKit, doc: Doc, side: Side, [l, r, y, top]: Rect, depth: number): void {
  const { frame } = doc.window, plane = side.out(depth - 0.05), sill = y + 0.95;
  const panes = Math.max(2, Math.round((r - l) / 0.75));
  kit.bar(frame, plane, [l, r, y, sill], -0.04, 0, "b", false);
  kit.pane(plane, GLASS, [l, r, sill, top], -0.04);
  for (const v of [sill, sill + (top - sill) * 0.68, top - 0.06]) kit.bar(frame, plane, [l, r, v, v + 0.06], -0.04, 0.02, "lr");
  for (let i = 0; i <= panes; i += 1) {
    const u = l + (r - l) * i / panes;
    kit.bar(frame, plane, [Math.max(l, u - 0.035), Math.min(r, u + 0.035), sill, top], -0.04, 0.025, "bt");
  }
  for (const [u, s] of [[l, -1], [r, 1]] as const) {
    const at = (d: number, yy: number): Vec3 => side.p(u, yy, d);
    const face = (name: string, lo: number, hi: number): void => {
      const points = [at(0, lo), at(depth - 0.05, lo), at(depth - 0.05, hi), at(0, hi)];
      kit.polygon(name, s < 0 ? points : points.reverse(), () => [0, 0]);
    };
    face(frame, y, sill);
    kit.as("glass", () => face(GLASS, sill, top - 0.06));
    face(frame, top - 0.06, top);
    kit.box(frame, side.p(u, (sill + top) / 2, (depth - 0.05) / 2), [AXES[1], side.n, side.u], [top - sill, 0.06, 0.05], "a+ a-");
  }
}

/** A slanted timber from a wall to what juts over it. */
export function drawStrut(kit: BuildingKit, band: string, side: Side, u: number, foot: number, head: number, out: number): void {
  kit.as("addition", () => kit.beam(band, side.p(u, foot, -0.02), side.p(u, head, out - 0.08), 0.15, 0.16, side.n, "a+"));
}
