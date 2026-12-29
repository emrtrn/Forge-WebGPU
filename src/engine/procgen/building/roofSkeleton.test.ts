import { describe, expect, test } from "vitest";
import { createStream } from "../random.ts";
import type { Rect } from "./buildingKit.ts";
import { growOutline, planDifference, planOutline, type PlanEdge } from "./planOutline.ts";
import { planeTriangles, roofSkeleton, type RoofPoint } from "./roofSkeleton.ts";

const SHAPES: Record<string, { rects: Rect[]; ends?: string[] }> = {
  rect: { rects: [[-5, 5, -4, 4]] },
  square: { rects: [[-4, 4, -4, 4]] },
  l: { rects: [[-6, 6, -4, 2], [1.5, 6, 2, 5]] },
  "l, wing wider than the body is deep": { rects: [[-6, 6, -2, 2], [-1, 6, 2, 8]] },
  t: { rects: [[-7, 7, -4, 2], [-2, 2.5, 2, 5]] },
  "t, wide wing": { rects: [[-9, 9, -3, 1], [-4, 4, 1, 6]] },
  u: { rects: [[-8, 8, -5, 0], [-8, -4, 0, 5], [3.5, 8, 0, 4]] },
  "l with gables": { rects: [[-6, 6, -4, 2], [1.5, 6, 2, 5]], ends: ["left -6", "front 5"] },
  "t with gables": { rects: [[-7, 7, -4, 2], [-2, 2.5, 2, 5]], ends: ["left -7", "right 7", "front 5"] },
  "gable against a wall": { rects: [[0, 4, -3, 2]], ends: ["left 0", "right 4"] },
  "hip against a wall": { rects: [[0, 4, -3, 2]], ends: ["left 0"] },
  "lean-to": { rects: [[-3, 3, 0, 1.5]], ends: ["left -3", "right 3", "back 0"] },
};

const lineOf = ({ name, a }: PlanEdge): string => `${name} ${name === "front" || name === "back" ? a[1] : a[0]}`;
const area = (points: readonly (readonly number[])[]): number => points.reduce((sum, p, i) => { const q = points[(i + 1) % points.length]!; return sum + p[0]! * q[1]! - p[1]! * q[0]!; }, 0) / 2;

describe("roof over a right-angled plan", () => {
  for (const [name, { rects, ends = [] }] of Object.entries(SHAPES)) test(`${name}: closed, no two planes over one place, straight-skeleton heights`, () => {
    const edges = growOutline(planOutline(rects), () => 0.7), closed = new Set(edges.flatMap((edge, i) => {
      const original = planOutline(rects)[i]!;
      return ends.includes(lineOf(original)) ? [i] : [];
    }));
    expect(closed.size).toBe(ends.length);
    const { planes, creases } = roofSkeleton(edges, closed);
    expect(planes).toHaveLength(edges.length - closed.size);

    // The planes' triangles tile the plan: areas add up, and each inner side has exactly one partner the other way round, at the same heights.
    const plan = area(edges.map(({ a }) => a)), sides = new Map<string, number>(), key = (p: RoofPoint): string => p.map((v) => Math.round(v * 1e3)).join("/");
    let covered = 0;
    for (const { points } of planes) for (const triangle of planeTriangles(points)) {
      const corners = triangle.map((i) => points[i]!), size = area(corners);
      expect(size * Math.sign(plan)).toBeGreaterThan(0);
      covered += size;
      corners.forEach((p, i) => { const side = `${key(p)}>${key(corners[(i + 1) % 3]!)}`; sides.set(side, (sides.get(side) ?? 0) + 1); });
    }
    expect(covered).toBeCloseTo(plan, 4);
    const onOutline = (p: number[], q: number[]): boolean => edges.some(({ a, b }) => [p, q].every(([x, z]) => Math.abs((x! / 1e3 - a[0]) * (b[1] - a[1]) - (z! / 1e3 - a[1]) * (b[0] - a[0])) < 1e-2));
    for (const [side, count] of sides) {
      expect(count, side).toBe(1);
      const [p, q] = side.split(">") as [string, string];
      if (!sides.has(`${q}>${p}`)) expect(onOutline(p.split("/").map(Number), q.split("/").map(Number)), `open side ${side}`).toBe(true);
    }

    // Against the definition: the largest square about a point that stays in the plan (which goes on past an end).
    const FAR = 100, beyond = edges.flatMap(({ name: face, a, b }, i): Rect[] => {
      if (!closed.has(i)) return [];
      // Next to another end the strip takes the quarter past their corner too.
      const [p, q] = [edges.at(i - 1)!, edges[(i + 1) % edges.length]!], wide = (from: number, to: number, before: boolean, after: boolean): [number, number] => (from < to ? [before ? -FAR : from, after ? FAR : to] : [after ? -FAR : to, before ? FAR : from]);
      const [before, after] = [closed.has(edges.indexOf(p)), closed.has(edges.indexOf(q))];
      const [[x0, x1], [z0, z1]] = a[1] === b[1] ? [wide(a[0], b[0], before, after), [a[1], a[1]]] : [[a[0], a[0]], wide(a[1], b[1], before, after)];
      return [face === "front" ? [x0, x1, z0, FAR] : face === "back" ? [x0, x1, -FAR, z1] : face === "right" ? [x0, FAR, z0, z1] : [-FAR, x1, z0, z1]];
    });
    const solid = gridOf(edges), holes = planDifference([[-FAR, FAR, -FAR, FAR]], [...solid, ...beyond]);
    const random = createStream(5, name);
    for (let i = 0; i < 400; i += 1) {
      const [x0, x1, z0, z1] = solid[random.int(0, solid.length - 1)]!, x = random.range(x0, x1), z = random.range(z0, z1);
      const square = Math.min(FAR, ...holes.map(([a, b, c, d]) => Math.max(a - x, x - b, c - z, z - d)));
      const found = planes.flatMap(({ points }) => planeTriangles(points).flatMap((triangle) => {
        const [p, q, r] = triangle.map((k) => points[k]!) as [RoofPoint, RoofPoint, RoofPoint], full = area([p, q, r]);
        const w = [area([[x, z], q, r]) / full, area([p, [x, z], r]) / full, area([p, q, [x, z]]) / full];
        return w.every((v) => v > -1e-6) ? [w[0]! * p[2] + w[1]! * q[2] + w[2]! * r[2]] : [];
      }));
      expect(found.length, `${x}, ${z}`).toBeGreaterThan(0);
      expect(found[0], `${x}, ${z}`).toBeCloseTo(square, 3);
    }
    // One valley per reflex corner.
    const reflex = edges.filter((edge, i) => { const p = edges.at(i - 1)!; return (edge.a[0] - p.a[0]) * (edge.b[1] - edge.a[1]) - (edge.a[1] - p.a[1]) * (edge.b[0] - edge.a[0]) > 0; });
    expect(creases.filter(({ kind }) => kind === "valley").length).toBeGreaterThanOrEqual(reflex.length);
    if (reflex.length === 0) expect(creases.some(({ kind }) => kind === "valley")).toBe(false);
  });

  test("a court too narrow for its eaves is refused", () => {
    expect(() => growOutline(planOutline([[-5, 5, -4, 0], [-5, -0.5, 0, 4], [0.5, 5, 0, 4]]), () => 0.7)).toThrow(/too narrow/);
  });
});

/** The grown plan as rectangles: the grid of its outline, by the crossing rule. */
function gridOf(edges: readonly PlanEdge[]): Rect[] {
  const xs = [...new Set(edges.map(({ a }) => a[0]))].sort((p, q) => p - q), zs = [...new Set(edges.map(({ a }) => a[1]))].sort((p, q) => p - q), found: Rect[] = [];
  for (let i = 1; i < xs.length; i += 1) for (let j = 1; j < zs.length; j += 1) {
    const x = (xs[i - 1]! + xs[i]!) / 2, z = (zs[j - 1]! + zs[j]!) / 2;
    if (edges.filter(({ a, b }) => a[0] === b[0] && a[0] > x && Math.min(a[1], b[1]) < z && Math.max(a[1], b[1]) > z).length % 2) found.push([xs[i - 1]!, xs[i]!, zs[j - 1]!, zs[j]!]);
  }
  return found;
}
