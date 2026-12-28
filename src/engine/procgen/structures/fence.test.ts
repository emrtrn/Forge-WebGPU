import { readFileSync } from "node:fs";
import { expect, test } from "vitest";
import { BuildingKit, BUILDING_PARTS, type BuildingSlotMesh } from "../building/buildingKit.ts";
import type { BuildingStyle } from "../building/buildingRecipe.ts";
import { createStream } from "../random.ts";
import { cross, dot, pointAt, sub, type Vec3 } from "../vector.ts";
import { drawFence } from "./fence.ts";
import { FENCE_FOOT, fenceBays, fencePillars, type FenceDraw, type FencePoint, type FenceStyle } from "./fenceLine.ts";
import { wallTops } from "./wallFence.ts";

const STYLE = JSON.parse(readFileSync("content/packs/anatolian-town/styles/TownConcrete.buildingstyle.json", "utf8")) as BuildingStyle;
const TIMBER = JSON.parse(readFileSync("content/packs/anatolian-town/styles/TownTimber.buildingstyle.json", "utf8")) as BuildingStyle;
const FENCE: FenceStyle = {
  kind: "railing", bay: 2, wall: { base: 0.5, band: "cream_render" }, pillar: { band: "cream_render", width: 0.34, rise: 0.08 },
  coping: { kind: "slab", height: 0.07, overhang: 0.035, band: "concrete" },
  infill: { surface: "iron", gap: 0.125, pattern: "bars" }, gate: { kind: "iron", surface: "iron", open: 78 },
};
const PLANKS: FenceStyle = { ...FENCE, kind: "planks", pillar: { ...FENCE.pillar, band: "", width: 0.18 }, infill: { ...FENCE.infill, surface: "board" }, gate: { ...FENCE.gate, kind: "boards", surface: "wood" } };
const RAILS: FenceStyle = { ...PLANKS, kind: "rails", infill: { ...PLANKS.infill, surface: "wood" } };
const TILES: FenceStyle = {
  ...FENCE, kind: "wall", wall: { band: "stone", base: 0 }, pillar: { ...FENCE.pillar, band: "" },
  coping: { kind: "tiles", height: 0.14, overhang: 0.08, band: "concrete" }, gate: { ...FENCE.gate, kind: "courtyard", surface: "wood" },
};
const DIAMONDS: FenceStyle = { ...FENCE, wall: { ...FENCE.wall, base: 0 }, pillar: { ...FENCE.pillar, band: "", width: 0.085 }, infill: { ...FENCE.infill, gap: 0.14, pattern: "diamonds" } };
const SLOPE = 0.22, ground = (x: number): number => x * SLOPE;
const setup = (style: FenceStyle, far = false): FenceDraw => {
  const trim = new BuildingKit(STYLE, createStream(1, "fence"));
  const wall = style.wall.band === "stone" ? new BuildingKit(TIMBER, createStream(1, "masonry")) : trim;
  return { kits: { wall, trim }, style, height: 1.28, depth: 0.2, far };
};
const draw = (points: FencePoint[], style = FENCE, far = false): BuildingSlotMesh[] => {
  const spec = setup(style, far), { wall, trim } = spec.kits;
  drawFence(spec, points);
  return wall === trim ? trim.build() : [...wall.build(), ...trim.build()];
};
const vertices = (slots: BuildingSlotMesh[]): Vec3[] => slots.flatMap(({ mesh }) => Array.from({ length: mesh.positions.length / 3 }, (_, i) => pointAt(mesh.positions, i)));
const triangles = (slots: BuildingSlotMesh[]): number => slots.reduce((sum, { mesh }) => sum + mesh.indices.length / 3, 0);
const side = (a: Vec3, b: Vec3): FencePoint[] => fenceBays(a, b, 2, ground).map((at) => ({ at, next: "panel" as const }));
const run = (bays: number, grade = SLOPE): FencePoint[] => Array.from({ length: bays + 1 }, (_, i) => ({ at: [i * 2, i * 2 * grade, 0], next: i < bays ? "panel" : "open" }));

function eachTriangle(slots: BuildingSlotMesh[], check: (points: readonly [Vec3, Vec3, Vec3], normals: readonly Vec3[]) => void): void {
  for (const { mesh } of slots) for (let i = 0; i < mesh.indices.length; i += 3) {
    const ids = [mesh.indices[i]!, mesh.indices[i + 1]!, mesh.indices[i + 2]!] as const;
    check([pointAt(mesh.positions, ids[0]), pointAt(mesh.positions, ids[1]), pointAt(mesh.positions, ids[2])], ids.map((id) => pointAt(mesh.normals, id)));
  }
}

const checkWinding = (slots: BuildingSlotMesh[]): void => eachTriangle(slots, ([a, b, c], normals) => {
  const normal = cross(sub(b, a), sub(c, a));
  for (const n of normals) expect(dot(normal, n)).toBeGreaterThan(0);
});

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
  const spec = setup(FENCE), kit = spec.kits.wall;
  drawFence(spec, run(4));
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
  expect((triangles(draw(run(6))) - triangles(draw(run(2)))) / 4).toBeLessThanOrEqual(300);
  checkWinding(draw(lot()));
  // The wall's street face looks at the street.
  const wall = draw(side([0, 0, 0], [8, ground(8), 0]).slice(0, 2).map((point, i) => (i ? { ...point, next: "open" as const } : point)))[0]!;
  const front = vertices([wall]).flatMap((point, i) => (Math.abs(point[2] - 0.1) < 1e-6 && wall.parts[i * 2] === BUILDING_PARTS.addition ? [pointAt(wall.mesh.normals, i)[2]] : []));
  expect(front.some((z) => z === 1)).toBe(true);
});

test.each([["rails", RAILS, 300], ["planks", PLANKS, 300], ["wall with tiles", TILES, 330], ["diamonds", DIAMONDS, 300]] as const)("%s stays within its bay budget and faces out", (_, style, limit) => {
  for (const grade of [0, SLOPE]) {
    const bay = draw(run(1, grade), style);
    expect(triangles(bay)).toBeLessThanOrEqual(limit);
    checkWinding(bay);
  }
});

test("wall coping stays level within each bay, steps on a grade and runs through a flat corner", () => {
  const spec = setup(TILES), points = run(5), tops = wallTops(spec, points).slice(0, -1);
  const front = draw(points, TILES)[0]!;
  for (const [i, top] of tops.entries()) {
    for (const { at: [x, y] } of points.slice(i, i + 2)) {
      expect(Math.abs(top - y - spec.height)).toBeLessThanOrEqual(0.3);
      expect(Math.abs(top + TILES.coping.height - y - spec.height)).toBeLessThanOrEqual(0.3);
      expect(vertices([front]).some(([vx, vy, vz]) => Math.abs(vx - x) < 1e-5 && Math.abs(vy - top) < 1e-5 && Math.abs(vz - 0.1) < 1e-5)).toBe(true);
    }
    if (i > 0) expect(top).not.toBe(tops[i - 1]);
  }
  expect(new Set(wallTops(spec, run(5, 0)).slice(0, -1)).size).toBe(1);
  const gentle = wallTops(spec, run(5, 0.035));
  expect(gentle[1]).toBe(gentle[0]);
  expect(gentle[4]).not.toBe(gentle[0]);
  const corner: FencePoint[] = [...run(2, 0).slice(0, -1), { at: [4, 0, 0], next: "panel" }, { at: [4, 0, -2], next: "open" }];
  const mesh = draw(corner, TILES);
  const has = (x: number, z: number): boolean => vertices(mesh).some(([vx, , vz]) => Math.abs(vx - x) < 1e-5 && Math.abs(vz - z) < 1e-5);
  expect(has(4.18, 0.18)).toBe(true);
  expect(has(3.82, -0.18)).toBe(true);
  expect(has(4, 0.18)).toBe(false);
  checkWinding(mesh);
});

test.each([["railing", FENCE], ["rails", RAILS], ["planks", PLANKS], ["wall with tiles", TILES], ["diamonds", DIAMONDS]] as const)("%s has a plain far proxy within budget", (_, style) => {
  const cost = (n: number): number => triangles(draw(run(n), style, true));
  const perBay = (cost(6) - cost(2)) / 4;
  expect(perBay).toBeLessThanOrEqual(40);
  if (style.kind === "rails" || style.kind === "planks") expect(cost(6)).toBe(0);
  if (style.kind === "wall") expect(cost(1)).toBeLessThanOrEqual(40);
});

test.each([["iron", FENCE], ["boards", PLANKS], ["courtyard", TILES]] as const)("%s gate leaves open inward and leave a passage", (_, style) => {
  const opening: FencePoint[] = [{ at: [4, ground(4), 0], next: "gate" }, { at: [6.9, ground(6.9), 0], next: "open" }];
  const gate = draw(opening, style);
  expect(triangles(gate)).toBeGreaterThan(0);
  expect(triangles(gate)).toBeLessThanOrEqual(1200);
  eachTriangle(gate, (points) => {
    // A triangle clears the passage when it stays wholly to one side or above head height.
    expect(points.every(([x]) => x <= 4.6) || points.every(([x]) => x >= 6.3) || points.every(([x, y]) => y >= ground(x) + 2)).toBe(true);
  });
  const leaves = gate.flatMap((slot) => vertices([slot]).filter(([x, y], i) => slot.parts[i * 2] === BUILDING_PARTS.door && y < ground(x) + 2));
  expect(leaves.some(([, , z]) => z < -0.75)).toBe(true);
  expect(Math.max(...leaves.map(([, , z]) => z))).toBeLessThan(0.25);
  if (style.gate.kind === "courtyard") {
    for (const far of [false, true]) {
      const middle = 5.45;
      let underside = Infinity;
      eachTriangle(draw(opening, style, far), (points) => {
        if (points.some(([x]) => x < middle) && points.some(([x]) => x > middle)) underside = Math.min(underside, ...points.map(([, y]) => y));
      });
      expect(underside).toBeCloseTo(ground(6.9) + 2.2, 5);
    }
  }
  checkWinding(gate);
});
