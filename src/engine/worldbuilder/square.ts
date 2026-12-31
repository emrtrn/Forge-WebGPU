/** A market square follows the street along its frontage and stays level in depth. */
import type { Vec3 } from "../../core/index.ts";
import { pavingAssetId } from "../forgeImport/placements.ts";
import { PAVING_SIZE } from "../procgen/structures/paving.ts";
import type { PlannedBuilding } from "./buildings.ts";
import { MAX_EARTHWORK } from "./doorLevel.ts";
import type { EntranceRequest } from "./entrance.ts";
import { sidewalkEdge } from "./forecourt.ts";
import type { StreetLine } from "./masks.ts";
import { round, type WorldPoint } from "./normalize.ts";
import type { GeneratedPad } from "./recipe.ts";
import type { RegionProfile } from "./regionProfile.ts";
import { BED, isSquareStrip, PIT, PIT_LIFT, squareFrame, squareLayout, type SquareFrame } from "./squareLayout.ts";
import type { GeneratedPlacement, StageInput } from "./stage.ts";
import { retainPad, WALL_FALLOFF, WALL_THICKNESS, type PadWall } from "./terraces.ts";

const CROSS = 0.1, MAX_GRADE = 0.03, MIN_DEPTH = 12;
const TREAD = 0.35, RISE = 0.17, MAX_STEPS = 6;
const EPS = 1e-7;
/** A front shorter than this belongs to a widening in a lane, metres. */
const BENDING = 16;
/** What a road's mesh buries in the ground outside its kerb (`forge.roadRecipe` `edge.width`), metres. */
const SKIRT = 0.37;
export interface Station { x: number; run: number; street: number }
type Sample = StageInput["sampleHeight"];
type Profile = RegionProfile["paving"];

function frontOf({ frame, approach }: PlannedBuilding, lines: readonly StreetLine[]): Station[] {
  const { center, inward, along, halfAlong, front } = frame;
  // An old quarter's lane bends within a few metres; its widening follows it closely, up to the kerb.
  const bends = halfAlong * 2 < BENDING, n = Math.ceil(halfAlong * 2 / (bends ? 0.75 : 3));
  const stations: Station[] = [];
  for (let i = 0; i <= n; i++) {
    const x = 2 * halfAlong * i / n;
    const a = center[0] - inward[0] * front + along[0] * (x - halfAlong);
    const b = center[1] - inward[1] * front + along[1] * (x - halfAlong);
    const hit = sidewalkEdge([a, b], approach!.outward, lines, true, approach!.room + 12);
    if (hit) stations.push({ x, run: Math.hypot(hit[0] - a, hit[2] - b) + (bends ? SKIRT : 0), street: hit[1] + 0.03 });
  }
  // A lot may extend past the end of the spline. Continue its last landing to the corner.
  if (!stations.length) {
    const { at, room, outward, ground, level } = approach!;
    stations.push({ x: halfAlong, run: room, street: (ground(at[0] + room * outward[0], at[1] + room * outward[1]) ?? level) + 0.03 });
  }
  return Array.from({ length: n + 1 }, (_, i) => {
    const x = 2 * halfAlong * i / n;
    const next = stations.findIndex(s => s.x >= x);
    const a = next < 0 ? stations.at(-1)! : stations[Math.max(0, next - 1)]!, b = stations[next] ?? a;
    const t = (x - a.x) / (b.x - a.x || 1);
    return { x, run: a.run + t * (b.run - a.run), street: a.street + t * (b.street - a.street) };
  });
}

function grade(front: Station[]) {
  const mean = front.reduce((v, p) => v + p.x, 0) / front.length;
  const sum = front.reduce((v, p) => v + (p.x - mean) * p.street, 0);
  const weight = front.reduce((v, p) => v + (p.x - mean) ** 2, 0);
  return Math.max(-MAX_GRADE, Math.min(MAX_GRADE, sum / weight));
}

// The length of a linear bay inside the two grade limits is piecewise linear in
// the intercept. Its maximum occurs at a station limit or on a plateau between limits.
export function squarePlane(front: Station[], natural: number, saved?: number) {
  const slope = grade(front), width = front.at(-1)!.x;
  const bands = front.map(({ x, run, street }) => {
    const y = street - x * slope;
    return { x, lo: y - run * CROSS, hi: y + run * CROSS };
  });
  const target = natural - slope * width / 2;
  const above = (a: number, b: number) => Math.max(a, b) <= EPS ? 0 : Math.min(a, b) >= 0 ? 1 : Math.max(a, b) / Math.abs(a - b);
  const score = (y: number) => {
    let open = 0, down = 0;
    for (let i = 1; i < bands.length; i++) {
      const a = bands[i - 1]!, b = bands[i]!, span = b.x - a.x;
      const below = span * above(a.lo - y, b.lo - y);
      down += below;
      open += span * (1 - above(y - a.hi, y - b.hi)) - below;
    }
    return { y, open, down, cost: Math.abs(y - target) };
  };
  const choices = [...bands.flatMap(p => [p.lo, p.hi]), target].map(score);
  const best = choices.sort((a, b) =>
    Math.abs(a.open - b.open) > EPS ? b.open - a.open : Math.abs(a.down - b.down) > EPS ? a.down - b.down : a.cost - b.cost)[0]!;
  // At recipe precision a saved plateau point may miss the exact limit by a millimetre.
  const reuse = saved !== undefined && [saved, saved - 0.001, saved + 0.001].some(y => {
    const test = score(y);
    return Math.abs(saved - best.y) < 0.002 || (test.open >= best.open - 0.1 && test.down <= best.down + 0.1);
  });
  return { slope, y: reuse ? saved : best.y, open: best.open, down: best.down };
}

function squareBed(id: string, settlement: string, building: PlannedBuilding, lines: readonly StreetLine[],
  previous: GeneratedPad[], sample: Sample, finished: Sample, blend: number) {
  const { along, inward, halfAlong, front, back, center } = building.frame;
  const width = halfAlong * 2, depth = front + back;
  const survey = frontOf(building, lines);
  const old = previous.length && previous.every(isSquareStrip) ? squareFrame(previous) : null;
  const at = (x: number, z: number): WorldPoint => [
    round(center[0] + along[0] * (x - halfAlong) + inward[0] * (z - front)),
    round(center[1] + along[1] * (x - halfAlong) + inward[1] * (z - front)),
  ];
  let inset = 0, stations = survey, plane = squarePlane(stations, building.pad.height, old?.y);
  // A steep street needs more run. Borrow it from the front of the square before sacrificing access.
  while (plane.open < width / 2 - EPS && inset < depth - MIN_DEPTH) {
    inset = Math.min(depth - MIN_DEPTH, inset + 0.25);
    stations = survey.map(p => ({ ...p, run: p.run + inset }));
    plane = squarePlane(stations, building.pad.height, old?.y);
  }
  // Short strips leave room for the bedding even at the maximum grade.
  const n = Math.max(2, Math.ceil(width / 3.25));
  // Keep the selected side of a grade limit after the pad heights round to millimetres.
  const low = Math.min(0, plane.slope * width / n);
  const high = Math.max(0, plane.slope * width / n);
  const firstY = Math.round((plane.y + low) * 1000) / 1000;
  const lastY = Math.round((plane.y + plane.slope * width - high) * 1000) / 1000;
  const actualSlope = Math.max(-MAX_GRADE, Math.min(MAX_GRADE, (lastY - firstY) / (width * (1 - 1 / n))));
  const correction = plane.down > EPS ? 0 : Math.max(0, ...stations.map(p =>
    p.street - p.run * CROSS - firstY + Math.min(0, actualSlope * width / n) - p.x * actualSlope));
  const lift = Math.ceil((correction - EPS) * 1000) / 1000;
  const level = (x: number) => plane.y + lift + x * plane.slope;
  const same = (a: WorldPoint, b: WorldPoint) => a[0] === b[0] && a[1] === b[1];
  if (old && previous.length === n && same(at(0, inset), old.polygon[0]!) && same(at(width, inset), old.polygon[1]!)
    && old.depth <= depth - inset + 0.002 && Math.abs(old.slope - plane.slope) < 0.0001 && old.y === plane.y) {
    return { pads: structuredClone(previous), stations };
  }
  let rear = depth;
  const exceeds = (z: number) => Array.from({ length: n + 1 }, (_, i) => width * i / n)
    .some(x => Math.abs((sample(...at(x, z)) ?? level(x)) - level(x)) > MAX_EARTHWORK);
  while (rear > inset + MIN_DEPTH && exceeds(rear)) rear = Math.max(inset + MIN_DEPTH, rear - 0.5);
  const pads: GeneratedPad[] = [];
  for (let i = 0; i < n; i++) {
    const x = width * i / n, next = width * (i + 1) / n;
    const polygon = [at(x, inset), at(next, inset), at(next, rear), at(x, rear)];
    const height = round(Math.min(level(x), level(next)) - BED);
    const skip = [0, ...(i ? [3] : []), ...(i + 1 < n ? [1] : [])];
    const { walls } = retainPad(polygon, height, finished, [], skip, blend);
    const pad: GeneratedPad = { id: `${id}-strip-${i}`, settlement, polygon, height, building: id, falloff: WALL_FALLOFF };
    if (walls.length) pad.walls = joinRear(walls, polygon, inward);
    pads.push(pad);
  }
  return { pads, stations };
}

/** Carry a rear parapet to the strip boundary, so threshold crossings never leave isolated half-metre returns. */
function joinRear(walls: PadWall[], polygon: WorldPoint[], inward: WorldPoint) {
  const rear = (w: PadWall) => Math.abs((w.to[0] - w.from[0]) * inward[0] + (w.to[1] - w.from[1]) * inward[1]) < 0.01;
  const ends = walls.filter(rear);
  const sides = walls.filter(w => !rear(w) && Math.hypot(w.to[0] - w.from[0], w.to[1] - w.from[1]) >= 1);
  if (!ends.length) return sides;
  const end = ([x, z]: WorldPoint): WorldPoint => [round(x + inward[0] * WALL_THICKNESS / 2), round(z + inward[1] * WALL_THICKNESS / 2)];
  return [...sides, { from: end(polygon[2]!), to: end(polygon[3]!),
    bottom: Math.min(...ends.map(w => w.bottom)), top: Math.max(...ends.map(w => w.top)) }];
}

type Corner = [x: number, z: number, y: number];
type Patch = (corners: Corner[], kerbs?: number[], kind?: "step" | "pit") => void;

function layer(frame: SquareFrame, role: string, paving: Profile) {
  const { id, polygon, y, side, along } = frame;
  const position: Vec3 = [polygon[0]![0], round(y), polygon[0]![1]];
  const yaw = Math.atan2(-along[1], along[0]) * 180 / Math.PI;
  const placements: GeneratedPlacement[] = [];
  let steps = 0, bays = 0;
  const patch: Patch = (corners, kerbs = [], kind) => {
    const first = !placements.length;
    const material = kind === "pit" ? paving?.soil : paving?.square ?? paving?.surface;
    const suffix = kind === "step" ? `-step-${++steps}` : first ? "" : `-paving-${++bays}`;
    placements.push({
      assetId: pavingAssetId(material ?? null, paving?.kerb ?? null),
      placement: {
        id: id + suffix, role: first ? role : "structure.paving", name: `${role} ${id}${suffix}`,
        position: [...position], rotation: [0, yaw, 0], scale: [...PAVING_SIZE],
        points: corners.map(([x, z, h], i) => ({
          at: [x, h - position[1], z * side], next: kerbs.includes(i) ? "panel" : "open",
        })),
      },
    });
  };
  return { placements, patch };
}

function rectangle(f: SquareFrame, left: number, right: number, near: number, far: number, offset = 0): Corner[] {
  const a = f.level(left) + offset, b = f.level(right) + offset;
  return [[left, near, a], [right, near, b], [right, far, b], [left, far, a]];
}

/** Insert exact grade crossings, so a part-bay can be open without bending a tread. */
function split(front: Station[], limits: Array<(p: Station) => number>) {
  const result = [front[0]!];
  for (let i = 1; i < front.length; i++) {
    const a = front[i - 1]!, b = front[i]!;
    const cuts = new Set<number>();
    for (const limit of limits) {
      const u = limit(a), v = limit(b);
      if (u * v < 0 && Math.min(Math.abs(u), Math.abs(v)) > EPS) cuts.add(u / (u - v));
    }
    for (const t of [...cuts].sort((u, v) => u - v)) {
      const x = a.x + t * (b.x - a.x);
      if (x - result.at(-1)!.x < 0.001 || b.x - x < 0.001) continue;
      result.push({ x, run: a.run + t * (b.run - a.run), street: a.street + t * (b.street - a.street) });
    }
    result.push(b);
  }
  return result;
}

function apron(frame: SquareFrame, front: Station[], patch: Patch) {
  const delta = (p: Station) => frame.level(p.x) - p.street;
  const excess = (side: number) => (p: Station) => side * delta(p) - CROSS * p.run;
  const stations = split(front, [excess(1), excess(-1)]);
  const flights = [1, -1].map(sign => {
    const gap = excess(sign);
    const worst = stations.reduce((a, b) => gap(a) > gap(b) ? a : b);
    const full = Math.max(0, sign * delta(worst));
    const count = gap(worst) > 0.0001 ? Math.ceil(full / RISE - EPS) : 0;
    // Share the rise with the apron. Low, broad treads keep the terrain transition
    // under the flight on a coarse grid, without exceeding either grade limit.
    const height = Math.max(gap(worst), Math.min(full, count * 0.1));
    const rise = height / (count || 1);
    const drop = (p: Station) => count ? Math.max(0, Math.min(sign * delta(p), height * gap(p) / gap(worst))) : 0;
    return { sign, count, rise, drop };
  });
  const rows = Math.max(0, ...flights.map(f => f.count > MAX_STEPS ? 0 : f.count));
  const landing = (p: Station) => frame.level(p.x) - flights[0]!.drop(p) + flights[1]!.drop(p);
  const walls: PadWall[] = [];
  const bays = split(stations, flights.flatMap(({ count, rise, drop }) =>
    Array.from({ length: count > MAX_STEPS ? 0 : count }, (_, k) => (p: Station) => drop(p) - k * rise)));
  const draw = () => {
    let openStart: number | undefined;
    for (let i = 1; i < bays.length; i++) {
      const a = bays[i - 1]!, b = bays[i]!;
      const low = landing(a), high = landing(b);
      const ends = [...(i === 1 ? [3] : []), ...(i === bays.length - 1 ? [1] : [])];
      patch([[a.x, -a.run, a.street], [b.x, -b.run, b.street], [b.x, 0, high], [a.x, 0, low]], ends);
      const flight = flights.find(f => Math.max(f.drop(a), f.drop(b)) > EPS);
      if (!flight) {
        openStart ??= a.x;
        if (i < bays.length - 1) continue;
      }
      if (openStart !== undefined && rows) {
        const right = flight ? a.x : b.x;
        patch(rectangle(frame, openStart, right, 0, rows * TREAD),
          [...(openStart === 0 ? [3] : []), ...(right === frame.width ? [1] : [])]);
        openStart = undefined;
      }
      if (!flight) continue;
      let length = rows * TREAD;
      if (flight.count <= MAX_STEPS) {
        const n = Math.ceil(Math.max(flight.drop(a), flight.drop(b)) / flight.rise - EPS);
        length -= n * TREAD;
      } else {
        walls.push({ from: frame.at(a.x, length), to: frame.at(b.x, length),
          bottom: Math.min(low, high, frame.level(a.x), frame.level(b.x)) - 0.2,
          top: Math.max(low, high, frame.level(a.x), frame.level(b.x)) + 0.12 });
      }
      if (length > EPS) patch([[a.x, 0, low], [b.x, 0, high], [b.x, length, high], [a.x, length, low]], ends);
    }
    // Merge all adjoining bays of each tread. Its last riser disappears into the climbing landing.
    for (const { sign, count, rise, drop } of flights) {
      if (count > MAX_STEPS) continue;
      for (let k = 0; k < count; k++) {
        let start: number | undefined;
        for (let i = 1; i < bays.length; i++) {
          const a = bays[i - 1]!, b = bays[i]!, offset = k * rise;
          if (Math.max(drop(a), drop(b)) > offset + EPS) start ??= a.x;
          if (start === undefined || (drop(b) > offset + EPS && i < bays.length - 1)) continue;
          const end = (rows - k) * TREAD;
          patch(rectangle(frame, start, b.x, end - TREAD, end, -sign * offset), [], "step");
          start = undefined;
        }
      }
    }
  };
  return { draw, walls, inset: rows * TREAD };
}

function outerKerbs(frame: SquareFrame, pads: GeneratedPad[]) {
  const { along, inward, polygon, width, depth } = frame;
  const edges = new Set([1, 2, 3]);
  for (const pad of pads) for (const { from } of pad.walls ?? []) {
    const x = from[0] - polygon[0]![0], z = from[1] - polygon[0]![1];
    const u = x * along[0] + z * along[1];
    if (x * inward[0] + z * inward[1] > depth + 0.1) edges.delete(2);
    else if (u < 0 || u > width) edges.delete(u < 0 ? 3 : 1);
  }
  return [...edges];
}

export function planSquare(id: string, role: string, settlement: string, village: boolean, building: PlannedBuilding,
  lines: readonly StreetLine[], previous: GeneratedPad[], input: StageInput, finished: Sample, blend: number) {
  const { pads, stations } = squareBed(id, settlement, building, lines, previous, input.sampleHeight, finished, blend);
  const frame = squareFrame(pads);
  const { placements, patch } = layer(frame, role, input.profile?.paving);
  // The pad corners went through recipe precision. Snap the two ends to the very same local X.
  stations.at(-1)!.x = frame.width;
  const entry = apron(frame, stations, patch);
  patch(rectangle(frame, 0, frame.width, entry.inset, frame.depth), outerKerbs(frame, pads));
  entry.draw();
  const r = PIT / 2;
  for (const { x, z } of squareLayout(frame, village).trees) {
    patch(rectangle(frame, x - r, x + r, z - r, z + r, PIT_LIFT), [0, 1, 2, 3], "pit");
  }
  return { pads, placements, walls: entry.walls };
}

/** Farthest door across the street that a crossing serves, metres. */
const CROSSING_REACH = 45;
/** Kept between a crossing and the ends of the square's front, metres. */
const CROSSING_END = 2;

/**
 * Where people cross to the square: straight ahead of the nearest of these doors that looks onto its front. The point
 * lies between the two, about the street's centre line; null when no door does.
 */
export function squareCrossing({ polygon, along, inward, width }: SquareFrame, doors: readonly Pick<EntranceRequest, "at" | "outward" | "room">[]): WorldPoint | null {
  let best: { reach: number; at: WorldPoint } | null = null;
  for (const { at: [x, z], outward: [ox, oz], room } of doors) {
    const facing = ox * inward[0] + oz * inward[1];
    if (facing < 0.5) continue;
    const dx = polygon[0]![0] - x, dz = polygon[0]![1] - z;
    const reach = (dx * inward[0] + dz * inward[1]) / facing;
    const side = (ox * reach - dx) * along[0] + (oz * reach - dz) * along[1];
    if (reach <= room || reach > CROSSING_REACH || side < CROSSING_END || side > width - CROSSING_END || (best && best.reach <= reach)) continue;
    const middle = (room + reach) / 2;
    best = { reach, at: [x + ox * middle, z + oz * middle] };
  }
  return best?.at ?? null;
}
