/**
 * An old quarter in the ground a settlement's roads enclose (PSL.11). Roads
 * alone give a town rows of houses with open country behind them; this fills
 * that pool with the streets of an Anatolian neighbourhood:
 *
 * - a **spine** winds the long way through the pool from road to road, and a
 *   link joins it from the road by the settlement's centre;
 * - **lanes** leave it, and each other, for the ground no street serves yet.
 *   About half of those that could go on to another street do, the rest end in
 *   a yard: a dead end;
 * - a grove stays where lots would be worst.
 *
 * Every street follows the cheapest ground through a seeded field that makes it
 * wander, so blocks come out uneven. It keeps the rules all streets of a
 * settlement keep (`streetRules.ts`) and leaves the street it starts on
 * squarely, on its edge and at its level. A street that breaks a rule, or that
 * no profile fits, is not built.
 *
 * Seeded and deterministic. Pure; dependency-free.
 */
import { traceOutline } from "./core.ts";
import { insidePolygon, type Field } from "./field.ts";
import type { StreetLine } from "./masks.ts";
import { gradientNoise } from "./noise.ts";
import type { WorldPoint } from "./normalize.ts";
import { mulberry32 } from "./parcels.ts";
import { around, cellAt, centreOf, enclosedPools, patches, streetCost, waysFrom, type Pool } from "./quarterGround.ts";
import { crowdsJunction, distance, dot, lineLength, linePart, nearestOn, streetProblems, unit, type RuleLine } from "./streetRules.ts";

export interface QuarterStreetSpec {
  /** Full levelled corridor, metres. */
  width: number;
  maxSlopeDeg: number;
  minTurnRadius: number;
}

export interface QuarterRequest {
  /** Street ids are `<idPrefix>-<pool>-<n>`. */
  idPrefix: string;
  center: WorldPoint;
  /** A pool that starts farther out than this is not the settlement's, metres. */
  reach: number;
  /** Homes the quarters should have lots for; the nearest pool first. */
  homes: number;
  /** Roads and streets already there, with heights. */
  lines: readonly StreetLine[];
  bounds: { min: WorldPoint; max: WorldPoint };
  street: QuarterStreetSpec;
  /** Absent: a village, whose pool has one street. */
  lane?: QuarterStreetSpec;
  /** Depth the lots along the enclosing roads take, metres. */
  ring: number;
  lot: { frontage: [number, number]; depth: [number, number] };
  /** Share of the ground behind those lots that stays a grove. */
  green: [number, number];
  seed: number;
  sampleHeight: (x: number, z: number) => number | null;
  blockedAt: (point: WorldPoint, clearance: number) => boolean;
  /** Built heights along a street, tied to its ends' heights where given; `lines` are what it may stand on. Null when none keep the grade and the earthwork. */
  profile: (points: WorldPoint[], spec: QuarterStreetSpec, startHeight: number, endHeight: number | undefined, lines: readonly RuleLine[]) => number[] | null;
}

export interface QuarterStreet {
  id: string;
  kind: "street" | "lane";
  points: WorldPoint[];
  heights: number[];
  /** Its far end meets another street or a road; false: a dead end. */
  joined: boolean;
}

export interface Quarter {
  id: string;
  /** The ground between the enclosing roads. */
  outline: WorldPoint[];
  areaM2: number;
  streets: QuarterStreet[];
  /** Groves no lot may take. */
  greens: WorldPoint[][];
  /** Where its streets meet: the link from the centre on the spine, or else its first lane. */
  heart?: WorldPoint;
}

/** Ground behind the roads' lots that makes a pool worth a quarter, m². */
const LEAST_GROUND = 5000;
/** Homes left without a lot that are worth another quarter. */
const LEAST_HOMES = 12;
/** Junctions on one line stand this far apart at least, metres. */
const JUNCTION_SPACING = 25;
/** Points where a street may leave a line are tried this far apart. */
const ANCHOR_STEP = 6;
/** A street leaves its junction square for this long, metres. */
const STUB = 9;
/** Longest dead end, from its last junction, metres. */
const DEAD_END = 48;
/** A lane shorter than this has no room for a lot past its corner. */
const SHORTEST_LANE = 28;
/** A lane goes on to the next street when that is no farther than this. */
const THROUGH_REACH = 60;
const THROUGH_SHARE = 0.6;
/** Ends of a lane that goes on stand this far apart: nearer, it would go round nothing, metres. */
const SMALLEST_LOOP = 50;
/** Streets that leave a pool onto its roads, lanes among them. */
const MOST_EXITS = 5, MOST_LANE_EXITS = 2;
const MOST_LANES = 60;
/** Roads are looked at up to this far from a pool, metres. */
const NEARBY = 60;
/** Steepest ground a lot may stand on. */
const LOT_SLOPE = 0.27;
const POINT_STEP = 6;
/** Ground this far from the quarter's streets counts as not served at all. */
const FAR = 1000;
const SMOOTH_ROUNDS = [10, 24, 50];
/** Sway of a street about its way, metres, and its length. */
const SWAY = 3, SWAY_LENGTH = 68;
/** A lot's front lies at most this far from its street's edge, metres. */
const FRONT_REACH = 3;
/** Share of a street's sides that ends up as lots. */
const LOT_SHARE = 0.3;

interface Line extends RuleLine {
  id: string;
  halfWidths: number[];
  heights: number[];
  road: boolean;
  /** Arc lengths where another street meets it. */
  junctions: number[];
}

/** A place on a line's edge where a street may start, and the way it leaves. */
interface Anchor {
  line: Line;
  at: WorldPoint;
  out: WorldPoint;
  height: number;
  /** Arc length on the line. */
  s: number;
  /** The cell at the end of the stub. */
  cell: number;
}

export function planQuarters(request: QuarterRequest): Quarter[] {
  const roads = request.lines
    .filter((line) => line.roadClass !== "path" && line.heights && line.points.length > 1)
    .map((line): Line => ({ id: line.id, points: line.points, halfWidths: line.halfWidths, heights: line.heights!, road: true, junctions: [] }))
    .sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : a.points[0]![0] - b.points[0]![0] || a.points[0]![1] - b.points[0]![1]));
  for (const road of roads) for (const other of roads) if (other !== road) for (const end of [other.points[0]!, other.points.at(-1)!]) {
    const hit = nearestOn(road, end, Math.max(...road.halfWidths) + 2);
    if (hit) road.junctions.push(hit.s);
  }
  const pools = enclosedPools(roads, request.bounds, request.sampleHeight, (point) => request.blockedAt(point, 0));
  const near = pools.flatMap((pool) => {
    const ground: number[] = [];
    for (let cell = 0; cell < pool.cells.length; cell++) if (pool.cells[cell] && pool.inside.values[cell]! > request.ring) ground.push(cell);
    if (ground.length * pool.spec.cellSize ** 2 < LEAST_GROUND) return [];
    const from = ground.reduce((best, cell) => Math.min(best, distance(centreOf(pool.spec, cell), request.center)), Infinity);
    return from <= request.reach ? [{ pool, ground, from }] : [];
  }).sort((a, b) => a.from - b.from || a.ground[0]! - b.ground[0]!);
  const quarters: Quarter[] = [];
  let homes = 0;
  for (const { pool, ground } of near) {
    if (homes > 0 && request.homes - homes < LEAST_HOMES) break;
    const quarter = planQuarter(request, `${request.idPrefix}-${quarters.length + 1}`, pool, ground, roads.flatMap((road) => partsNear(road, pool)), request.homes - homes);
    if (!quarter) continue;
    quarters.push(quarter);
    homes += lotsAlong(quarter.streets, request);
  }
  return quarters;
}

/** The stretches of a road by a pool; a road that runs on across the map would be asked about at every step. */
function partsNear(road: Line, { spec, cells }: Pool): Line[] {
  let [left, top, right, bottom] = [Infinity, Infinity, -Infinity, -Infinity];
  for (let cell = 0; cell < cells.length; cell++) if (cells[cell]) {
    const [x, z] = centreOf(spec, cell);
    left = Math.min(left, x - NEARBY); right = Math.max(right, x + NEARBY);
    top = Math.min(top, z - NEARBY); bottom = Math.max(bottom, z + NEARBY);
  }
  const { points, halfWidths, heights, junctions } = road, parts: Line[] = [];
  let from = -1, start = 0, s = 0;
  const close = (to: number) => {
    if (from >= 0) parts.push({ ...road, points: points.slice(from, to), halfWidths: halfWidths.slice(from, to), heights: heights.slice(from, to), junctions: junctions.map((at) => at - start) });
    from = -1;
  };
  for (let i = 1; i < points.length; i++) {
    const a = points[i - 1]!, b = points[i]!;
    const near = Math.max(a[0], b[0]) >= left && Math.min(a[0], b[0]) <= right && Math.max(a[1], b[1]) >= top && Math.min(a[1], b[1]) <= bottom;
    if (near && from < 0) [from, start] = [i - 1, s];
    if (!near) close(i);
    s += distance(a, b);
  }
  close(points.length);
  return parts;
}

/** Whether a street may still leave here: no junction stands within the spacing, also none across the line. */
const isFree = ({ line, s }: Anchor): boolean => line.junctions.every((at) => Math.abs(at - s) >= JUNCTION_SPACING);

const lotsAlong = (streets: readonly { points: readonly WorldPoint[] }[], { lot }: QuarterRequest): number =>
  streets.reduce((sum, { points }) => sum + 2 * LOT_SHARE * lineLength(points) / ((lot.frontage[0] + lot.frontage[1]) / 2), 0);

function planQuarter(request: QuarterRequest, id: string, pool: Pool, ground: readonly number[], roads: readonly Line[], homes: number): Quarter | null {
  const { spec, inside, heights } = pool, { lane, lot, ring } = request;
  const seed = (request.seed ^ Math.imul(Number(id.slice(id.lastIndexOf("-") + 1)), 0x9e3779b9)) >>> 0;
  const random = mulberry32(seed);
  const deepest = ground.reduce((most, cell) => Math.max(most, inside.values[cell]!), 0);
  const own: Line[] = [], streets: QuarterStreet[] = [], greenCells = new Set<number>();
  /** Where a lane may leave the quarter's own streets, and how far each cell lies from their edges. */
  const anchors: Anchor[] = [], gaps = new Float32Array(pool.cells.length).fill(FAR);
  let exits = 0;

  // A street keeps clear of the lots along the roads: it runs there only to cross them.
  const shore = (cell: number): number => Math.max(0, ring + lot.depth[0] - inside.values[cell]!) / 8;
  const middle = (cell: number): number => 1.5 * (1 - inside.values[cell]! / deepest);
  const wayGround = streetCost(pool, seed, (cell) => shore(cell) + middle(cell));

  const build = (points: WorldPoint[], from: Anchor, to: Anchor | null, spec: QuarterStreetSpec, kind: QuarterStreet["kind"]): boolean => {
    const others: Line[] = [...roads, ...own], halfWidths = points.map(() => spec.width / 2);
    if (points.some((point, i) => i > 1 && i < points.length - 2 && request.blockedAt(point, spec.width / 2))) return false;
    // Smoothing may cut a corner the way itself went round.
    if (points.some((point) => greenCells.has(cellAt(pool.spec, point)))) return false;
    if (kind === "lane" && !(turnsAway(points, from.line) && (!to || turnsAway([...points].reverse(), to.line)))) return false;
    const line = { points, halfWidths };
    if (streetProblems(line, others, 2 * lot.depth[0]).length || crowdsJunction(line, others, JUNCTION_SPACING, true)) return false;
    const built = request.profile(points, spec, from.height, to?.height, others);
    if (!built) return false;
    const street: QuarterStreet = { id: `${id}-${streets.length + 1}`, kind, points, heights: built, joined: to !== null };
    streets.push(street);
    const laid: Line = { id: street.id, points, halfWidths, heights: built, road: false, junctions: [] };
    own.push(laid);
    for (const { line: met, s } of to ? [from, to] : [from]) met.junctions.push(s);
    anchors.push(...anchorsOf(laid, pool));
    for (const cell of ground) gaps[cell] = Math.min(gaps[cell]!, nearestOn(laid, centreOf(pool.spec, cell), gaps[cell]! + 10)?.gap ?? Infinity);
    exits += Number(from.line.road) + Number(to?.line.road ?? false);
    return true;
  };
  /** The way between two anchors, or to a cell, smoothed; the first radius that fits. */
  const drawn = (from: Anchor, cells: readonly number[], to: Anchor | null, spec: QuarterStreetSpec): WorldPoint[][] => {
    const inner = cells.map((cell) => centreOf(pool.spec, cell));
    const raw = [from.at, stubEnd(from), ...inner.slice(1, to ? -1 : undefined), ...(to ? [stubEnd(to), to.at] : [])];
    return SMOOTH_ROUNDS.map((rounds) => smoothed(raw, rounds, to !== null, seed ^ streets.length * 7919)).filter((points) => widestTurn(points, spec.minTurnRadius));
  };

  // ---- the spine and its link
  const doors = roads.flatMap((road) => anchorsOf(road, pool)).filter(({ at, out }) => {
    // Not in the narrow corner where two roads meet: no lot would fit beside the street.
    const [x, z] = at, deep = cellAt(spec, [x + out[0] * ring, z + out[1] * ring]);
    return deep >= 0 && pool.cells[deep] === 1 && inside.values[deep]! > ring * 0.8;
  });
  if (doors.length < 2) return null;
  const first = doors.reduce((a, b) => (distance(a.at, request.center) <= distance(b.at, request.center) ? a : b));
  const plain: Field = { ...wayGround, values: wayGround.values.map((value) => (value === Infinity ? Infinity : 1)) };
  const grade = Math.tan(request.street.maxSlopeDeg * Math.PI / 180);
  const farFrom = (anchor: Anchor): Anchor[] => {
    const { cost } = waysFrom(anchor.cell, plain, heights, 10 * grade);
    return doors.filter((door) => isFree(door) && Number.isFinite(cost[door.cell]!) && distance(door.at, anchor.at) > 2 * ring).sort((a, b) => cost[b.cell]! - cost[a.cell]!);
  };
  const connect = (from: Anchor, targets: readonly Anchor[], street: QuarterStreetSpec, kind: QuarterStreet["kind"], tries: number): boolean => {
    const ways = waysFrom(from.cell, wayGround, heights, Math.tan(street.maxSlopeDeg * Math.PI / 180));
    for (const to of targets.filter((anchor) => isFree(anchor) && Number.isFinite(ways.cost[anchor.cell]!)).slice(0, tries)) {
      if (drawn(from, ways.to(to.cell), to, street).some((points) => build(points, from, to, street, kind))) return true;
    }
    return false;
  };
  const ends = farFrom(first);
  if (!ends.length) return null;
  const length = distance(ends[0]!.at, farFrom(ends[0]!)[0]?.at ?? ends[0]!.at);
  const long = length > 3 * deepest;
  // The long way: each end a little off the farthest corner, where the seed says.
  let laid = false;
  if (long) for (const start of spread(ends, random, 6)) {
    if (connect(start, spread(farFrom(start), random, 6), request.street, "street", 6)) { laid = true; break; }
  }
  if (laid) {
    const joints = [...anchors];
    const starts = doors.filter((door) => isFree(door) && distance(door.at, first.at) < 60).sort((a, b) => distance(a.at, first.at) - distance(b.at, first.at));
    for (const start of starts.filter((_, i) => i % 2 === 0)) {
      const { cost } = waysFrom(start.cell, wayGround, heights, grade);
      if (connect(start, joints.sort((a, b) => cost[a.cell]! - cost[b.cell]!), request.street, "street", 10)) break;
    }
  } else if (!connect(first, spread(ends, random, 8), request.street, "street", 8)) return null;

  // ---- the grove
  const reach = lot.depth[1];
  const open = ground.filter((cell) => gaps[cell]! > reach);
  const wanted = (request.green[0] + (request.green[1] - request.green[0]) * random()) * ground.length;
  if (open.length > 2 * wanted && wanted > 0) {
    const worth = new Map(open.map((cell) => [cell, slopeAt(heights, cell) * 4 + gradientNoise(centreOf(spec, cell)[0] / 40, centreOf(spec, cell)[1] / 40, seed ^ 0x67726f76)]));
    const heart = open.reduce((a, b) => (worth.get(a)! >= worth.get(b)! ? a : b));
    const at = centreOf(spec, heart);
    const near = [...open].sort((a, b) => distance(centreOf(spec, a), at) - distance(centreOf(spec, b), at) || a - b);
    for (const cell of near.slice(0, Math.round(wanted))) greenCells.add(cell);
  }

  // ---- lanes
  if (lane) {
    const least = 2 * lot.frontage[1] * lot.depth[0] / spec.cellSize ** 2;
    const given = new Set<number>();
    const laneGround = streetCost(pool, seed ^ 0x6c616e65, (cell) => (greenCells.has(cell) ? Infinity : shore(cell)));
    const laneGrade = Math.tan(lane.maxSlopeDeg * Math.PI / 180);
    for (let round = 0; round < MOST_LANES && lotsAlong(streets, request) < homes; round++) {
      const gap = new Map(ground.map((cell) => [cell, greenCells.has(cell) || slopeAt(heights, cell) > LOT_SLOPE ? 0 : gaps[cell]!]));
      const patch = patches(spec, (cell) => (gap.get(cell) ?? 0) > lot.depth[0]).filter((cells) => cells.length >= least && cells.some((cell) => !given.has(cell)))[0];
      if (!patch) break;
      const goal = patch.filter((cell) => !given.has(cell)).reduce((a, b) => (gap.get(a)! >= gap.get(b)! ? a : b));
      const giveUp = (radius: number) => patch.forEach((cell) => {
        if (distance(centreOf(spec, cell), centreOf(spec, goal)) <= radius) given.add(cell);
      });
      const ways = waysFrom(goal, laneGround, heights, laneGrade, 1200);
      const roadsToo = exits < MOST_EXITS && own.length > 2 && streets.filter((street) => street.kind === "lane" && exitsOf(street, roads)).length < MOST_LANE_EXITS;
      const starts = [...anchors, ...(roadsToo ? doors : [])].filter((anchor) => isFree(anchor) && Number.isFinite(ways.cost[anchor.cell]!))
        .sort((a, b) => ways.cost[a.cell]! * (a.line.road ? 2 : 1) - ways.cost[b.cell]! * (b.line.road ? 2 : 1) || a.cell - b.cell);
      const goesOn = random() < THROUGH_SHARE;
      const through = (): boolean => {
        for (const from of starts.slice(0, 40).filter((_, i) => i % 5 === 0)) {
          const back = ways.to(from.cell);
          const leaving = heading(spec, goal, back);
          const onward = starts.filter((to) => {
            if (distance(to.at, from.at) < SMALLEST_LOOP) return false;
            const cells = ways.to(to.cell);
            return cells.length * spec.cellSize <= THROUGH_REACH && dot(leaving, heading(spec, goal, cells)) < -0.2;
          });
          for (const to of onward.filter((_, i) => i % 4 === 0).slice(0, 6)) {
            const cells = [...back].reverse().concat(ways.to(to.cell).slice(1));
            if (drawn(from, cells, to, lane).some((points) => build(points, from, to, lane, "lane"))) return true;
          }
        }
        return false;
      };
      const deadEnd = (): boolean => {
        for (const from of starts.filter(({ line }) => !line.road).slice(0, 60).filter((_, i) => i % 4 === 0)) {
          const cells = [...ways.to(from.cell)].reverse();
          for (const points of drawn(from, cells, null, lane)) {
            const long = lineLength(points), end = Math.min(DEAD_END, long);
            for (const cut of [end, end - 8, end - 16]) if (cut >= SHORTEST_LANE && build(resampled(linePart(points, 0, cut)), from, null, lane, "lane")) return true;
          }
        }
        return false;
      };
      if (!(goesOn ? through() || deadEnd() : deadEnd() || through())) giveUp(14);
    }
  }
  const greens = greenCells.size ? [traceOutline(spec, Uint8Array.from(pool.cells, (_, cell) => (greenCells.has(cell) ? 1 : 0)))] : [];
  const heart = streets.slice(1).find(({ kind }) => kind === "street")?.points.at(-1) ?? streets.find(({ kind }) => kind === "lane")?.points[0];
  return { id, outline: traceOutline(spec, pool.cells), areaM2: pool.areaM2, streets, greens, ...(heart ? { heart } : {}) };
}

/** Farthest first, but not always the very farthest: some of the best third in a seeded order. */
function spread(anchors: readonly Anchor[], random: () => number, count: number): Anchor[] {
  const few = anchors.slice(0, Math.max(count, Math.ceil(anchors.length / 6)));
  return few.map((anchor, i) => ({ anchor, key: i / few.length + random() })).sort((a, b) => a.key - b.key).slice(0, count).map(({ anchor }) => anchor);
}

const exitsOf = ({ points }: QuarterStreet, roads: readonly Line[]): boolean =>
  [points[0]!, points.at(-1)!].some((end) => roads.some((road) => (nearestOn(road, end, 30)?.gap ?? Infinity) < 1));

/** Whether a street goes off into the block from the line it starts on, rather than round beside it. */
function turnsAway(points: readonly WorldPoint[], line: Line): boolean {
  const total = lineLength(points);
  return [12, 18, 24, 30].every((s) => s > total || (nearestOn(line, linePart(points, 0, s).at(-1)!)?.gap ?? Infinity) >= 0.6 * s - 2);
}

/** Way a path leaves its first cell. */
function heading(spec: Pool["spec"], cell: number, path: readonly number[]): WorldPoint {
  const a = centreOf(spec, cell), b = centreOf(spec, path[Math.min(4, path.length - 1)]!);
  return unit([b[0] - a[0], b[1] - a[1]]);
}

function slopeAt(heights: Field, cell: number): number {
  const here = heights.values[cell]!;
  const [e, s, w, n] = around(heights, cell, 4).map((next) => heights.values[next]! - here);
  return Math.hypot((e ?? 0) - (w ?? 0), (s ?? 0) - (n ?? 0)) / (2 * heights.cellSize);
}

const stubEnd = ({ at, out }: Anchor): WorldPoint => [at[0] + out[0] * STUB, at[1] + out[1] * STUB];

/** Where a street may leave a line into the pool: along both edges, clear of its ends and of where it stands off the ground. */
function anchorsOf(line: Line, pool: Pool): Anchor[] {
  const total = lineLength(line.points), found: Anchor[] = [];
  for (let s = JUNCTION_SPACING; s <= total - JUNCTION_SPACING; s += ANCHOR_STEP) {
    const [before, on, after] = [linePart(line.points, 0, s - 3).at(-1)!, linePart(line.points, 0, s).at(-1)!, linePart(line.points, 0, s + 3).at(-1)!];
    const along = unit([after[0] - before[0], after[1] - before[1]]), hit = nearestOn(line, on)!;
    const ground = pool.heights.values[cellAt(pool.spec, on)];
    if (hit.height === undefined || ground === undefined || Math.abs(hit.height - ground) > 1.5) continue;
    for (const side of [1, -1] as const) {
      const out: WorldPoint = [-along[1] * side, along[0] * side], half = hit.distance - hit.gap;
      const at: WorldPoint = [on[0] + out[0] * half, on[1] + out[1] * half];
      const anchor = { line, out, s, at, height: nearestOn(line, at)!.height! };
      const cell = cellAt(pool.spec, stubEnd({ ...anchor, cell: 0 }));
      if (cell >= 0 && pool.cells[cell]) found.push({ ...anchor, cell });
    }
  }
  return found;
}

/** Evenly spaced points; both ends stay. */
function resampled(points: readonly WorldPoint[], step = POINT_STEP): WorldPoint[] {
  const total = lineLength(points), count = Math.max(2, Math.round(total / step)), found: WorldPoint[] = [];
  let leg = 1, walked = 0;
  for (let i = 0; i <= count; i++) {
    const s = total * i / count;
    let span = distance(points[leg - 1]!, points[leg]!);
    while (leg < points.length - 1 && walked + span < s) {
      walked += span;
      leg += 1;
      span = distance(points[leg - 1]!, points[leg]!);
    }
    const t = span ? Math.min(1, (s - walked) / span) : 0, a = points[leg - 1]!, b = points[leg]!;
    found.push([Number((a[0] + (b[0] - a[0]) * t).toFixed(3)), Number((a[1] + (b[1] - a[1]) * t).toFixed(3))]);
  }
  return found;
}

/** A way over the grid as a street: its corners go, a slow sway comes, and it still leaves both ends squarely. */
function smoothed(raw: readonly WorldPoint[], rounds: number, toEnd: boolean, seed: number): WorldPoint[] {
  let points = resampled(raw, POINT_STEP * 0.75);
  const held = Math.min(2, Math.floor(points.length / 3)), last = points.length - 1;
  const fixed = (i: number) => i <= held || (toEnd ? i >= last - held : i === last);
  for (let round = 0; round < rounds; round++) {
    points = points.map((point, i) => {
      if (fixed(i)) return point;
      const a = points[i - 1]!, b = points[i + 1]!;
      return [(a[0] + 2 * point[0] + b[0]) / 4, (a[1] + 2 * point[1] + b[1]) / 4];
    });
  }
  const total = lineLength(points), phase = (seed % 628) / 100;
  let walked = 0;
  points = points.map((point, i) => {
    if (i) walked += distance(points[i - 1]!, point);
    if (fixed(i)) return point;
    const a = points[i - 1]!, b = points[i + 1]!, along = unit([b[0] - a[0], b[1] - a[1]]);
    const ease = Math.min(1, Math.max(0, walked - 2 * STUB) / 24, toEnd ? Math.max(0, total - walked - 2 * STUB) / 24 : 1);
    const off = SWAY * ease * Math.sin(phase + 2 * Math.PI * walked / SWAY_LENGTH);
    return [point[0] - along[1] * off, point[1] + along[0] * off];
  });
  return resampled(points);
}

/** No bend tighter than `radius`, and no hairpin. */
function widestTurn(points: readonly WorldPoint[], radius: number): boolean {
  for (let i = 1; i < points.length - 1; i++) {
    const a = points[i - 1]!, b = points[i]!, c = points[i + 1]!;
    const u = unit([b[0] - a[0], b[1] - a[1]]), v = unit([c[0] - b[0], c[1] - b[1]]);
    const turn = Math.acos(Math.max(-1, Math.min(1, dot(u, v))));
    if (turn > 1e-4 && distance(a, c) / (2 * Math.sin(turn)) < radius) return false;
  }
  return true;
}

/** The ground a street would have taken; as a green it keeps the lots beside it as they are. */
export function streetGround({ points }: Pick<QuarterStreet, "points">, width: number): WorldPoint[] {
  const side = (sign: 1 | -1) => points.map((point, i): WorldPoint => {
    const a = points[Math.max(0, i - 1)]!, b = points[Math.min(points.length - 1, i + 1)]!, [x, z] = unit([b[0] - a[0], b[1] - a[1]]);
    return [Number((point[0] - z * sign * width / 2).toFixed(2)), Number((point[1] + x * sign * width / 2).toFixed(2))];
  });
  return [...side(1), ...side(-1).reverse()];
}

/** Lanes no lot of `fronts` lies on and no other street starts from: nobody would walk them. */
export function emptyLanes(quarters: readonly Quarter[], lines: readonly StreetLine[], fronts: readonly WorldPoint[]): string[] {
  const nearestTo = (point: WorldPoint, among: readonly StreetLine[]): string | undefined => {
    let best: { id: string; gap: number } | undefined;
    for (const line of among) {
      const hit = nearestOn(line, point, Math.max(...line.halfWidths) + FRONT_REACH);
      if (hit && hit.gap < (best?.gap ?? FRONT_REACH)) best = { id: line.id, gap: hit.gap };
    }
    return best?.id;
  };
  const used = new Set(fronts.map((front) => nearestTo(front, lines)));
  for (const line of lines) for (const end of [line.points[0]!, line.points.at(-1)!]) used.add(nearestTo(end, lines.filter((other) => other !== line)));
  return quarters.flatMap(({ streets }) => streets).filter(({ id, kind }) => kind === "lane" && !used.has(id) && lines.some((line) => line.id === id)).map(({ id }) => id);
}

export const inQuarter = ({ outline }: Pick<Quarter, "outline">, [x, z]: WorldPoint): boolean => insidePolygon(x, z, outline);
