// PSL.1. World XZ throughout. A future road graph can supply its node positions
// instead of the stratified grid. Scoring neither lays roads nor consumes RNG.
import { briefProtectionSources, createBriefTerrain, naturalLandscape, type BriefTerrain } from "./briefTerrain.ts";
import { sourceDistance } from "./field.ts";
import type { GeologyProfile } from "./geologyProfile.ts";
import { oceanLandDistance } from "./island.ts";
import { withBuiltCoast } from "./naturalTerrain.ts";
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

/** Same unprotected macro surface for generated and authored sites. With the geology profile a coast has its built shoreline. */
export function siteLandscape(brief: WorldBrief, profile?: GeologyProfile): SiteLandscape & { river: Height; lake: Height; terrain: BriefTerrain; floods: (x: number, z: number) => boolean } {
  const open = naturalLandscape(brief);
  const terrain = withBuiltCoast(open, createBriefTerrain(open), profile);
  const { min, max } = briefWorldBounds(open);
  const { water } = briefProtectionSources(open);
  const distance = (kind: "polyline" | "polygon") => {
    const sources = water.filter(s => s.kind === kind);
    return (x: number, z: number) => sources.reduce((d, s) => Math.min(d, sourceDistance(x, z, s)), Infinity);
  };
  // The box each river can flood: most sites lie outside it.
  const reaches = terrain.courses.map(({ points }) => {
    const xs = points.map(([x]) => x), zs = points.map(([, z]) => z);
    return [Math.min(...xs) - FLOOD_REACH, Math.min(...zs) - FLOOD_REACH, Math.max(...xs) + FLOOD_REACH, Math.max(...zs) + FLOOD_REACH] as const;
  });
  return {
    terrain,
    height: (x, z) => terrain.ground(Math.max(min[0], Math.min(max[0], x)), Math.max(min[1], Math.min(max[1], z))),
    ...(terrain.ocean ? { shore: (x, z) => oceanLandDistance(terrain.ocean!, x, z) } : {}),
    ...(brief.valleys.length ? { valley: (x, z) => terrain.valleyAt(x, z)!.slopeDistance } : {}),
    river: distance("polyline"), lake: distance("polygon"),
    // The rule the settlement stage applies to the planned centre: ground below the nearest river level floods.
    floods: (x, z) => terrain.courses.some(({ points, surface }, course) => {
      const [x0, z0, x1, z1] = reaches[course]!;
      if (x < x0 || x > x1 || z < z0 || z > z1) return false;
      let at = 0, least = Infinity;
      points.forEach(([px, pz], index) => {
        const distance = Math.hypot(px - x, pz - z);
        if (distance < least) [at, least] = [index, distance];
      });
      return least < FLOOD_REACH && terrain.ground(x, z) < surface[at]! + DEFAULT_FLOOD_MARGIN;
    }),
  };
}
