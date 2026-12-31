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
 * height; the span's segment (`deck`) carries the road's mesh but neither
 * deforms nor paints the terrain, so the river runs on under it. The bridge is
 * the profile's for the road's class, drawn from the spline (`deck.style`), else
 * a greybox deck (`structure.bridge`) stands there.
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
import { ROAD_FALLOFF } from "../../procgen/road/roadRecipe.ts";
import { BRIDGE_FOOT } from "../../terrain/bridgeLayout.ts";
import type { TerrainSpline } from "../../terrain/terrainTypes.ts";
import { generatedRoad, generatedTrail, planDeviation, type RoadMeasurements } from "./builtRoadNetwork.ts";
import { oceanLandDistance } from "../island.ts";
import { bridgeRoute, type BridgeRiver, type BridgeSpan } from "../bridges.ts";
import { fineEnd } from "../junctionLanding.ts";
import { tiltMouths } from "../junctionTilt.ts";
import { resolveJunctions, type FinishedJunctionRoad, type JunctionRoad } from "../junctions.ts";
import { DEFAULT_RIVER_HALF_WIDTH } from "../masks.ts";
import type { WorldPoint } from "../normalize.ts";
import { JUNCTION_REACH, roadCrossings } from "../roadNetworkCheck.ts";
import { sourceDistance } from "../field.ts";
import type { RoadEdge } from "../recipe.ts";
import { BRIDGE_STYLE, ROAD_SMOOTH_M, type ResolvedRoadClass } from "../roadClass.ts";
import { roadSpec, roadSpline, routeHeights, terrainAt } from "../roadSpline.ts";
import { boundRoadProfile, designRoadNetwork, designRoadProfile } from "../roadProfile.ts";
import { MOUNTAIN_ACCESS_GRADE, ROAD_GRADE_TOLERANCE, SIDE_STREET_GRADE, settlementRoadLimitsDeg, usesHillsideAccess } from "../settlementAccess.ts";
import { slopeGrade } from "../settlementTopography.ts";
import { circumradius, LAKE_ROAD_CLEARANCE, MAX_ROUTE_POINTS, planRoute, routeWalls, type RouteContext, type RouteRequest, type RouteResult } from "../route.ts";
import type { GeneratedPlacement, GeneratedSpline, StageInput, StageLayout, StageOutput, StageTerrain, WorldStage } from "../stage.ts";
import { ROAD_CLASSES } from "../vocabulary.ts";
import { fitTrail } from "./roadTrails.ts";

export { ROUTE_SPACING } from "../route.ts";

export const ROADS_STAGE_ID = "roads";
/** Greybox bridge deck: thickness and colour. */
const DECK_THICKNESS = 0.8;
/** The deck's top under the road's profile height: the module lies over it, its outer edges reach into it. */
const DECK_DROP = 0.03;
const DECK_COLOR = "#9c968c";
const EARTHWORK_M = 4;

interface RoadInput extends StageInput, Pick<RouteContext, "lakes"> {
  measurements?: RoadMeasurements;
}

interface Routed {
  edge: RoadEdge;
  terrain: StageTerrain;
  spec: ResolvedRoadClass;
  hillside: boolean;
  network: boolean;
  request: RouteRequest;
  route: RouteResult;
  road: JunctionRoad;
  hitsWall: (points: readonly WorldPoint[]) => boolean;
}

/** Spline id of the road that realises a plan edge. */
const deckId = (edgeId: string, index: number): string => `wb-bridge-${edgeId}-${index + 1}`;

export function roadSplineId(edgeId: string): string {
  return `wb-road-${edgeId}`;
}

export const roadsStage = {
  id: ROADS_STAGE_ID,
  label: "Roads",
  run(input: RoadInput): StageOutput {
    const { nodes, edges } = input.recipe.plan.roadGraph;
    const positions = new Map(nodes.map((node) => [node.id, node.position]));
    const routed: Routed[] = [];
    const trails: { edge: RoadEdge; terrain: StageTerrain; spec: ResolvedRoadClass; control: WorldPoint[] }[] = [];
    const warnings: string[] = [];
    const omit = (edge: RoadEdge, reason: string): void => {
      input.measurements?.omitted.set(edge.id, reason);
      warnings.push(reason);
    };
    const warned = new Set<string>();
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
        omit(edge, `road ${edge.id} has neither end on a World Terrain; skipped`);
        continue;
      }
      if ((edge.guide?.length ?? 0) + 2 > MAX_ROUTE_POINTS) {
        omit(edge, `road ${edge.id} has more than ${MAX_ROUTE_POINTS - 2} guide points; skipped`);
        continue;
      }
      const roadClass = roadSpec(input, edge.roadClass, warnOnce);
      if (generatedTrail(edge)) {
        trails.push({ edge, terrain, spec: roadClass, control: [from, ...edge.guide ?? [], to] });
        continue;
      }
      const hillside = edge.roadClass !== "path" && (settlementNodes.has(edge.from) || settlementNodes.has(edge.to));
      const spec = hillside ? { ...roadClass, maxSlopeDeg: settlementRoadLimitsDeg(roadClass.maxSlopeDeg,
        input.landform === "mountains" ? MOUNTAIN_ACCESS_GRADE : SIDE_STREET_GRADE) } : roadClass;
      const request: RouteRequest = {
        from, to, ...(edge.guide ? { guide: edge.guide } : {}),
        maxSlopeDeg: spec.maxSlopeDeg, minTurnRadius: spec.minTurnRadius, halfWidth: spec.width / 2,
      };
      const network = generatedRoad(edge.id);
      if (network && input.ocean) {
        const required = spec.width / 2 + LAKE_ROAD_CLEARANCE;
        const unsafe = [edge.from, edge.to].flatMap(id => {
          const gap = oceanLandDistance(input.ocean!, ...positions.get(id)!);
          return gap <= required ? [`${id} (${round1(gap)} m)`] : [];
        });
        if (unsafe.length) {
          omit(edge, `road ${edge.id}: ${unsafe.join(", ")} inside the ${required} m Ocean clearance; skipped`);
          continue;
        }
      }
      let route = planRoute(input, request, network ? { followPlan: true } : hillside ? { preferGentle: true, keepTurnRadius: true, maxEarthworkM: EARTHWORK_M } : {});
      if (!network && hillside && route && (route.tightBends || route.steepLegs)) {
        const cost = (candidate: RouteResult) => connectionCost(candidate, request, input.sampleHeight);
        const standard = planRoute(input, request);
        if (standard && cost(standard) < cost(route)) route = standard;
        if (cost(route) > EARTHWORK_M) {
          const width = Math.hypot(to[0] - from[0], to[1] - from[1]);
          const retry = planRoute(input, request, { preferGentle: true, keepTurnRadius: true, maxEarthworkM: EARTHWORK_M, margin: Math.max(120, width), cellSize: 5 });
          if (retry && cost(retry) < cost(route)) route = retry;
        }
      }
      if (!route) {
        omit(edge, `road ${edge.id} has zero length; skipped`);
        continue;
      }
      if (!network && hillside && route.tightBends) {
        omit(edge, `road ${edge.id}: no settlement route met its ${spec.minTurnRadius} m turn radius; connection omitted`);
        continue;
      }
      const { hitsWall } = routeWalls(input, [from, ...request.guide ?? [], to]);
      if (!network && !hillside && edge.roadClass !== "path" && route.tightBends) {
        const curved = planRoute(input, request, { keepTurnRadius: true, maxEarthworkM: EARTHWORK_M });
        if (curved && connectionCost(curved, request, input.sampleHeight) < connectionCost(route, request, input.sampleHeight)) route = curved;
      }
      if (!routeHeights(route.points, input.sampleHeight)) {
        omit(edge, `road ${edge.id} has no terrain height along its route; skipped`);
        continue;
      }
      routed.push({
        edge, terrain, spec, hillside, request, route, network, hitsWall,
        road: { edge: edge.id, from: edge.from, to: edge.to, roadClass: edge.roadClass, width: spec.width, points: route.points },
      });
    }

    const rivers: BridgeRiver[] = input.recipe.plan.water.flatMap((water) => (water.path
      ? [{ points: water.path, halfWidth: water.width === undefined ? DEFAULT_RIVER_HALF_WIDTH : water.width / 2 }]
      : []));
    // Retry against the actual deck and junction heights, in profile order.
    const design = () => designRoutes(input, routed, rivers);
    let best = design();
    const byEdge = new Map(routed.map(r => [r.edge, r]));
    for (const entry of [...best.grounded, ...routed.filter(r => best.omitted.has(r.edge))]) {
      if (!entry.network) continue;
      const current = byEdge.get(entry.edge)!;
      const { request, edge } = current;
      const length = Math.hypot(request.to[0] - request.from[0], request.to[1] - request.from[1]);
      // Last, a road that crosses another, perhaps since the wider search, goes round it.
      for (const attempt of ["near", "wide", "clear"] as const) {
        const wide = attempt !== "near";
        const fault = best.faults.get(edge.id);
        if (!fault && !best.omitted.has(edge)) break;
        if ((attempt === "near" && !fault?.tight) || (attempt === "clear" && !fault?.crosses)) continue;
        // Keep the finer grid on steep approaches. The deck replaces the river
        // bed, so enforce earthwork on the bridged profile, not the raw crossing.
        const bridgeGrade = fault?.overLimit && best.spans.get(edge.id)?.length;
        const candidate = planRoute(input, request, {
          keepTurnRadius: edge.roadClass !== "path", retry: true,
          ...(!bridgeGrade ? { maxEarthworkM: EARTHWORK_M } : {}),
          ...(attempt === "clear" ? { blockedAt: nearOtherRoad(current, best.grounded) } : {}),
          ...(wide ? { margin: Math.max(120, length * 0.7), cellSize: Math.max(bridgeGrade ? 4 : 5, length / 70) } : {}),
        });
        if (!candidate || candidate.protectedHits || candidate.method === "fallback") continue;
        const previous = current.route;
        current.route = candidate;
        const trial = design();
        if (trial.cost < best.cost) best = trial;
        else current.route = previous;
      }
    }
    const { grounded, profiles, spans } = best;
    warnings.push(...best.warnings);
    for (const [edge, reason] of best.omitted) omit(edge, reason);
    const splines: GeneratedSpline[] = [];
    const placements: GeneratedPlacement[] = [];
    const roadEnds = new Map<string, FinishedJunctionRoad[]>();
    grounded.forEach(({ edge, terrain, spec, road, hillside, network, route }, index) => {
      const profile = profiles[index]!;
      warnings.push(...routeWarnings(edge, route, spec));
      if (!route.tightBends && best.faults.get(edge.id)?.tight) {
        warnings.push(`road ${edge.id}: the finished road bends tighter than its ${spec.minTurnRadius} m turn radius`);
      }
      if (routeHeights(route.points, input.sampleHeight)?.filled) warnings.push(`road ${edge.id} leaves the terrain; off-terrain points take the nearest height`);
      if (route.steepLegs > 0) {
        warnings.push(`road ${edge.id}: the ground under ${route.steepLegs} leg(s) is steeper than ${spec.maxSlopeDeg}° (steepest ${round1(route.maxGradeDeg!)}°); `
          + `the grade profile requires up to ${round1(profile.maxCut)} m cut and ${round1(profile.maxFill)} m fill`);
      }
      if (profile.overLimit) {
        warnings.push(`road ${edge.id}: the roads it joins force ${round1(Math.atan(profile.maxGrade) * 180 / Math.PI)}° (limit ${spec.maxSlopeDeg}°)`);
      }
      const edgeSpans = spans.get(edge.id) ?? [];
      const bridges = new Set(edgeSpans.map((span) => span.start));
      if (!network && profile.earthworkExceeded) {
        omit(edge, `road ${edge.id}: settlement access could not meet its grade limit with ${EARTHWORK_M} m of cut or fill and its fixed junction heights; connection omitted`);
        return;
      }
      input.measurements?.profiles.set(edge.id, { profile, spec });
      if (network && Math.max(profile.maxCut, profile.maxFill) > EARTHWORK_M + 1e-6) {
        warnings.push(`road ${edge.id}: exceeds ${EARTHWORK_M} m earthwork limit (${round1(profile.maxCut)} m cut, ${round1(profile.maxFill)} m fill)`);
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
      const style = input.profile?.structures?.bridges?.[BRIDGE_STYLE[edge.roadClass]] && BRIDGE_STYLE[edge.roadClass];
      const spline = roadSpline(roadSplineId(edge.id), edge.id, road.points, finishedHeights, spec, terrain, warnOnce, bridges, undefined, style);
      if (hillside || network) spline.smoothness = 0;
      splines.push({ landscapeId: terrain.id, edge: edge.id, spline });
      if (trails.length) {
        const finished = { width: spec.width, points: spline.points.map(point => point.position) };
        for (const node of new Set([edge.from, edge.to])) {
          if (!roadEnds.has(node)) roadEnds.set(node, []);
          roadEnds.get(node)!.push(finished);
        }
      }
      if (style) for (const { drop } of edgeSpans) {
        if (drop > BRIDGE_FOOT) warnings.push(`road ${edge.id}: its bridge stands ${round1(drop)} m over the ground; the piers reach ${BRIDGE_FOOT} m down`);
      } else edgeSpans.forEach((span, index) => {
        placements.push(deckPlacement(deckId(edge.id, index), road.points[span.start]!, road.points[span.start + 1]!, finishedHeights[span.start]!, spec.meshWidth));
      });
    });
    for (const { edge, terrain, spec, control } of trails) {
      const trail = fitTrail(input, terrain, control, spec.width / 2, spec.maxSlopeDeg, rivers,
        roadEnds.get(edge.from) ?? [], roadEnds.get(edge.to) ?? []);
      if (trail.reason !== undefined) {
        omit(edge, `trail ${edge.id}: ${trail.reason}; skipped`);
        continue;
      }
      const { points, heights, earthwork, falloffs } = trail;
      const grade = Math.atan(roadGrade(points, heights)) * 180 / Math.PI;
      if (grade > spec.maxSlopeDeg + 1e-6) {
        warnings.push(`trail ${edge.id}: the ground and fixed junction heights require ${round1(grade)}° (limit ${spec.maxSlopeDeg}°)`);
      }
      if (input.measurements) (input.measurements.trails ??= new Map()).set(edge.id, earthwork);
      const spline = roadSpline(roadSplineId(edge.id), edge.id, points, heights, spec, terrain, warnOnce, new Set(), falloffs);
      spline.smooth = false;
      splines.push({ landscapeId: terrain.id, edge: edge.id, spline });
    }
    // Splines keep the plan's edge order.
    const order = new Map(edges.map((edge, index) => [edge.id, index]));
    splines.sort((a, b) => order.get(a.edge!)! - order.get(b.edge!)!);
    return { placements, splines: input.roadSections ? tiltMouths(splines, splines.map(({ spline }) => spline)) : splines, warnings };
  },
} satisfies WorldStage;

function designRoutes(input: RoadInput, routes: Routed[], rivers: BridgeRiver[]) {
  const entries = routes.map(r => ({ ...r, road: { ...r.road, points: r.route.points } }));
  const { junctions, warnings } = resolveJunctions(entries.map(entry => entry.road));
  if (input.roadSections) for (const { node, branches } of junctions) for (const { road, spec, network } of entries) {
    if (!network || !branches.includes(road.edge)) continue;
    for (const end of [0, 1] as const) {
      if ((end ? road.to : road.from) !== node) continue;
      const fine = fineEnd(road.points, end);
      // A road at its turn limit keeps its points rather than bend tighter.
      if (fine.length <= MAX_ROUTE_POINTS && tightestRadius(fine) >= Math.min(spec.minTurnRadius, tightestRadius(road.points))) road.points = fine;
    }
  }
  const spans = new Map<string, BridgeSpan[]>();
  const omitted = new Map<RoadEdge, string>();
  const grounded: (Routed & { ground: number[] })[] = [];
  for (const entry of entries) {
    const { edge, road, spec, hillside, network } = entry;
    const bridged = bridgeRoute(road.points, rivers, input.sampleHeight, `road ${edge.id}`);
    warnings.push(...bridged.warnings);
    if (bridged.points.length > MAX_ROUTE_POINTS) {
      warnings.push(`road ${edge.id}: bridging would pass ${MAX_ROUTE_POINTS} points; no bridges`);
    } else {
      road.points = bridged.points;
      spans.set(edge.id, bridged.spans);
    }
    const heights = routeHeights(road.points, input.sampleHeight);
    if (!heights) omitted.set(edge, `road ${edge.id} has no terrain height left after its junction trim; skipped`);
    else if (entry.hitsWall(road.points)) omitted.set(edge, `road ${edge.id} cannot clear the lake bank or border band; skipped`);
    else if (input.ocean && road.points.some(([x, z]) => oceanLandDistance(input.ocean!, x, z) <= spec.width / 2 + LAKE_ROAD_CLEARANCE)) {
      omitted.set(edge, `road ${edge.id} has no safe route clear of the Ocean; skipped`);
    } else if (!network && hillside && tightestRadius(road.points) < spec.minTurnRadius - 0.01) {
      omitted.set(edge, `road ${edge.id}: junction or bridge trim would break its ${spec.minTurnRadius} m turn radius; connection omitted`);
    } else grounded.push({ ...entry, ground: heights.values });
  }
  const rank = (entry: Routed) => ROAD_CLASSES.indexOf(entry.edge.roadClass);
  grounded.sort((a, b) => rank(a) - rank(b) || (a.edge.id < b.edge.id ? -1 : a.edge.id > b.edge.id ? 1 : 0));
  const roads = grounded.map(({ edge, spec, road, ground, hillside, network }) => ({
    id: edge.id, points: road.points, ground, width: spec.width, maxGrade: slopeGrade(spec.maxSlopeDeg),
    ...(input.roadSections ? { groundReach: spec.groundWidth / 2 + ROAD_FALLOFF } : {}),
    ...(hillside || network ? { earthworkLimitM: EARTHWORK_M } : {}),
    ...(network && ROAD_SMOOTH_M[edge.roadClass] > 0 ? { smoothM: ROAD_SMOOTH_M[edge.roadClass] } : {}),
    fixes: (spans.get(edge.id) ?? []).flatMap(span => [{ index: span.start, height: span.height }, { index: span.start + 1, height: span.height }]),
  }));
  // A retained over-limit road still sets the height of later junctions.
  let profiles = designRoadNetwork(roads);
  for (;;) {
    const failed = profiles.findIndex((profile, i) => profile.earthworkExceeded && grounded[i]!.network);
    if (failed < 0) break;
    delete roads[failed]!.earthworkLimitM;
    profiles = designRoadNetwork(roads);
  }
  // Prefer complete, safe routes, then legal curves and profiles, then the guide.
  const faults = new Map<string, { tight: boolean; overLimit: boolean; crosses?: boolean }>();
  let cost = omitted.size * 1e12;
  grounded.forEach(({ road, spec, network, route, edge, request }, i) => {
    if (!network) return;
    const profile = profiles[i]!;
    const radius = tightestRadius(road.points.map(([x, z]) => [Number(x.toFixed(3)), Number(z.toFixed(3))]));
    const tight = edge.roadClass !== "path" && radius < spec.minTurnRadius - 0.01;
    const grade = Math.max(0, profile.maxGrade - roads[i]!.maxGrade - ROAD_GRADE_TOLERANCE);
    const work = Math.max(0, profile.maxCut - EARTHWORK_M, profile.maxFill - EARTHWORK_M);
    if (tight || profile.overLimit || grade || work > 1e-6 || route.protectedHits) faults.set(edge.id, { tight, overLimit: profile.overLimit });
    const deviation = planDeviation(road.points, request);
    cost += route.protectedHits * 1e8 + (tight ? 1e6 * (2 - radius / spec.minTurnRadius) : 0)
      + (profile.overLimit || grade ? 1e5 + grade * 1e6 : 0) + (work > 1e-6 ? 1e4 * (1 + work) : 0)
      + deviation.mean + deviation.worst * 0.1;
  });
  const { nodes } = input.recipe.plan.roadGraph;
  const order = new Map(grounded.map((entry, i) => [entry.edge.id, i]));
  for (const { first, second } of roadCrossings(nodes.map(({ id, position }) => ({ id, at: position })),
    grounded.map(({ edge, road }) => ({ ...edge, points: road.points })))) {
    // The lower road of the two looks for another way. A crossing still works at grade, so it costs less than a steep road.
    const network = [first, second].map(id => grounded[order.get(id)!]!).filter(entry => entry.network)
      .sort((a, b) => order.get(b.edge.id)! - order.get(a.edge.id)!);
    if (!network.length) continue;
    const { id } = network[0]!.edge;
    faults.set(id, { tight: false, overLimit: false, ...faults.get(id), crosses: true });
    cost += 5e4;
  }
  return { grounded, spans, profiles, faults, warnings, cost, omitted };
}

/** Ground another road takes, away from this road's own ends. */
function nearOtherRoad({ edge, request, spec }: Routed, routes: readonly Routed[]): (point: WorldPoint) => boolean {
  const others = routes.filter(other => other.edge.id !== edge.id).map(other => ({
    reach: (other.spec.width + spec.width) / 2 + 4, source: { kind: "polyline", points: other.road.points } as const,
  }));
  return (point) => [request.from, request.to].every(end => Math.hypot(point[0] - end[0], point[1] - end[1]) > JUNCTION_REACH)
    && others.some(({ reach, source }) => sourceDistance(point, source) < reach);
}

function connectionCost(route: RouteResult, request: RouteRequest, sampleHeight: Parameters<typeof routeHeights>[1]): number {
  const height = routeHeights(route.points, sampleHeight);
  if (!height || height.filled) return Infinity;
  const grade = slopeGrade(request.maxSlopeDeg);
  const profile = designRoadProfile(route.points, height.values, grade);
  const fitted = boundRoadProfile(route.points, height.values, profile, grade, EARTHWORK_M, []);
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

/** Makes the greybox decks as wide as the roads they carry, once the ground or a settlement has changed a road's section. */
export function fitDecks({ instances }: StageLayout, splines: readonly TerrainSpline[]): void {
  const widths = new Map(splines.flatMap(({ id, segments }) => segments.flatMap(({ deck }) => deck ?? [])
    .map(({ width }, index) => [deckId(id.slice(roadSplineId("").length), index), width] as const)));
  for (const { placements } of instances) for (const placement of placements) {
    const width = widths.get(placement.id ?? "");
    if (width !== undefined && Array.isArray(placement.scale)) placement.scale = [placement.scale[0], placement.scale[1], round3(width / SHAPE_PRIMITIVE_SIZE)];
  }
}

/** A greybox deck from `from` to `to` for a road at `height`. */
function deckPlacement(id: string, from: WorldPoint, to: WorldPoint, height: number, width: number): GeneratedPlacement {
  const [dx, dz] = [to[0] - from[0], to[1] - from[1]];
  const placement: LayoutPlacement & { id: string } = {
    id,
    role: "structure.bridge",
    name: "Bridge",
    position: [round3((from[0] + to[0]) / 2), round3(height - DECK_DROP - DECK_THICKNESS / 2), round3((from[1] + to[1]) / 2)],
    // Local X runs along the road.
    rotation: [0, round3((Math.atan2(-dz, dx) * 180) / Math.PI), 0],
    scale: [round3(Math.hypot(dx, dz) / SHAPE_PRIMITIVE_SIZE), round3(DECK_THICKNESS / SHAPE_PRIMITIVE_SIZE), round3(width / SHAPE_PRIMITIVE_SIZE)],
    color: DECK_COLOR,
  };
  return { assetId: shapeAssetId("cube"), placement };
}

function round3(value: number): number {
  return Number(value.toFixed(3));
}

function round1(value: number): number {
  return Math.round(value * 10) / 10;
}
