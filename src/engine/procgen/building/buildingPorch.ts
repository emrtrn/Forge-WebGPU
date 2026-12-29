/**
 * A porch (*sundurma*; buildings plan §6.2, PB5): a lean-to roof on posts against
 * a wall of the ground floor, over its door, along the whole wall or on a side of
 * the building. Its roof is a roof like the others, with a wall behind it.
 */
import type { RandomStream } from "../random.ts";
import { AXES, type BuildingKit, type Rect, type Side } from "./buildingKit.ts";
import { drawJoinedRoof } from "./buildingJoinedRoof.ts";
import type { BuildingRecipeDocument } from "./buildingRecipe.ts";
import { planOutline } from "./planOutline.ts";

const POST = 0.16, BEAM = 0.18;
const OPPOSITE = { front: "back", back: "front", left: "right", right: "left" } as const;

/** The plan of a piece that stands on a wall from `u0` to `u1`, `d` deep. */
export function planOn(side: Side, u0: number, u1: number, d: number): Rect {
  const [p, q] = [side.p(u0, 0, 0), side.p(u1, 0, d)];
  return [Math.min(p[0], q[0]), Math.max(p[0], q[0]), Math.min(p[2], q[2]), Math.max(p[2], q[2])];
}

/** `high`: where the roof's underside meets the wall; `ground`: a floor of its own under it. */
export function drawPorch(kit: BuildingKit, doc: BuildingRecipeDocument, side: Side, [u0, u1]: readonly [number, number], high: number, ground: boolean, random: RandomStream): void {
  const { porch } = doc, slope = Math.tan(porch.pitch * Math.PI / 180), top = high - slope * porch.depth, rect = planOn(side, u0, u1, porch.depth), edges = planOutline([rect]);
  const wall = edges.findIndex(({ name }) => name === OPPOSITE[side.name]);
  kit.random = random;
  drawJoinedRoof(kit, { ...doc, roof: { ...doc.roof, pitch: porch.pitch, eave: 0.28, gutter: false, rafters: 0 } }, {
    type: "shed", edges, rects: [rect], top, band: null, phase: 0, against: [planOn(side, u0, u1, -1)],
    ends: new Map([[wall, "wall"], [(wall + 1) % 4, "gable"], [(wall + 3) % 4, "gable"]]),
  });
  const count = Math.max(1, Math.round((u1 - u0 - POST) / porch.spacing)), line = porch.depth - POST / 2;
  const at = Array.from({ length: count + 1 }, (_, i) => u0 + POST / 2 + (u1 - u0 - POST) * i / count);
  // Under the boards, which rise from the posts to the wall.
  const beam = top + slope * POST / 2 - 0.01;
  kit.as("addition", () => {
    kit.box(porch.band, side.p((u0 + u1) / 2, beam - BEAM / 2, line), [side.u, AXES[1], side.n], [u1 - u0, BEAM, POST - 0.02], "", kit.wears ? 0.015 : 0);
    for (const u of at) {
      kit.box(porch.band, side.p(u, (beam - BEAM + 0.2) / 2, line), [AXES[1], side.u, side.n], [beam - BEAM - 0.2, POST, POST], "a+ a-", kit.wears ? 0.015 : 0);
      kit.box(porch.footing, side.p(u, -0.15, line), [AXES[1], side.u, side.n], [0.7, 0.3, 0.3], "a-", kit.wears ? 0.02 : 0);
      kit.beam(porch.band, side.p(u, beam - 0.07, line - POST / 2), side.p(u, high - 0.07, 0), 0.09, 0.13, side.n, "a+ a-");
    }
    // Braces from the posts to the beam.
    if (count > 0) at.forEach((u, i) => {
      for (const s of [i > 0 ? -1 : 0, i < count ? 1 : 0]) if (s) kit.beam(porch.band, side.p(u + s * POST / 2, beam - BEAM - 0.42, line), side.p(u + s * (POST / 2 + 0.4), beam - BEAM + 0.02, line), 0.08, 0.1, side.n, "a+ a-");
    });
    if (ground) kit.bar(doc.walls.slab, side, [u0, u1, -0.4, 0.06], 0, porch.depth, "b", false, kit.wears ? 0.015 : 0);
  });
}
