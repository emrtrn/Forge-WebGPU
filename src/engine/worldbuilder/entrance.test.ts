import { expect, test } from "vitest";
import { planBuilding } from "./buildings.ts";
import { planEntrance, roadGround, type EntranceRequest } from "./entrance.ts";
import type { StreetLine } from "./masks.ts";
import { checkEntrances } from "./sceneCheck.ts";
import type { StageTerrain } from "./stage.ts";
import { retainPad, WALL_FALLOFF } from "./terraces.ts";

const request = (ground: EntranceRequest["ground"], room: number, inside = 1.5): EntranceRequest =>
  ({ at: [0, 0], outward: [0, -1], level: 10, width: 3, room, inside, blend: WALL_FALLOFF, ground });

test("steps meet the street: down to a lower one, from past the pad's blend for a higher one", () => {
  const down = planEntrance(request(() => 8, 4));
  expect(down).toMatchObject({ fits: true, stair: { low: 8, high: 10 } });
  expect(-down.stair!.foot[1]).toBeGreaterThan(3);
  expect(-down.stair!.foot[1]).toBeLessThanOrEqual(4);
  const up = planEntrance(request(() => 12, 2, 3));
  expect(up).toMatchObject({ fits: true, down: true, stair: { head: [0, -WALL_FALLOFF], low: 10, high: 12 } });
  expect(up.stair!.foot[1]).toBeGreaterThan(0);
  expect(planEntrance(request(() => 10.3, 2))).toMatchObject({ stair: null, fits: true });
  expect(planEntrance(request(() => 7, 2)).fits).toBe(false);
  // A coarse grid blends the pad over 4 m: the steps start past it, and a nearer road would move with the pad.
  expect(planEntrance({ ...request(() => 12, 4), blend: 4 })).toMatchObject({ fits: true, stair: { head: [0, -4] } });
  expect(planEntrance({ ...request(() => 12, 3), blend: 4 }).fits).toBe(false);
});

test("the road's baked level, not the ground under it, is what the steps see", () => {
  const spline = {
    id: "r", name: "r", coordinateSpace: "world" as const, smooth: false,
    points: [-20, 20].map((x, i) => ({ id: `p${i}`, position: [x, 5, 0] as [number, number, number], width: 6, falloff: 3 })),
    segments: [{ id: "s", startPointId: "p0", endPointId: "p1", deform: { enabled: true, flatten: true, raiseTerrain: true, lowerTerrain: true } }],
  };
  const ground = roadGround([{ splines: [spline] } as unknown as StageTerrain], () => 7);
  expect(ground(0, 2.5)).toBeCloseTo(5);
  expect(ground(0, 20)).toBe(7);
  expect(ground(0, 4.5)).toBeGreaterThan(5);
});

test("a building on a slope steps back in its lot until its steps fit; on level ground it stays", () => {
  const street: StreetLine = { id: "s", points: [[-40, 0], [40, 0]], halfWidths: [3, 3], heights: [0, 0] };
  const plan = (slope: number) => {
    const ground = (_x: number, z: number) => Math.max(0, z - 3) * slope;
    return planBuilding({
      lot: [{ polygon: [[-10, 3.5], [10, 3.5], [10, 33.5], [-10, 33.5]] }], landUse: "residential", spec: undefined,
      parcel: { frontage: [14, 24], depth: [22, 36], setback: 3, coverage: 0.3 }, corridors: [street], roadGround: ground,
      random: () => 0.5, sampleHeight: ground,
    })!;
  };
  expect(plan(0).entrance[1]).toBe(5);
  for (const slope of [0.2, -0.2]) {
    const building = plan(slope), approach = building.approach!;
    expect(building.center[1]).toBeGreaterThan(plan(0).center[1]);
    const flight = planEntrance(approach);
    expect(flight.fits).toBe(true);
    const pads = [{ id: "p", stairs: [flight.stair!] }];
    expect(checkEntrances([{ ...approach, pad: "p", stairs: [flight.stair!] }], pads, [street])).toEqual([]);
    // Steps measured to a level the street does not have, and steps reaching over it.
    const off = { ...flight.stair!, low: flight.stair!.low - 1, high: flight.stair!.high + 1 };
    expect(checkEntrances([{ ...approach, pad: "p", stairs: [off] }], pads, [street]).map(({ kind }) => kind)).toEqual(["entranceAccess"]);
    const long = { id: "p", stairs: [{ ...off, foot: [0, 1] as [number, number], head: [0, 5] as [number, number] }] };
    expect(checkEntrances([], [long], [street]).map(({ kind }) => kind)).toEqual(["stairsOnRoad"]);
  }
});

test("a cut wall's top follows the ground behind it", () => {
  const { walls } = retainPad([[-10, -5], [10, -5], [10, 5], [-10, 5]], 100, (x) => 102 + 0.15 * x);
  const back = walls.filter((wall) => wall.from[1] > 5);
  expect(back.length).toBeGreaterThan(3);
  for (const { from, to, top } of back) {
    expect(top - (102 + 0.15 * Math.min(from[0], to[0]))).toBeLessThan(1);
    expect(top).toBeGreaterThanOrEqual(102 + 0.15 * Math.max(from[0], to[0]) - 0.01);
  }
});
