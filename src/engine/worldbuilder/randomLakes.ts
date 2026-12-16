import { basinLake } from "./lakeBasin.ts";
import { lakeOutline, LAKE_SURFACE_DEPTH, LAKE_TRANSITION } from "./briefTerrain.ts";
import { lakeBedDistance } from "../terrain/lakeBed.ts";
import type { WorldPoint } from "./normalize.ts";

export interface RandomLake {
  centre: WorldPoint;
  radius: number;
  polygon: WorldPoint[];
  outline: WorldPoint[];
  surfaceDepth: number;
}

const area = (radius: number): number => Math.PI * radius * radius;

export function lakeDistance(lake: RandomLake, x: number, z: number, reach: number): number {
  const bound = Math.hypot(x - lake.centre[0], z - lake.centre[1]) - lake.radius;
  return bound > reach ? -bound : lakeBedDistance(lake.outline, x, z);
}

export function naturalLake(
  start: WorldPoint, radius: number, minRadius: number, cell: number,
  ground: (x: number, z: number) => number, closed: (x: number, z: number) => boolean,
  saved: (point: WorldPoint) => WorldPoint, span: number,
): RandomLake | null {
  const leastArea = area(0.35 * minRadius);
  for (const scale of [1, 0.6, 0.35]) {
    const basin = basinLake({ start, cell, area: area(radius) * scale, leastArea, leastDepth: 1.5, span, ground, closed });
    if (!basin) return null;
    const lake = planLake(basin.polygon, ground, saved);
    if (lake.surfaceDepth <= Math.min(1.5, basin.depth - 0.2)) return lake;
  }
  return null;
}

export function roundLake(centre: WorldPoint, radius: number, next: () => number): WorldPoint[] {
  const phase = next() * Math.PI * 2;
  const lobes = 2 + Math.floor(next() * 3);
  const detailPhase = next() * Math.PI * 2;
  const detail = lobes + 2 + Math.floor(next() * 2);
  return Array.from({ length: 16 }, (_, k): WorldPoint => {
    const angle = (k / 16) * Math.PI * 2;
    const r = radius * (1 + 0.14 * Math.sin(lobes * angle + phase)
      + 0.06 * Math.sin(detail * angle + detailPhase) + 0.08 * (next() - 0.5));
    return [centre[0] + r * Math.cos(angle), centre[1] + r * Math.sin(angle)];
  });
}

export function planLake(
  polygon: WorldPoint[], ground: (x: number, z: number) => number, saved: (point: WorldPoint) => WorldPoint,
): RandomLake {
  const outline = lakeOutline(polygon.map(saved));
  const xs = outline.map(p => p[0]), zs = outline.map(p => p[1]);
  const centre: WorldPoint = [(Math.min(...xs) + Math.max(...xs)) / 2, (Math.min(...zs) + Math.max(...zs)) / 2];
  const radius = Math.max(...outline.map(([x, z]) => Math.hypot(x - centre[0], z - centre[1])));
  let ring = Infinity, lowest = Infinity;
  // Match the terrain's level samples, then check the ground between them.
  for (const [i, [x, z]] of outline.entries()) {
    const [bx, bz] = outline[(i + 1) % outline.length]!;
    const len = Math.hypot(bx - x, bz - z);
    const steps = Math.ceil(len / 4) * 4;
    const nx = (bz - z) / len, nz = (x - bx) / len;
    for (let k = 0; k < steps; k++) {
      const px = x + (bx - x) * k / steps, pz = z + (bz - z) * k / steps;
      const h = ground(px, pz);
      lowest = Math.min(lowest, h);
      if (k % 4 === 0) {
        const out = Math.hypot(px - centre[0], pz - centre[1]) || 1;
        for (const r of [0, LAKE_TRANSITION / 2, LAKE_TRANSITION]) {
          ring = Math.min(ring, ground(px + (px - centre[0]) / out * r, pz + (pz - centre[1]) / out * r));
        }
      }
      for (let r = 1; r <= LAKE_TRANSITION; r++) {
        const a = px + nx * r, b = pz + nz * r;
        const outside = ground(a, b);
        if (outside < lowest && lakeBedDistance(outline, a, b) <= 0) lowest = outside;
      }
    }
  }
  const surfaceDepth = Math.max(LAKE_SURFACE_DEPTH, Math.ceil((ring - lowest + 0.22) * 100) / 100);
  return { centre, radius, polygon, outline, surfaceDepth };
}

// Follow the incoming leg through the rounded shore, leaving a short run in water.
export function lakeMouth(line: readonly WorldPoint[], lake: RandomLake): WorldPoint[] | null {
  for (let i = 0; i < line.length - 1; i++) {
    const a = line[i]!;
    const b = line[i + 1]!;
    const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
    const steps = Math.ceil(len);
    const at = (t: number): WorldPoint => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
    for (let k = 1; k <= steps; k++) {
      if (lakeDistance(lake, ...at(k / steps), 3) < 2) continue;
      let low = (k - 1) / steps, high = k / steps;
      for (let j = 0; j < 12; j++) {
        const mid = (low + high) / 2;
        if (lakeDistance(lake, ...at(mid), 3) < 2) low = mid; else high = mid;
      }
      const end = at(high);
      let keep = i;
      while (keep >= 0 && Math.hypot(line[keep]![0] - end[0], line[keep]![1] - end[1]) < 8) keep--;
      if (keep < 0) return null;
      const last = line[keep]!, before = line[keep - 1];
      if (before) {
        const dx = last[0] - before[0], dz = last[1] - before[1];
        const ex = end[0] - last[0], ez = end[1] - last[1];
        if (dx * ex + dz * ez < 0.34 * Math.hypot(dx, dz) * Math.hypot(ex, ez)) return null;
      }
      return [...line.slice(0, keep + 1), end];
    }
  }
  return null;
}
