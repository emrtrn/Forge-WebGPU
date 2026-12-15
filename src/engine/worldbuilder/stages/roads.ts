// Ported from Forge WebGL engine/worldbuilder/stages/roads.ts @ forge-webgl-final (04b5fb23); docs/PORT_LOG.md §2.
/**
 * `roads` stage: turns each `recipe.plan.roadGraph` edge into one World Terrain
 * spline (World Builder plan v0.4 §13, F1 steps 6 and 8).
 *
 * Spline data only (decision 19): the road mesh and its collision come from
 * the spline's segment `mesh` config (the region profile's `meshAsset`), and
 * the segments carry the deform/paint config the editor's explicit Deform /
 * Paint buttons use. The stage never edits terrain heights or paint itself.
 *
 * Route (`route.ts`): the edge's guide polyline, else the straight line, when
 * it keeps to the class's slope limit and stays out of water and protected
 * areas; otherwise the slope-aware solver's route around the problem. Points
 * are at most `ROUTE_SPACING` apart and set on the terrain height. What the
 * route still breaks — steep legs, tight bends, water crossings — is reported.
 *
 * Bridges (`bridges.ts`): each river crossing gets a level deck at a fixed
 * height; the span's segment neither deforms nor paints the terrain, so the
 * river runs on under it, and a greybox deck (`structure.bridge`) stands there.
 * Lakes are walls for the route.
 *
 * Junctions (`junctions.ts`): where three or more roads meet, the two of the
 * highest class run through the node and the others end at their edge.
 *
 * Heights (`roadProfile.ts`): each road's vertical profile is designed for its
 * class's slope limit, cutting into or filling over ground that is steeper.
 * Roads are solved by class (highest first, ties by edge id); a road takes the
 * height of an earlier road where it joins or crosses it. Where joined heights
 * force a steeper grade it is spread evenly and reported.
 *
 * The spline lives on the World Terrain under the edge's start node (else its
 * end node). Ids derive from edge ids, so a re-run updates the same spline.
 */
import { SHAPE_PRIMITIVE_SIZE, shapeAssetId } from "../../forgeImport/primitiveIds.ts";
import type { LayoutPlacement } from "../../forgeImport/placementSource.ts";
import { oceanLandDistance } from "../island.ts";
import { bridgeRoute, type BridgeRiver, type BridgeSpan } from "../bridges.ts";
import { resolveJunctions, type JunctionRoad } from "../junctions.ts";
import { DEFAULT_RIVER_HALF_WIDTH } from "../masks.ts";
import type { WorldPoint } from "../normalize.ts";
import type { RoadEdge } from "../recipe.ts";
import type { ResolvedRoadClass } from "../roadClass.ts";
import { roadSpec, roadSpline, routeHeights, terrainAt } from "../roadSpline.ts";
import { boundRoadProfile, designRoadNetwork, designRoadProfile } from "../roadProfile.ts";
import { MOUNTAIN_ACCESS_GRADE, ROAD_GRADE_TOLERANCE, SIDE_STREET_GRADE, settlementRoadLimitsDeg, usesHillsideAccess } from "../settlementAccess.ts";
import { slopeGrade } from "../settlementTopography.ts";
import { circumradius, MAX_ROUTE_POINTS, planRoute, type RouteRequest, type RouteResult } from "../route.ts";
import type { GeneratedPlacement, GeneratedSpline, StageOutput, StageTerrain, WorldStage } from "../stage.ts";
import { ROAD_CLASSES } from "../vocabulary.ts";

export { ROUTE_SPACING } from "../route.ts";

export const ROADS_STAGE_ID = "roads";
/** Greybox bridge deck: thickness, extra width beyond the road, colour. */
const DECK_THICKNESS = 0.8;
const DECK_EXTRA_WIDTH = 1;
const DECK_COLOR = "#9c968c";
const ACCESS_EARTHWORK_M = 4;

/** Spline id of the road that realises a plan edge. */
export function roadSplineId(edgeId: string): string {
  return `wb-road-${edgeId}`;
}

export const roadsStage: WorldStage = {
  id: ROADS_STAGE_ID,
  label: "Roads",
  run(input): StageOutput {
    const { nodes, edges } = input.recipe.plan.roadGraph;
    const positions = new Map(nodes.map((node) => [node.id, node.position]));
    const routed: Array<{ edge: RoadEdge; terrain: StageTerrain; spec: ResolvedRoadClass; road: JunctionRoad; hillside: boolean }> = [];
    const warnings: string[] = [];
    const warned = new Set<string>();
    const routes = new Map<string, RouteResult>();
    const settlementNodes = usesHillsideAccess(input) ? new Set(nodes.filter(node => input.recipe.plan.settlements.some(settlement =>
      !settlement.protected && settlement.source !== "reference" && (node.settlement === settlement.id
        || Math.hypot(node.position[0] - settlement.center[0], node.position[1] - settlement.center[1]) < 0.1))).map(node => node.id)) : new Set<string>();
    const warnOnce = (key: string, message: string): void => {
      if (warned.has(key)) return;
      warned.add(key);
      warnings.push(message);
    };

    for (const edge of edges) {
      const from = positions.get(edge.from)!;
      const to = positions.get(edge.to)!;
      const terrain = terrainAt(input.terrains, from) ?? terrainAt(input.terrains, to);
      if (!terrain) {
        warnings.push(`road ${edge.id} has neither end on a World Terrain; skipped`);
        continue;
      }
      if ((edge.guide?.length ?? 0) + 2 > MAX_ROUTE_POINTS) {
        warnings.push(`road ${edge.id} has more than ${MAX_ROUTE_POINTS - 2} guide points; skipped`);
        continue;
      }
      const roadClass = roadSpec(input, edge.roadClass, warnOnce);
      const hillside = edge.roadClass !== "path" && (settlementNodes.has(edge.from) || settlementNodes.has(edge.to));
      const spec = hillside ? { ...roadClass, maxSlopeDeg: settlementRoadLimitsDeg(roadClass.maxSlopeDeg,
        input.landform === "mountains" ? MOUNTAIN_ACCESS_GRADE : SIDE_STREET_GRADE) } : roadClass;
      const request: RouteRequest = {
        from, to, ...(edge.guide ? { guide: edge.guide } : {}),
        maxSlopeDeg: spec.maxSlopeDeg, minTurnRadius: spec.minTurnRadius, halfWidth: spec.width / 2,
      };
      let route = planRoute(input, request, hillside ? { preferGentle: true, keepTurnRadius: true, maxEarthworkM: ACCESS_EARTHWORK_M } : {});
      if (hillside && route && (route.tightBends || route.steepLegs)) {
        const cost = (candidate: RouteResult) => connectionCost(candidate, request, input.sampleHeight);
        const standard = planRoute(input, request);
        if (standard && cost(standard) < cost(route)) route = standard;
        if (cost(route) > ACCESS_EARTHWORK_M) {
          const width = Math.hypot(to[0] - from[0], to[1] - from[1]);
          const retry = planRoute(input, request, { preferGentle: true, keepTurnRadius: true, maxEarthworkM: ACCESS_EARTHWORK_M, margin: Math.max(120, width), cellSize: 5 });
          if (retry && cost(retry) < cost(route)) route = retry;
        }
      }
      if (!route) {
        warnings.push(`road ${edge.id} has zero length; skipped`);
        continue;
      }
      if (hillside && route.tightBends) {
        warnings.push(`road ${edge.id}: no settlement route met its ${spec.minTurnRadius} m turn radius; connection omitted`);
        continue;
      }
      if (input.ocean && route.points.some(([x, z]) => oceanLandDistance(input.ocean!, x, z) <= spec.width / 2 + 20)) {
        warnings.push(`road ${edge.id} has no safe route clear of the Ocean; skipped`);
        continue;
      }
      const heights = routeHeights(route.points, input.sampleHeight);
      if (!heights) {
        warnings.push(`road ${edge.id} has no terrain height along its route; skipped`);
        continue;
      }
      warnings.push(...routeWarnings(edge, route, spec));
      routes.set(edge.id, route);
      if (heights.filled) warnings.push(`road ${edge.id} leaves the terrain; off-terrain points take the nearest height`);
      routed.push({
        edge, terrain, spec, hillside,
        road: { edge: edge.id, from: edge.from, to: edge.to, roadClass: edge.roadClass, width: spec.width, points: route.points },
      });
    }

    warnings.push(...resolveJunctions(routed.map((entry) => entry.road)).warnings);
    // River crossings: a point at each end of the span, the deck height held between them.
    const rivers: BridgeRiver[] = input.recipe.plan.water.flatMap((water) => (water.path
      ? [{ points: water.path, halfWidth: water.width === undefined ? DEFAULT_RIVER_HALF_WIDTH : water.width / 2 }]
      : []));
    const spans = new Map<string, BridgeSpan[]>();
    for (const entry of routed) {
      const bridged = bridgeRoute(entry.road.points, rivers, input.sampleHeight, `road ${entry.edge.id}`);
      warnings.push(...bridged.warnings);
      if (bridged.points.length > MAX_ROUTE_POINTS) {
        warnings.push(`road ${entry.edge.id}: bridging would pass ${MAX_ROUTE_POINTS} points; no bridges`);
        continue;
      }
      entry.road.points = bridged.points;
      // A wet crossing it could not bridge is in `bridged.warnings`; the route's own count also takes in the bank.
      spans.set(entry.edge.id, bridged.spans);
    }
    const grounded: Array<(typeof routed)[number] & { ground: number[] }> = [];
    for (const entry of routed) {
      const heights = routeHeights(entry.road.points, input.sampleHeight);
      if (!heights) {
        warnings.push(`road ${entry.edge.id} has no terrain height left after its junction trim; skipped`);
        continue;
      }
      if (entry.hillside && tightestRadius(entry.road.points) < entry.spec.minTurnRadius - 0.01) {
        warnings.push(`road ${entry.edge.id}: junction or bridge trim would break its ${entry.spec.minTurnRadius} m turn radius; connection omitted`);
        continue;
      }
      grounded.push({ ...entry, ground: heights.values });
    }
    // Highest class first, then edge id: the road a junction belongs to sets its height.
    const rank = (entry: (typeof grounded)[number]): number => ROAD_CLASSES.indexOf(entry.edge.roadClass);
    grounded.sort((a, b) => rank(a) - rank(b) || (a.edge.id < b.edge.id ? -1 : a.edge.id > b.edge.id ? 1 : 0));
    const profiles = designRoadNetwork(grounded.map(({ edge, spec, road, ground, hillside }) => ({
      id: edge.id, points: road.points, ground, width: spec.width, maxGrade: Math.tan(spec.maxSlopeDeg * Math.PI / 180),
      ...(hillside ? { earthworkLimitM: ACCESS_EARTHWORK_M } : {}),
      fixes: (spans.get(edge.id) ?? []).flatMap((span) => [{ index: span.start, height: span.height }, { index: span.start + 1, height: span.height }]),
    })));
    const splines: GeneratedSpline[] = [];
    const placements: GeneratedPlacement[] = [];
    grounded.forEach(({ edge, terrain, spec, road, hillside }, index) => {
      const profile = profiles[index]!;
      const route = routes.get(edge.id)!;
      if (route.steepLegs > 0) {
        warnings.push(`road ${edge.id}: the ground under ${route.steepLegs} leg(s) is steeper than ${spec.maxSlopeDeg}° (steepest ${round1(route.maxGradeDeg!)}°); `
          + `the grade profile requires up to ${round1(profile.maxCut)} m cut and ${round1(profile.maxFill)} m fill`);
      }
      if (profile.overLimit) {
        warnings.push(`road ${edge.id}: the roads it joins force ${round1(Math.atan(profile.maxGrade) * 180 / Math.PI)}° (limit ${spec.maxSlopeDeg}°)`);
      }
      const edgeSpans = spans.get(edge.id) ?? [];
      const bridges = new Set(edgeSpans.map((span) => span.start));
      if (profile.earthworkExceeded) {
        warnings.push(`road ${edge.id}: settlement access could not meet its grade limit with ${ACCESS_EARTHWORK_M} m of cut or fill and its fixed junction heights; connection omitted`);
        return;
      }
      const finishedHeights = profile.heights;
      if (hillside) {
        const worst = roadGrade(road.points, finishedHeights);
        const radius = tightestRadius(road.points);
        warnings.push(`road ${edge.id}: settlement access reaches ${round1(worst * 100)}% grade with ${round1(profile.maxCut)} m cut and ${round1(profile.maxFill)} m fill`);
        if (worst > slopeGrade(spec.maxSlopeDeg) + ROAD_GRADE_TOLERANCE || radius < spec.minTurnRadius - 0.01) {
          warnings.push(`road ${edge.id}: settlement access still needs review (${round1(worst * 100)}% grade, ${formatRadius(radius)}; limits ${round1(slopeGrade(spec.maxSlopeDeg) * 100)}% and ${spec.minTurnRadius} m)`);
        }
      }
      const spline = roadSpline(roadSplineId(edge.id), edge.id, road.points, finishedHeights, spec, terrain, warnOnce, bridges);
      if (hillside) spline.smoothness = 0;
      splines.push({ landscapeId: terrain.id, edge: edge.id, spline });
      edgeSpans.forEach((span, index) => {
        placements.push(deckPlacement(`wb-bridge-${edge.id}-${index + 1}`, road.points[span.start]!, road.points[span.start + 1]!, finishedHeights[span.start]!, spec.width));
      });
    });
    // Splines keep the plan's edge order.
    const order = new Map(edges.map((edge, index) => [edge.id, index]));
    splines.sort((a, b) => order.get(a.edge!)! - order.get(b.edge!)!);
    return { placements, splines, warnings };
  },
};

function connectionCost(route: RouteResult, request: RouteRequest, sampleHeight: Parameters<typeof routeHeights>[1]): number {
  const height = routeHeights(route.points, sampleHeight);
  if (!height || height.filled) return Infinity;
  const grade = slopeGrade(request.maxSlopeDeg);
  const profile = designRoadProfile(route.points, height.values, grade);
  const fitted = boundRoadProfile(route.points, height.values, profile, grade, ACCESS_EARTHWORK_M, []);
  return (fitted ? Math.max(fitted.maxCut, fitted.maxFill) : Math.max(profile.maxCut, profile.maxFill) + 10)
    + (route.tightBends > 0 ? 100 + route.tightBends : 0) + route.protectedHits * 1e5 + route.waterCrossings * 100;
}

function roadGrade(points: readonly WorldPoint[], heights: readonly number[]): number {
  let max = 0;
  for (let i = 1; i < points.length; i++) {
    const a = points[i - 1]!, b = points[i]!;
    const span = Math.hypot(b[0] - a[0], b[1] - a[1]);
    if (span > 0) max = Math.max(max, Math.abs(heights[i]! - heights[i - 1]!) / span);
  }
  return max;
}

function tightestRadius(points: readonly WorldPoint[]): number {
  let radius = Infinity;
  for (let i = 1; i < points.length - 1; i++) radius = Math.min(radius, circumradius(points[i - 1]!, points[i]!, points[i + 1]!));
  return radius;
}

function formatRadius(radius: number): string {
  return Number.isFinite(radius) ? `${round1(radius)} m turn radius` : "straight";
}

function routeWarnings(edge: RoadEdge, route: RouteResult, spec: ResolvedRoadClass): string[] {
  const warnings: string[] = [];
  if (route.method === "solved") warnings.push(`road ${edge.id}: the planned line ${route.reason}; routed over the terrain instead`);
  if (route.method === "fallback") warnings.push(`road ${edge.id}: the planned line ${route.reason}; kept the planned line`);
  if (route.tightBends > 0) {
    warnings.push(`road ${edge.id}: ${route.tightBends} bend(s) tighter than the ${spec.minTurnRadius} m turn radius (tightest ${round1(route.tightestRadius!)} m)`);
  }
  if (route.protectedHits > 0) warnings.push(`road ${edge.id} still enters a protected area`);
  return warnings;
}

/** A greybox deck from `from` to `to`, its top at `height`. */
function deckPlacement(id: string, from: WorldPoint, to: WorldPoint, height: number, roadWidth: number): GeneratedPlacement {
  const [dx, dz] = [to[0] - from[0], to[1] - from[1]];
  const round3 = (value: number): number => Number(value.toFixed(3));
  const placement: LayoutPlacement & { id: string } = {
    id,
    role: "structure.bridge",
    name: "Bridge",
    position: [round3((from[0] + to[0]) / 2), round3(height - DECK_THICKNESS / 2), round3((from[1] + to[1]) / 2)],
    // Local X runs along the road.
    rotation: [0, round3((Math.atan2(-dz, dx) * 180) / Math.PI), 0],
    scale: [round3(Math.hypot(dx, dz) / SHAPE_PRIMITIVE_SIZE), round3(DECK_THICKNESS / SHAPE_PRIMITIVE_SIZE), round3((roadWidth + DECK_EXTRA_WIDTH) / SHAPE_PRIMITIVE_SIZE)],
    color: DECK_COLOR,
  };
  return { assetId: shapeAssetId("cube"), placement };
}

function round1(value: number): number {
  return Math.round(value * 10) / 10;
}
