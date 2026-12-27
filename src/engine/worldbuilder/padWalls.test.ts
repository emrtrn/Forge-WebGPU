import { describe, expect, test } from "vitest";
import type { WorldPoint } from "./normalize.ts";
import { standingWalls, type StandingWall } from "./padWalls.ts";
import { retainPad, WALL_THICKNESS } from "./terraces.ts";

const polygon: WorldPoint[] = [[-10, -8], [10, -8], [10, 8], [-10, 8]];
/** Local +Z of the wall's box. */
const face = ({ from, to }: StandingWall): WorldPoint => {
  const length = Math.hypot(to[0] - from[0], to[1] - from[1]);
  return [-(to[1] - from[1]) / length, (to[0] - from[0]) / length];
};
const outward = (wall: StandingWall): number => {
  const [x, z] = face(wall);
  return Math.sign((wall.from[0] + wall.to[0]) / 2 * x + (wall.from[1] + wall.to[1]) / 2 * z);
};
const length = ({ from, to }: StandingWall): number => Math.hypot(to[0] - from[0], to[1] - from[1]);

describe("standing walls of a pad", () => {
  test("a fill's walls face out with the pad behind them, a cut's face the pad", () => {
    const fill = standingWalls({ polygon, height: 5, walls: retainPad(polygon, 5, () => 2).walls });
    expect(fill).toHaveLength(4);
    expect(fill.every((wall) => outward(wall) === 1 && wall.fillDrop === 0 && Math.abs(wall.top - wall.fillTop - 5.02) < 1e-6)).toBe(true);
    const cut = standingWalls({ polygon, height: 5, walls: retainPad(polygon, 5, () => 8).walls });
    expect(cut).toHaveLength(4);
    expect(cut.every((wall) => outward(wall) === -1 && wall.fillDrop > 0)).toBe(true);
  });

  test("at each corner exactly one of the two walls runs on over the open square", () => {
    const { walls } = retainPad(polygon, 5, () => 2);
    const before = [20, 16, 20, 16].reduce((sum, value) => sum + value, 0);
    const standing = standingWalls({ polygon, height: 5, walls });
    expect(standing.reduce((sum, wall) => sum + length(wall), 0)).toBeCloseTo(before + 4 * WALL_THICKNESS);
    // Every square's middle, one metre out of both edges, is under a wall.
    for (const [x, z] of polygon) {
      const at: WorldPoint = [x + Math.sign(x), z + Math.sign(z)];
      const covered = standing.filter(({ from, to }) => {
        const [dx, dz] = [to[0] - from[0], to[1] - from[1]], l = Math.hypot(dx, dz);
        const along = ((at[0] - from[0]) * dx + (at[1] - from[1]) * dz) / l, aside = Math.abs((at[0] - from[0]) * dz - (at[1] - from[1]) * dx) / l;
        return along > 0 && along < l && aside < 1;
      });
      expect(covered).toHaveLength(1);
    }
  });

  test("a wall between terraces has the upper terrace behind it", () => {
    const wall = { from: [-10, 9] as WorldPoint, to: [10, 9] as WorldPoint, bottom: 4.6, top: 7.4 };
    expect(standingWalls({ polygon, height: 5, walls: [wall] }, [7])[0]).toMatchObject({ fillTop: 0.38, fillDrop: 0 });
    expect(standingWalls({ polygon, height: 5, walls: [wall] })[0]).toMatchObject({ fillTop: 0.05, fillDrop: 0.5 });
  });
});
