// Ported from Forge WebGL engine/worldbuilder/islandShape.ts @ forge-webgl-final (04b5fb23); docs/PORT_LOG.md §2.
import { gradientNoise } from "./noise.ts";
import type { BriefTerrain } from "./worldBrief.ts";

export const ISLAND_FORMS = ["varied", "shelteredBay"] as const;
export type IslandForm = (typeof ISLAND_FORMS)[number];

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

/** Only new random briefs call this. Explicit radii freeze the generated shape. */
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

function shoreCurve(a: number, b: number, c: number, d: number, t: number): number {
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

interface Edge { ax: number; az: number; bx: number; bz: number; minX: number; minZ: number; maxX: number; maxZ: number }
function segmentSquared(edge: Edge, x: number, z: number): number {
  const dx = edge.bx - edge.ax, dz = edge.bz - edge.az;
  const t = Math.max(0, Math.min(1, ((x - edge.ax) * dx + (z - edge.az) * dz) / (dx * dx + dz * dz)));
  return (x - edge.ax - t * dx) ** 2 + (z - edge.az - t * dz) ** 2;
}

/** Exact signed distance to the saved polygon. Cell candidate bounds only prune
 * impossible nearest edges; they never approximate the shore or depth profile. */
export function radialIslandDistance(cx: number, cz: number, radii: readonly number[]): (x: number, z: number) => number {
  const points = radii.map((r, i) => [cx + r * Math.cos(i * TAU / radii.length), cz - r * Math.sin(i * TAU / radii.length)] as const);
  return outlineDistance(points, cx, cz, Math.max(...radii) / 12, (x, z) =>
    Math.hypot(x - cx, z - cz) <= radialIslandRadius(radii, Math.atan2(cz - z, x - cx)));
}

export function outlineDistance(points: readonly (readonly [number, number])[], cx: number, cz: number, cell: number,
  contains: (x: number, z: number) => boolean): (x: number, z: number) => number {
  const edges: Edge[] = points.map(([ax, az], i) => {
    const [bx, bz] = points[(i + 1) % points.length]!;
    return { ax, az, bx, bz, minX: Math.min(ax, bx), minZ: Math.min(az, bz), maxX: Math.max(ax, bx), maxZ: Math.max(az, bz) };
  });
  const candidates = new Map<string, { edges: readonly Edge[]; inside?: boolean }>();
  return (x, z) => {
    if (!Number.isFinite(x) || !Number.isFinite(z)) return NaN;
    const gx = Math.floor((x - cx) / cell), gz = Math.floor((z - cz) / cell), key = `${gx}_${gz}`;
    let nearby = candidates.get(key);
    if (!nearby) {
      const minX = cx + gx * cell, minZ = cz + gz * cell, mx = minX + cell / 2, mz = minZ + cell / 2;
      const nearest = Math.sqrt(Math.min(...edges.map(edge => segmentSquared(edge, mx, mz))));
      const upper = nearest + cell * Math.SQRT1_2;
      const possible = edges.filter(edge => {
        const dx = Math.max(0, minX - edge.maxX, edge.minX - minX - cell);
        const dz = Math.max(0, minZ - edge.maxZ, edge.minZ - minZ - cell);
        return dx * dx + dz * dz <= upper * upper;
      });
      nearby = { edges: possible, ...(nearest > cell * Math.SQRT1_2 ? { inside: contains(mx, mz) } : {}) };
      if (candidates.size < 4096) candidates.set(key, nearby);
    }
    let squared = Infinity;
    for (const edge of nearby.edges) squared = Math.min(squared, segmentSquared(edge, x, z));
    const inside = nearby.inside ?? contains(x, z);
    return Math.sqrt(squared) * (inside ? 1 : -1);
  };
}
