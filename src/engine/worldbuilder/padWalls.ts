/**
 * How the retaining walls of a levelled lot stand (buildings plan PB1). `terraces.ts` gives a wall as a line and two
 * heights, and keeps it so in the recipe; a wall with a face of its own needs more: which side is open, where the earth
 * behind it lies, and a closed corner where two walls meet. All of it follows from the pads.
 *
 * - A wall around a fill shows its outer face, a wall in a cut the face towards the pad.
 * - The earth behind a fill wall is the pad itself; behind a cut wall it is the ground, which the wall's top follows in
 *   steps, so the earth falls a step to the rear and the ground rises through it.
 * - Two walls that end at one corner of the pad leave the square between their ends open: one of them runs on over it.
 */
import type { WorldPoint } from "./normalize.ts";
import type { GeneratedPad } from "./recipe.ts";
import { WALL_FOOTING, WALL_PARAPET, WALL_THICKNESS, WALL_TOP_STEP, type PadWall } from "./terraces.ts";

export interface StandingWall extends PadWall {
  /** From the wall's top down to the earth behind it, and that earth's fall to the wall's rear. Metres. */
  readonly fillTop: number;
  readonly fillDrop: number;
}

/** Earth level with a pad lies this much above it, so the two never share a plane. */
const LIFT = 0.02;
const same = (a: number, b: number): boolean => Math.abs(a - b) < 0.011;

/**
 * A pad's walls, in its order; seen from its open side a wall runs from left to right (its local +Z is the open side
 * when local X runs along it). `levels`: of the lot's other terraces, one of which may stand behind a wall.
 */
export function standingWalls({ polygon, height, walls = [] }: Pick<GeneratedPad, "polygon" | "height" | "walls">, levels: readonly number[] = []): StandingWall[] {
  const centre = polygon.reduce<WorldPoint>((sum, p) => [sum[0] + p[0] / polygon.length, sum[1] + p[1] / polygon.length], [0, 0]);
  const planned = walls.flatMap((wall) => {
    const { from, to } = wall;
    const length = Math.hypot(to[0] - from[0], to[1] - from[1]);
    if (length < 1e-6) return [];
    const along: WorldPoint = [(to[0] - from[0]) / length, (to[1] - from[1]) / length];
    // Local +Z of a box whose local X runs along the wall.
    let out: WorldPoint = [-along[1], along[0]];
    const outward = (from[0] - centre[0]) * out[0] + (from[1] - centre[1]) * out[1] > 0;
    if (!outward) out = [-out[0], -out[1]];
    const cut = same(wall.bottom, height - WALL_FOOTING);
    const parapet = [height, ...(cut ? levels : [])].some((level) => same(wall.top, level + WALL_PARAPET)) && !(cut && same(wall.top, height + WALL_PARAPET));
    return [{ wall, from: [...from] as WorldPoint, to: [...to] as WorldPoint, along, out, outward, cut, parapet }];
  });
  // A fill wall runs on over a corner before a cut wall does: a cut wall's rear would stand in the open.
  const joined = [...planned].sort((a, b) => Number(a.cut) - Number(b.cut));
  joined.forEach((one, index) => {
    for (const other of joined.slice(index + 1)) {
      const turn = Math.acos(Math.max(-1, Math.min(1, one.out[0] * other.out[0] + one.out[1] * other.out[1])));
      if (turn < 0.1 || turn > 2.2) continue;
      for (const end of ["from", "to"] as const) {
        const corner = (wall: typeof one, p: WorldPoint): WorldPoint => [p[0] - wall.out[0] * WALL_THICKNESS / 2, p[1] - wall.out[1] * WALL_THICKNESS / 2];
        const at = corner(one, end === "from" ? one.wall.from : one.wall.to);
        if (![other.wall.from, other.wall.to].some((p) => { const [x, z] = corner(other, p); return Math.hypot(x - at[0], z - at[1]) < 0.02; })) continue;
        const reach = WALL_THICKNESS * Math.tan(turn / 2) * (end === "to" ? 1 : -1);
        one[end] = [one[end][0] + one.along[0] * reach, one[end][1] + one.along[1] * reach];
      }
    }
  });
  return planned.map(({ wall: { bottom, top }, from, to, outward, cut, parapet }) => {
    // The face of a fill is outside, of a cut inside.
    const ends = outward === cut ? { from: to, to: from } : { from, to };
    return { ...ends, bottom, top, ...(parapet ? { fillTop: WALL_PARAPET - LIFT, fillDrop: 0 } : { fillTop: 0.05, fillDrop: WALL_TOP_STEP }) };
  });
}
