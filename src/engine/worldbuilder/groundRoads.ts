/**
 * Roads by the ground they cross (roads plan PRI.8f): a track over steep hills is a mountain road as a whole, and
 * along it the flat, low ground by water turns to mud and the steepest slopes to rock. Which classes change, and to
 * which recipe, is the region profile's `groundRoads`; a road keeps its points and its line. Read on the natural
 * ground, before any road is levelled into it. Pure, deterministic.
 */
import { valueNoise } from "../environment/surfaceResponse.ts";
import type { WorldTerrainSpline } from "../terrain/terrainTypes.ts";
import type { WorldPoint } from "./normalize.ts";
import { resolveGroundRoad, resolveRoadClass, type ResolvedRoadClass } from "./roadClass.ts";
import { roadSurface } from "./roadSpline.ts";
import { roadChain, settleStretches } from "./roadStretches.ts";
import type { StageInput, StageTerrain } from "./stage.ts";

/** Mean slope of the land under a road from which it is a mountain road, degrees. */
const HILLSIDE_DEG = 11;
/** The land's slope from which a stretch is rocky, degrees. */
const ROCKY_DEG = 20;
/** Wet ground: gently sloping, no higher than `WET_RISE` over water within `WET_REACH`, or a hollow of the land. */
const WET_DEG = 9;
const WET_REACH = 80;
const WET_RISE = 4;
const HOLLOW_REACH = 35;
const HOLLOW_DEPTH = 1.5;
/** Suitable ground is taken in patches about this long, metres, over this share of it. */
const PATCH = 55;
const PATCH_SHARE = 0.65;
/** A road leaves its nodes in its own section for this long, metres. */
const END_ROOM = 24;

/** A water surface near its shore: points along it and their height. */
export interface GroundWater {
  readonly points: readonly WorldPoint[];
  readonly surface: (index: number) => number;
}

export interface GroundRoadsInput extends Pick<StageInput, "recipe" | "profile" | "sampleHeight"> {
  readonly terrain: StageTerrain;
  readonly water: readonly GroundWater[];
}

/** The terrain's roads whose section the ground changes. */
export function groundRoads({ recipe, profile, sampleHeight, terrain, water }: GroundRoadsInput): WorldTerrainSpline[] {
  const classes = profile?.groundRoads;
  if (!classes) return [];
  const edges = new Map(recipe.plan.roadGraph.edges.map((edge) => [edge.id, edge.roadClass]));
  const height = (x: number, z: number): number => sampleHeight(x, z) ?? Number.NaN;
  const slopeDeg = (x: number, z: number): number =>
    Math.atan(Math.hypot(height(x + 4, z) - height(x - 4, z), height(x, z + 4) - height(x, z - 4)) / 8) * 180 / Math.PI;
  const wet = (x: number, z: number): boolean => {
    if (!(slopeDeg(x, z) <= WET_DEG)) return false;
    const here = height(x, z);
    if (water.some(({ points, surface }) => points.some((at, i) => Math.hypot(at[0] - x, at[1] - z) <= WET_REACH && here - surface(i) <= WET_RISE))) return true;
    let around = 0;
    for (let i = 0; i < 8; i += 1) around += height(x + HOLLOW_REACH * Math.cos(i * Math.PI / 4), z + HOLLOW_REACH * Math.sin(i * Math.PI / 4)) / 8;
    return around - here >= HOLLOW_DEPTH;
  };
  // Suitable ground comes in patches; the two kinds draw theirs apart.
  const patch = (x: number, z: number, seed: number): boolean => valueNoise(x / PATCH + seed, z / PATCH - seed) < 0.5 + (PATCH_SHARE - 0.5) * 0.7;

  return terrain.splines.flatMap((spline) => {
    const edge = recipe.generatedBy.splines[spline.id]?.edge;
    const roadClass = edge === undefined ? undefined : edges.get(edge);
    const specs = roadClass && classes[roadClass];
    const chain = specs && spline.coordinateSpace === "world" ? roadChain(spline) : null;
    if (!chain || !roadClass || !specs) return [];
    const { at, free } = chain, length = at.at(-1)!;
    const middles = spline.segments.map((_, i): WorldPoint => {
      const [a, b] = [spline.points[i]!.position, spline.points[i + 1]!.position];
      return [(a[0] + b[0]) / 2, (a[2] + b[2]) / 2];
    });
    const slopes = middles.map(([x, z]) => slopeDeg(x, z) || 0);
    const own = resolveRoadClass(profile, roadClass);
    const hilly = specs.hillside && slopes.reduce((sum, slope, i) => sum + slope * (at[i + 1]! - at[i]!), 0) / length >= HILLSIDE_DEG;
    const sections: (ResolvedRoadClass | null)[] = spline.segments.map(({ mesh }) => (hilly && mesh?.enabled ? resolveGroundRoad(profile, roadClass, "hillside") : null));
    const stretch = (kind: "soft" | "rocky", suits: (i: number) => boolean): void => {
      if (!specs[kind]) return;
      const open = { at, free: free.map((value, i) => value && at[i]! >= END_ROOM && at[i + 1]! <= length - END_ROOM && !taken[i]) };
      const flags = middles.map((_, i) => open.free[i]! && suits(i));
      settleStretches(open, flags, false);
      settleStretches(open, flags, true);
      const section = resolveGroundRoad(profile, roadClass, kind);
      flags.forEach((flag, i) => { if (flag) { sections[i] = section; taken[i] = true; } });
    };
    const taken: boolean[] = [];
    stretch("soft", (i) => patch(...middles[i]!, 7) && wet(...middles[i]!));
    stretch("rocky", (i) => slopes[i]! >= ROCKY_DEG && patch(...middles[i]!, 31));
    if (!sections.some((section) => section && section.meshAsset !== own.meshAsset)) return [];
    return [{
      ...spline, coordinateSpace: "world",
      points: spline.points.map((point, i) => ({ ...point, width: Math.max(point.width, sections[i - 1]?.groundWidth ?? 0, sections[i]?.groundWidth ?? 0) })),
      segments: spline.segments.map((segment, i) => (sections[i] ? { ...segment, ...roadSurface(sections[i], segment.paint?.layerId) } : segment)),
    } satisfies WorldTerrainSpline];
  });
}
