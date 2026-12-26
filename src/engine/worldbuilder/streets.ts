// Ported from Forge WebGL engine/worldbuilder/streets.ts @ forge-webgl-final (04b5fb23); docs/PORT_LOG.md §2.
/**
 * Inner streets, L3 "inside the settlement" (World Builder plan v0.4 §13.5).
 *
 * The roads through a core give it its main street; this grows the local
 * streets that let the parcel stage reach the rest of the core. Two patterns
 * for village scale, chosen from the local terrain:
 *
 * - **organic**: a branch leaves a street at right angles (± a seeded skew) and
 *   wanders a little at every step, turning away from slopes it may not climb;
 * - **contourFollow**: on sloped ground the branch follows the contour, so the
 *   street stays nearly level and the street it leaves is the link up and down
 *   the slope.
 *
 * Branches start on the edge of an existing street (roads, then streets grown
 * here, so streets branch from streets) at points `spacing` apart, nearest the
 * centre first, and grow in `STEP` legs to a length drawn from the profile's
 * block size. A branch stops at the core's edge, at water or a protected area,
 * at a slope it cannot take, or where it would run alongside another street
 * closer than `spacing` (room for a parcel depth on both). Meeting another
 * street it ends on that street's edge (a T junction, as roads do). Growth
 * stops once the core's streets offer the frontage the program needs.
 *
 * Seeded and deterministic. Pure; dependency-free.
 */
import { inCore, lengthInCore, type CoreShape } from "./core.ts";
import type { StreetLine } from "./masks.ts";
import type { WorldPoint } from "./normalize.ts";
import { mulberry32 } from "./parcels.ts";
import { regularStreets } from "./streetPatterns.ts";
import type { LocalSettlementLayout } from "./settlementLayout.ts";
import { slopeGrade, terrainGradient } from "./settlementTopography.ts";

export const INNER_STREET_PATTERNS = ["organic", "contourFollow", "grid", "radial"] as const;
export type InnerStreetPattern = (typeof INNER_STREET_PATTERNS)[number];

/** Leg length of a growing street, metres. */
export const STREET_STEP = 8;
const CONTOUR_STEP = STREET_STEP / 2;
const CONTOUR_BRANCH_SPACING = 2 * STREET_STEP;
/** Contour streets track the local elevation closely, within this grade cap. */
export const CONTOUR_STREET_MAX_SLOPE_DEG = 6;
/** Largest skew of a branch from the right angle, degrees. */
const BRANCH_SKEW = 20;
/** Largest turn per leg of an organic street, degrees. */
const WANDER = 8;
/** Turns an organic street tries, in order, when a leg is too steep, degrees. */
const SLOPE_TURNS = [15, -15, 30, -30];
/** Another street within `spacing` at less than this angle runs alongside: stop, degrees. */
const PARALLEL_ANGLE = 35;
/** A street is too close alongside another within this share of `spacing`. */
const ALONGSIDE_SHARE = 0.8;
/** Finite-difference step for the ground gradient, metres. */
const GRADIENT_STEP = 2;

export interface InnerStreetRequest {
  /** Prefix of the street ids: `<prefix>-1`, `<prefix>-2`, … */
  idPrefix: string;
  center: WorldPoint;
  coreRadius: number;
  /** The core's outline when it grew over the ground; absent: the disc of `coreRadius`. */
  coreOutline?: readonly WorldPoint[];
  /** Streets already there; branches start on them and must keep clear of them. */
  streets: readonly StreetLine[];
  width: number;
  maxSlopeDeg: number;
  minTurnRadius?: number;
  /** Limit the work done when testing capacity at this core size. */
  maxAttempts?: number;
  maxStreets?: number;
  /** Distance kept between streets running alongside each other, metres. */
  spacing: number;
  /** Length range of one street (the profile's block size), metres. */
  length: [number, number];
  layoutAt: (point: WorldPoint) => LocalSettlementLayout;
  profileStreet?: (points: WorldPoint[], pattern: InnerStreetPattern, startHeight?: number, endHeight?: number) => number[] | null;
  /** Preferred axis for organic streets near a shore. */
  organicAlignmentAt?: (point: WorldPoint) => WorldPoint | null;
  /** Street frontage (both sides) the core should offer, metres. */
  targetFrontage: number;
  seed: number;
  sampleHeight: (x: number, z: number) => number | null;
  /** True where a street may not go (water, protected areas). */
  blockedAt: (point: WorldPoint) => boolean;
}

export interface PlannedStreet {
  id: string;
  pattern: InnerStreetPattern;
  points: WorldPoint[];
  /** Engineered heights when the street is tied to a built junction. */
  heights?: number[];
  /** Ends on another street's edge. */
  joined: boolean;
}

export interface InnerStreetResult {
  streets: PlannedStreet[];
  /** Street frontage inside the core before and after, metres (both sides). */
  frontage: { before: number; after: number };
}

interface Line {
  points: WorldPoint[];
  halfWidths: number[];
  heights?: number[];
}

interface Branch {
  line: number;
  start: WorldPoint;
  /** Unit heading away from the street. */
  heading: WorldPoint;
  height?: number;
  rank: number;
}

export function growInnerStreets(request: InnerStreetRequest): InnerStreetResult {
  const layout = request.layoutAt(request.center);
  if (layout === "grid" || layout === "radial") return regularStreets(request, layout);
  if (layout === "hybrid") {
    const radius = Math.min(request.coreRadius, Math.max(request.spacing * 1.45, request.coreRadius * .48));
    const centre = growInnerStreets({
      ...request, coreRadius: radius,
      blockedAt: p => distance(p, request.center) > radius || request.blockedAt(p),
      layoutAt: p => request.layoutAt(p) === "contourFollow" ? "contourFollow" : "organic",
    });
    const network = centre.streets.map(s => ({ ...s, halfWidths: s.points.map(() => request.width / 2) }));
    const extension = regularStreets({
      ...request, streets: [...request.streets, ...network],
      maxStreets: (request.maxStreets ?? Infinity) - network.length,
    }, "grid", Math.min(radius * .6, request.spacing));
    return { streets: [...centre.streets, ...extension.streets],
      frontage: { before: centre.frontage.before, after: extension.frontage.after } };
  }
  const random = mulberry32(request.seed);
  const halfWidth = request.width / 2;
  const lines: Line[] = request.streets.map((street) => ({ ...street }));
  const before = lines.reduce((sum, line) => sum + 2 * lengthInCore(coreOf(request), line.points), 0);
  let frontage = before;

  const pool: Branch[] = [];
  const addBranches = (index: number): void => {
    pool.push(...branchesOf(index, lines[index]!, request, random));
  };
  lines.forEach((_, index) => addBranches(index));

  const streets: PlannedStreet[] = [];
  let attempts = 0;
  while (frontage < request.targetFrontage && pool.length > 0 && attempts < (request.maxAttempts ?? Infinity)
    && streets.length < (request.maxStreets ?? Infinity)) {
    attempts++;
    pool.sort((a, b) => a.rank - b.rank);
    const branch = pool.shift()!;
    const pattern = request.layoutAt(branch.start);
    if (pattern !== "organic" && pattern !== "contourFollow") continue;
    // Keep block lengths and junction bearings on the existing seeded sequence.
    random();
    // Shorter than a spacing, a street hardly reaches past the parcels of the street it leaves.
    const shortest = Math.max(request.length[0], request.spacing);
    const length = shortest + (Math.max(request.length[1], shortest) - shortest) * random();
    const grown = grow(branch, pattern, length, lines, halfWidth, request, random);
    const minimumLength = (pattern === "contourFollow" ? request.length[0] : shortest) * 0.75;
    if (!grown || polylineLength(grown.points) < minimumLength) continue;
    const points = grown.points.map(roundPoint);
    const heights = request.profileStreet?.(points, pattern, branch.height, grown.endHeight);
    if (heights === null) continue;
    const street: PlannedStreet = {
      id: `${request.idPrefix}-${streets.length + 1}`,
      pattern,
      points,
      ...(heights ? { heights } : {}),
      joined: grown.joined,
    };
    streets.push(street);
    lines.push({ points: street.points, halfWidths: street.points.map(() => halfWidth), ...(heights ? { heights } : {}) });
    // Its first half spacing lies in the parcels of the street it leaves, and so does its last when it joins one.
    const overlap = (street.joined ? 1 : 0.5) * request.spacing;
    frontage += 2 * Math.max(0, lengthInCore(coreOf(request), street.points) - overlap);
    addBranches(lines.length - 1);
  }
  return { streets, frontage: { before: round1(before), after: round1(frontage) } };
}

// ---------------------------------------------------------------- growing

/**
 * Branch points `spacing` apart along the part of a street inside the core,
 * both sides, the first a spacing from its start: a street grown here starts on
 * another, and a branch nearer that one would run alongside it.
 */
function branchesOf(index: number, line: Line, request: InnerStreetRequest, random: () => number): Branch[] {
  const branches: Branch[] = [];
  const total = polylineLength(line.points);
  const add = (s: number, contourOnly: boolean) => {
    const { point, tangent, halfWidth, height } = sampleLine(line, s);
    if (!inCore(coreOf(request), point)) return;
    for (const side of [1, -1] as const) {
      const normal: WorldPoint = [-tangent[1] * side, tangent[0] * side];
      const start: WorldPoint = [point[0] + normal[0] * halfWidth, point[1] + normal[1] * halfWidth];
      if (contourOnly && request.layoutAt(start) !== "contourFollow") continue;
      branches.push({
        line: index, start, heading: normal, ...(height === undefined ? {} : { height }),
        // Nearest the centre first; regular branches keep their seeded ordering.
        rank: distance(point, request.center) / request.coreRadius + (contourOnly ? 0.25 : random() * 0.25),
      });
    }
  };
  for (let s = request.spacing; s < total; s += request.spacing) add(s, false);
  // A winding access road may cross the contour only briefly. Probe between
  // regular branch points and keep the same clearance rules for accepted streets.
  for (let s = CONTOUR_BRANCH_SPACING; s < total - CONTOUR_STEP; s += CONTOUR_BRANCH_SPACING) {
    if (Math.abs(s - Math.round(s / request.spacing) * request.spacing) >= CONTOUR_STEP) add(s, true);
  }
  return branches;
}

function grow(
  branch: Branch,
  pattern: InnerStreetPattern,
  length: number,
  lines: readonly Line[],
  halfWidth: number,
  request: InnerStreetRequest,
  random: () => number,
): { points: WorldPoint[]; joined: boolean; endHeight?: number } | null {
  const maxGrade = slopeGrade(pattern === "contourFollow"
    ? Math.min(request.maxSlopeDeg, CONTOUR_STREET_MAX_SLOPE_DEG) : request.maxSlopeDeg);
  const staysOrganic = (point: WorldPoint) => pattern !== "organic" || request.layoutAt(point) === "organic";
  let heading = rotate(branch.heading, ((random() * 2 - 1) * BRANCH_SKEW * Math.PI) / 180);
  if (pattern === "contourFollow") {
    const contour = contourAt(branch.start, branch.heading, request.sampleHeight);
    // A contour along the parent street would run beside it: no branch here.
    if (!contour || dot(contour, branch.heading) < Math.cos((60 * Math.PI) / 180)) return null;
    heading = contour;
  }
  if (!inCore(coreOf(request), branch.start) || request.blockedAt(branch.start)) return null;
  const points: WorldPoint[] = [branch.start];
  const step = pattern === "contourFollow" ? CONTOUR_STEP : STREET_STEP;
  let travelled = 0;
  while (travelled < length) {
    const from = points[points.length - 1]!;
    const previous = heading;
    if (pattern === "organic") {
      const limit = WANDER * Math.PI / 180;
      let turn = ((random() * 2 - 1) * WANDER * Math.PI) / 180;
      const axis = request.organicAlignmentAt?.(from);
      if (axis) {
        const side = dot(axis, heading) < 0 ? -1 : 1;
        const cross = (heading[0] * axis[1] - heading[1] * axis[0]) * side;
        const along = dot(heading, axis) * side;
        turn = Math.max(-limit, Math.min(limit, turn + Math.atan2(cross, along) * 0.35));
      }
      heading = rotate(heading, turn);
    } else {
      const tangent = contourAt(from, heading, request.sampleHeight) ?? heading;
      const midpoint: WorldPoint = [from[0] + tangent[0] * step / 2, from[1] + tangent[1] * step / 2];
      heading = contourAt(midpoint, tangent, request.sampleHeight) ?? tangent;
    }

    const turns = pattern === "organic" ? [0, ...SLOPE_TURNS] : [0, 10, -10];
    let next: WorldPoint | null = null;
    for (const turn of turns) {
      const direction = rotate(heading, (turn * Math.PI) / 180);
      const candidate: WorldPoint = [from[0] + direction[0] * step, from[1] + direction[1] * step];
      if (staysOrganic(candidate) && streetLegAllowed(from, candidate, request, maxGrade, travelled > 0 ? previous : undefined)) {
        next = candidate;
        heading = direction;
        break;
      }
    }
    if (!next) break;
    let stop = false;
    for (let index = 0; index < lines.length; index += 1) {
      // The street it leaves is behind it until it is a spacing away.
      if (index === branch.line && travelled < request.spacing) continue;
      const near = nearestOnLine(lines[index]!, next);
      const gap = near.distance - near.halfWidth - halfWidth;
      if (gap <= 0) {
        // Meets it: end on its edge, a T junction.
        const away: WorldPoint = unit([from[0] - near.point[0], from[1] - near.point[1]]);
        const end: WorldPoint = [near.point[0] + away[0] * near.halfWidth, near.point[1] + away[1] * near.halfWidth];
        if (!staysOrganic(end) || !streetLegAllowed(from, end, request, maxGrade, travelled > 0 ? previous : undefined)) {
          return points.length >= 2 ? { points, joined: false } : null;
        }
        points.push(end);
        return { points, joined: true, ...(near.height === undefined ? {} : { endHeight: near.height }) };
      }
      const alongside = Math.abs(dot(heading, near.tangent)) > Math.cos((PARALLEL_ANGLE * Math.PI) / 180);
      // The endpoint's tangent also points along its imaginary continuation.
      // Beyond an endpoint there is no shared corridor to reserve.
      const beside = Math.abs(dot([next[0] - near.point[0], next[1] - near.point[1]], near.tangent)) < 0.01;
      if (alongside && beside && near.distance < request.spacing * ALONGSIDE_SHARE) stop = true;
    }
    if (stop) break;
    points.push(next);
    travelled += step;
  }
  return points.length >= 2 ? { points, joined: false } : null;
}

/** Check the natural surface through the leg, including a snapped junction. */
export function streetLegAllowed(from: WorldPoint, to: WorldPoint,
  request: Pick<InnerStreetRequest, "center" | "coreRadius" | "coreOutline" | "blockedAt" | "sampleHeight" | "minTurnRadius">,
  maxGrade: number, previous?: WorldPoint): boolean {
  const offset: WorldPoint = [to[0] - from[0], to[1] - from[1]];
  const length = distance(from, to);
  if (length < 0.01) return false;
  if (previous && request.minTurnRadius) {
    const turn = Math.acos(Math.max(-1, Math.min(1, dot(previous, unit(offset)))));
    if (length < 2 * request.minTurnRadius * Math.sin(turn / 2)) return false;
  }
  const core = coreOf(request);
  const pieces = Math.ceil(length / 2);
  let last = request.sampleHeight(...from);
  for (let i = 1; i <= pieces; i++) {
    const p: WorldPoint = [from[0] + offset[0] * i / pieces, from[1] + offset[1] * i / pieces];
    const height = request.sampleHeight(...p);
    if (last === null || height === null || Math.abs(height - last) > maxGrade * length / pieces
      || !inCore(core, p) || request.blockedAt(p)) return false;
    last = height;
  }
  return true;
}

/** Unit contour direction (across the gradient) at a point, on the side of `heading`; null on flat ground. */
function contourAt(point: WorldPoint, heading: WorldPoint, sampleHeight: InnerStreetRequest["sampleHeight"]): WorldPoint | null {
  const gradient = terrainGradient(point, sampleHeight, GRADIENT_STEP);
  if (!gradient || Math.hypot(gradient[0], gradient[1]) < 1e-4) return null;
  const contour = unit([-gradient[1], gradient[0]]);
  return dot(contour, heading) >= 0 ? contour : [-contour[0], -contour[1]];
}

// ---------------------------------------------------------------- lines

function sampleLine(line: Line, s: number): { point: WorldPoint; tangent: WorldPoint; halfWidth: number; height?: number } {
  let remaining = s;
  for (let index = 1; index < line.points.length; index += 1) {
    const a = line.points[index - 1]!;
    const b = line.points[index]!;
    const span = distance(a, b);
    if (remaining <= span || index === line.points.length - 1) {
      const t = span === 0 ? 0 : Math.min(1, remaining / span);
      return {
        point: [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t],
        tangent: unit([b[0] - a[0], b[1] - a[1]]),
        halfWidth: line.halfWidths[index - 1]! + (line.halfWidths[index]! - line.halfWidths[index - 1]!) * t,
        ...(line.heights ? { height: line.heights[index - 1]! + (line.heights[index]! - line.heights[index - 1]!) * t } : {}),
      };
    }
    remaining -= span;
  }
  return { point: line.points[0]!, tangent: [1, 0], halfWidth: line.halfWidths[0] ?? 0 };
}

function nearestOnLine(line: Line, point: WorldPoint): { point: WorldPoint; tangent: WorldPoint; halfWidth: number; distance: number; height?: number } {
  let best: { point: WorldPoint; tangent: WorldPoint; halfWidth: number; distance: number; height?: number } = {
    point: line.points[0]!, tangent: [1, 0], halfWidth: line.halfWidths[0] ?? 0, distance: Infinity,
  };
  for (let index = 1; index < line.points.length; index += 1) {
    const a = line.points[index - 1]!;
    const b = line.points[index]!;
    const dx = b[0] - a[0];
    const dz = b[1] - a[1];
    const span = dx * dx + dz * dz;
    const t = span === 0 ? 0 : Math.max(0, Math.min(1, ((point[0] - a[0]) * dx + (point[1] - a[1]) * dz) / span));
    const at: WorldPoint = [a[0] + dx * t, a[1] + dz * t];
    const gap = distance(at, point);
    if (gap < best.distance) {
      best = {
        point: at,
        tangent: unit([dx, dz]),
        halfWidth: line.halfWidths[index - 1]! + (line.halfWidths[index]! - line.halfWidths[index - 1]!) * t,
        ...(line.heights ? { height: line.heights[index - 1]! + (line.heights[index]! - line.heights[index - 1]!) * t } : {}),
        distance: gap,
      };
    }
  }
  return best;
}

/** Length of a polyline inside the circle, sampled every metre. */
function coreOf(request: Pick<InnerStreetRequest, "center" | "coreRadius" | "coreOutline">): CoreShape {
  return { center: request.center, radius: request.coreRadius, ...(request.coreOutline ? { outline: request.coreOutline } : {}) };
}

function polylineLength(points: readonly WorldPoint[]): number {
  let length = 0;
  for (let index = 1; index < points.length; index += 1) length += distance(points[index - 1]!, points[index]!);
  return length;
}

function rotate([x, z]: WorldPoint, angle: number): WorldPoint {
  const cos = Math.cos(angle);
  const sin = Math.sin(angle);
  return [x * cos - z * sin, x * sin + z * cos];
}

function unit([x, z]: WorldPoint): WorldPoint {
  const length = Math.hypot(x, z) || 1;
  return [x / length, z / length];
}

function dot(a: WorldPoint, b: WorldPoint): number {
  return a[0] * b[0] + a[1] * b[1];
}

function distance(a: WorldPoint, b: WorldPoint): number {
  return Math.hypot(b[0] - a[0], b[1] - a[1]);
}

function roundPoint([x, z]: WorldPoint): WorldPoint {
  return [Number(x.toFixed(3)), Number(z.toFixed(3))];
}

function round1(value: number): number {
  return Math.round(value * 10) / 10;
}
