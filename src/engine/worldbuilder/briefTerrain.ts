// Ported from Forge WebGL engine/worldbuilder/briefTerrain.ts @ forge-webgl-final (04b5fb23); docs/PORT_LOG.md §2.
/**
 * Macro terrain and water beds of a world brief (pilot step 3a,
 * docs/world-builder/WORLD_BRIEF.md): the ground every later step stands on.
 *
 * Valleys: each valley gives a ground from its sections (floor band and rock
 * line, east values), its floor profile, side slope and relief. The terrain is
 * the lowest of them, so two valleys meet at a ridge. Past its first and last
 * section a valley closes: the ground rises as it does up the side slopes.
 * Without a valley the ground is flat at the frame's datum.
 *
 * Relief (`terrain.relief`): rolling hills over the whole area and ridged
 * mountains (`macroRelief.ts`) added to the valley ground. The mountains stay
 * off explicit landmark pads and valley floors. Water does not lower them: it is
 * laid on the finished relief. Roads and buildings modify the finished surface
 * locally after routing and placement.
 * Hills keep `HILLS_KEPT_CLEAR` of their height on that clear ground.
 *
 * Water lines (`water[].line`, listed downstream) carve a bed along a smoothed
 * centreline. The bank level follows the ground along the centreline but never
 * rises downstream, and the valley opens from that level (`riverCourse.ts`); the
 * bed normally sits `bedDepth` and the surface `surfaceDepth` below it.
 * At a lake the river shallows to a riffle. Carving only lowers the ground.
 *
 * Lakes (`water[].polygon`) carve the editor's Lake bed shape
 * (`lakeBedTarget`) along the polygon rounded into a closed Catmull-Rom curve
 * (`lakeOutline`), so the shore has no corners: the surface sits `surfaceDepth` (default
 * `LAKE_SURFACE_DEPTH`) below the lowest ground on a ring `LAKE_TRANSITION`
 * wide outside the shore, so the ring holds the water in; the bed falls at
 * `LAKE_SHORE_SLOPE_DEG` from the shore to `bedDepth` (default `LAKE_DEPTH`)
 * below the surface, and outside the shore the ground eases back over the
 * bank. The uncut ring sets the level the inlets aim for. A low inlet or
 * another river cutting the ring lowers the lake. High banks grade back
 * over a wider strip.
 *
 * Pure and deterministic in world coordinates (tile edges agree). Dependency-free.
 * Writing heights into tiles is the caller's job (`tools/world/worldBriefBuild.ts`);
 * the editor's stages do not write terrain (plan decision 19).
 */
import type { WorldPoint } from "./normalize.ts";
import type { DistanceSource } from "./field.ts";
import { createMacroRelief, type ReliefProtection } from "./macroRelief.ts";
import { fbm, ridged } from "./noise.ts";
import { rimmedGround } from "./edgeRim.ts";
import { lakeBedDistance, lakeBedTarget, type LakeShelf } from "../terrain/lakeBed.ts";
import { islandHeight, islandOcean, type OceanContext } from "./island.ts";
import { islandMountainWeight } from "./islandRelief.ts";
import { RIFFLE, RIVER_REACH, riverProfiles, riverValley, type RiverFall, type RiverLine } from "./riverCourse.ts";
import { riverBedAt, riverBedPlan, riverDepthShare, riverDistances, WATER_BANK, WATER_BED_MARGIN, type RiverBedSections } from "./riverBed.ts";
import { COARSE_BANK, RIVER_LIP_MARGIN, riverRise, riverShape, riverShapeAt, type RiverShape } from "./riverShape.ts";
import {
  briefElevationToWorld,
  briefToWorld,
  NATURAL_LANDMARK,
  briefWorldBounds,
  DEFAULT_VALLEY_RELIEF,
  type BriefValley,
  type BriefValleyRelief,
  type BriefWater,
  type WorldBrief,
} from "./worldBrief.ts";

export { WATER_BANK, WATER_BED_MARGIN };
/** Share of the hills' height kept on the ground the mountains stay off. */
export const HILLS_KEPT_CLEAR = 0.35;
/** Four-octave fbm rarely leaves ±0.4: this brings the hills to about ±`height`. */
const HILLS_GAIN = 2.5;
/** Lake depth below its surface when the brief gives no `bedDepth`, metres. */
export const LAKE_DEPTH = 4;
/** Lake surface below the lowest ground around it when the brief gives no `surfaceDepth`, metres. */
export const LAKE_SURFACE_DEPTH = 0.4;
/** Slope of a lake bed from its shore, degrees. */
export const LAKE_SHORE_SLOPE_DEG = 14;
/** Ring outside a lake's shore over which the ground eases back, metres. */
export const LAKE_TRANSITION = 16;
/** Spacing of the shore samples that set a lake's level, metres. */
const LAKE_RING_SAMPLE = 4;
/** Water above the lake and depth of the river at the mouth, metres. */
const MOUTH_RISE = 0.3;
const MOUTH_DEPTH = 0.2;
/** At its source a river is a film of water, metres; its bed falls to the full depth over the next stretch. */
const SPRING_DEPTH = 0.03;
const SPRING_RUN = 14;
/** A river that starts this close to the map edge comes in from outside, metres. */
const EDGE_START = 8;
/** Length of the sill outside the shore, metres. */
const SILL = 8;
/** Reach of a settlement without a radius, metres. */
const SETTLEMENT_REACH = 150;
/** Spatial grid cell and the furthest a water query looks, metres. */
const WATER_REACH = RIVER_REACH;

interface ValleyRow {
  z: number;
  floorW: number;
  floorE: number;
  rockW: number;
  rockE: number;
}

interface ValleyShape {
  id: string;
  rows: ValleyRow[];
  /** World `[z, y]` floor profile, by `z`. */
  floor: Array<[number, number]>;
  slope: number;
  relief: BriefValleyRelief;
}

/** Where a point lies against its valley. */
export interface ValleyPosition {
  valleyId: string;
  /** Horizontal distance from the valley floor (0 on it). */
  slopeDistance: number;
  /** Distance past the rock line on the point's side; negative below it. */
  rockEdge: number;
}

export interface WaterCourse {
  id: string;
  water: BriefWater;
  width: number;
  /** Smoothed centreline, world XZ, downstream. */
  points: WorldPoint[];
  /** Index in `points` of each point its saved spline passes through: the `water.line` points, and a fall's own. */
  anchors: number[];
  /** World heights along `points`. */
  surface: number[];
  bed: number[];
  /** Bank height along `points`, and the width of the valley sides past the banks. */
  level: number[];
  side: number[];
  /** Steps in the level, downstream: where a waterfall belongs. */
  falls: RiverFall[];
  sections?: RiverBedSections;
  /** River beds version 2: the drawn cross-sections, over `sections`' lengths and depths. */
  shape?: RiverShape;
}

export interface WaterHit {
  course: WaterCourse;
  /** Horizontal distance from the centreline. */
  distance: number;
  /** Local half widths and bank slope length on this side. */
  halfWidth: number;
  halfBed: number;
  bank: number;
  /** Water surface height at the closest centreline point. */
  surface: number;
  bed: number;
  level: number;
  side: number;
}

export interface WaterLake {
  id: string;
  water: BriefWater;
  /** Shore, world XZ. */
  polygon: WorldPoint[];
  /** World height of the water surface. */
  surface: number;
  /** Bed depth below the surface, metres. */
  depth: number;
  shoreSlopeDeg: number;
  transition: number;
  /** Shallow shore shelf, from the brief. */
  shelf?: LakeShelf;
  /** World XZ bounds of the shore. */
  min: WorldPoint;
  max: WorldPoint;
}

export interface LakeHit {
  lake: WaterLake;
  /** Distance from the shore: positive inside the lake, negative outside. */
  inside: number;
}

export interface BriefTerrain {
  ocean?: OceanContext;
  /** Bare rock of a sheltered bay's cape (`naturalIslandCape.ts`). */
  coastRockMask?(x: number, z: number): number;
  /** Valley ground, before the water beds. */
  ground(x: number, z: number): number;
  /** River-only carve and local coordinates for the detail bake, before lakes. With `segments`, the banks at their full steepness. */
  riverSample?(x: number, z: number, segments?: readonly number[]): { height: number; hit: WaterHit; along: number; across: number; hold: number; carved: boolean } | null;
  /** Ground with water beds carved in, plus any geological shaping. */
  height(x: number, z: number): number;
  /** Net erosion height change in metres, bilinear on the lattice. Positive means soil gathered. */
  erosion?(x: number, z: number): number;
  /** The valley whose ground is here, or null without valleys. */
  valleyAt(x: number, z: number): ValleyPosition | null;
  /** The closest water line within reach, or null. */
  water(x: number, z: number): WaterHit | null;
  courses: WaterCourse[];
  lakes: WaterLake[];
  /** The lake whose shore is closest, within its bank, or null. */
  lake(x: number, z: number): LakeHit | null;
  /** Brief content this step reads but does not build yet. */
  deferred: string[];
}

function smoothstep(value: number): number {
  const t = Math.min(1, Math.max(0, value));
  return t * t * (3 - 2 * t);
}

function catmullRom(a: number, b: number, c: number, d: number, t: number): number {
  return 0.5 * (2 * b + (c - a) * t + (2 * a - 5 * b + 4 * c - d) * t * t + (3 * b - a - 3 * c + d) * t * t * t);
}

/** Most points a lake outline gains between two brief points. */
const LAKE_OUTLINE_STEPS = 6;
/** Spacing a lake outline aims for between its points, metres. */
const LAKE_OUTLINE_SAMPLE = 10;

/** Metres the shore of a brief with `lakeShores` stands out from its outline at most, in bays of about 19 m and 9 m. */
export const LAKE_SHORE_BAYS = 1.8;

/** A lake polygon rounded into a closed Catmull-Rom curve through its points. */
export function lakeOutline(polygon: readonly WorldPoint[]): WorldPoint[] {
  const count = polygon.length;
  if (count < 3) return [...polygon];
  const at = (index: number): WorldPoint => polygon[(index + count) % count]!;
  const points: WorldPoint[] = [];
  for (let segment = 0; segment < count; segment += 1) {
    const [a, b, c, d] = [at(segment - 1), at(segment), at(segment + 1), at(segment + 2)];
    const steps = Math.min(LAKE_OUTLINE_STEPS, Math.max(1, Math.ceil(Math.hypot(c[0] - b[0], c[1] - b[1]) / LAKE_OUTLINE_SAMPLE)));
    for (let step = 0; step < steps; step += 1) {
      const t = step / steps;
      points.push([catmullRom(a[0], b[0], c[0], d[0], t), catmullRom(a[1], b[1], c[1], d[1], t)]);
    }
  }
  return points;
}

function valleyShape(brief: WorldBrief, valley: BriefValley): ValleyShape {
  const rows = valley.sections
    .map((section): ValleyRow => {
      const [floorW, z] = briefToWorld(brief, [section.floor[0], section.north]);
      return {
        z,
        floorW,
        floorE: briefToWorld(brief, [section.floor[1], section.north])[0],
        rockW: briefToWorld(brief, [section.rock[0], section.north])[0],
        rockE: briefToWorld(brief, [section.rock[1], section.north])[0],
      };
    })
    .sort((a, b) => a.z - b.z);
  const floor = valley.floorProfile
    .map(({ north, elevation }): [number, number] => [briefToWorld(brief, [0, north])[1], briefElevationToWorld(brief, elevation)])
    .sort((a, b) => a[0] - b[0]);
  return {
    id: valley.id,
    rows,
    floor,
    slope: Math.tan(valley.sideSlopeDeg * Math.PI / 180),
    relief: { ...DEFAULT_VALLEY_RELIEF, ...valley.relief },
  };
}

/** Catmull-Rom through the rows by `z`; sections need not be evenly spaced. Held flat past the ends. */
function rowValue(shape: ValleyShape, z: number, read: (row: ValleyRow) => number): number {
  const { rows } = shape;
  const last = rows.length - 1;
  if (z <= rows[0]!.z) return read(rows[0]!);
  if (z >= rows[last]!.z) return read(rows[last]!);
  let index = 0;
  while (index < last - 1 && z > rows[index + 1]!.z) index += 1;
  const t = (z - rows[index]!.z) / (rows[index + 1]!.z - rows[index]!.z);
  const value = (at: number): number => read(rows[Math.min(last, Math.max(0, at))]!);
  return catmullRom(value(index - 1), value(index), value(index + 1), value(index + 2), t);
}

/** Linear along the profile, extended past its ends. */
function floorLevel(shape: ValleyShape, z: number): number {
  const { floor } = shape;
  if (floor.length === 1) return floor[0]![1];
  let index = 0;
  while (index < floor.length - 2 && z > floor[index + 1]![0]) index += 1;
  const [z0, y0] = floor[index]!;
  const [z1, y1] = floor[index + 1]!;
  return y0 + (y1 - y0) * (z - z0) / (z1 - z0);
}

function valleyPosition(shape: ValleyShape, x: number, z: number): ValleyPosition & { plain: number; floor: number } {
  const west = rowValue(shape, z, (row) => row.floorW);
  const east = rowValue(shape, z, (row) => row.floorE);
  const side = x < west ? west - x : x > east ? x - east : 0;
  const first = shape.rows[0]!.z;
  const lastZ = shape.rows[shape.rows.length - 1]!.z;
  const along = z < first ? first - z : z > lastZ ? z - lastZ : 0;
  const slopeDistance = along > 0 ? Math.hypot(side, along) : side;
  const rockEdge = (x < (west + east) / 2 ? rowValue(shape, z, (row) => row.rockW) - x : x - rowValue(shape, z, (row) => row.rockE)) + along;
  const floor = floorLevel(shape, z);
  const { slopeFoot } = shape.relief;
  const plain = floor + shape.slope * (Math.hypot(slopeDistance, slopeFoot) - slopeFoot);
  return { valleyId: shape.id, slopeDistance, rockEdge, plain, floor };
}

function valleyShapeGround(shape: ValleyShape, seed: number, x: number, z: number): number {
  const { slopeDistance: out, rockEdge, plain } = valleyPosition(shape, x, z);
  const { relief } = shape;
  const spurs = relief.spurs * smoothstep(out / 240) * fbm(x / 420, z / 150, 3, seed + 3);
  const rocky = relief.ridges * smoothstep((rockEdge + 60) / 120) * ridged(x / 150, z / 110, 4, seed + 5);
  const roughness = relief.noise * smoothstep(out / 160) * fbm(x / 130, z / 130, 4, seed) + spurs + rocky;
  const floorRoll = 0.6 * (1 - smoothstep(out / 30)) * fbm(x / 45, z / 45, 2, seed + 7);
  return plain + roughness + floorRoll;
}

/** PSL.1R: shaping, drainage and geology see only the natural landscape.
 * Keep the full brief for objects, road splines, vegetation and building pads. */
export function naturalLandscape(brief: WorldBrief): WorldBrief {
  return { ...brief, settlements: [], roads: { nodes: [], edges: [] }, landmarks: brief.landmarks.filter(({ role }) => !role.startsWith(NATURAL_LANDMARK)) };
}

/** Shared geometry for macro and local relief protection. */
export function briefProtectionSources(brief: WorldBrief, shapes = brief.valleys.map((valley) => valleyShape(brief, valley))) {
  const world = (point: [number, number]) => briefToWorld(brief, point);
  const nodes = new Map(brief.roads.nodes.map((node) => [node.id, world(node.at)]));
  const settlements = brief.settlements.map((settlement): DistanceSource => ({
    kind: "point", position: world(settlement.center), radius: settlement.radius ?? SETTLEMENT_REACH,
  }));
  const pads = brief.landmarks.flatMap((landmark): Array<{ source: DistanceSource; falloff: number }> => landmark.pad ? [{
    source: { kind: "point", position: world(landmark.at), radius: Math.hypot(...landmark.pad.size) / 2 },
    falloff: landmark.pad.falloff,
  }] : []);
  const roads = brief.roads.edges.flatMap((edge): DistanceSource[] => {
    const [from, to] = [nodes.get(edge.from), nodes.get(edge.to)];
    return from && to ? [{ kind: "polyline", points: [from, ...(edge.corridor ?? []).map(world), to] }] : [];
  });
  const water = brief.water.map((water): DistanceSource => (water.line
    ? { kind: "polyline", points: water.line.map(world) }
    : { kind: "polygon", polygon: lakeOutline(water.polygon!.map(world)) }));
  const valleyFloors = shapes.map((shape): DistanceSource => ({
    kind: "polygon",
    polygon: [...shape.rows.map((row): WorldPoint => [row.floorW, row.z]), ...[...shape.rows].reverse().map((row): WorldPoint => [row.floorE, row.z])],
  }));
  return { settlements, pads, roads, water, valleyFloors };
}

/** The brief's hills and mountains as a height offset, or null without relief. */
function reliefOffset(brief: WorldBrief, shapes: ValleyShape[], ocean?: OceanContext): ((x: number, z: number) => number) | null {
  const relief = brief.terrain.relief;
  if (!relief || (!relief.hills && !relief.mountains)) return null;
  const sources = briefProtectionSources(brief, shapes);
  const protections: ReliefProtection[] = [];
  const protect = (id: keyof typeof relief.clear, sources: DistanceSource[]): void => {
    if (sources.length) protections.push({ id, sources, ...relief.clear[id] });
  };
  protect("pads", sources.pads.map(({ source }) => source));
  protect("valleyFloors", sources.valleyFloors);
  const bounds = briefWorldBounds(brief);
  const mountains = relief.mountains;
  // The bounds reach past the terrain so the mountains stand at full height on its edges.
  const macro = createMacroRelief({
    // Brief seeds are uint32; macro relief's noise contract uses the same bits as int32.
    seed: brief.seed | 0,
    amplitude: mountains?.height ?? 0,
    lift: mountains?.lift ?? 0,
    wavelength: mountains?.wavelength ?? 500,
    spurStretch: mountains?.spurStretch ?? 1,
    // Brief: clockwise from north (-Z); macro relief: from +X towards +Z.
    directionDegrees: (mountains?.directionDeg ?? 0) - 90,
    bounds: { min: [bounds.min[0] - 64, bounds.min[1] - 64], max: [bounds.max[0] + 64, bounds.max[1] + 64] },
    edgeFade: 1,
    protections,
  });
  const hills = relief.hills;
  const form = brief.terrain.island?.reliefForm;
  const islandWeight = form && mountains && ocean
    ? islandMountainWeight(form, mountains.directionDeg, brief.seed, bounds, ocean)
    : undefined;
  // The macro mask is identically one inside the map when nothing is
  // protected (the outer fade starts 63 m beyond it). Bench halos can
  // extend beyond that plateau, so keep the original sampler out there.
  const full = !protections.length;
  const displacement = (x: number, z: number) => {
    const weight = islandWeight?.(x, z) ?? 1;
    let offset = mountains && weight > 0 ? macro.displacementAt(x, z) * weight : 0;
    if (hills && hills.height > 0) {
      const keep = full && x >= bounds.min[0] && x <= bounds.max[0] && z >= bounds.min[1] && z <= bounds.max[1]
        ? 1 : HILLS_KEPT_CLEAR + (1 - HILLS_KEPT_CLEAR) * macro.weightAt(x, z);
      offset += hills.height * HILLS_GAIN * fbm(x / hills.wavelength, z / hills.wavelength, 4, brief.seed + 7) * keep * (.5 + .5 * weight);
    }
    return offset;
  };
  return displacement;
}

/** Whether a river starting at this point rises there. Briefs from before the rivers crossed the map keep their plain starts. */
export function risesInside(brief: WorldBrief, [x, z]: WorldPoint): boolean {
  if (!brief.terrain.relief?.rim?.gates) return false;
  const { min, max } = briefWorldBounds(brief);
  return Math.min(x - min[0], max[0] - x, z - min[1], max[1] - z) >= EDGE_START;
}

export function createBriefTerrain(brief: WorldBrief): BriefTerrain {
  const seed = brief.seed;
  const shapes = brief.valleys.map((valley) => valleyShape(brief, valley));
  const datum = briefElevationToWorld(brief, 0);
  const deferred: string[] = [];
  const ocean = islandOcean(brief);
  const relief = reliefOffset(brief, shapes, ocean);

  const valleyGround = (x: number, z: number): number => {
    if (shapes.length === 0) return datum;
    let lowest = Infinity;
    for (const shape of shapes) lowest = Math.min(lowest, valleyShapeGround(shape, seed, x, z));
    return lowest;
  };
  const surface = ocean ? relief : relief ? (x: number, z: number) => valleyGround(x, z) + relief(x, z) : valleyGround;
  const base = ocean
    ? (x: number, z: number): number => {
      // The seabed depends only on distance. Never sample mountain noise there.
      const d = ocean.distance(x, z);
      return islandHeight(brief, ocean, x, z, d < 0 ? 0 : surface?.(x, z) ?? 0, d);
    }
    : surface ?? valleyGround;
  const ground = rimmedGround(brief, base);
  const valleyAt = (x: number, z: number): ValleyPosition | null => {
    let best: (ValleyPosition & { plain: number }) | null = null;
    for (const shape of shapes) {
      const position = valleyPosition(shape, x, z);
      if (!best || position.plain < best.plain) best = position;
    }
    return best ? { valleyId: best.valleyId, slopeDistance: best.slopeDistance, rockEdge: best.rockEdge } : null;
  };

  const plans = brief.water.filter(water => !water.line).map(water =>
    waterLake(water, lakeOutline(water.polygon!.map(point => briefToWorld(brief, point))), ground));
  const lakes = plans.map(plan => plan.lake);
  const inlets = new Map<BriefWater, WaterLake>();
  const lines: Array<RiverLine & { water: BriefWater }> = [];
  for (const water of brief.water) {
    if (!water.line) continue;
    if (water.width === undefined || water.bedDepth === undefined || water.surfaceDepth === undefined) {
      throw new Error(`terrain: water ${water.id} needs width, bedDepth and surfaceDepth to carve its bed`);
    }
    const line = water.line.map(point => briefToWorld(brief, point));
    const lake = lakes.find(l => lakeBedDistance(l.polygon, ...line.at(-1)!) >= -LAKE_TRANSITION);
    if (lake) inlets.set(water, lake);
    lines.push({
      water, line, smooth: true, halfWidth: water.width / 2, halfBed: water.width / 2 + WATER_BED_MARGIN,
      flat: WATER_BANK, surfaceDepth: water.surfaceDepth, ...(lake && { mouth: lake.surface + MOUTH_RISE }),
    });
  }
  const profiles = riverProfiles(lines, ground);
  const sills = new Map<BriefWater, number>();
  const courses = lines.map(({ water, halfBed }, index): WaterCourse => {
    const { points, anchors, level, side, falls, surface } = profiles[index]!;
    const depth = water.bedDepth! - water.surfaceDepth!;
    const bed = surface.map(y => y - depth);
    if (risesInside(brief, points[0]!)) {
      for (let i = 0, run = 0; i < points.length && run < SPRING_RUN; i++) {
        bed[i] = surface[i]! - (SPRING_DEPTH + (depth - SPRING_DEPTH) * smoothstep(run / SPRING_RUN));
        const [a, b] = [points[i]!, points[i + 1] ?? points[i]!];
        run += Math.hypot(b[0] - a[0], b[1] - a[1]);
      }
    }
    const lake = inlets.get(water);
    if (lake) {
      const mouth = surface.at(-1)!;
      lake.surface = Math.min(lake.surface, mouth - MOUTH_RISE);
      const length = points.reduce((sum, [x, z], i) => {
        const prev = points[i - 1];
        return prev ? sum + Math.hypot(x - prev[0], z - prev[1]) : sum;
      }, 0);
      const reach = Math.min(length, RIFFLE) || 1;
      let upstream = 0;
      for (let i = points.length - 1; i >= 0; i--) {
        const [x, z] = points[i]!, next = points[i + 1];
        if (next) upstream += Math.hypot(x - next[0], z - next[1]);
        // Allow for a slanting crossing and the samples either side of the sill.
        const sill = SILL + halfBed + 2;
        const shore = -lakeBedDistance(lake.polygon, x, z) - sill;
        const t = smoothstep(Math.min(upstream / reach, shore / Math.max(1, reach - sill)));
        if (brief.riverBeds && t < 1) sills.set(water, i);
        bed[i] = surface[i]! - (MOUTH_DEPTH + (depth - MOUTH_DEPTH) * t);
      }
    }
    return { id: water.id, water, width: water.width!, points, anchors, level, side, falls, surface, bed };
  });

  // Index in the original cell traversal order (including distance ties
  // at joints). No strings or nine-cell search in the height sampler.
  type Leg = { course: number; index: number; x: number; z: number; dx: number; dz: number; lengthSq: number };
  const grid = new Map<string, { cx: number; cz: number; legs: Leg[] }>();
  const cell = (value: number): number => Math.floor(value / WATER_REACH);
  courses.forEach(({ points }, course) => {
    for (let index = 0; index < points.length - 1; index++) {
      const [x, z] = points[index]!, [u, v] = points[index + 1]!, dx = u - x, dz = v - z;
      const leg = { course, index, x, z, dx, dz, lengthSq: dx * dx + dz * dz || 1 };
      for (let cx = cell(Math.min(x, u)); cx <= cell(Math.max(x, u)); cx++) {
        for (let cz = cell(Math.min(z, v)); cz <= cell(Math.max(z, v)); cz++) {
          const key = `${cx}_${cz}`;
          const bucket = grid.get(key);
          if (bucket) bucket.legs.push(leg);
          else grid.set(key, { cx, cz, legs: [leg] });
        }
      }
    }
  });
  const neighbourhood = new Map<number, Map<number, Leg[]>>();
  for (const { cx, cz, legs } of [...grid.values()].sort((a, b) => a.cx - b.cx || a.cz - b.cz)) {
    for (let x = cx - 1; x <= cx + 1; x++) {
      const column = neighbourhood.get(x) ?? new Map<number, Leg[]>();
      neighbourhood.set(x, column);
      for (let z = cz - 1; z <= cz + 1; z++) {
        const entries = column.get(z) ?? [];
        for (const leg of legs) entries.push(leg);
        column.set(z, entries);
      }
    }
  }
  const segmentsAt = (x: number, z: number) => neighbourhood.get(cell(x))?.get(cell(z));

  /** The closest point of each course within reach. */
  const projections = (x: number, z: number) => {
    const best = new Map<number, { distance: number; index: number; t: number }>();
    const entries = segmentsAt(x, z);
    if (!entries) return best;
    for (let i = 0; i < entries.length; i++) {
      const leg = entries[i]!, { course, index, dx, dz } = leg;
      const a = x - leg.x, b = z - leg.z;
      const t = Math.min(1, Math.max(0, (a * dx + b * dz) / leg.lengthSq));
      const u = a - dx * t, v = b - dz * t;
      const previous = best.get(course);
      const limit = previous?.distance ?? WATER_REACH;
      if (u * u + v * v > limit * limit + 1e-8) continue;
      const distance = Math.hypot(u, v);
      if (distance <= WATER_REACH && (!previous || distance < previous.distance)) best.set(course, { distance, index, t });
    }
    return best;
  };

  const arcs = brief.riverBeds ? courses.map(c => riverDistances(c.points)) : [];
  if (brief.riverBeds) {
    const joints = courses.map((): number[] => []);
    courses.forEach((course, i) => {
      if (inlets.has(course.water)) return;
      for (const [j, hit] of projections(...course.points.at(-1)!)) {
        if (i === j || hit.distance > courses[j]!.width / 2) continue;
        const arc = arcs[j]!, { index, t } = hit;
        joints[j]!.push(arc[index]! + (arc[index + 1]! - arc[index]!) * t);
      }
    });
    courses.forEach((course, i) => {
      const arc = arcs[i]!, sill = sills.get(course.water);
      const mouth = sill === undefined ? Infinity : Math.min(arc[sill]!, arc.at(-1)! - RIFFLE - SILL);
      const input = { ...course, arc, ground, seed: seed + i, joints: joints[i]!, mouth };
      const plan = riverBedPlan(input);
      course.sections = plan.sections;
      if (brief.riverBeds === 2) course.shape = riverShape(input, plan);
    });
  }

  const sectionAt = (x: number, z: number, courseIndex: number, distance: number, index: number, t: number, crisp = false) => {
    const course = courses[courseIndex]!;
    const lerp = (values: number[]): number => values[index]! + (values[index + 1]! - values[index]!) * t;
    const surface = lerp(course.surface), bed = lerp(course.bed), level = lerp(course.level), side = lerp(course.side);
    const section = course.sections && riverBedAt(course.sections, lerp(arcs[courseIndex]!));
    if (!section || section.hold === 1) {
      const halfWidth = course.width / 2;
      return { course, distance, surface, bed, level, side, halfWidth, halfBed: halfWidth + WATER_BED_MARGIN, bank: WATER_BANK };
    }
    const a = course.points[index]!, b = course.points[index + 1]!;
    const right = (b[0] - a[0]) * (z - a[1]) >= (b[1] - a[1]) * (x - a[0]);
    const halfBed = right ? section.right : section.left;
    const bank = right ? section.rightBank : section.leftBank;
    const across = right ? distance : -distance;
    if (course.shape) {
      const s = riverShapeAt(course.shape, section.distance);
      const lip = Math.abs(right ? s.rightLip : s.leftLip);
      const run = Math.max(crisp ? 0 : COARSE_BANK, lip - Math.abs(right ? s.rightToe : s.leftToe));
      const toe = lip - run;
      const rise = riverRise(s, Math.max(-toe, Math.min(toe, across)), surface - bed);
      return { course, distance, surface, bed: surface + rise, level, side, along: section.distance, across, hold: section.hold,
        halfWidth: toe, halfBed: toe, bank: run };
    }
    const share = riverDepthShare(section, across);
    return { course, distance, surface, bed: surface - (surface - bed) * share, level, side,
      along: section.distance, across, hold: section.hold,
      halfWidth: halfBed - WATER_BED_MARGIN, halfBed, bank };
  };
  const nearby = (x: number, z: number, crisp = false) => {
    if (courses.length !== 1) {
      return [...projections(x, z)].map(([i, { distance, index, t }]) => sectionAt(x, z, i, distance, index, t, crisp));
    }
    // The common single river needs no map or intermediate hit objects.
    const entries = segmentsAt(x, z);
    if (!entries) return [];
    let distance = WATER_REACH, index = -1, at = 0;
    for (let i = 0; i < entries.length; i++) {
      const leg = entries[i]!, { dx, dz } = leg;
      const a = x - leg.x, b = z - leg.z;
      const t = Math.min(1, Math.max(0, (a * dx + b * dz) / leg.lengthSq));
      const u = a - dx * t, v = b - dz * t;
      if (u * u + v * v > distance * distance + 1e-8) continue;
      const d = Math.hypot(u, v);
      if (d < distance || (index < 0 && d === distance)) { distance = d; index = leg.index; at = t; }
    }
    return index < 0 ? [] : [sectionAt(x, z, 0, distance, index, at, crisp)];
  };

  const carve = (result: number, hits: WaterHit[]): number => {
    for (const hit of hits) {
      const side = hit.course.sections ? Math.min(hit.side, RIVER_REACH - hit.halfBed - hit.bank) : hit.side;
      result = Math.min(result, riverValley(result, hit.level, hit.distance - hit.halfBed, hit.bank, side));
    }
    for (const hit of hits) {
      const weight = 1 - smoothstep((hit.distance - hit.halfBed) / hit.bank);
      if (weight > 0) result = Math.min(result, result + (hit.bed - result) * weight);
    }
    return result;
  };
  const riverCarved = !courses.length ? ground : (x: number, z: number, skip?: WaterLake): number => {
    if (!segmentsAt(x, z)) return ground(x, z);
    const all = nearby(x, z);
    return carve(ground(x, z), skip ? all.filter(hit => inlets.get(hit.course.water) !== skip) : all);
  };
  // The fine grid supplies the segments within carving reach of its block.
  // Multiple valleys can lower each other, so retain the full query there.
  function localHits(x: number, z: number, segments: readonly number[]) {
    const { points } = courses[0]!;
    let best = Infinity, index = 0, at = 0;
    for (const i of segments) {
      const a = points[i]!, b = points[i + 1]!;
      const dx = b[0] - a[0], dz = b[1] - a[1], u = x - a[0], v = z - a[1];
      const t = Math.max(0, Math.min(1, (u * dx + v * dz) / (dx * dx + dz * dz || 1)));
      const d = (u - t * dx) ** 2 + (v - t * dz) ** 2;
      if (d < best) { best = d; at = t; index = i; }
    }
    return [sectionAt(x, z, 0, Math.sqrt(best), index, at, true)];
  }
  const riverSample: BriefTerrain["riverSample"] = (x, z, segments) => {
    const hits = segments && courses.length === 1 ? localHits(x, z, segments) : nearby(x, z, !!segments);
    if (!hits.length) return null;
    const hit = hits.reduce((a, b) => a.distance <= b.distance ? a : b);
    if (segments && (hit.hold === undefined || hit.distance >= hit.halfBed + hit.bank + (hit.course.shape ? RIVER_LIP_MARGIN : 0))) return null;
    const natural = ground(x, z), height = carve(natural, hits);
    return { height, hit, carved: height < natural, along: hit.along ?? 0, across: hit.across ?? 0, hold: hit.hold ?? 1 };
  };
  // An inlet holds its own sill. A different river can still cut through it.
  for (const { lake, highest } of plans) {
    if (courses.some(course => inlets.get(course.water) !== lake)) {
      const { lowest } = shoreLevels(lake, (x, z) => riverCarved(x, z, lake));
      lake.surface = Math.min(lake.surface, lowest - (lake.water.surfaceDepth ?? LAKE_SURFACE_DEPTH));
    }
    lake.transition = Math.max(LAKE_TRANSITION, Math.min(48, 3 * (highest - lake.surface)));
  }
  // The outline runs in chords of about ten metres. Bays push the shore out from it, never in: whatever was planned
  // against the outline (a river's mouth, the seed of the water) stays in the lake.
  const shoreDistance = (lake: WaterLake, x: number, z: number): number => {
    const inside = lakeBedDistance(lake.polygon, x, z);
    const near = brief.lakeShores ? smoothstep((LAKE_TRANSITION - 2 - Math.abs(inside)) / 10) : 0;
    if (!near) return inside;
    // A river's own mouth and sill keep their shape.
    const open = nearby(x, z).reduce((least, hit) => Math.min(least, smoothstep((hit.distance - hit.halfBed - 3) / 6)), 1);
    const bays = 0.7 * fbm(x / 19, z / 19, 1, brief.seed + 41) + 0.3 * fbm(x / 9, z / 9, 1, brief.seed + 43);
    return inside + LAKE_SHORE_BAYS * near * open * smoothstep(0.5 + 2 * bays);
  };
  const lakeHits = (x: number, z: number): LakeHit[] => lakes
    .filter((lake) => x > lake.min[0] - lake.transition && x < lake.max[0] + lake.transition
      && z > lake.min[1] - lake.transition && z < lake.max[1] + lake.transition)
    .map((lake) => ({ lake, inside: shoreDistance(lake, x, z) }))
    .filter((hit) => hit.inside > -hit.lake.transition);
  const height = !lakes.length ? riverCarved : (x: number, z: number): number => {
    let result = riverCarved(x, z);
    if (lakes.length === 1) {
      const { min, max, transition } = lakes[0]!;
      if (x <= min[0] - transition || x >= max[0] + transition || z <= min[1] - transition || z >= max[1] + transition) return result;
    }
    for (const { lake, inside } of lakeHits(x, z)) {
      // Keep the wet margin. On a tall bank grade the rest of the cut back to the hillside.
      const margin = 2;
      const graded = inside < -margin && lake.transition > LAKE_TRANSITION;
      let target = lakeBedTarget(lake.surface, lake.depth, lake.shoreSlopeDeg, lake.transition, graded ? -margin : inside, lake.shelf);
      if (graded) {
        const grade = Math.max(0.64, (result - target) / (lake.transition - margin));
        target += (-inside - margin) * grade;
      }
      // Don't shave the sill off where the wet margin crosses the channel.
      if (inside < 0 && inside >= -SILL && target < lake.surface + 0.05 && inlets.size &&
        nearby(x, z).some(hit => inlets.get(hit.course.water) === lake && hit.distance <= hit.halfBed)) {
        target = lake.surface + 0.05;
      }
      result = Math.min(result, target);
    }
    return result;
  };
  const lake = !lakes.length ? () => null : (x: number, z: number): LakeHit | null =>
    lakeHits(x, z).reduce<LakeHit | null>((best, hit) => (!best || hit.inside > best.inside ? hit : best), null);
  const water = !courses.length ? () => null : (x: number, z: number): WaterHit | null =>
    !segmentsAt(x, z) ? null : nearby(x, z).reduce<WaterHit | null>((closest, hit) => (!closest || hit.distance < closest.distance ? hit : closest), null);

  return { ground, height, valleyAt, water, courses, lakes, lake, deferred, ...(arcs.length ? { riverSample } : {}), ...(ocean ? { ocean } : {}) };
}

function shoreLevels({ polygon, min, max }: Pick<WaterLake, "polygon" | "min" | "max">, ground: BriefTerrain["ground"]) {
  const centre: WorldPoint = [(min[0] + max[0]) / 2, (min[1] + max[1]) / 2];
  let lowest = Infinity, highest = -Infinity;
  polygon.forEach((a, index) => {
    const b = polygon[(index + 1) % polygon.length]!;
    const steps = Math.max(1, Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1]) / LAKE_RING_SAMPLE));
    for (let step = 0; step < steps; step += 1) {
      const [x, z] = [a[0] + (b[0] - a[0]) * step / steps, a[1] + (b[1] - a[1]) * step / steps];
      // Out from the shore, away from the lake's centre, across the ring.
      const out = Math.hypot(x - centre[0], z - centre[1]) || 1;
      const shore = ground(x, z);
      highest = Math.max(highest, shore);
      lowest = Math.min(lowest, shore);
      for (const reach of [LAKE_TRANSITION / 2, LAKE_TRANSITION]) {
        lowest = Math.min(lowest, ground(x + (x - centre[0]) / out * reach, z + (z - centre[1]) / out * reach));
      }
    }
  });
  return { lowest, highest };
}

function waterLake(water: BriefWater, polygon: WorldPoint[], ground: BriefTerrain["ground"]): { lake: WaterLake; highest: number } {
  const xs = polygon.map(([x]) => x);
  const zs = polygon.map(([, z]) => z);
  const min: WorldPoint = [Math.min(...xs), Math.min(...zs)];
  const max: WorldPoint = [Math.max(...xs), Math.max(...zs)];
  const { lowest, highest } = shoreLevels({ polygon, min, max }, ground);
  const lake: WaterLake = {
    id: water.id,
    water,
    polygon,
    surface: lowest - (water.surfaceDepth ?? LAKE_SURFACE_DEPTH),
    depth: water.bedDepth ?? LAKE_DEPTH,
    shoreSlopeDeg: LAKE_SHORE_SLOPE_DEG,
    transition: LAKE_TRANSITION,
    ...(water.shelf && water.shelf.width > 0 ? { shelf: water.shelf } : {}),
    min,
    max,
  };
  return { lake, highest };
}
