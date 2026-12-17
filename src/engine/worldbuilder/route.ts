// Ported from Forge WebGL engine/worldbuilder/route.ts @ forge-webgl-final (04b5fb23); docs/PORT_LOG.md §2.
/**
 * Road route solver (World Builder plan v0.4 T14, §13.5 L3).
 *
 * The plan's line wins when it works: the straight line, or the edge's guide
 * polyline, is used as drawn when every ~10 m leg stays within the class's
 * `maxSlopeDeg` and it neither enters water nor a protected area. Only when it
 * breaks one of those does the terrain take over: an A* over a cost grid
 * around the line (16-neighbour moves, so bends are not limited to 45°):
 *
 * - directional grade cost — gentle below `maxSlopeDeg`, sharply rising above
 *   it, so a climb becomes a traverse or a serpentine;
 * - river water and its carved bank (`BRIDGE_BANK_REACH`) cost `WATER_COST`×
 *   per metre, so a road crosses square instead of running along the bank (a
 *   crossing stays possible: the roads stage bridges it), protected areas, lakes with `LAKE_ROAD_CLEARANCE`
 *   around them and off-terrain cells are walls;
 * - with a guide, cost grows with distance from it, so the corridor the plan
 *   drew is kept where the terrain allows.
 *
 * On a slope steeper than the limit the cheapest cell path zigzags a cell
 * wide, and simplifying it leaves the straight climb. When the first solve
 * still climbs too steeply, a second A* that knows its heading (cell × 16
 * directions) pays for every turn by its angle, so it climbs in long
 * traverses joined by hairpins: a serpentine. It costs 16× the states, so it
 * runs only then, on a grid of at most `MAX_HEADING_CELLS`.
 *
 * The cell path is simplified (Douglas-Peucker), corner-cut (Chaikin) unless
 * that would clip a protected area, and resampled evenly. Every route — direct
 * or solved — is then checked against the limits and reported: steepest leg,
 * bends tighter than `minTurnRadius`, water crossings. The solver never
 * silently hides a violation it could not avoid.
 *
 * Pure and deterministic; works on `field.ts` grids. Dependency-free.
 */
import { bandMask, cellCenter, distanceField, gridSpecForBounds, heightField, maskOr, sourceDistance, type DistanceSource, type Field, type GridSpec } from "./field.ts";
import { boundRoadProfile, designRoadProfile } from "./roadProfile.ts";
import { findCurvedRoute } from "./curvedRoute.ts";
import { roadEdgeBand } from "./roadNetwork.ts";
import { polygonHitsCorridor } from "./streetCorridor.ts";
import { MinHeap } from "./routeQueue.ts";
import { BRIDGE_BANK_REACH } from "./bridges.ts";
import { oceanMask, protectedMask, waterSources, type MaskInput } from "./masks.ts";
import type { WorldPoint } from "./normalize.ts";

/** Longest leg between two route points, metres. */
export const ROUTE_SPACING = 10;
/** The terrain spline point limit (`validateLandscapeSplines`). */
export const MAX_ROUTE_POINTS = 256;

/** Default solver cell, metres. */
export const ROUTE_CELL_SIZE = 4;
/** Solver grids grow their cells rather than exceed this many. */
const MAX_SOLVER_CELLS = 250_000;
/** Room around the line for detours: at least this, metres … */
const MIN_CORRIDOR_MARGIN = 60;
/** … or this share of the line's length. */
const CORRIDOR_MARGIN_SHARE = 0.35;
/** Beyond this distance from the guide the guide penalty is at its full weight, metres. */
export const GUIDE_CORRIDOR = 40;
const GUIDE_WEIGHT = 0.5;
/** The heading-aware solve keeps its grid (cells × 16 headings) within this many cells. */
const MAX_HEADING_CELLS = 60_000;
/** A turn costs this many `minTurnRadius` lengths per radian (at least `MIN_TURN_LENGTH` metres per radian). */
const TURN_WEIGHT = 1;
const MIN_TURN_LENGTH = 6;
/**
 * The heading-aware solve aims its traverses at this share of the slope
 * limit: a hairpin's chord climbs steeper than the legs it joins.
 */
const SERPENTINE_GRADE_SHARE = 0.85;
/** Cost per metre above the slope limit, per unit of overshoot ratio. */
const STEEP_COST = 20;
export const WATER_COST = 8;
/** Roads keep this far from a lake's shore: past the ring its bed eases back over (16 m, `LAKE_TRANSITION`). */
export const LAKE_ROAD_CLEARANCE = 20;

export interface RouteContext extends MaskInput {
  readonly lakes?: readonly { polygon: readonly WorldPoint[]; transition: number }[];
  readonly sampleHeight: (x: number, z: number) => number | null;
}

export interface RouteRequest {
  from: WorldPoint;
  to: WorldPoint;
  /** Corridor hint between `from` and `to`. */
  guide?: readonly WorldPoint[];
  maxSlopeDeg: number;
  minTurnRadius: number;
  /** Half the road's width: water closer than this to the centre line counts as crossed. Default 0. */
  halfWidth?: number;
}

export interface RouteOptions {
  /** Test the network guide first. Its finished profile decides whether to detour. */
  followPlan?: boolean;
  /** A failed junction or deck profile needs a new line even on gentle ground. */
  retry?: boolean;
  /** Solver cell size, metres. Default `ROUTE_CELL_SIZE`. */
  cellSize?: number;
  /** Prefer the heading-aware path when a direct approach needs earthwork or tighter turns. */
  preferGentle?: boolean;
  /** Search tangent arcs of at least the road class's turn radius. */
  keepTurnRadius?: boolean;
  maxEarthworkM?: number;
  /** Fixed junction height for a branch that starts on a realised road. */
  startHeight?: number;
  /** Extra obstacles for settlement connections. */
  blockedAt?: (point: WorldPoint) => boolean;
  avoidWater?: boolean;
  /** Minimum sideways room for a retry, metres. */
  margin?: number;
}

/** `direct`: the plan's line; `solved`: the terrain route; `fallback`: the plan's line because no route was found. */
export type RouteMethod = "direct" | "solved" | "fallback";

export interface RouteCheck {
  /** Steepest leg, degrees; null when no leg has terrain under both ends. */
  maxGradeDeg: number | null;
  /** Legs steeper than `maxSlopeDeg`. */
  steepLegs: number;
  /** Tightest bend radius through three consecutive points; null on a straight route. */
  tightestRadius: number | null;
  /** Bends tighter than `minTurnRadius`. */
  tightBends: number;
  /** Separate stretches of the route in water. */
  waterCrossings: number;
  /** Samples of the route inside a protected area. */
  protectedHits: number;
}

export interface RouteResult extends RouteCheck {
  method: RouteMethod;
  /** From `from` to `to`, sampled along the route or tangent arcs. */
  points: WorldPoint[];
  /** Why the direct line was not used (or, for `fallback`, also why solving failed). */
  reason?: string;
}

/** Null when the route has zero length. */
export function planRoute(context: RouteContext, request: RouteRequest, options: RouteOptions = {}): RouteResult | null {
  const control = [request.from, ...(request.guide ?? []), request.to];
  const direct = resampleKeepingVertices(control);
  if (direct.length < 2) return null;

  const grid = obstacleGrid(context, control, options.cellSize ?? ROUTE_CELL_SIZE, request.halfWidth ?? 0, options);
  const directCheck = checkRoute(direct, request, context.sampleHeight, grid);
  const problems = describe(directCheck, request);
  if (options.followPlan && !directCheck.protectedHits) {
    if (!directCheck.tightBends) return { method: "direct", points: direct, ...directCheck };
    // Remove short kinks locally before searching for a different corridor.
    let points = resampleEvenly(control);
    for (let pass = 0; pass < 32; pass++) {
      const checked = checkRoute(points, request, context.sampleHeight, grid);
      if (checked.protectedHits) break;
      if (!checked.tightBends && (checked.tightestRadius ?? Infinity) >= request.minTurnRadius * 1.01) {
        return { method: "solved", points, ...checked, reason: "has tight turns" };
      }
      points = points.map((p, i) => {
        const a = points[i - 1], b = points[i + 1];
        if (!a || !b) return p;
        return lerp(p, lerp(a, b, 0.5), 0.45);
      });
    }
    return { method: "direct", points: direct, ...directCheck };
  }
  if (options.retry && !problems.length) problems.push("needs a different approach");
  if ((options.preferGentle || options.keepTurnRadius) && directCheck.tightBends) problems.push("has tight turns");
  if (problems.length === 0) return { method: "direct", points: direct, ...directCheck };
  const reason = problems.join(", ");
  if (options.keepTurnRadius && request.minTurnRadius > 0) {
    const heights = heightField(grid.spec, context.sampleHeight);
    const curveFits = (points: WorldPoint[]): boolean => {
      const checked = checkRoute(points, request, context.sampleHeight, grid);
      if (checked.tightBends || checked.protectedHits || (options.avoidWater && checked.waterCrossings)) return false;
      if (options.maxEarthworkM === undefined) return true;
      const ground: number[] = [];
      for (const point of points) {
        const height = context.sampleHeight(...point);
        if (height === null) return false;
        ground.push(height);
      }
      const grade = Math.tan(request.maxSlopeDeg * Math.PI / 180);
      const fixes = options.startHeight === undefined ? [] : [{ index: 0, height: options.startHeight }];
      const profile = designRoadProfile(points, ground, grade, fixes);
      return boundRoadProfile(points, ground, profile, grade, options.maxEarthworkM, fixes) !== null;
    };
    const turnRequest = { ...request, ...(options.maxEarthworkM === undefined ? {} : { maxEarthworkM: options.maxEarthworkM }) };
    if (options.retry && request.guide?.length) {
      grid.guide = distanceField(grid.spec, [{ kind: "polyline", points: control }], GUIDE_CORRIDOR);
    }
    const forward = findCurvedRoute(grid, heights, turnRequest, curveFits);
    const backward = forward ? null : findCurvedRoute(grid, heights, {
      ...turnRequest, from: request.to, to: request.from,
    }, points => curveFits([...points].reverse()));
    const curved = forward ?? backward?.reverse();
    if (curved) return { method: "solved", points: curved, ...checkRoute(curved, request, context.sampleHeight, grid), reason };
  }

  const solveOn = (target: ObstacleGrid, headings: boolean): { points: WorldPoint[]; check: RouteCheck } | null => {
    const heights = heightField(target.spec, context.sampleHeight);
    const guide = request.guide && request.guide.length > 0
      ? distanceField(target.spec, [{ kind: "polyline", points: control }], GUIDE_CORRIDOR)
      : null;
    const cells = headings ? solveWithHeading(target, heights, guide, request) : solve(target, heights, guide, request);
    if (!cells) return null;
    const points = smoothPath(cells, target, request, context.sampleHeight, options.preferGentle);
    return { points, check: checkRoute(points, request, context.sampleHeight, target) };
  };
  let best = solveOn(grid, false);
  if (options.preferGentle || (best && best.check.steepLegs > 0)) {
    const cells = grid.spec.width * grid.spec.depth;
    const coarse = cells > MAX_HEADING_CELLS
      ? obstacleGrid(context, control, grid.spec.cellSize * Math.sqrt(cells / MAX_HEADING_CELLS), request.halfWidth ?? 0, options)
      : grid;
    const serpentine = solveOn(coarse, true);
    const score = options.preferGentle ? practicalRank : rank;
    if (serpentine && (!best || score(serpentine.check) < score(best.check))) best = serpentine;
    if (options.preferGentle && best && practicalRank(directCheck) < practicalRank(best.check)) {
      return { method: "fallback", points: direct, reason: `${reason}; alternate paths score worse`, ...directCheck };
    }
  }
  if (!best) {
    return { method: "fallback", points: direct, reason: `${reason}; no route within the corridor`, ...directCheck };
  }
  return { method: "solved", points: best.points, reason, ...best.check };
}

/** Lower is better: fewer steep legs, then a gentler steepest leg. */
function rank(check: RouteCheck): number {
  return check.steepLegs * 1000 + (check.maxGradeDeg ?? 0);
}

function practicalRank(check: RouteCheck): number {
  return check.protectedHits * 1e8 + check.waterCrossings * 1e5
    + check.steepLegs * 10 + check.tightBends * 10 + (check.maxGradeDeg ?? 0);
}

function describe(check: RouteCheck, request: RouteRequest): string[] {
  const problems: string[] = [];
  if (check.steepLegs > 0) problems.push(`climbs ${round1(check.maxGradeDeg!)}° (limit ${request.maxSlopeDeg}°)`);
  if (check.waterCrossings > 0) problems.push("crosses water");
  if (check.protectedHits > 0) problems.push("enters a protected area");
  return problems;
}

// ---------------------------------------------------------------- obstacles

interface ObstacleGrid {
  spec: GridSpec;
  /** 1 in water. */
  water: Field;
  /** 1 in a protected area. */
  blocked: Field;
  guarded: Field;
  guide?: Field;
  hitsWall: (points: readonly WorldPoint[]) => boolean;
}

function obstacleGrid(context: RouteContext, control: readonly WorldPoint[], cellSize: number, halfWidth: number, options: RouteOptions): ObstacleGrid {
  let minX = Infinity;
  let minZ = Infinity;
  let maxX = -Infinity;
  let maxZ = -Infinity;
  for (const [x, z] of control) {
    minX = Math.min(minX, x);
    maxX = Math.max(maxX, x);
    minZ = Math.min(minZ, z);
    maxZ = Math.max(maxZ, z);
  }
  const margin = Math.max(options.margin ?? MIN_CORRIDOR_MARGIN, CORRIDOR_MARGIN_SHARE * Math.hypot(maxX - minX, maxZ - minZ));
  const bounds = { min: [minX - margin, minZ - margin] as WorldPoint, max: [maxX + margin, maxZ + margin] as WorldPoint };
  const area = (bounds.max[0] - bounds.min[0]) * (bounds.max[1] - bounds.min[1]);
  const spec = gridSpecForBounds(bounds, Math.max(cellSize, Math.sqrt(area / MAX_SOLVER_CELLS)));
  const walls = routeWalls(context, control);
  const sources: DistanceSource[] = waterSources(context, { riverMargin: BRIDGE_BANK_REACH }).sources.filter(s => s.kind !== "polygon");
  sources.push(...walls.lakes.map(l => l.source));
  const water = maskOr(bandMask(distanceField(spec, sources, halfWidth + spec.cellSize), { max: halfWidth }), oceanMask(spec, context, halfWidth));
  const guarded = maskOr(oceanMask(spec, context, LAKE_ROAD_CLEARANCE + halfWidth), protectedMask(spec, context).field);
  if (options.avoidWater || options.blockedAt) {
    for (let j = 0; j < spec.depth; j++) for (let i = 0; i < spec.width; i++) {
      const index = j * spec.width + i;
      if ((options.avoidWater && water.values[index]! >= 0.5)
        || options.blockedAt?.(cellCenter(spec, i, j))) guarded.values[index] = 1;
    }
  }
  let blocked = guarded;
  for (const { source, clearance, exits, clearanceAt } of walls.lakes) {
    const field = distanceField(spec, [source], clearance + spec.cellSize);
    const bank = bandMask(field, { max: clearance });
    if (exits.length) {
      for (let j = 0; j < spec.depth; j++) for (let i = 0; i < spec.width; i++) {
        const index = j * spec.width + i;
        if (bank.values[index] && field.values[index]! >= clearanceAt(cellCenter(spec, i, j))) bank.values[index] = 0;
      }
    }
    blocked = maskOr(blocked, bank);
  }
  if (walls.inBand) {
    if (blocked === guarded) blocked = { ...guarded, values: guarded.values.slice() };
    for (let j = 0; j < spec.depth; j++) for (let i = 0; i < spec.width; i++) {
      if (walls.inBand(cellCenter(spec, i, j))) blocked.values[j * spec.width + i] = 1;
    }
  }
  return { spec, water, blocked, guarded, hitsWall: walls.hitsWall };
}

export function roadBounds({ terrains }: MaskInput): { min: WorldPoint; max: WorldPoint } {
  const min: WorldPoint = [Infinity, Infinity], max: WorldPoint = [-Infinity, -Infinity];
  for (const terrain of terrains) for (const axis of [0, 1] as const) {
    min[axis] = Math.min(min[axis], terrain.min[axis]);
    max[axis] = Math.max(max[axis], terrain.max[axis]);
  }
  return { min, max };
}

/** The same walls apply to the search, smoothing, and the finished bridge chords. */
export function routeWalls(context: RouteContext, control: readonly WorldPoint[], trailClearance?: number) {
  const bounds = roadBounds(context);
  const { min, max } = bounds, band = roadEdgeBand(bounds);
  const outside = ([x, z]: WorldPoint) => x < min[0] + band || z < min[1] + band || x > max[0] - band || z > max[1] - band;
  const inBand = trailClearance === undefined && control.some(outside) ? null : outside;
  const shores = context.lakes ?? context.recipe.plan.water.flatMap(w => w.polygon ? [{ polygon: w.polygon, transition: 0 }] : []);
  const lakes = shores.map(({ polygon, transition }) => {
    const source = { kind: "polygon", polygon } as const;
    const clearance = trailClearance ?? Math.max(LAKE_ROAD_CLEARANCE, transition + 4);
    // Ease out of the strip near an authored end. Keep the full bank elsewhere.
    const exits = (trailClearance === undefined ? [control[0]!, control.at(-1)!] : []).flatMap(end => {
      const gap = sourceDistance(end, source);
      return gap < clearance ? [{ end, gap }] : [];
    });
    const clearanceAt = (point: WorldPoint) => exits.reduce((limit, { end, gap }) =>
      Math.min(limit, gap + Math.max(0, distance(point, end) - ROUTE_SPACING) / 2), clearance);
    const hits = (points: readonly WorldPoint[]) => {
      if (!exits.length) return polygonHitsCorridor(polygon, [{ points, halfWidths: points.map(() => clearance) }]);
      for (let i = 1; i < points.length; i++) {
        const a = points[i - 1]!, b = points[i]!;
        const reach = Math.min(clearanceAt(a), clearanceAt(b));
        if (polygonHitsCorridor(polygon, [{ points: [a, b], halfWidths: [reach, reach] }])) return true;
      }
      return false;
    };
    return { source, clearance, exits, clearanceAt, hits };
  });
  const hitsWall = (points: readonly WorldPoint[]) => !!(inBand && points.some(inBand)) || lakes.some(lake => lake.hits(points));
  return { inBand, lakes, hitsWall };
}

function cellIndex(spec: GridSpec, x: number, z: number): number {
  const i = Math.floor((x - spec.origin[0]) / spec.cellSize);
  const j = Math.floor((z - spec.origin[1]) / spec.cellSize);
  return i < 0 || j < 0 || i >= spec.width || j >= spec.depth ? -1 : j * spec.width + i;
}

// ---------------------------------------------------------------- check

/** Limits of a route as built: ~10 m legs on the terrain, sampled every half cell for water and protection. */
function checkRoute(
  points: readonly WorldPoint[],
  limits: Pick<RouteRequest, "maxSlopeDeg" | "minTurnRadius">,
  sampleHeight: RouteContext["sampleHeight"],
  grid: ObstacleGrid,
): RouteCheck {
  let maxGradeDeg: number | null = null;
  let steepLegs = 0;
  const heights = points.map(([x, z]) => sampleHeight(x, z));
  for (let index = 1; index < points.length; index += 1) {
    const h0 = heights[index - 1];
    const h1 = heights[index];
    const length = distance(points[index - 1]!, points[index]!);
    if (h0 === null || h0 === undefined || h1 === null || h1 === undefined || length === 0) continue;
    const grade = Math.atan(Math.abs(h1 - h0) / length) * (180 / Math.PI);
    maxGradeDeg = Math.max(maxGradeDeg ?? 0, grade);
    if (grade > limits.maxSlopeDeg + 1e-6) steepLegs += 1;
  }

  let tightestRadius: number | null = null;
  let tightBends = 0;
  for (let index = 1; index + 1 < points.length; index += 1) {
    const radius = circumradius(points[index - 1]!, points[index]!, points[index + 1]!);
    if (!Number.isFinite(radius)) continue;
    tightestRadius = Math.min(tightestRadius ?? Infinity, radius);
    if (radius < limits.minTurnRadius - 1e-6) tightBends += 1;
  }

  return { maxGradeDeg, steepLegs, tightestRadius, tightBends, ...obstacles(points, grid) };
}

/** Water stretches entered and protected samples, every half cell along the route. */
function obstacles(points: readonly WorldPoint[], grid: ObstacleGrid): Pick<RouteCheck, "waterCrossings" | "protectedHits"> {
  let waterCrossings = 0;
  let protectedHits = grid.hitsWall(points) ? 1 : 0;
  let wet = false;
  forEachSample(points, grid.spec.cellSize / 2, ([x, z]) => {
    const index = cellIndex(grid.spec, x, z);
    const inWater = index >= 0 && grid.water.values[index]! >= 0.5;
    if (inWater && !wet) waterCrossings += 1;
    wet = inWater;
    if (index >= 0 && grid.guarded.values[index]! >= 0.5) protectedHits += 1;
  });
  return { waterCrossings, protectedHits };
}

export function circumradius(a: WorldPoint, b: WorldPoint, c: WorldPoint): number {
  const cross = Math.abs((b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]));
  if (cross < 1e-9) return Infinity;
  return (distance(a, b) * distance(b, c) * distance(a, c)) / (2 * cross);
}

function forEachSample(points: readonly WorldPoint[], step: number, visit: (point: WorldPoint) => void): void {
  visit(points[0]!);
  for (let index = 1; index < points.length; index += 1) {
    const a = points[index - 1]!;
    const b = points[index]!;
    const pieces = Math.max(1, Math.ceil(distance(a, b) / step));
    for (let k = 1; k <= pieces; k += 1) visit(lerp(a, b, k / pieces));
  }
}

// ---------------------------------------------------------------- A*

/** 16-neighbour moves: [di, dj, cells crossed on the way]. */
const MOVES: ReadonlyArray<readonly [number, number, ReadonlyArray<readonly [number, number]>]> = (() => {
  const moves: Array<readonly [number, number, ReadonlyArray<readonly [number, number]>]> = [];
  for (let dj = -2; dj <= 2; dj += 1) {
    for (let di = -2; di <= 2; di += 1) {
      const a = Math.abs(di);
      const b = Math.abs(dj);
      if (a + b === 0 || a + b > 3 || (a === 2 && b !== 1) || (b === 2 && a !== 1)) continue;
      const si = Math.sign(di);
      const sj = Math.sign(dj);
      const through: Array<readonly [number, number]> = a === 2 ? [[si, 0], [si, sj]] : b === 2 ? [[0, sj], [si, sj]] : [];
      moves.push([di, dj, through]);
    }
  }
  return moves;
})();

interface Solved {
  cells: number[];
  from: WorldPoint;
  to: WorldPoint;
}

function solve(grid: ObstacleGrid, heights: Field, guide: Field | null, request: RouteRequest): Solved | null {
  const { spec, water, blocked } = grid;
  const start = cellIndex(spec, ...request.from);
  const goal = cellIndex(spec, ...request.to);
  if (start < 0 || goal < 0) return null;
  const count = spec.width * spec.depth;
  const passable = (index: number): boolean =>
    index === start || index === goal || (!Number.isNaN(heights.values[index]!) && blocked.values[index]! < 0.5);

  const g = new Float64Array(count).fill(Infinity);
  const came = new Int32Array(count).fill(-1);
  const closed = new Uint8Array(count);
  const heap = new MinHeap();
  const gi = goal % spec.width;
  const gj = Math.floor(goal / spec.width);
  const heuristic = (index: number): number =>
    Math.hypot((index % spec.width) - gi, Math.floor(index / spec.width) - gj) * spec.cellSize;
  g[start] = 0;
  heap.push(heuristic(start), start);

  while (heap.size > 0) {
    const current = heap.pop();
    if (closed[current]) continue;
    if (current === goal) break;
    closed[current] = 1;
    const ci = current % spec.width;
    const cj = Math.floor(current / spec.width);
    const hc = heights.values[current]!;
    for (const [di, dj, through] of MOVES) {
      const ni = ci + di;
      const nj = cj + dj;
      if (ni < 0 || nj < 0 || ni >= spec.width || nj >= spec.depth) continue;
      const next = nj * spec.width + ni;
      if (closed[next] || !passable(next)) continue;
      let wet = water.values[next]! >= 0.5;
      let open = true;
      for (const [ti, tj] of through) {
        const index = (cj + tj) * spec.width + (ci + ti);
        if (!passable(index)) open = false;
        if (water.values[index]! >= 0.5) wet = true;
      }
      if (!open) continue;
      const length = Math.hypot(di, dj) * spec.cellSize;
      const hn = heights.values[next]!;
      const rise = Number.isNaN(hc) || Number.isNaN(hn) ? 0 : Math.abs(hn - hc);
      const ratio = (Math.atan(rise / length) * (180 / Math.PI)) / request.maxSlopeDeg;
      const slope = ratio <= 1 ? 1 + 0.5 * ratio * ratio : 1.5 + STEEP_COST * (ratio - 1);
      const corridor = guide ? 1 + GUIDE_WEIGHT * Math.min(1, guide.values[next]! / GUIDE_CORRIDOR) : 1;
      const cost = g[current]! + length * slope * corridor * (wet ? WATER_COST : 1);
      if (cost < g[next]!) {
        g[next] = cost;
        came[next] = current;
        heap.push(cost + heuristic(next), next);
      }
    }
  }
  if (!Number.isFinite(g[goal]!)) return null;
  const cells: number[] = [];
  for (let index = goal; index !== -1; index = came[index]!) cells.push(index);
  cells.reverse();
  return { cells, from: request.from, to: request.to };
}

/**
 * A* over (cell, heading): a move costs what it costs in `solve` plus a turn
 * penalty proportional to the angle between the arriving and the leaving
 * heading, so long straight legs win over a cell-wide zigzag. The first move
 * may take any heading; the goal is reached with any.
 */
function solveWithHeading(grid: ObstacleGrid, heights: Field, guide: Field | null, request: RouteRequest): Solved | null {
  const { spec, water, blocked } = grid;
  const start = cellIndex(spec, ...request.from);
  const goal = cellIndex(spec, ...request.to);
  if (start < 0 || goal < 0) return null;
  const headings = MOVES.length;
  const count = spec.width * spec.depth;
  const passable = (index: number): boolean =>
    index === start || index === goal || (!Number.isNaN(heights.values[index]!) && blocked.values[index]! < 0.5);
  const angles = MOVES.map(([di, dj]) => Math.atan2(dj, di));
  const turnLength = Math.max(MIN_TURN_LENGTH, TURN_WEIGHT * request.minTurnRadius);
  const turn = (from: number, to: number): number => {
    const delta = Math.abs(angles[to]! - angles[from]!);
    return turnLength * Math.min(delta, 2 * Math.PI - delta);
  };

  // State = cell * headings + heading of the move that entered the cell; the start has none.
  const g = new Float64Array(count * headings).fill(Infinity);
  const came = new Int32Array(count * headings).fill(-1);
  const closed = new Uint8Array(count * headings);
  const heap = new MinHeap();
  const gi = goal % spec.width;
  const gj = Math.floor(goal / spec.width);
  const heuristic = (cell: number): number =>
    Math.hypot((cell % spec.width) - gi, Math.floor(cell / spec.width) - gj) * spec.cellSize;
  const START = -2;

  const expand = (cell: number, heading: number, base: number, state: number): void => {
    const ci = cell % spec.width;
    const cj = Math.floor(cell / spec.width);
    const hc = heights.values[cell]!;
    MOVES.forEach(([di, dj, through], move) => {
      const ni = ci + di;
      const nj = cj + dj;
      if (ni < 0 || nj < 0 || ni >= spec.width || nj >= spec.depth) return;
      const next = nj * spec.width + ni;
      const nextState = next * headings + move;
      if (closed[nextState] || !passable(next)) return;
      let wet = water.values[next]! >= 0.5;
      for (const [ti, tj] of through) {
        const index = (cj + tj) * spec.width + (ci + ti);
        if (!passable(index)) return;
        if (water.values[index]! >= 0.5) wet = true;
      }
      const length = Math.hypot(di, dj) * spec.cellSize;
      const hn = heights.values[next]!;
      const rise = Number.isNaN(hc) || Number.isNaN(hn) ? 0 : Math.abs(hn - hc);
      const ratio = (Math.atan(rise / length) * (180 / Math.PI)) / (request.maxSlopeDeg * SERPENTINE_GRADE_SHARE);
      const slope = ratio <= 1 ? 1 + 0.5 * ratio * ratio : 1.5 + STEEP_COST * (ratio - 1);
      const corridor = guide ? 1 + GUIDE_WEIGHT * Math.min(1, guide.values[next]! / GUIDE_CORRIDOR) : 1;
      const bend = heading < 0 ? 0 : turn(heading, move);
      const cost = base + length * slope * corridor * (wet ? WATER_COST : 1) + bend;
      if (cost < g[nextState]!) {
        g[nextState] = cost;
        came[nextState] = state;
        heap.push(cost + heuristic(next), nextState);
      }
    });
  };

  expand(start, -1, 0, START);
  let reached = -1;
  while (heap.size > 0) {
    const state = heap.pop();
    if (closed[state]) continue;
    closed[state] = 1;
    const cell = Math.floor(state / headings);
    if (cell === goal) {
      reached = state;
      break;
    }
    expand(cell, state % headings, g[state]!, state);
  }
  if (reached < 0) return null;
  const cells: number[] = [];
  for (let state = reached; state !== START; state = came[state]!) cells.push(Math.floor(state / headings));
  cells.push(start);
  cells.reverse();
  return { cells, from: request.from, to: request.to };
}

/** Binary min-heap of (priority, index); ties pop the lower index, so runs are deterministic. */
// ---------------------------------------------------------------- smoothing

/**
 * Simplified and corner-cut cell path. A candidate is taken only when it is no
 * worse than the raw path for obstacles and steep legs: cutting a serpentine's
 * corners shortens it, and a shorter climb is a steeper one.
 */
function smoothPath(
  solved: Solved,
  grid: ObstacleGrid,
  limits: Pick<RouteRequest, "maxSlopeDeg" | "minTurnRadius">,
  sampleHeight: RouteContext["sampleHeight"],
  preferGentle = false,
): WorldPoint[] {
  const { spec } = grid;
  const raw = solved.cells.map((index): WorldPoint => [
    spec.origin[0] + ((index % spec.width) + 0.5) * spec.cellSize,
    spec.origin[1] + (Math.floor(index / spec.width) + 0.5) * spec.cellSize,
  ]);
  raw[0] = solved.from;
  raw[raw.length - 1] = solved.to;
  if (raw.length === 1) raw.push(solved.to);
  const simplified = simplify(raw, spec.cellSize);
  // Smoothing may cut a corner into a protected area, the water the path went around, or steepen a climb: then less of it.
  const fallback = resampleEvenly(raw);
  const rawCheck = checkRoute(fallback, limits, sampleHeight, grid);
  // Even spacing first; keeping the corners stops a leg from cutting across a hairpin, whose chord is steeper than the road.
  const shapes = [chaikin(simplified, 2), simplified];
  const candidates = [...shapes.map((points) => resampleEvenly(points)), ...shapes.map((points) => resampleKeepingVertices(points))];
  if (preferGentle && limits.minTurnRadius > 0) {
    for (const share of [0.2, 0.4, 0.65]) {
      const coarse = simplify(raw, Math.max(spec.cellSize, limits.minTurnRadius * share));
      const rounded = roundTurns(coarse, limits.minTurnRadius);
      if (rounded.length <= MAX_ROUTE_POINTS) candidates.push(resampleKeepingVertices(rounded));
    }
  }
  const score = preferGentle ? practicalRank : (check: RouteCheck) => check.protectedHits * 1e6 + check.steepLegs;
  let best = { points: fallback, score: score(rawCheck) };
  for (const points of candidates) {
    const found = checkRoute(points, limits, sampleHeight, grid);
    if (found.protectedHits > rawCheck.protectedHits || found.waterCrossings > rawCheck.waterCrossings) continue;
    const value = score(found);
    if (best.points === fallback ? value <= best.score : value < best.score) best = { points, score: value };
  }
  return best.points;
}

/** Fillet each turn with a tangent arc, using the available straight legs. */
function roundTurns(points: readonly WorldPoint[], radiusLimit: number): WorldPoint[] {
  const rounded: WorldPoint[] = [points[0]!];
  for (let i = 1; i < points.length - 1; i++) {
    const a = points[i - 1]!, b = points[i]!, c = points[i + 1]!;
    const inLength = distance(a, b), outLength = distance(b, c);
    const x = (b[0] - a[0]) / inLength, z = (b[1] - a[1]) / inLength;
    const u = (c[0] - b[0]) / outLength, v = (c[1] - b[1]) / outLength;
    const angle = Math.atan2(x * v - z * u, x * u + z * v);
    if (!Number.isFinite(angle) || Math.abs(angle) < 0.01 || Math.abs(angle) > Math.PI - 0.01) {
      rounded.push(b);
      continue;
    }
    const tan = Math.tan(Math.abs(angle) / 2);
    const setback = Math.min(radiusLimit * tan, 0.48 * Math.min(inLength, outLength));
    const radius = setback / tan;
    const side = Math.sign(angle);
    const entry: WorldPoint = [b[0] - x * setback, b[1] - z * setback];
    const center: WorldPoint = [entry[0] - side * z * radius, entry[1] + side * x * radius];
    const bearing = Math.atan2(entry[1] - center[1], entry[0] - center[0]);
    const steps = Math.max(2, Math.ceil(Math.abs(angle) * radius / 6));
    for (let k = 0; k <= steps; k++) {
      const turn = bearing + angle * k / steps;
      rounded.push([center[0] + Math.cos(turn) * radius, center[1] + Math.sin(turn) * radius]);
    }
  }
  rounded.push(points.at(-1)!);
  return rounded;
}

/** Douglas-Peucker; keeps both ends. */
function simplify(points: readonly WorldPoint[], tolerance: number): WorldPoint[] {
  if (points.length <= 2) return [...points];
  const keep = new Uint8Array(points.length);
  keep[0] = 1;
  keep[points.length - 1] = 1;
  const stack: Array<[number, number]> = [[0, points.length - 1]];
  while (stack.length > 0) {
    const [first, last] = stack.pop()!;
    let worst = -1;
    let worstDistance = tolerance;
    for (let index = first + 1; index < last; index += 1) {
      const d = segmentDistance(points[index]!, points[first]!, points[last]!);
      if (d > worstDistance) {
        worst = index;
        worstDistance = d;
      }
    }
    if (worst < 0) continue;
    keep[worst] = 1;
    stack.push([first, worst], [worst, last]);
  }
  return points.filter((_, index) => keep[index] === 1);
}

/** Chaikin corner cutting; keeps both ends. */
function chaikin(points: readonly WorldPoint[], iterations: number): WorldPoint[] {
  let current = [...points];
  for (let step = 0; step < iterations && current.length > 2; step += 1) {
    const next: WorldPoint[] = [current[0]!];
    for (let index = 0; index + 1 < current.length; index += 1) {
      const a = current[index]!;
      const b = current[index + 1]!;
      if (index > 0) next.push(lerp(a, b, 0.25));
      if (index + 2 < current.length) next.push(lerp(a, b, 0.75));
    }
    next.push(current[current.length - 1]!);
    current = next;
  }
  return current;
}

// ---------------------------------------------------------------- resampling

/**
 * Keeps every control point and splits each leg into equal runs of at most
 * `ROUTE_SPACING` (longer when the route would exceed the point limit).
 */
export function resampleKeepingVertices(control: readonly WorldPoint[], maxSpacing = ROUTE_SPACING): WorldPoint[] {
  const legs = control.slice(1).map((point, index) => distance(control[index]!, point));
  const total = legs.reduce((sum, length) => sum + length, 0);
  const spacing = Math.max(maxSpacing, total / Math.max(1, MAX_ROUTE_POINTS - control.length));
  const route: WorldPoint[] = [control[0]!];
  legs.forEach((length, index) => {
    if (length === 0) return;
    const pieces = Math.max(1, Math.ceil(length / spacing - 1e-9));
    for (let step = 1; step <= pieces; step += 1) route.push(lerp(control[index]!, control[index + 1]!, step / pieces));
  });
  return route;
}

/** Evenly spaced along the polyline, legs of at most `ROUTE_SPACING`, ends exact. */
function resampleEvenly(points: readonly WorldPoint[]): WorldPoint[] {
  const cumulative = [0];
  for (let index = 1; index < points.length; index += 1) cumulative.push(cumulative[index - 1]! + distance(points[index - 1]!, points[index]!));
  const total = cumulative[cumulative.length - 1]!;
  const pieces = Math.min(MAX_ROUTE_POINTS - 1, Math.max(1, Math.ceil(total / ROUTE_SPACING - 1e-9)));
  const route: WorldPoint[] = [points[0]!];
  let leg = 1;
  for (let step = 1; step < pieces; step += 1) {
    const at = (total * step) / pieces;
    while (cumulative[leg]! < at) leg += 1;
    const span = cumulative[leg]! - cumulative[leg - 1]!;
    route.push(lerp(points[leg - 1]!, points[leg]!, span === 0 ? 0 : (at - cumulative[leg - 1]!) / span));
  }
  route.push(points[points.length - 1]!);
  return route;
}

// ---------------------------------------------------------------- geometry

function distance(a: WorldPoint, b: WorldPoint): number {
  return Math.hypot(b[0] - a[0], b[1] - a[1]);
}

function lerp(a: WorldPoint, b: WorldPoint, t: number): WorldPoint {
  return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
}

function segmentDistance(point: WorldPoint, a: WorldPoint, b: WorldPoint): number {
  const dx = b[0] - a[0];
  const dz = b[1] - a[1];
  const lengthSq = dx * dx + dz * dz;
  const t = lengthSq === 0 ? 0 : Math.min(1, Math.max(0, ((point[0] - a[0]) * dx + (point[1] - a[1]) * dz) / lengthSq));
  return distance(point, [a[0] + dx * t, a[1] + dz * t]);
}

function round1(value: number): number {
  return Math.round(value * 10) / 10;
}
