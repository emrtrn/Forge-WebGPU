// PRE-14a. Use the ribbon's actual zero-depth contour, never paint or the nominal spline width.
import type { Vec3 } from "../../../core/index.ts";
import { RiverShoreKind, type RiverSection, type RiverShoreSegments } from "./riverSections.ts";

interface Point { x: number; z: number }
interface Outline {
  minX: number; maxX: number; minZ: number; maxZ: number;
  area: number;
  points: Point[];
}
export interface RiverIsland extends Outline {
  chain: number;
  /** Verified split sections. Used to check a profile assigned to a single reach. */
  sections: { arc: number; lateral: number; x: number; z: number; leftDepth: number; rightDepth: number; rise: number }[];
}

function inside(outline: Outline, x: number, z: number) {
  if (x < outline.minX || x > outline.maxX || z < outline.minZ || z > outline.maxZ) return false;
  let hit = false, a = outline.points.at(-1)!;
  for (const b of outline.points) {
    if ((a.z > z) !== (b.z > z) && x < a.x + (b.x - a.x) * (z - a.z) / (b.z - a.z)) hit = !hit;
    a = b;
  }
  return hit;
}

export function onRiverIsland(islands: readonly RiverIsland[], chain: number, x: number, z: number) {
  return islands.some(island => island.chain === chain && inside(island, x, z));
}

// Segments meet at bit-identical Float32 XYZ. Never close a break by snapping to
// a nearby bank, another elevation, a waterfall or an edge of missing terrain.
function* outlines({ positions: p, kinds }: RiverShoreSegments, origin: Vec3) {
  const key = (i: number) => p[i] + "/" + p[i + 1] + "/" + p[i + 2];
  const outgoing = new Map<string, number>(), incoming = new Set<string>(), ambiguous = new Set<string>();
  for (let i = 0; i < p.length; i += 6) {
    if (i % 3072 === 0) yield;
    const a = key(i), b = key(i + 3);
    if (kinds[i / 6] !== RiverShoreKind.shore) {
      ambiguous.add(a);
      ambiguous.add(b);
      continue;
    }
    if (outgoing.has(a)) ambiguous.add(a);
    if (incoming.has(b)) ambiguous.add(b);
    outgoing.set(a, i);
    incoming.add(b);
  }
  const loops: Outline[] = [];
  for (const first of outgoing.keys()) {
    let cursor = first, cross = 0;
    const points: Point[] = [];
    let minX = Infinity, minZ = Infinity, maxX = -Infinity, maxZ = -Infinity;
    while (!ambiguous.has(cursor)) {
      const i = outgoing.get(cursor);
      if (i === undefined) break;
      outgoing.delete(cursor);
      const x = p[i]! + origin[0], z = p[i + 2]! + origin[2];
      points.push({ x, z });
      if (points.length % 512 === 0) yield;
      minX = Math.min(minX, x);
      minZ = Math.min(minZ, z);
      maxX = Math.max(maxX, x);
      maxZ = Math.max(maxZ, z);
      cross += p[i]! * p[i + 5]! - p[i + 2]! * p[i + 3]!;
      cursor = key(i + 3);
      if (cursor === first) {
        // Wet on the right in XZ. A positive loop encloses a pool, not an island.
        if (cross < 0) loops.push({ minX, minZ, maxX, maxZ, points, area: -cross / 2 });
        break;
      }
    }
  }
  return loops;
}

export function* riverIslandSteps(rows: readonly RiverSection[], shore: RiverShoreSegments, origin: Vec3,
  depthAt: (x: number, z: number, chain: number) => number | null): Generator<void, RiverIsland[]> {
  const loops = yield* outlines(shore, origin);
  const candidates = new Map<Outline, RiverIsland>();
  for (const row of rows) {
    yield;
    const [fx, fz] = row.flow;
    const at = (d: number) => ({ x: row.center[0] - fz * d, z: row.center[2] + fx * d });
    const depth = (p: Point) => depthAt(p.x, p.z, row.chain) ?? NaN;
    for (let i = 1; i < row.spans.length; i++) {
      const left = row.spans[i - 1]!, right = row.spans[i]!;
      if (left.rightEnd !== "shore" || right.leftEnd !== "shore") continue;
      // Each arm and the gap must be resolvable on the metre habitat grid.
      if (Math.min(left.right - left.left, right.right - right.left, right.left - left.right) < 1) continue;
      const lateral = (left.right + right.left) / 2, point = at(lateral);
      const loop = loops.find(o => inside(o, point.x, point.z));
      if (!loop) continue;
      const rise = -depth(point);
      const leftDepth = depth(at((left.left + left.right) / 2)), rightDepth = depth(at((right.left + right.right) / 2));
      if (!(rise > 0.02 && leftDepth > 0.02 && rightDepth > 0.02)) continue;
      const island: RiverIsland = candidates.get(loop) ?? { ...loop, chain: row.chain, sections: [] };
      if (island.chain !== row.chain) { island.chain = -1; continue; }
      island.sections.push({ ...point, arc: row.distance, lateral, leftDepth, rightDepth, rise });
      candidates.set(loop, island);
    }
  }
  // Require independent upstream and downstream evidence. A single split row can be a sliver.
  return [...candidates.values()].filter(({ chain, sections }) =>
    chain >= 0 && sections.at(-1)!.arc - sections[0]!.arc >= 2);
}
