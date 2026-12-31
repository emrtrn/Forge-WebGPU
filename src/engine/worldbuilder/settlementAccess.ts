import { inCore, type CoreShape } from "./core.ts";
import { sourceDistance } from "./field.ts";
import { waterSources, type StreetLine } from "./masks.ts";
import { landedSteps, LANDING_SHARES, landingOn, leadOf, type Landing, type Landings } from "./junctionLanding.ts";
import type { WorldPoint } from "./normalize.ts";
import type { PlanSettlement } from "./recipe.ts";
import { boundRoadProfile, designRoadProfile, type ProfileFix } from "./roadProfile.ts";
import { tightenProfileBounds } from "./roadProfileBounds.ts";
import { smoothReachableRoadProfile } from "./roadProfileSmooth.ts";
import { routeHeights } from "./roadSpline.ts";
import { circumradius, planRoute } from "./route.ts";
import type { StageInput } from "./stage.ts";
import { PARCEL_SLOPE_LIMIT_DEG, sampleLocalTopography, slopeDegrees, slopeGrade } from "./settlementTopography.ts";
import { headingFrom, JOINT_GAP, lineLength, linePart, nearestOn, type RuleLine } from "./streetRules.ts";
import type { InnerStreetRequest } from "./streets.ts";

export const MAIN_STREET_GRADE = 0.08;
export const SIDE_STREET_GRADE = 0.12;
export const MOUNTAIN_ACCESS_GRADE = 0.14;
export const CONNECTION_EARTHWORK_M = 3;
export const STREET_EARTHWORK_M = 1.5;
/** A street's heights are evened out over this length (`roadProfileSmooth.ts`), metres. */
const STREET_SMOOTH_M = 12;
const FRONTAGE_SAMPLE_M = 6;
export const ROAD_GRADE_TOLERANCE = 0.0005;
const BRANCH_ANGLES = [40, 60, 80, 100, 120, 140].flatMap(deg => [deg * Math.PI / 180, -deg * Math.PI / 180]);

export function usesHillsideAccess(input: StageInput): boolean {
  return input.preparedCores === true && (input.landform === "mountains" || input.landform === "hills" || input.landform === "valley");
}

export function settlementRoadLimitsDeg(maxSlopeDeg: number, grade: number): number {
  return Math.min(maxSlopeDeg, slopeDegrees(grade));
}

/** Select a short, usable frontage on a realised main road for the civic centre. */
export function civicFrontage(input: StageInput, settlement: PlanSettlement, core: CoreShape, lines: readonly StreetLine[]) {
  const water = waterSources(input).sources;
  const reach = Math.min(65, core.radius * 0.6);
  const nodes = new Set(input.recipe.plan.roadGraph.nodes.filter(node => node.settlement === settlement.id
    || Math.hypot(node.position[0] - settlement.center[0], node.position[1] - settlement.center[1]) < 0.1).map(node => node.id));
  const serving = new Set(input.recipe.plan.roadGraph.edges.filter(edge => nodes.has(edge.from) || nodes.has(edge.to)).map(edge => edge.id));
  let best: { point: WorldPoint; edge: string; score: number } | undefined;
  for (const line of lines) {
    if (!line.edge || !line.heights || !line.roadClass || line.roadClass === "path") continue;
    const window = FRONTAGE_SAMPLE_M * 2;
    for (let i = 1; i < line.points.length - 1; i++) {
      const point = line.points[i]!;
      const distance = Math.hypot(point[0] - core.center[0], point[1] - core.center[1]);
      if (distance > reach || !inCore(core, point)) continue;
      if (water.some(source => sourceDistance(point, source) < window)) continue;
      const before = frontageLength(line, i, -1, window);
      const after = frontageLength(line, i, 1, window);
      if (before + after < window * 1.5) continue;
      const natural = sampleLocalTopography(point, input.sampleHeight);
      if (!natural || natural.slopeDeg > PARCEL_SLOPE_LIMIT_DEG) continue;
      const own = serving.has(line.edge);
      const score = (before + after) - 0.3 * distance - natural.slopeDeg - 3 * natural.roughnessM + (own ? 8 : 0);
      if (!best || score > best.score) best = { point, edge: line.edge, score };
    }
  }
  return best;
}

/** Consecutive realised road length below the civic frontage grade limit. */
function frontageLength(line: StreetLine, from: number, direction: number, target: number): number {
  let distance = 0;
  for (let i = from + direction; i >= 0 && i < line.points.length && distance < target; i += direction) {
    const a = line.points[i - direction]!, b = line.points[i]!;
    const length = Math.hypot(b[0] - a[0], b[1] - a[1]);
    const rise = Math.abs(line.heights![i]! - line.heights![i - direction]!);
    if (rise > length * (MAIN_STREET_GRADE + ROAD_GRADE_TOLERANCE)) break;
    distance += length;
  }
  return Math.min(target, distance);
}

export interface TierConnection {
  points: WorldPoint[];
  heights: number[];
}

/** The landing at a street's end that lies on the edge of one of `lines`. */
function streetLanding(points: readonly WorldPoint[], end: 0 | 1, request: InnerStreetRequest, lines: readonly RuleLine[]): Landing | undefined {
  const at = points.at(end ? -1 : 0)!, half = request.width / 2;
  let longest: Landing | undefined;
  for (const line of lines) {
    if (!line.heights) continue;
    const hit = nearestOn(line, at, Math.max(...line.halfWidths) + JOINT_GAP);
    if (!hit || !hit.beside || Math.abs(hit.gap) > JOINT_GAP) continue;
    // The road's own grade there, read over the width of the mouth.
    const from = Math.max(0, hit.s - half), to = Math.min(lineLength(line.points), hit.s + half);
    const [low, high] = [from, to].map((s) => nearestOn(line, linePart(line.points, s, s)[0]!)!.height!) as [number, number];
    const landing = landingOn(headingFrom(points, end), hit.tangent, to > from ? (high - low) / (to - from) : 0, request.groundPast!, half);
    if (landing && landing.length > (longest?.length ?? 0)) longest = landing;
  }
  return longest;
}

/**
 * Fit and check centre-line geometry before a new street can seed more branches. With `request.groundPast` its heights
 * are smoothed, and an end on one of `lines` starts with a landing, as far as the limits leave room for it.
 */
export function checkedStreetProfile(points: readonly WorldPoint[], request: InnerStreetRequest,
  maxSlopeDeg: number, fixes: readonly ProfileFix[] = [], earthworkM = STREET_EARTHWORK_M, lines: readonly RuleLine[] = []): number[] | null {
  const sampled = routeHeights(points, request.sampleHeight);
  if (!sampled || sampled.filled) return null;
  for (let i = 1; i < points.length - 1; i++) {
    if (circumradius(points[i - 1]!, points[i]!, points[i + 1]!) + 0.02 < (request.minTurnRadius ?? 0)) return null;
  }
  const grade = slopeGrade(maxSlopeDeg), ground = sampled.values;
  const designed = designRoadProfile(points, ground, grade, fixes);
  const profile = boundRoadProfile(points, ground, designed, grade, earthworkM, fixes);
  if (!profile) return null;
  const between: { leg: number; t: number; ground: number }[] = [];
  for (let i = 1; i < points.length; i++) {
    const a = points[i - 1]!, b = points[i]!;
    const steps = Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1]) / 2);
    for (let step = 0; step <= steps; step++) {
      const t = steps ? step / steps : 0;
      const point: WorldPoint = [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
      const ground = request.sampleHeight(...point);
      if (ground === null || request.blockedAt(point)) return null;
      between.push({ leg: i, t, ground });
    }
  }
  const fits = (heights: readonly number[]) => between.every(({ leg, t, ground }) =>
    Math.abs(heights[leg - 1]! + (heights[leg]! - heights[leg - 1]!) * t - ground) <= earthworkM);
  if (request.groundPast !== undefined) {
    const last = points.length - 1, station = [0];
    for (let i = 1; i <= last; i++) station.push(station[i - 1]! + Math.hypot(points[i]![0] - points[i - 1]![0], points[i]![1] - points[i - 1]![1]));
    const level = (index: number) => fixes.find((fix) => fix.index === index)?.height;
    const landings: Landings = [level(0) === undefined ? undefined : streetLanding(points, 0, request, lines),
      level(last) === undefined ? undefined : streetLanding(points, 1, request, lines)];
    const before = leadOf(landings[0], level(0)!), after = leadOf(landings[1], level(last)!);
    for (const share of [...LANDING_SHARES, 0]) {
      const lower = ground.map((y) => y - earthworkM), upper = ground.map((y) => y + earthworkM);
      for (const { index, height } of fixes) lower[index] = upper[index] = height;
      const step = landedSteps(station, grade, landings, share);
      if (!tightenProfileBounds(lower, upper, step)) continue;
      const heights = smoothReachableRoadProfile({ station, ground, lower, upper, step, smoothM: STREET_SMOOTH_M,
        ...(before ? { before } : {}), ...(after ? { after } : {}) });
      if (fits(heights)) return heights;
    }
  }
  return fits(profile.heights) ? profile.heights : null;
}

/** Try a diagonal access spur from the realised main road to another usable level of the core, one that `accepts` takes. */
export function connectSettlementTier(input: StageInput, request: InnerStreetRequest,
  accepts: (points: readonly WorldPoint[]) => boolean = () => true): TierConnection | null {
  const core = { center: request.center, radius: request.coreRadius, ...(request.coreOutline ? { outline: request.coreOutline } : {}) };
  const nearby = request.streets.filter(line => line.heights && line.edge && line.roadClass !== "path"
    && line.points.some(point => Math.hypot(point[0] - core.center[0], point[1] - core.center[1]) < core.radius + request.spacing));
  const candidates: Array<{ start: WorldPoint; end: WorldPoint; height: number; score: number; parent: StreetLine }> = [];
  const span = Math.min(100, core.radius * 0.8);
  if (span < request.spacing * 0.8) return null;
  for (const parent of nearby) {
    for (let index = 1; index < parent.points.length; index += 3) {
      const a = parent.points[index - 1]!, b = parent.points[index]!;
      const dx = b[0] - a[0], dz = b[1] - a[1];
      const angle = Math.atan2(dz, dx);
      const height = parent.heights![index]!;
      for (const delta of BRANCH_ANGLES) {
        const heading = angle + delta;
        const x = Math.cos(heading), z = Math.sin(heading);
        // Offset perpendicular to the parent segment so its projected point
        // stays at the sample whose realised road height is pinned below.
        const edge = parent.halfWidths[index]! * Math.sign(Math.sin(delta));
        const start: WorldPoint = [b[0] - Math.sin(angle) * edge, b[1] + Math.cos(angle) * edge];
        if (!inCore(core, start) || request.blockedAt(start)) continue;
        for (const length of [span * 0.65, span * 0.8, span]) {
          const end: WorldPoint = [start[0] + x * length, start[1] + z * length];
          if (!inCore(core, end) || request.blockedAt(end)) continue;
          const topography = sampleLocalTopography(end, request.sampleHeight);
          if (!topography || topography.slopeDeg < 3 || topography.slopeDeg > PARCEL_SLOPE_LIMIT_DEG) continue;
          const rise = Math.abs(topography.elevation - height);
          if (rise < 4 || rise > length * MOUNTAIN_ACCESS_GRADE * 1.25) continue;
          const distance = Math.hypot(end[0] - request.center[0], end[1] - request.center[1]);
          candidates.push({ start, end, height, score: rise - distance * 0.025 - topography.roughnessM * 4, parent });
        }
      }
    }
  }

  const corridor = nearby.map(line => ({
    kind: "polyline" as const, points: line.points, radii: line.halfWidths,
  }));
  const attempted: WorldPoint[] = [];
  for (const candidate of candidates.sort((a, b) => b.score - a.score)) {
    if (attempted.length >= 6) break;
    if (attempted.some(end => Math.hypot(end[0] - candidate.end[0], end[1] - candidate.end[1]) < 16)) continue;
    const blockedAt = (point: WorldPoint) => {
      if (request.blockedAt(point) || Math.hypot(point[0] - core.center[0], point[1] - core.center[1]) > core.radius + 8) return true;
      const distance = Math.hypot(point[0] - candidate.start[0], point[1] - candidate.start[1]);
      return corridor.some((source, i) => !(nearby[i] === candidate.parent && distance < request.spacing * 0.65)
        && sourceDistance(point, source) < request.spacing * 0.5);
    };
    if (blockedAt(candidate.end)) continue;
    attempted.push(candidate.end);
    const limit = settlementRoadLimitsDeg(request.maxSlopeDeg,
      input.landform === "mountains" ? MOUNTAIN_ACCESS_GRADE : SIDE_STREET_GRADE);
    const route = planRoute(input, {
      from: candidate.start, to: candidate.end, maxSlopeDeg: limit, minTurnRadius: request.minTurnRadius ?? 0, halfWidth: request.width / 2,
    }, {
      preferGentle: true, keepTurnRadius: true, maxEarthworkM: CONNECTION_EARTHWORK_M,
      startHeight: candidate.height, avoidWater: true, blockedAt,
    });
    if (!route || route.waterCrossings || route.tightBends || !accepts(route.points)) continue;
    const profile = checkedStreetProfile(route.points, { ...request, blockedAt }, limit, [{ index: 0, height: candidate.height }], CONNECTION_EARTHWORK_M, [candidate.parent]);
    if (profile) return { points: route.points, heights: profile };
  }
  return null;
}
