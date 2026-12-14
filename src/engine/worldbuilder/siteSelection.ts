// Ported from Forge WebGL engine/worldbuilder/siteSelection.ts @ forge-webgl-final (04b5fb23); docs/PORT_LOG.md §2.
/**
 * Settlement site selection, L2 (World Builder plan v0.4 §13.5).
 *
 * The plan's centre is the starting point; the selector may slide it within
 * the search radius to the best local score and reports the slide. A candidate
 * centre is scored over its surroundings — the built-up core
 * (`estimateCoreRadius`), at most `CENTRE_SCORE_RADIUS`: the core itself then
 * grows over the ground (`growCore`), so a valley floor too narrow for the
 * whole disc still takes a village:
 *
 * - flatness: mean slope over the surroundings against the slope limit (the parcel slope limit
 *   by default) — steeper is excluded;
 * - water: near is good, but a centre lower than the flood margin above the
 *   nearby water's level is excluded as flood-prone, and one in water too.
 *   The level is the water surface nearest the centre (a stream falls along
 *   its course; a lake is level), and reach and margin follow the water's
 *   kind (`FLOOD_BY_KIND`): a stream floods a narrow strip, a river a plain;
 * - roads: near a road (realised spline or planned edge) is good;
 * - optional aspect: facing `preferredAspect` (e.g. a sunny side) is good;
 * - distance from the plan's centre costs a little, so intent wins ties;
 * - height intent: when the planned centre is too steep, a site near its
 *   height is preferred. A hamlet drawn on a hillside goes to a bench on that
 *   hillside, not down to the valley floor that scores best on roads and
 *   water (plan coordinates read from an image are a few per cent off).
 *
 * Protected areas and off-terrain cores are excluded. With no valid centre the
 * result says so and why — a generator stops there instead of placing a
 * village somewhere bad. Pure and deterministic. Dependency-free.
 */
import { cellCenter, distanceField, gridSpecForBounds, type Field } from "./field.ts";
import { roadSources } from "./masks.ts";
import type { WorldPoint } from "./normalize.ts";
import type { DerivedProgram } from "./program.ts";
import type { PlanSettlement } from "./recipe.ts";
import type { RegionProfile } from "./regionProfile.ts";
import { resolveRoadClass } from "./roadClass.ts";
import type { RouteContext } from "./route.ts";
import {
  cellIndex, connectedParcelArea, coreMeans, FLOOD_REACH, groundExclusion, PARCEL_SLOPE_LIMIT_DEG,
  roadApproachShare, settlementGround, type GroundExclusion,
} from "./settlementTopography.ts";

export const DEFAULT_SEARCH_RADIUS = 150;
/** Water proximity: full score within the first, none beyond the second, metres. */
const WATER_NEAR: [number, number] = [50, 400];
const ROAD_NEAR: [number, number] = [30, 300];
/** Height intent: full score within the first height difference, none beyond the second, metres. */
const HEIGHT_NEAR: [number, number] = [3, 40];
/** Share of a core that may be off terrain. */
const MAX_OFF_TERRAIN = 0.1;
/** The plan's centre is kept unless another scores this much more. */
const KEEP_PLAN_MARGIN = 0.02;
/** Built-up area per parcel when the profile has no parcel spec for its land use, m². */
const DEFAULT_PARCEL_AREA = 400;
/** Share of a settlement's area taken by streets and gaps. */
const CIRCULATION_SHARE = 0.3;
const MIN_CORE_RADIUS = 20;
/** A centre is scored over at most this radius of its surroundings, metres. */
export const CENTRE_SCORE_RADIUS = 40;
const MAX_SITE_CELLS = 256;

const WEIGHTS = { slope: 0.45, water: 0.2, road: 0.25, aspect: 0.1, height: 0.35, shift: 0.15 } as const;

export interface SiteOptions {
  /** A prepared core already accounts for its surroundings. Slide only on an exclusion. */
  preferPlanned?: boolean;
  /** Default: the settlement's `radius`, else `DEFAULT_SEARCH_RADIUS`. */
  searchRadius?: number;
  /** Default: the parcel slope limit. */
  maxSlopeDeg?: number;
  /** Height a centre must keep above nearby water, metres; default by the water's kind. */
  floodMargin?: number;
  /** Unit XZ direction the ground should face (downhill), e.g. towards the sun. */
  preferredAspect?: WorldPoint;
  /** Scoring cell, metres. Default 4 (larger on wide searches). */
  cellSize?: number;
}

export interface SiteScore {
  /** 0..1 */
  score: number;
  /** Mean slope over the core, degrees. */
  coreSlopeDeg: number;
  /** Nearest water / road, metres; null when there is none. */
  waterDistance: number | null;
  roadDistance: number | null;
}

export interface SiteResult extends Partial<SiteScore> {
  /** null: no valid site within the search radius. */
  center: WorldPoint | null;
  /** Metres from the plan's centre. */
  shift: number;
  coreRadius: number;
  /** The plan centre's score; null when the plan centre itself is excluded. */
  planScore: number | null;
  /** Why the plan's centre was not kept, or why there is no site. */
  reason?: string;
}

/**
 * Radius of the built-up core: the program's parcels (dwellings as residential
 * parcels) plus circulation, as a disc.
 */
export function estimateCoreRadius(program: Pick<DerivedProgram, "dwellings" | "lines">, profile: RegionProfile | null): number {
  const parcelArea = (landUse: string | undefined): number => {
    const spec = landUse === undefined ? undefined : profile?.parcels[landUse as keyof RegionProfile["parcels"]];
    if (!spec) return DEFAULT_PARCEL_AREA;
    return ((spec.frontage[0] + spec.frontage[1]) / 2) * ((spec.depth[0] + spec.depth[1]) / 2);
  };
  let area = program.dwellings * parcelArea("residential");
  for (const line of program.lines) area += line.count * parcelArea(profile?.roles[line.role]?.landUse);
  const gross = area / (1 - CIRCULATION_SHARE);
  return Math.max(MIN_CORE_RADIUS, Math.round(Math.sqrt(gross / Math.PI)));
}

type Exclusion = GroundExclusion;
const EXCLUSION_TEXT: Record<Exclusion, string> = {
  steep: "steeper than the limit",
  flood: "flood-prone",
  water: "in water",
  protected: "protected",
  offTerrain: "off the terrain",
};

export function selectSite(
  context: RouteContext,
  settlement: Readonly<PlanSettlement>,
  coreRadius: number,
  profile: RegionProfile | null,
  options: SiteOptions = {},
): SiteResult {
  const searchRadius = options.searchRadius ?? settlement.radius ?? DEFAULT_SEARCH_RADIUS;
  const maxSlope = options.maxSlopeDeg ?? PARCEL_SLOPE_LIMIT_DEG;
  const [cx, cz] = settlement.center;
  const scoreRadius = Math.min(coreRadius, CENTRE_SCORE_RADIUS);
  const half = searchRadius + scoreRadius;
  const spec = gridSpecForBounds(
    { min: [cx - half, cz - half], max: [cx + half, cz + half] },
    Math.max(options.cellSize ?? 4, (2 * half) / MAX_SITE_CELLS),
  );

  const ground = settlementGround(context, spec, maxSlope, options.floodMargin);
  const { heights, slopes, blocked, waterDistance } = ground;
  const window = Math.max(1, Math.round((scoreRadius * 0.886) / spec.cellSize));
  const core = coreMeans(slopes, window);
  const area = connectedParcelArea(spec, blocked);
  const roadLimit = resolveRoadClass(profile, "local").maxSlopeDeg;
  const approaches = coreMeans(roadApproachShare(ground, roadLimit), window).mean;
  const roads = roadSources(context).sources;
  const roadDistance = roads.length > 0 ? distanceField(spec, roads, ROAD_NEAR[1]) : null;

  // Scores without height intent first: it applies only when the planned centre is too steep.
  let intendedHeight: number | null = null;
  const evaluate = (index: number): { score: number; detail: SiteScore } | Exclusion => {
    const height = heights.values[index]!;
    if (Number.isNaN(height) || core.offShare[index]! > MAX_OFF_TERRAIN) return "offTerrain";
    const exclusion = groundExclusion(blocked[index]!);
    if (exclusion) return exclusion;
    const waterAt = waterDistance[index]!;
    const coreSlope = core.mean[index]!;
    if (coreSlope > maxSlope) return "steep";
    const roadAt = roadDistance ? roadDistance.values[index]! : null;
    const [x, z] = cellCenter(spec, index % spec.width, Math.floor(index / spec.width));
    const shift = Math.hypot(x - cx, z - cz) / Math.max(searchRadius, spec.cellSize);
    let total = WEIGHTS.slope * (1 - coreSlope / maxSlope)
      + WEIGHTS.water * (Number.isFinite(waterAt) ? ramp(waterAt, WATER_NEAR) : 0.5)
      + WEIGHTS.road * (roadAt !== null ? ramp(roadAt, ROAD_NEAR) : 0.5) * approaches[index]!;
    // Reward a connected patch large enough to hold the requested core.
    total += 0.15 * Math.min(1, area[index]! / (Math.PI * coreRadius ** 2));
    let weight = WEIGHTS.slope + WEIGHTS.water + WEIGHTS.road + 0.15;
    if (options.preferredAspect) {
      total += WEIGHTS.aspect * aspectScore(heights, index, options.preferredAspect);
      weight += WEIGHTS.aspect;
    }
    if (intendedHeight !== null) {
      total += WEIGHTS.height * ramp(Math.abs(height - intendedHeight), HEIGHT_NEAR);
      weight += WEIGHTS.height;
    }
    const score = Math.min(1, Math.max(0, total / weight - WEIGHTS.shift * shift));
    return {
      score,
      detail: {
        score: round(score),
        coreSlopeDeg: round(coreSlope),
        waterDistance: waterAt >= FLOOD_REACH ? null : round(waterAt),
        roadDistance: roadAt === null || roadAt >= ROAD_NEAR[1] ? null : round(roadAt),
      },
    };
  };

  const planIndex = cellIndex(spec, cx, cz);
  const planEval = evaluate(planIndex);
  if (options.preferPlanned && typeof planEval !== "string") {
    return { center: [cx, cz], shift: 0, coreRadius, planScore: round(planEval.score), ...planEval.detail };
  }
  if (planEval === "steep") intendedHeight = context.sampleHeight(cx, cz);
  const counts: Record<Exclusion, number> = { steep: 0, flood: 0, water: 0, protected: 0, offTerrain: 0 };
  let candidates = 0;
  let best: { index: number; score: number; detail: SiteScore } | null = null;
  for (let j = 0; j < spec.depth; j += 1) {
    for (let i = 0; i < spec.width; i += 1) {
      const [x, z] = cellCenter(spec, i, j);
      if (Math.hypot(x - cx, z - cz) > searchRadius) continue;
      candidates += 1;
      const index = j * spec.width + i;
      const result = evaluate(index);
      if (typeof result === "string") {
        counts[result] += 1;
        continue;
      }
      if (!best || result.score > best.score) best = { index, ...result };
    }
  }

  const planScore = typeof planEval === "string" ? null : round(planEval.score);
  if (!best) {
    const shares = (Object.keys(counts) as Exclusion[])
      .filter((key) => counts[key] > 0)
      .map((key) => `${Math.round((100 * counts[key]) / Math.max(1, candidates))}% ${EXCLUSION_TEXT[key]}`);
    return {
      center: null, shift: 0, coreRadius, planScore,
      reason: `no buildable site within ${searchRadius} m (${shares.join(", ")})`,
    };
  }
  if (typeof planEval !== "string" && planEval.score + KEEP_PLAN_MARGIN >= best.score) {
    return { center: [cx, cz], shift: 0, coreRadius, planScore, ...planEval.detail };
  }
  const center = cellCenter(spec, best.index % spec.width, Math.floor(best.index / spec.width));
  return {
    center: [round(center[0]), round(center[1])],
    shift: round(Math.hypot(center[0] - cx, center[1] - cz)),
    coreRadius,
    planScore,
    ...best.detail,
    reason: typeof planEval === "string"
      ? `the planned centre is ${EXCLUSION_TEXT[planEval]}`
      : `a nearby site scores ${round(best.score)} against the planned centre's ${planScore}`,
  };
}

function aspectScore(heights: Field, index: number, preferred: WorldPoint): number {
  const { width, depth, cellSize, values } = heights;
  const i = index % width;
  const j = Math.floor(index / width);
  const at = (a: number, b: number): number =>
    a < 0 || b < 0 || a >= width || b >= depth || Number.isNaN(values[b * width + a]!) ? values[index]! : values[b * width + a]!;
  const gx = (at(i + 1, j) - at(i - 1, j)) / (2 * cellSize);
  const gz = (at(i, j + 1) - at(i, j - 1)) / (2 * cellSize);
  const steepness = Math.hypot(gx, gz);
  if (steepness < 1e-6) return 0.5;
  // Downhill is minus the gradient; flat-ish ground counts less than a clear slope.
  const facing = (-gx * preferred[0] - gz * preferred[1]) / steepness;
  const weight = Math.min(1, (Math.atan(steepness) * (180 / Math.PI)) / 3);
  return 0.5 + 0.5 * facing * weight;
}

/** 1 up to `near[0]`, falling linearly to 0 at `near[1]`. */
function ramp(distance: number, [full, none]: [number, number]): number {
  if (distance <= full) return 1;
  if (distance >= none) return 0;
  return 1 - (distance - full) / (none - full);
}

function round(value: number): number {
  return Number(value.toFixed(3));
}
