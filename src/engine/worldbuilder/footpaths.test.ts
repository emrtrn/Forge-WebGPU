import { expect, test } from "vitest";
import { planFootpaths, FOOTPATH_DETOUR_FACTOR, type FootpathRequest } from "./footpaths.ts";
import type { StreetLine } from "./masks.ts";
import type { WorldPoint } from "./normalize.ts";
import { polygonsOverlap } from "./parcels.ts";
import { STAIR_ANGLE_DEG } from "./terraces.ts";

const grade = 0.15;
const ground = (_x: number, z: number): number => z * grade;
const box = (x0: number, z0: number, x1: number, z1: number): WorldPoint[] => [[x0, z0], [x1, z0], [x1, z1], [x0, z1]];

function street(id: string, points: WorldPoint[], height = ground): StreetLine {
  return { id, points, halfWidths: points.map(() => 2), heights: points.map(([x, z]) => height(x, z)) };
}

function hillside(maxPaths = 1): FootpathRequest {
  return {
    idPrefix: "hill", width: 2, maxPaths,
    core: { center: [0, 20], radius: 121, outline: box(-120, -5, 120, 45) },
    streets: [
      street("upper", [[-126, 40], [132, 40]]),
      street("lower", [[-126, 0], [132, 0]]),
      street("link", [[127, 2], [127, 38]]),
    ],
    obstacles: [], blockedAt: () => false,
    ground: (x, z) => ground(x, z <= 2 ? 0 : z >= 38 ? 40 : (z - 2) * 40 / 36),
  };
}

test("connects the road edges with a flight and includes junctions outside the core in the street walk", () => {
  const paths = planFootpaths(hillside());
  expect(paths).toHaveLength(1);
  const path = paths[0]!;
  expect([path.id, path.from, path.to]).toEqual(["hill-1", "lower", "upper"]);
  expect(path.points).toEqual([[-114, 2], [-114, 38]]);
  expect(path.heights).toEqual([0, 6]);
  expect(path.streetLengthM).toBe(522);
  expect(path.stairs).toEqual([{ foot: path.points[0], head: path.points[1], width: 2, low: 0, high: 6 }]);
  for (const { foot, head, low, high } of path.stairs) {
    const run = Math.hypot(head[0] - foot[0], head[1] - foot[1]);
    expect(Math.atan((high - low) / run) * 180 / Math.PI).toBeLessThanOrEqual(STAIR_ANGLE_DEG);
  }
});

test("finds a gap between pads and rejects a closed gap", () => {
  const request = hillside();
  const pads = [box(-122, 9, -12, 31), box(0, 9, 122, 31)];
  const paths = planFootpaths({ ...request, obstacles: pads });
  expect(paths).toHaveLength(1);
  const [a, b] = [paths[0]!.points[0]!, paths[0]!.points.at(-1)!];
  const angle = Math.atan2(b[1] - a[1], b[0] - a[0]), half = request.width / 2 + 0.5;
  const side = (p: WorldPoint, sign: number): WorldPoint => [p[0] - sign * half * Math.sin(angle), p[1] + sign * half * Math.cos(angle)];
  const corridor = [side(a, -1), side(b, -1), side(b, 1), side(a, 1)];
  expect(pads.some((pad) => polygonsOverlap(pad, corridor))).toBe(false);
  expect(planFootpaths({ ...request, obstacles: [...pads, box(-12, 9, 0, 31)] })).toEqual([]);
});

test("skips a short street detour and a low-rise pair", () => {
  const request = hillside();
  const [upper, lower] = request.streets;
  expect(planFootpaths({
    ...request, core: { center: [0, 20], radius: 25 },
    streets: [upper!, lower!, street("near-link", [[0, 2], [0, 38]])],
  })).toEqual([]);
  expect(planFootpaths({ ...request, streets: [{ ...upper!, heights: [1, 1] }, lower!] })).toEqual([]);
});

test("recomputes walking distance after each path and chooses deterministically", () => {
  const request = hillside(3);
  const paths = planFootpaths(request);
  expect(paths).toHaveLength(3);
  expect(planFootpaths(request)).toEqual(paths);
  const crossings = [127];
  for (const path of paths) {
    const from = path.points[0]!, to = path.points.at(-1)!;
    const length = Math.hypot(to[0] - from[0], to[1] - from[1]);
    const walk = Math.min(...crossings.map((x) => Math.abs(from[0] - x) + 40 + Math.abs(to[0] - x)));
    expect(path.streetLengthM).toBeCloseTo(walk, 8);
    expect(walk).toBeGreaterThanOrEqual(FOOTPATH_DETOUR_FACTOR * length);
    expect(from[0]).toBeCloseTo(to[0], 8);
    crossings.push(from[0]);
  }
});

test("allows a hairpin shortcut and rejects a crossing of its own street between the landings", () => {
  const request = hillside();
  const hairpin = street("hairpin", [[-126, 0], [127, 0], [127, 40], [-126, 40]]);
  const paths = planFootpaths({ ...request, streets: [hairpin] });
  expect(paths).toHaveLength(1);
  expect([paths[0]!.from, paths[0]!.to]).toEqual(["hairpin", "hairpin"]);

  const folded = street("hairpin", [[-126, 0], [127, 0], [127, 7], [-126, 7], [-126, 40], [127, 40]],
    (_x, z) => z === 0 ? 0 : 6);
  const core = { center: [0, 20] as WorldPoint, radius: 25, outline: box(-8, -5, 8, 45) };
  expect(planFootpaths({ ...request, core, streets: [hairpin] })).toHaveLength(1);
  expect(planFootpaths({ ...request, core, streets: [folded] })).toEqual([]);
});

test("rejects links through a terrain hole or a slope that is too steep", () => {
  const request = hillside();
  expect(planFootpaths({ ...request, ground: (x, z) => z >= 18 && z <= 20 ? null : request.ground(x, z) })).toEqual([]);
  expect(planFootpaths({ ...request, ground: (x, z) => z > 20 && z < 25 ? 10 : request.ground(x, z) })).toEqual([]);
});
