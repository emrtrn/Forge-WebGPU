// Ported from Forge WebGL engine/worldbuilder/islandShape.ts @ forge-webgl-final (04b5fb23); docs/PORT_LOG.md §2.
import { insidePolygon } from "./field.ts";
import { gradientNoise } from "./noise.ts";
import type { BriefTerrain } from "./worldBrief.ts";

export const ISLAND_FAMILIES = ["broadBody", "longRidge", "twoRegions", "triangular"] as const;
export type IslandFamily = (typeof ISLAND_FAMILIES)[number];
export const ISLAND_FORMS = [...ISLAND_FAMILIES, "shelteredBay"] as const;
export type IslandForm = (typeof ISLAND_FORMS)[number];
export const DEFAULT_ISLAND_FORM = ISLAND_FORMS[0];

/** A3 radial polygon: bounded, area-balanced main forms and exact metre distances.
 * Stored radii are metric angles east -> north; no renderer dependencies. */
export const ISLAND_RADIAL_SAMPLES = 128;
const TAU = 2 * Math.PI;

function random(seed: number): () => number {
  let state = (seed ^ 0x31c8e5a7) >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let n = Math.imul(state ^ (state >>> 15), state | 1);
    n ^= n + Math.imul(n ^ (n >>> 7), n | 61);
    return ((n ^ (n >>> 14)) >>> 0) / 4294967296;
  };
}

/** Radius to the polygon chord, not a linear interpolation of polar radii. */
export function radialIslandRadius(radii: readonly number[], angle: number): number {
  const step = TAU / radii.length, u = ((angle % TAU) + TAU) % TAU / step;
  const index = Math.min(radii.length - 1, Math.floor(u)), t = (u - index) * step;
  const a = radii[index]!, b = radii[(index + 1) % radii.length]!;
  return a * b * Math.sin(step) / (b * Math.sin(step - t) + a * Math.sin(t));
}

export function radialIslandArea(radii: readonly number[]): number {
  return .5 * Math.sin(TAU / radii.length) * radii.reduce((sum, r, i) => sum + r * radii[(i + 1) % radii.length]!, 0);
}

/** Legacy A3 generator, retained for regression checks on saved radial briefs. */
export function generateIslandRadii(radius: number, extent: number, seed: number): number[] {
  const next = random(seed), kind = Math.floor(next() * 4), rotation = next() * TAU;
  const aspect = kind === 0 ? 1.4 + next() * .35 : 1.0 + next() * .25;
  const skew = .12 + next() * .17, phase = next() * TAU;
  const capeCount = kind === 1 ? 3 : kind === 2 ? 3 : 2;
  const capes = Array.from({ length: capeCount }, (_, i) => ({
    angle: rotation + (kind === 2 ? [-1.05, 1.05, Math.PI][i]! : i * TAU / capeCount) + (next() - .5) * .45,
    width: .35 + next() * .3, amount: (kind === 1 ? .55 : .35) + next() * .4,
  }));
  const bays = Array.from({ length: kind === 2 ? 1 : kind === 1 ? 3 : 2 }, (_, i) => ({
    angle: rotation + (kind === 2 ? 0 : (i + .45) * TAU / (kind === 1 ? 3 : 2)) + (next() - .5) * .4,
    width: kind === 2 ? .7 : .4 + next() * .28, amount: kind === 2 ? 1.15 : .65 + next() * .35,
  }));
  const bump = (angle: number, centre: number, width: number) => {
    const gap = Math.atan2(Math.sin(angle - centre), Math.cos(angle - centre));
    return Math.exp(-.5 * (gap / width) ** 2);
  };
  const margin = Math.max(32, extent * .03), half = extent / 2 - margin;
  const raw = Array.from({ length: ISLAND_RADIAL_SAMPLES }, (_, i) => {
    const a = i * TAU / ISLAND_RADIAL_SAMPLES, t = a - rotation;
    let value = 1 / Math.sqrt((Math.cos(t) / aspect) ** 2 + (Math.sin(t) * aspect) ** 2);
    value += skew * Math.cos(t - .6);
    for (const cape of capes) value += cape.amount * bump(a, cape.angle, cape.width);
    for (const bay of bays) value -= bay.amount * bump(a, bay.angle, bay.width);
    value += .025 * Math.sin(7 * a + phase) + .015 * Math.sin(11 * a - phase);
    return { radius: radius * Math.max(.48, value), limit: half / (Math.cos(a) ** 4 + Math.sin(a) ** 4) ** .25 };
  });
  const atScale = (scale: number) => raw.map(r => {
    const value = Math.max(radius * .48, r.radius * scale);
    // Smooth saturation towards the square's inset, avoiding clipped straight capes.
    return value / (1 + (value / r.limit) ** 12) ** (1 / 12);
  });
  // The legacy two-sine island has exactly this area for every seed phase.
  const target = Math.PI * radius ** 2 * (1 + (.07 ** 2 + .04 ** 2) / 2);
  let lo = 0, hi = 8;
  for (let i = 0; i < 48; i++) {
    const mid = (lo + hi) / 2;
    if (radialIslandArea(atScale(mid)) < target) lo = mid; else hi = mid;
  }
  return atScale((lo + hi) / 2).map(r => Math.round(r * 1000) / 1000);
}

type ShorePoint = [number, number];

export function shoreCurve(a: number, b: number, c: number, d: number, t: number): number {
  return b + .5 * t * (c - a + t * (2 * a - 5 * b + 4 * c - d + t * (3 * (b - c) + d - a)));
}

/** A broad mainland, a low inner shore, and one long arm curling around the inlet.
 * The ring and the rocky face are stored in the brief as metric coordinates. */
export function generateShelteredBay(extent: number, seed: number): NonNullable<BriefTerrain["island"]> {
  const next = random(seed ^ 0x622acd43);
  const pick = (low: number, high: number) => low + next() * (high - low);
  const angle = pick(0, TAU), mirror = next() < .5 ? -1 : 1;
  const reach = pick(.28, .39), hook = pick(-.055, .055);
  const mouth = pick(-.035, .07), depth = pick(-.065, .055), bend = pick(-.034, .055);
  const arm = pick(-.02, .045), shoulder = pick(-.045, .07), breadth = pick(-.035, .045);
  const rough = pick(.014, .027), calm = pick(.003, .011);
  // Keep the return from the tip moving inland even when hook and bend oppose.
  const tipReturn = Math.max(.135 + bend, .079 + hook);
  const returnNorth = reach - .115;
  const flankNorth = .124;
  const innerFlank = .171 + bend;
  const outerFlank = .268 + arm;
  // Longer arms have room to taper and bow inwards, subject to the width of the neck.
  const flankRoom = outerFlank - innerFlank;
  const tipTaper = Math.min(reach - .28, flankRoom);
  const flankInset = Math.min((returnNorth - flankNorth) * (.30 + breadth), flankRoom * .32);
  // In local east/north coordinates: outer shore, tip, inner shore, then the mainland.
  const anchors: ShorePoint[] = [
    [-.10, -.38], [.055, -.37], [.16, -.29], [.20 + breadth, -.17],
    [.295 + breadth, -.073], [.30 + arm, .047], [outerFlank, .166],
    // The outer face leads into a rounded apex before the tip turns back into the inlet.
    [.235 + arm + hook * .5 - .10 * tipTaper, reach * .76],
    [.199 + hook - .27 * tipTaper, reach - .028],
    [.160 + hook, reach + .013], [.101 + hook - mouth * .22, reach - .004],
    [.060 + hook - mouth * .30, reach - .056], [.077 + hook, reach - .093],
    [tipReturn, returnNorth], [(tipReturn + innerFlank) / 2 + flankInset, (returnNorth + flankNorth) / 2],
    [innerFlank, flankNorth],
    [.146 + bend, .049], [.094 + bend * .55, depth + .022],
    [-.015, depth - .009], [-.103 + mouth * .36, depth + .005 + shoulder * .42],
    // Spread the mainland's turn into the inlet across the shoulder and the outer bank.
    [-.174 - mouth * .65 + shoulder * .25, .015 + shoulder * .8],
    [-.215 - mouth * .55, -.021 + shoulder * .68],
    [-.249 - breadth, -.098], [-.232 - breadth, -.23], [-.181, -.331],
  ];
  const samples: ShorePoint[] = [];
  const count = anchors.length;
  for (const [i, b] of anchors.entries()) {
    const a = anchors[(i + count - 1) % count]!, c = anchors[(i + 1) % count]!, d = anchors[(i + 2) % count]!;
    for (let j = 0; j < 6; j++) {
      const t = j / 6;
      const x = shoreCurve(a[0], b[0], c[0], d[0], t), y = shoreCurve(a[1], b[1], c[1], d[1], t);
      const along = i + t;
      const sheltered = Math.max(0, Math.min(1, (along - 12) / 4, (22 - along) / 2));
      // Fade the warp over the apex so it keeps the broad curve of the tip.
      const tip = Math.max(0, 1 - Math.abs(along - 9.5) / 2.5);
      const amplitude = (rough + (calm - rough) * sheltered) * (1 - .45 * tip * tip * (3 - 2 * tip));
      const warp = (offset: number) => {
        const coarse = gradientNoise(x / .124, y / .124, seed + offset);
        const fine = gradientNoise(x / .047, y / .047, seed + offset + 19);
        return amplitude * (coarse + .48 * fine);
      };
      samples.push([x + warp(81), y + warp(193)]);
    }
  }
  const cos = Math.cos(angle), sin = Math.sin(angle);
  const rotate = ([x, y]: ShorePoint): ShorePoint => [mirror * x * cos - y * sin, mirror * x * sin + y * cos];
  const rotated = samples.map(rotate);
  const inset = .5 - .048;
  const scale = extent * Math.min(1, inset / Math.max(...rotated.flatMap(([x, y]) => [Math.abs(x), Math.abs(y)])));
  const metres = (value: number) => Math.round(value * 1000) / 1000;
  const point = ([x, y]: ShorePoint): ShorePoint => [metres(x * scale), metres(y * scale)];
  const outline = rotated.map(point);
  const area = Math.abs(outline.reduce((sum, [x, y], i) => {
    const [nextX, nextY] = outline[(i + 1) % outline.length]!;
    return sum + x * nextY - y * nextX;
  }, 0)) / 2;
  return {
    center: point(rotate([-.075, -.217])),
    radius: metres(Math.sqrt(area / Math.PI)),
    outline,
    shoreWidth: metres(pick(.041, .054) * extent),
    landHeight: metres(pick(9, 13)),
    headland: {
      center: point(rotate([.177 + hook + arm * .15 - .17 * tipTaper, reach - .052])),
      radius: metres(pick(.115, .168) * extent),
      height: metres(pick(49, 66) * Math.sqrt(extent / 2048)),
    },
  };
}

/** Most of each side a shore corner is rounded over, metres. A side shorter than twice this is
 * rounded over its half, so a dense saved ring becomes one smooth curve while a few long sides
 * of an authored ring keep their straight runs. */
export const SHORE_ROUNDING = 32;
/** Spacing the rounded corners are sampled at, metres. */
const SHORE_ROUNDING_SAMPLE = 8;

/** The saved shore ring with every corner replaced by a quadratic curve (the corner as its
 * control point), so the shore turns without a kink. Shore distance, the shore ray and the
 * beach all read this ring, so they agree. The curve stays inside each corner's triangle: it
 * pulls a corner in by half `rounding` times the sine of half its turn, and a simple ring stays simple. */
export function smoothShoreRing(points: readonly (readonly [number, number])[], rounding = SHORE_ROUNDING): [number, number][] {
  const count = points.length, ring: [number, number][] = [];
  const push = (x: number, z: number): void => {
    const last = ring[ring.length - 1];
    if (!last || Math.hypot(x - last[0], z - last[1]) > 1e-9) ring.push([x, z]);
  };
  for (let i = 0; i < count; i++) {
    const before = points[(i + count - 1) % count]!, corner = points[i]!, after = points[(i + 1) % count]!;
    const lengthIn = Math.hypot(before[0] - corner[0], before[1] - corner[1]);
    const lengthOut = Math.hypot(after[0] - corner[0], after[1] - corner[1]);
    const cut = Math.min(rounding, lengthIn / 2, lengthOut / 2);
    const inX = (before[0] - corner[0]) / lengthIn, inZ = (before[1] - corner[1]) / lengthIn;
    const outX = (after[0] - corner[0]) / lengthOut, outZ = (after[1] - corner[1]) / lengthOut;
    // A straight run or a doubled point has nothing to round.
    if (!(cut > 1e-9) || Math.abs(inX * outZ - inZ * outX) < 1e-9 && inX * outX + inZ * outZ < 0) { push(corner[0], corner[1]); continue; }
    const steps = Math.max(2, Math.min(8, Math.ceil(2 * cut / SHORE_ROUNDING_SAMPLE)));
    const startX = corner[0] + inX * cut, startZ = corner[1] + inZ * cut;
    const endX = corner[0] + outX * cut, endZ = corner[1] + outZ * cut;
    for (let step = 0; step <= steps; step++) {
      const t = step / steps, a = (1 - t) * (1 - t), b = 2 * t * (1 - t), c = t * t;
      push(a * startX + b * corner[0] + c * endX, a * startZ + b * corner[1] + c * endZ);
    }
  }
  const first = ring[0], last = ring[ring.length - 1];
  if (ring.length > 1 && first && last && Math.hypot(first[0] - last[0], first[1] - last[1]) <= 1e-9) ring.pop();
  return ring;
}

/** The rounded shore ring of saved radii around a world centre (east -> north, north is -z). */
export function radialIslandRing(cx: number, cz: number, radii: readonly number[]): [number, number][] {
  return smoothShoreRing(radii.map((r, i) => [cx + r * Math.cos(i * TAU / radii.length), cz - r * Math.sin(i * TAU / radii.length)] as [number, number]));
}

interface Edge { ax: number; az: number; bx: number; bz: number; minX: number; minZ: number; maxX: number; maxZ: number }
function segmentSquared(edge: Edge, x: number, z: number): number {
  const dx = edge.bx - edge.ax, dz = edge.bz - edge.az;
  const t = Math.max(0, Math.min(1, ((x - edge.ax) * dx + (z - edge.az) * dz) / (dx * dx + dz * dz)));
  return (x - edge.ax - t * dx) ** 2 + (z - edge.az - t * dz) ** 2;
}

/** Exact signed distance to the ring (the rounded shore). Cell candidate bounds only prune
 * impossible nearest edges; they never approximate the shore or depth profile. */
export function radialIslandDistance(cx: number, cz: number, radii: readonly number[]): (x: number, z: number) => number {
  const ring = radialIslandRing(cx, cz, radii);
  return outlineDistance(ring, cx, cz, Math.max(...radii) / 16, (x, z) => insidePolygon(x, z, ring));
}

/** Most cells whose candidate edges are kept; a ring this dense wants a fine grid. */
const OUTLINE_CELL_CACHE = 32768;
/** Neighbouring edges that share one bounding box when a cell's candidates are searched. */
const OUTLINE_RUN = 8;

export function outlineDistance(points: readonly (readonly [number, number])[], cx: number, cz: number, cell: number,
  contains: (x: number, z: number) => boolean): (x: number, z: number) => number {
  const edges: Edge[] = points.map(([ax, az], i) => {
    const [bx, bz] = points[(i + 1) % points.length]!;
    return { ax, az, bx, bz, minX: Math.min(ax, bx), minZ: Math.min(az, bz), maxX: Math.max(ax, bx), maxZ: Math.max(az, bz) };
  });
  // Which side of its nearest edge a point lies on decides inside / outside without a scan of the whole ring
  // (exact for a simple ring); only a point whose nearest spot is a corner falls back to `contains`.
  const winding = points.reduce((sum, [ax, az], i) => {
    const [bx, bz] = points[(i + 1) % points.length]!;
    return sum + ax * bz - az * bx;
  }, 0) >= 0 ? 1 : -1;
  // A cell's candidates come in runs of neighbouring edges with one box each, nearest the cell first,
  // so a point far from the shore skips whole runs whose box is already farther than its best edge.
  interface Run { edges: readonly Edge[]; minX: number; minZ: number; maxX: number; maxZ: number }
  const candidates = new Map<number, { runs: readonly Run[]; inside?: boolean }>();
  return (x, z) => {
    if (!Number.isFinite(x) || !Number.isFinite(z)) return NaN;
    const gx = Math.floor((x - cx) / cell), gz = Math.floor((z - cz) / cell), key = (gx + 32768) * 65536 + (gz + 32768);
    let nearby = candidates.get(key);
    if (!nearby) {
      const minX = cx + gx * cell, minZ = cz + gz * cell, mx = minX + cell / 2, mz = minZ + cell / 2;
      let closest = edges[0]!, best = Infinity;
      for (const edge of edges) {
        const d2 = segmentSquared(edge, mx, mz);
        if (d2 < best) { closest = edge; best = d2; }
      }
      const nearest = Math.sqrt(best);
      const dx = closest.bx - closest.ax, dz = closest.bz - closest.az;
      const t = Math.max(0, Math.min(1, ((mx - closest.ax) * dx + (mz - closest.az) * dz) / (dx * dx + dz * dz)));
      const px = closest.ax + t * dx, pz = closest.az + t * dz;
      // For any fixed shore point P, squared distance to an edge minus
      // squared distance to P is a minimum of affine functions. If P wins
      // at all corners it wins throughout the cell. Keep ties and slack.
      const possibleAt = (edge: Edge, x: number, z: number) =>
        segmentSquared(edge, x, z) <= (x - px) ** 2 + (z - pz) ** 2 + 1e-6;
      const upper = nearest + cell * Math.SQRT1_2;
      const possible = edges.filter(edge => {
        const dx = Math.max(0, minX - edge.maxX, edge.minX - minX - cell);
        const dz = Math.max(0, minZ - edge.maxZ, edge.minZ - minZ - cell);
        return dx * dx + dz * dz <= upper * upper && (edge === closest ||
          possibleAt(edge, minX, minZ) || possibleAt(edge, minX + cell, minZ) ||
          possibleAt(edge, minX, minZ + cell) || possibleAt(edge, minX + cell, minZ + cell));
      });
      const runs: Run[] = [];
      for (let start = 0; start < possible.length; start += OUTLINE_RUN) {
        const part = possible.slice(start, start + OUTLINE_RUN);
        runs.push({ edges: part, minX: Math.min(...part.map(e => e.minX)), minZ: Math.min(...part.map(e => e.minZ)),
          maxX: Math.max(...part.map(e => e.maxX)), maxZ: Math.max(...part.map(e => e.maxZ)) });
      }
      const gap = (run: Run): number => Math.hypot(Math.max(0, run.minX - mx, mx - run.maxX), Math.max(0, run.minZ - mz, mz - run.maxZ));
      runs.sort((a, b) => gap(a) - gap(b));
      nearby = { runs, ...(nearest > cell * Math.SQRT1_2 ? { inside: contains(mx, mz) } : {}) };
      if (candidates.size < OUTLINE_CELL_CACHE) candidates.set(key, nearby);
    }
    let squared = Infinity, nearest: Edge | undefined;
    for (const run of nearby.runs) {
      const gapX = Math.max(0, run.minX - x, x - run.maxX), gapZ = Math.max(0, run.minZ - z, z - run.maxZ);
      if (gapX * gapX + gapZ * gapZ >= squared) continue;
      for (const edge of run.edges) {
        const edgeSquared = segmentSquared(edge, x, z);
        if (edgeSquared < squared) { squared = edgeSquared; nearest = edge; }
      }
    }
    let inside = nearby.inside;
    if (inside === undefined && nearest) {
      const dx = nearest.bx - nearest.ax, dz = nearest.bz - nearest.az;
      const along = ((x - nearest.ax) * dx + (z - nearest.az) * dz) / (dx * dx + dz * dz);
      // The interior is to the left of a counter-clockwise ring's edges (right of a clockwise one's).
      if (along > 1e-9 && along < 1 - 1e-9) {
        const side = dx * (z - nearest.az) - dz * (x - nearest.ax);
        if (Math.abs(side) > 1e-9) inside = side * winding > 0;
      }
    }
    return Math.sqrt(squared) * ((inside ?? contains(x, z)) ? 1 : -1);
  };
}
