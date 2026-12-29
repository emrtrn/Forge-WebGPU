/**
 * Right-angled plans (buildings plan §6.2, PB5): the outline of a union of
 * rectangles, an outline moved outward edge by edge, and the rectangles that one
 * plan covers and another does not. An outline runs front, right, back, left as
 * `FACE_NAMES` does, the plan on its left; collinear neighbours are one edge.
 */
import type { FaceName, Pair, Rect } from "./buildingKit.ts";

/** One edge of an outline: from `a` to `b` in x and z, left to right seen from outside. */
export interface PlanEdge { readonly name: FaceName; readonly a: Pair; readonly b: Pair }

const EPS = 1e-6;
const sorted = (values: number[]): number[] => values.sort((a, b) => a - b).filter((value, i, all) => i === 0 || value - all[i - 1]! > EPS);
const covers = (rects: readonly Rect[], x: number, z: number): boolean => rects.some(([x0, x1, z0, z1]) => x > x0 && x < x1 && z > z0 && z < z1);

const faceOf = ([ax, az]: Pair, [bx, bz]: Pair): FaceName => (Math.abs(bx - ax) > Math.abs(bz - az) ? (bx > ax ? "front" : "back") : bz < az ? "right" : "left");

/** The outline of rectangles that touch or overlap and leave no hole. The first edge is the leftmost front one. */
export function planOutline(rects: readonly Rect[]): PlanEdge[] {
  const xs = sorted(rects.flatMap(([x0, x1]) => [x0, x1])), zs = sorted(rects.flatMap(([, , z0, z1]) => [z0, z1]));
  const filled = (i: number, j: number): boolean => i >= 0 && j >= 0 && i < xs.length - 1 && j < zs.length - 1 && covers(rects, (xs[i]! + xs[i + 1]!) / 2, (zs[j]! + zs[j + 1]!) / 2);
  const next = new Map<string, Pair>(), key = ([i, j]: Pair): string => `${i}/${j}`;
  const link = (from: Pair, to: Pair): void => {
    if (next.has(key(from))) throw new Error("the plan's parts touch only at a corner");
    next.set(key(from), to);
  };
  for (let i = 0; i < xs.length - 1; i += 1) for (let j = 0; j < zs.length - 1; j += 1) {
    if (!filled(i, j)) continue;
    if (!filled(i, j + 1)) link([i, j + 1], [i + 1, j + 1]);
    if (!filled(i + 1, j)) link([i + 1, j + 1], [i + 1, j]);
    if (!filled(i, j - 1)) link([i + 1, j], [i, j]);
    if (!filled(i - 1, j)) link([i, j], [i, j + 1]);
  }
  const start: Pair = [0, Math.max(...zs.map((_, j) => j).filter((j) => next.has(key([0, j]))))], loop: Pair[] = [];
  for (let at = start; loop.length === 0 || at[0] !== start[0] || at[1] !== start[1]; at = next.get(key(at))!) loop.push(at);
  if (loop.length !== next.size) throw new Error("the plan has a hole or falls apart");
  const points = loop.map(([i, j]): Pair => [xs[i]!, zs[j]!]);
  const corners = points.filter((point, i) => faceOf(points.at(i - 1)!, point) !== faceOf(point, points[(i + 1) % points.length]!));
  return corners.map((a, i) => { const b = corners[(i + 1) % corners.length]!; return { name: faceOf(a, b), a, b }; });
}

/** Whether the plan turns outward (as a rectangle's corners do) where edge `i` starts. */
export function convexStart(edges: readonly PlanEdge[], i: number): boolean {
  const before = edges.at(i - 1)!, { a, b } = edges[i]!, p = [a[0] - before.a[0], a[1] - before.a[1]], q = [b[0] - a[0], b[1] - a[1]];
  return p[0]! * q[1]! - p[1]! * q[0]! < 0;
}

/** The outline with each edge moved outward by its own length. */
export function growOutline(edges: readonly PlanEdge[], by: (index: number) => number): PlanEdge[] {
  const lines = edges.map(({ name, a }, i) => (name === "front" ? a[1] + by(i) : name === "back" ? a[1] - by(i) : name === "right" ? a[0] + by(i) : a[0] - by(i)));
  const corner = (i: number): Pair => { const { name } = edges[i]!, before = lines.at(i - 1)!; return name === "front" || name === "back" ? [before, lines[i]!] : [lines[i]!, before]; };
  const grown = edges.map(({ name }, i): PlanEdge => ({ name, a: corner(i), b: corner((i + 1) % edges.length) }));
  if (grown.some(({ name, a, b }) => faceOf(a, b) !== name || Math.hypot(b[0] - a[0], b[1] - a[1]) < 0.05)) throw new Error("the plan's court or wing is too narrow for its eaves");
  return grown;
}

/** What `rects` covers and `without` does not, as rectangles: rows from the front to the back, each as wide as it goes. */
export function planDifference(rects: readonly Rect[], without: readonly Rect[]): Rect[] {
  const all = [...rects, ...without], xs = sorted(all.flatMap(([x0, x1]) => [x0, x1])), zs = sorted(all.flatMap(([, , z0, z1]) => [z0, z1])), found: Rect[] = [];
  for (let j = zs.length - 2; j >= 0; j -= 1) {
    const z = (zs[j]! + zs[j + 1]!) / 2;
    let from = -1;
    for (let i = 0; i < xs.length; i += 1) {
      const x = i < xs.length - 1 ? (xs[i]! + xs[i + 1]!) / 2 : NaN, open = covers(rects, x, z) && !covers(without, x, z);
      if (open && from < 0) from = i;
      if (!open && from >= 0) { found.push([xs[from]!, xs[i]!, zs[j]!, zs[j + 1]!]); from = -1; }
    }
  }
  return found;
}
