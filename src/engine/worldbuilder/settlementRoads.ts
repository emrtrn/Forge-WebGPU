/**
 * The plan's roads where they run through a settlement (roads plan PRI.7e): a town's main road has kerbs and
 * sidewalks between its first and last lots, and is the country road again outside. Which classes change, and to
 * which recipe, is the region profile's `settlementRoads`. Whole spline segments change section, so a road keeps its
 * points and its line; the mesh builder narrows one section into the other where they meet. Pure, deterministic.
 */
import type { TerrainSpline, WorldTerrainSpline } from "../terrain/terrainTypes.ts";
import { coreSpans, type CoreShape } from "./core.ts";
import type { WorldPoint } from "./normalize.ts";
import { resolveRoadClass } from "./roadClass.ts";
import { roadSurface } from "./roadSpline.ts";
import { roadChain, settleStretches } from "./roadStretches.ts";
import type { GeneratedSpline, StageInput, StageTerrain } from "./stage.ts";

/** The settlement's section runs on this far past its core, metres. */
const PAST_CORE = 6;

export interface SettlementRoadsResult {
  terrains: StageTerrain[];
  /** The splines that changed. */
  splines: GeneratedSpline[];
}

/** The roads in `core` with the sections of a settlement of `type`; null when none changes. */
export function settlementRoads(input: Pick<StageInput, "recipe" | "profile" | "terrains">, type: string, core: CoreShape): SettlementRoadsResult | null {
  const classes = input.profile?.settlementRoads?.[type]?.roads;
  if (!classes) return null;
  const edges = new Map(input.recipe.plan.roadGraph.edges.map((edge) => [edge.id, edge.roadClass]));
  const splines: GeneratedSpline[] = [];
  const terrains = input.terrains.map((terrain): StageTerrain => {
    if (terrain.locked) return terrain;
    return {
      ...terrain, splines: terrain.splines.map((spline) => {
        const edge = input.recipe.generatedBy.splines[spline.id]?.edge;
        const roadClass = edge === undefined ? undefined : edges.get(edge);
        if (spline.coordinateSpace !== "world" || !roadClass || !classes[roadClass]) return spline;
        const inside = segmentsInside(spline, core);
        if (!inside.some(Boolean)) return spline;
        const road = resolveRoadClass(input.profile, roadClass, type);
        const changed: WorldTerrainSpline = {
          ...spline, coordinateSpace: "world",
          points: spline.points.map((point, i) => (inside[i - 1] || inside[i] ? { ...point, width: Math.max(point.width, road.groundWidth) } : point)),
          segments: spline.segments.map((segment, i) => (inside[i] ? { ...segment, ...roadSurface(road, segment.paint?.layerId) } : segment)),
        };
        splines.push({ landscapeId: terrain.id, spline: changed, edge: edge! });
        return changed;
      }),
    };
  });
  return splines.length ? { terrains, splines } : null;
}

/** Per segment of a chain of points, whether it takes the settlement's section. */
function segmentsInside(spline: TerrainSpline, core: CoreShape): boolean[] {
  const chain = roadChain(spline);
  if (!chain) return [];
  const { at, free } = chain, { points, segments } = spline;
  const spans = coreSpans(core, points.map(({ position }): WorldPoint => [position[0], position[2]]))
    .map(([from, to]): [number, number] => [from - PAST_CORE, to + PAST_CORE]);
  const inside = segments.map((_, i) => free[i]! && spans.some(([from, to]) => (at[i]! + at[i + 1]!) / 2 >= from && (at[i]! + at[i + 1]!) / 2 <= to));
  // A short piece of country road between the town and a node, or between two parts of the town, is the town's.
  settleStretches(chain, inside, false, (from, to) => !inside.some(Boolean) || segments.slice(from, to + 1).some((segment) => !segment.mesh?.enabled));
  settleStretches(chain, inside, true, (from, to) => from === 0 && to === inside.length - 1);
  return inside;
}
