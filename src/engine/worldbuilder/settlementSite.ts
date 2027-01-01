// PSL.1. World XZ throughout. A future road graph can supply its node positions
// instead of the stratified grid. Scoring neither lays roads nor consumes RNG.
import { briefProtectionSources, createBriefTerrain, naturalLandscape, type BriefTerrain } from "./briefTerrain.ts";
import { insidePolygon, sourceDistance, type DistanceSource } from "./field.ts";
import { oceanLandDistance } from "./island.ts";
import { briefWorldBounds, type WorldBrief } from "./worldBrief.ts";
import type { WorldPoint } from "./normalize.ts";
import { resolveRoadClass } from "./roadClass.ts";
import {
  CONTOUR_MIN_SLOPE_DEG, DEFAULT_FLOOD_MARGIN, FLOOD_REACH, PARCEL_SLOPE_LIMIT_DEG, slopeGrade, terrainGradient,
} from "./settlementTopography.ts";

type Height = (x: number, z: number) => number;
export interface SiteLandscape {
  height: Height;
  shore?: Height;
  river?: Height;
  lake?: Height;
  valley?: Height;
  /** Ground a nearby river can reach; a settlement does not grow over it. */
  floods?: (x: number, z: number) => boolean;
}

export interface SiteRequest {
  radius: number;
  core: number;
  shoreMargin: number;
  neighbours: readonly { center: WorldPoint; radius: number }[];
  roadSlopeDeg?: number;
  parcelSlopeDeg?: number;
}

const directions = Array.from({ length: 12 }, (_, i) => {
  const angle = i * Math.PI / 6;
  return [Math.cos(angle), Math.sin(angle)] as const;
});

export function scoreSettlementSite(land: SiteLandscape, center: WorldPoint, request: SiteRequest) {
  const [x, z] = center;
  const { radius, core, shoreMargin, neighbours } = request;
  const inland = land.shore?.(x, z) ?? Infinity;
  if (inland < shoreMargin) return null;
  let spacing = Infinity;
  for (const other of neighbours) {
    spacing = Math.min(spacing, Math.hypot(other.center[0] - x, other.center[1] - z) - .9 * (other.radius + radius) - 60);
  }
  if (spacing < 0) return null;
  const river = land.river?.(x, z) ?? Infinity, lake = land.lake?.(x, z) ?? Infinity;
  const water = Math.min(river, lake);
  if (water < core * .65) return null;

  const h = land.height;
  const roadGrade = slopeGrade(request.roadSlopeDeg ?? resolveRoadClass(null, "local").maxSlopeDeg);
  const parcelGrade = slopeGrade(request.parcelSlopeDeg ?? PARCEL_SLOPE_LIMIT_DEG);
  const flat = slopeGrade(CONTOUR_MIN_SLOPE_DEG);
  const slope = (a: number, b: number) => Math.hypot(...terrainGradient([a, b], h, 8)!);
  const central = slope(x, z);
  // The first equal-area ring starts about 41% of the core radius from the centre.
  // Without a smoothed pad, a good ring can surround an unusable junction.
  // Probe uninterrupted, street-sized runs through the first two lot depths.
  let approach = 0;
  const step = Math.min(16, core / 5);
  for (const [dx, dz] of directions) {
    let previous = h(x, z);
    for (let k = 1; k <= 5; k++) {
      const a = x + k * step * dx, b = z + k * step * dz;
      const next = h(a, b);
      const grade = Math.abs(next - previous) / step;
      if (grade > roadGrade || (land.shore?.(a, b) ?? Infinity) <= 10
        || (land.river?.(a, b) ?? Infinity) <= 5 || (land.lake?.(a, b) ?? Infinity) <= 5 || land.floods?.(a, b)) break;
      approach += 1 - .5 * grade / roadGrade;
      previous = next;
    }
  }
  const access = approach / (5 * directions.length);
  let suitable = 0, gentle = 0, width = 0, level = 0;
  const rim: number[] = [];
  for (const [dx, dz] of directions) {
    // Three equal-area rings. Width measures contiguous usable ground from
    // the centre, so scattered gentle patches do not masquerade as a bench.
    let continuous = true;
    for (let k = 0; k < 3; k++) {
      const r = core * Math.sqrt((k + .5) / 3);
      const a = x + r * dx, b = z + r * dz;
      const g = slope(a, b);
      level += h(a, b);
      if (g <= parcelGrade && (land.shore?.(a, b) ?? Infinity) > 10
        && (land.river?.(a, b) ?? Infinity) > 10 && (land.lake?.(a, b) ?? Infinity) > 10 && !land.floods?.(a, b)) {
        suitable++;
        if (g <= flat) gentle++;
        if (continuous) width++;
      } else continuous = false;
    }
    rim.push(h(x + (core + 175) * dx, z + (core + 175) * dz));
  }
  const count = directions.length * 3;
  level /= count;
  const delta = rim.map(y => y - level);
  const higher = delta.filter(d => d > 2).length;
  const lower = delta.filter(d => d < -2).length;
  const opposite = (sign: number) => delta.slice(0, 6).some((d, i) => sign * d > 3 && sign * delta[i + 6]! > 3);
  const floor = land.valley?.(x, z);
  const kind = river < core + 200 ? "riverbank"
    : floor === 0 ? "valleyFloor"
    : opposite(1) && opposite(-1) ? "saddle"
    : higher >= 8 ? "foot"
    : lower >= 10 ? "summit"
    : lower >= 4 ? "shoulder" : higher >= 4 ? "foot" : "plain";
  const terrain = { valleyFloor: 1, riverbank: 1, saddle: .8, shoulder: .7, foot: .6, plain: .5, summit: -1 };
  const enclosure = Math.max(0, delta.reduce((a, b) => a + b, 0) / delta.length);
  const score = 6 * access + (4 * suitable + gentle + 2 * width) / count
    - Math.min(2, central / parcelGrade) - Math.min(2, enclosure / 20)
    + .45 * terrain[kind] + .2 * Math.min(1, spacing / 300)
    + .3 * Math.max(0, 1 - Math.abs(water - core - 80) / 300)
    + .2 * Math.max(0, 1 - (inland - shoreMargin) / 300);
  return { center, score, kind, access, suitableShare: suitable / count, flatShare: gentle / count, widthM: 2 * core * width / count };
}

/** Stratified grid in world space with a seed-dependent phase. Narrow valleys
 * and compact islands need denser samples across the available strip. */
export function* settlementCandidates(half: number, margin: number, phase: WorldPoint, compact: boolean,
  floorAt?: (north: number) => WorldPoint): Generator<WorldPoint> {
  if (margin >= half) return;
  const rows = compact ? 52 : 22;
  const columns = floorAt ? 9 : rows;
  const round = (n: number) => Math.round(n * 10) / 10;
  for (let i = 0; i < rows; i++) {
    const north = round((half - margin) * ((i + phase[0]) * 2 / rows - 1));
    const [left, right] = floorAt ? floorAt(north) : [margin - half, half - margin];
    for (let j = 0; j < columns; j++) {
      const east = round(left + (right - left) * (j + phase[1]) / columns);
      yield [east, -north];
    }
  }
}

// Repeated settlement and road probes on the same water outline. Split
// long lines into runs and discard only those beyond the current minimum.
export function waterDistance(source: DistanceSource): Height {
  if (source.kind === "point" || (source.kind === "polyline" && source.radii)) return (x, z) => sourceDistance(x, z, source);
  const polygon = source.kind === "polygon" ? source.polygon : undefined;
  const points = source.kind === "polyline" ? source.points : [...source.polygon, source.polygon[0]!];
  if (points.length < 10) return (x, z) => sourceDistance(x, z, source);
  const runs: Array<{ x0: number; x1: number; z0: number; z1: number; line: DistanceSource }> = [];
  let left = Infinity, right = -Infinity, top = Infinity, bottom = -Infinity;
  for (let i = 0; i < points.length - 1; i += 8) {
    const piece = points.slice(i, i + 9);
    const xs = piece.map(p => p[0]), zs = piece.map(p => p[1]);
    const x0 = Math.min(...xs), x1 = Math.max(...xs), z0 = Math.min(...zs), z1 = Math.max(...zs);
    left = Math.min(left, x0);
    right = Math.max(right, x1);
    top = Math.min(top, z0);
    bottom = Math.max(bottom, z1);
    runs.push({ x0, x1, z0, z1, line: { kind: "polyline" as const, points: piece } });
  }
  let nearest = 0;
  return (x, z) => {
    if (polygon && x >= left && x <= right && z >= top && z <= bottom && insidePolygon(x, z, polygon)) return 0;
    const first = nearest;
    let best = sourceDistance(x, z, runs[first]!.line);
    for (let i = 0; i < runs.length; i++) {
      if (i === first) continue;
      const { x0, x1, z0, z1, line } = runs[i]!;
      const dx = Math.max(0, x0 - x, x - x1), dz = Math.max(0, z0 - z, z - z1);
      if (dx * dx + dz * dz > (best + 1e-6) ** 2) continue;
      const d = sourceDistance(x, z, line);
      if (d < best) { nearest = i; best = d; }
    }
    return best;
  };
}

/** Same unprotected macro surface for generated and authored sites. */
export function siteLandscape(brief: WorldBrief): SiteLandscape & { river: Height; lake: Height; terrain: BriefTerrain; floods: (x: number, z: number) => boolean } {
  const open = naturalLandscape(brief);
  const terrain = createBriefTerrain(open);
  const { min, max } = briefWorldBounds(open);
  const { water } = briefProtectionSources(open);
  const distance = (kind: "polyline" | "polygon") => {
    const sources = water.filter(s => s.kind === kind).map(waterDistance);
    return (x: number, z: number) => sources.reduce((d, s) => Math.min(d, s(x, z)), Infinity);
  };
  // Bucket the surface samples in course order. Equal distances must
  // choose the same upstream sample as the original full scan.
  const bin = (v: number) => Math.floor(v / FLOOD_REACH);
  const reaches = terrain.courses.map(({ points }) => {
    const tiles = new Map<number, number[]>();
    points.forEach(([x, z], index) => {
      for (let j = bin(z) - 1; j <= bin(z) + 1; j++) for (let i = bin(x) - 1; i <= bin(x) + 1; i++) {
        const key = j * 65536 + i;
        const list = tiles.get(key) ?? [];
        list.push(index);
        tiles.set(key, list);
      }
    });
    return tiles;
  });
  return {
    terrain,
    height: (x, z) => terrain.ground(Math.max(min[0], Math.min(max[0], x)), Math.max(min[1], Math.min(max[1], z))),
    ...(terrain.ocean ? { shore: (x, z) => oceanLandDistance(terrain.ocean!, x, z) } : {}),
    ...(brief.valleys.length ? { valley: (x, z) => terrain.valleyAt(x, z)!.slopeDistance } : {}),
    river: distance("polyline"), lake: distance("polygon"),
    // The rule the settlement stage applies to the planned centre: ground below the nearest river level floods.
    floods: (x, z) => terrain.courses.some(({ points, surface }, course) => {
      const nearby = reaches[course]!.get(bin(z) * 65536 + bin(x));
      if (!nearby) return false;
      let at = 0, least = FLOOD_REACH;
      for (const index of nearby) {
        const p = points[index]!, dx = p[0] - x, dz = p[1] - z;
        if (dx * dx + dz * dz > least * least + 1e-8) continue;
        const distance = Math.hypot(dx, dz);
        if (distance < least) { at = index; least = distance; }
      }
      return least < FLOOD_REACH && terrain.ground(x, z) < surface[at]! + DEFAULT_FLOOD_MARGIN;
    }),
  };
}
