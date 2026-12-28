import { readFileSync } from "node:fs";
import { expect, test } from "vitest";
import { BuildingKit, BUILDING_PARTS, type BuildingSlotMesh } from "../building/buildingKit.ts";
import type { BuildingStyle } from "../building/buildingRecipe.ts";
import { createStream } from "../random.ts";
import { cross, dot, pointAt, sub, type Vec3 } from "../vector.ts";
import { drawFence, FENCE_FOOT, fenceBays, fencePillars, type FencePoint, type RailingFence } from "./fence.ts";

const STYLE = JSON.parse(readFileSync("content/packs/anatolian-town/styles/TownConcrete.buildingstyle.json", "utf8")) as BuildingStyle;
const FENCE: RailingFence = {
  wall: { height: 0.5, depth: 0.2, band: "cream_render" }, pillar: { width: 0.34, rise: 0.08 }, coping: { height: 0.07, overhang: 0.035, band: "concrete" },
  railing: { height: 0.78, gap: 0.125, metal: "iron" }, gateOpen: 78,
};
const SLOPE = 0.22, ground = (x: number): number => x * SLOPE;
const draw = (points: FencePoint[]): BuildingSlotMesh[] => {
  const kit = new BuildingKit(STYLE, createStream(1, "fence"));
  drawFence({ wall: kit, coping: kit, metal: kit }, FENCE, points);
  return kit.build();
};
const vertices = (slots: BuildingSlotMesh[]): Vec3[] => slots.flatMap(({ mesh }) => Array.from({ length: mesh.positions.length / 3 }, (_, i) => pointAt(mesh.positions, i)));
const triangles = (slots: BuildingSlotMesh[]): number => slots.reduce((sum, { mesh }) => sum + mesh.indices.length / 3, 0);
const side = (a: Vec3, b: Vec3): FencePoint[] => fenceBays(a, b, 2, ground).map((at) => ({ at, next: "panel" as const }));

/** A lot of 12 by 8 m with a gate from x = 4 to x = 6.9 on the street side (+Z). */
function lot(): FencePoint[] {
  const at = (x: number, z: number): Vec3 => [x, ground(x), z];
  return [...side(at(0, 0), at(4, 0)), { at: at(4, 0), next: "gate" }, ...side(at(6.9, 0), at(12, 0)), ...side(at(12, 0), at(12, -8)), ...side(at(12, -8), at(0, -8)), ...side(at(0, -8), at(0, 0))];
}

test("on a slope the wall's foot is in the ground everywhere and the coping keeps its height over it", () => {
  const points = side([0, 0, 0], [8, ground(8), 0]);
  const slots = draw([...points, { at: [8, ground(8), 0], next: "open" }]);
  const over = vertices(slots).map(([x, y]) => y - ground(x));
  expect(Math.min(...over)).toBeLessThan(-0.3);
  // A pillar is level on top, so it stands above the slope by its half width at most.
  expect(Math.max(...over)).toBeLessThan(0.5 + 0.78 + 0.08 + 0.07 + 0.07 + SLOPE * 0.3);
  const walls = slots[0]!, foot = vertices([walls]).filter(([x]) => [2, 6].some((at) => Math.abs(x - at) < 1e-6)).map(([x, y]) => y - ground(x));
  expect(Math.min(...foot)).toBeCloseTo(-FENCE_FOOT, 5);
});

test("on a slope the wear data counts from the ground there and from under the coping", () => {
  const kit = new BuildingKit(STYLE, createStream(1, "fence"));
  drawFence({ wall: kit, coping: kit, metal: kit }, FENCE, [...side([0, 0, 0], [8, ground(8), 0]), { at: [8, ground(8), 0], next: "open" }]);
  for (const mirror of [false, true]) {
    // The wall's street face; a pillar stands on the ground at its middle.
    const { mesh, wear } = kit.build(mirror, true)[0]!;
    let seen = 0;
    for (let i = 0; i < mesh.positions.length / 3; i += 1) {
      const [x, y, z] = pointAt(mesh.positions, i), over = y - ground(Math.abs(x));
      if (Math.abs(z - 0.1) > 1e-6 || pointAt(mesh.normals, i)[2] !== 1) continue;
      expect(wear![4 * i + 1]!).toBeCloseTo(-1 - over, 5);
      expect(wear![4 * i + 2]!).toBeCloseTo(0.43 - over, 5);
      seen += 1;
    }
    expect(seen).toBeGreaterThan(8);
  }
});

test("nothing stands in the gate's way but its open leaves, inside the lot", () => {
  const all = vertices(draw(lot())), way = all.filter(([x, , z]) => x > 4.6 && x < 6.3 && z > -4 && z < 2);
  expect(way).toEqual([]);
  // No leaf opens onto the street.
  expect(Math.max(...all.map(([, , z]) => z))).toBeLessThan(0.25);
});

test("pillars stand at the corners and beside the gate; the last span closes the lot", () => {
  const points = lot(), pillars = fencePillars(points);
  points.forEach(({ at: [x, , z] }, i) => {
    const corner = (x === 0 || x === 12) && (z === 0 || z === -8), gate = z === 0 && (x === 4 || x === 6.9);
    if (corner || gate) expect(pillars[i]).toBe(true);
  });
  expect(pillars.filter((pillar) => !pillar).length).toBeGreaterThan(points.length / 3);
});

test("a bay stays in the budget of 300 triangles and every face looks out", () => {
  const run = (bays: number) => draw([...side([0, 0, 0], [bays * 2, ground(bays * 2), 0]), { at: [bays * 2, ground(bays * 2), 0], next: "open" }]);
  expect((triangles(run(6)) - triangles(run(2))) / 4).toBeLessThanOrEqual(300);
  for (const { mesh } of draw(lot())) for (let i = 0; i < mesh.indices.length; i += 3) {
    const [a, b, c] = [0, 1, 2].map((k) => pointAt(mesh.positions, mesh.indices[i + k]!)) as [Vec3, Vec3, Vec3];
    expect(dot(cross(sub(b, a), sub(c, a)), pointAt(mesh.normals, mesh.indices[i]!))).toBeGreaterThan(0);
  }
  // The wall's street face looks at the street.
  const wall = draw(side([0, 0, 0], [8, ground(8), 0]).slice(0, 2).map((point, i) => (i ? { ...point, next: "open" as const } : point)))[0]!;
  const front = vertices([wall]).flatMap((point, i) => (Math.abs(point[2] - 0.1) < 1e-6 && wall.parts[i * 2] === BUILDING_PARTS.addition ? [pointAt(wall.mesh.normals, i)[2]] : []));
  expect(front.some((z) => z === 1)).toBe(true);
});
