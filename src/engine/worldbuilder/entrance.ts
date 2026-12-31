/**
 * The way from a street into a building pad. A flight of steps stands between
 * the road edge and the pad, and meets the ground as the roads leave it: the
 * stages run before the bake, so the natural ground beside a road can be
 * metres off the surface people will walk on.
 *
 * A street below the pad: the flight goes down from the pad's edge. A street
 * above it: the flight starts where the pad's blend into the ground ends and
 * comes down into the pad's front margin. Pure and deterministic.
 */
import { SplineCorridorIndex, splineToPolyline } from "../terrain/landscape.ts";
import { padBakeFalloff } from "../terrain/terrainPads.ts";
import { sourceDistance } from "./field.ts";
import type { WorldPoint } from "./normalize.ts";
import type { StageTerrain } from "./stage.ts";
import type { CorridorLine } from "./streetCorridor.ts";
import { STAIR_ANGLE_DEG, STEP_FREE, WALL_FALLOFF, type PadStair } from "./terraces.ts";

/** Steps may be this steep where the usual angle does not fit, degrees. */
export const STAIR_MAX_ANGLE_DEG = 40;
/** Level ground kept between the foot of a flight and the building, metres. */
const LANDING = 0.6;
const PROBE_STEP = 0.1;
const ROOM_STEP = 0.25;

type Height = (x: number, z: number) => number | null;
/** A blend this gentle is walked without steps: rise per metre of it. */
const STEP_FREE_GRADE = STEP_FREE / WALL_FALLOFF;

/** How far a walled pad's blend reaches on these terrains, metres: a coarse grid bakes it wider than asked. */
export function wallBlend(terrains: readonly StageTerrain[]): number {
  return Math.max(WALL_FALLOFF, ...terrains.map(({ spacing }) => padBakeFalloff({ polygon: [], height: 0, falloff: WALL_FALLOFF }, spacing ?? 1)));
}

const grade = (degrees: number): number => Math.tan(degrees * Math.PI / 180);

/** The ground after the terrains' roads and streets are baked into it, by the bake's own corridor rule. */
export function roadGround(terrains: readonly StageTerrain[], natural: Height): Height {
  const roads = terrains.flatMap(({ splines }) => splines).filter((spline) => spline.coordinateSpace === "world")
    .map((spline) => new SplineCorridorIndex(splineToPolyline(spline).filter(({ segment }) => segment.deform?.enabled && segment.deform.flatten), 8))
    .filter((index) => !index.empty);
  if (roads.length === 0) return natural;
  return (x, z) => {
    const ground = natural(x, z);
    if (ground === null) return null;
    return roads.reduce((height, road) => {
      const hit = road.sample(x, z);
      if (!hit) return height;
      const level = hit.start.position[1] + (hit.end.position[1] - hit.start.position[1]) * hit.t;
      return height + (level - height) * hit.influence;
    }, ground);
  };
}

/** A road, with its level where a spline realises it (`StreetLine`). */
export interface RoadLine extends CorridorLine { heights?: readonly number[] }

/**
 * Free distance from a pad's front edge to the nearest realised road along
 * `outward`, over the whole edge; null when none is within `reach`.
 */
export function streetRoom(a: WorldPoint, b: WorldPoint, outward: WorldPoint, lines: readonly RoadLine[], reach: number): number | null {
  const mid: WorldPoint = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
  const near = reach + Math.hypot(b[0] - a[0], b[1] - a[1]) / 2;
  // Only the legs by this lot: a road can run across the whole world.
  const roads = lines.filter((line) => line.heights).flatMap(({ points, halfWidths }) => points.slice(1).flatMap((point, i) => {
    const from = points[i]!, reached = near + Math.max(halfWidths[i]!, halfWidths[i + 1]!);
    if (Math.min(from[0], point[0]) > mid[0] + reached || Math.max(from[0], point[0]) < mid[0] - reached
      || Math.min(from[1], point[1]) > mid[1] + reached || Math.max(from[1], point[1]) < mid[1] - reached) return [];
    const leg = { kind: "polyline" as const, points: [from, point], radii: [halfWidths[i]!, halfWidths[i + 1]!] };
    return sourceDistance(mid, leg) <= near ? [leg] : [];
  }));
  let room: number | null = null;
  for (const t of [0, 0.25, 0.5, 0.75, 1]) {
    const from: WorldPoint = [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
    for (let d = 0; d <= (room ?? reach); d += ROOM_STEP) {
      const point: WorldPoint = [from[0] + outward[0] * d, from[1] + outward[1] * d];
      if (!roads.some((road) => sourceDistance(point, road) === 0)) continue;
      room = Math.max(0, d - ROOM_STEP);
      break;
    }
  }
  return room;
}

export interface EntranceRequest {
  /** Middle of the pad's street edge, and the unit direction to the street. */
  at: WorldPoint;
  outward: WorldPoint;
  /** Pad level. */
  level: number;
  width: number;
  /** Free ground from the pad's edge to the road, metres. */
  room: number;
  /** Pad between its edge and the building, metres. */
  inside: number;
  /** `wallBlend`: the road must lie past it, or the pad pulls the road's ground along. */
  blend: number;
  /** `roadGround`. */
  ground: Height;
}

export interface EntranceFlight {
  /** null: the street meets the pad without steps. */
  stair: PadStair | null;
  /** false: it does not fit, and `stair` is the closest it gets. */
  fits: boolean;
  /** The street is above the pad. */
  down: boolean;
}

/**
 * The same way in once a soft bank has graded the yard (PSL.12): the ground eases from the pad to the street, so the
 * natural bumps between them ask for no steps.
 */
export function gradedYard(request: EntranceRequest): EntranceRequest {
  const { at, outward, level, room, ground } = request;
  const street = ground(at[0] + outward[0] * room, at[1] + outward[1] * room);
  if (street === null || room <= 0) return request;
  return { ...request, ground: (x, z) => {
    const t = Math.max(0, Math.min(1, ((x - at[0]) * outward[0] + (z - at[1]) * outward[1]) / room));
    return level + (street - level) * t * t * (3 - 2 * t);
  } };
}

/** The flight at the usual angle, else at the steepest allowed one. */
export function planEntrance(request: EntranceRequest): EntranceFlight {
  const usual = flightAt(request, STAIR_ANGLE_DEG);
  return usual.fits ? usual : flightAt(request, STAIR_MAX_ANGLE_DEG);
}

export function flightAt({ at, outward, level, width, room, inside, blend: reach, ground }: EntranceRequest, angleDeg: number): EntranceFlight {
  const point = (d: number): WorldPoint => [round(at[0] + outward[0] * d, 3), round(at[1] + outward[1] * d, 3)];
  const height = (d: number): number => ground(at[0] + outward[0] * d, at[1] + outward[1] * d) ?? level;
  const slope = grade(angleDeg);
  const blend = Math.min(reach, room);
  /** The bank between the flight and the road is walkable too. */
  const gentle = (from: number): boolean => {
    for (let d = from; d + 0.5 <= room; d += 0.5) if (Math.abs(height(d + 0.5) - height(d)) > 0.5 * grade(STAIR_ANGLE_DEG)) return false;
    return true;
  };
  const free = reach * STEP_FREE_GRADE;
  const rise = height(blend) - level;
  const clear = (difference: number): boolean => difference <= STEP_FREE || blend >= reach;
  if (rise > free) {
    const run = Math.max(blend, rise / slope);
    const available = blend + Math.max(0, inside - LANDING);
    const foot = Math.min(run, available);
    return {
      stair: { foot: point(blend - foot), head: point(blend), width, low: round(level, 2), high: round(level + rise, 2) },
      fits: run <= available + 1e-9 && clear(rise) && gentle(blend), down: true,
    };
  }
  for (let d = blend; d <= room + 1e-9; d += PROBE_STEP) {
    const drop = level - height(d);
    if (drop > d * slope || !gentle(d)) continue;
    if (Math.abs(drop) <= free) return { stair: null, fits: clear(Math.abs(drop)), down: drop < 0 };
    if (drop < 0) break;
    return { stair: { foot: point(d), head: point(0), width, low: round(level - drop, 2), high: round(level, 2) }, fits: clear(drop), down: false };
  }
  const drop = level - height(room);
  return {
    stair: drop > free ? { foot: point(room), head: point(0), width, low: round(level - drop, 2), high: round(level, 2) } : null,
    fits: false, down: false,
  };
}

function round(value: number, digits: number): number {
  return Number(value.toFixed(digits));
}
