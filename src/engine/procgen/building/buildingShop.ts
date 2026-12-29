/**
 * A shop front in the ground floor (buildings plan §6.2, PB5): a display window
 * over a bulkhead with its own door beside it, or a closed roller shutter, a
 * blank sign board above and an awning over the pavement.
 */
import { AXES, type BuildingKit, type Pair, type Rect, type Side } from "./buildingKit.ts";
import type { BuildingRecipeDocument } from "./buildingRecipe.ts";
import { drawSteps, type DoorPlace } from "./buildingOpenings.ts";

const REVEAL = 0.16, DOOR = 0.95;

/** Draws the front in the hole `rect`; `ceiling` ends the sign. Returns the shop's door. */
export function drawShop(kit: BuildingKit, doc: BuildingRecipeDocument, side: Side, rect: Rect, band: string, ceiling: number): DoorPlace {
  const { shop } = doc, [u0, u1, y0, y1] = rect, closed = kit.random.next() < shop.closed, awning = !closed && kit.random.next() < shop.awnings && shop.awning > 0, left = kit.random.next() < 0.5;
  const place: DoorPlace = { u: left ? u0 + 0.06 + DOOR / 2 : u1 - 0.06 - DOOR / 2, width: DOOR, y0, y1: Math.min(y1 - 0.3, y0 + 2.1) }, plane = side.out(-REVEAL);
  const { frame, panel } = shop;
  kit.as("frame", () => kit.reveal(side, band, rect, REVEAL, true));
  if (closed) kit.as("door", () => {
    const box = y1 - 0.3, slats = Math.round((box - y0) / 0.13), h = (box - y0) / slats;
    for (let i = 0; i < slats; i += 1) {
      const y = y0 + i * h, at = (v: number, d: number, u: number) => plane.p(u, v, d);
      kit.polygon(shop.shutterBand, [at(y, 0.03, u0), at(y, 0.03, u1), at(y + h, 0.075, u1), at(y + h, 0.075, u0)], () => [0, 0]);
      kit.polygon(shop.shutterBand, [at(y + h, 0.03, u0), at(y + h, 0.03, u1), at(y + h, 0.075, u1), at(y + h, 0.075, u0)].reverse(), () => [0, 0]);
    }
    kit.bar(shop.shutterBand, plane, [u0, u1, box, y1], 0, 0.24, "lrt");
    for (const [a, b] of [[u0, u0 + 0.07], [u1 - 0.07, u1]] as const) kit.bar(shop.shutterBand, plane, [a, b, y0, box], 0, 0.1, a === u0 ? "lbt" : "rbt");
  });
  else {
    const f = 0.06, [d0, d1] = [place.u - DOOR / 2, place.u + DOOR / 2], display: Pair = left ? [d1 + f, u1 - f] : [u0 + f, d0 - f], transom = place.y1;
    kit.pane(plane, "glass", [u0, u1, y0, y1], 0);
    kit.as("frame", () => {
      for (const [a, b] of [[u0, u0 + f], [u1 - f, u1], left ? [d1, d1 + f] : [d0 - f, d0]] as const) kit.bar(frame, plane, [a, b, y0, y1], 0, 0.07, "bt");
      kit.bar(frame, plane, [u0 + f, u1 - f, y1 - f, y1], 0, 0.07, "tlr");
      kit.bar(frame, plane, [d0, d1, transom, transom + f], 0, 0.07, "lr");
      // The display: a panel below, lights of about a metre and a half above.
      kit.bar(panel, plane, [display[0], display[1], y0, y0 + shop.bulkhead], 0, 0.05, "lrb");
      kit.bar(frame, plane, [display[0], display[1], y0 + shop.bulkhead, y0 + shop.bulkhead + f], 0, 0.09, "lr");
      const lights = Math.max(1, Math.round((display[1] - display[0]) / 1.5));
      for (let i = 1; i < lights; i += 1) { const u = display[0] + (display[1] - display[0]) * i / lights; kit.bar(frame, plane, [u - f / 2, u + f / 2, y0 + shop.bulkhead + f, y1 - f], 0, 0.06, "bt"); }
    });
    kit.as("door", () => {
      for (const [a, b] of [[d0, d0 + 0.08], [d1 - 0.08, d1]] as const) kit.bar(frame, plane, [a, b, y0, transom], 0, 0.045, "bt");
      kit.bar(panel, plane, [d0 + 0.08, d1 - 0.08, y0, y0 + 0.28], 0, 0.045, "lrb");
      kit.bar(frame, plane, [d0 + 0.08, d1 - 0.08, transom - 0.08, transom], 0, 0.045, "lrt");
      const x = left ? d1 - 0.12 : d0 + 0.12;
      kit.bar("metal", plane, [x - 0.015, x + 0.015, y0 + 0.9, y0 + 1.35], 0.06, 0.1);
    });
  }
  drawSteps(kit, doc, side, { u: (u0 + u1) / 2, width: u1 - u0 - 0.3, y0, y1 });
  const sign = Math.min(shop.sign, ceiling - y1 - 0.14);
  kit.as("addition", () => {
    if (sign > 0.15) {
      kit.bar(shop.signBand, side, [u0 - 0.08, u1 + 0.08, y1 + 0.1, y1 + 0.1 + sign], 0, 0.09);
      for (const [a, b] of [[y1 + 0.07, y1 + 0.1], [y1 + 0.1 + sign, y1 + 0.13 + sign]] as const) kit.bar(frame, side, [u0 - 0.1, u1 + 0.1, a, b], 0, 0.12);
    }
    if (awning) drawAwning(kit, side, u0 - 0.05, u1 + 0.05, y1 + 0.04, shop.awning, shop.awningBands.length > 0 ? shop.awningBands : [frame]);
  });
  return place;
}

/** Cloth from the wall out to a bar, in stripes, with a scalloped hem. */
function drawAwning(kit: BuildingKit, side: Side, u0: number, u1: number, high: number, depth: number, bands: readonly string[]): void {
  const low = high - depth * 0.42, hem = 0.17, count = Math.max(1, bands.length > 1 ? Math.round((u1 - u0) / 0.34) : 1), w = (u1 - u0) / count;
  for (let i = 0; i < count; i += 1) {
    const name = bands[i % bands.length]!, [a, b] = [u0 + i * w, u0 + (i + 1) * w], cloth = [side.p(a, low, depth), side.p(b, low, depth), side.p(b, high, 0.02), side.p(a, high, 0.02)];
    const drop = bands.length > 1 ? [side.p(a, low - hem * 0.6, depth), side.p((a + b) / 2, low - hem, depth), side.p(b, low - hem * 0.6, depth), side.p(b, low, depth), side.p(a, low, depth)] : [side.p(a, low - hem, depth), side.p(b, low - hem, depth), side.p(b, low, depth), side.p(a, low, depth)];
    const long = Math.hypot(depth, high - low), uv = (points: number) => (_: unknown, k: number): Pair => (points === 4 ? [k === 0 || k === 3 ? a : b, k > 1 ? long : 0] : [a, 0]);
    // Cloth is seen from both of its sides.
    for (const points of [cloth, drop]) { kit.polygon(name, points, uv(points.length)); kit.polygon(name, [...points].reverse(), uv(points.length)); }
  }
  for (const u of [u0 + 0.04, u1 - 0.04]) {
    kit.box("dark", side.p(u, low + 0.02, depth / 2), [side.n, side.u, AXES[1]], [depth, 0.03, 0.03], "a-");
    kit.beam("dark", side.p(u, low - 0.55, 0), side.p(u, low + 0.01, depth * 0.75), 0.03, 0.03, side.n, "a-");
  }
}
