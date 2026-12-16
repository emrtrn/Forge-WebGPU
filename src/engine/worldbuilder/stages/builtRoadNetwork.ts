import type { StageRun } from "../build/stageRun.ts";
import { sourceDistance } from "../field.ts";
import { planningCore } from "../macroRelief.ts";
import type { WorldPoint } from "../normalize.ts";
import type { ResolvedRoadClass } from "../roadClass.ts";
import { roadEdgeBand } from "../roadNetwork.ts";
import { checkRoadNetwork, roadNetworkIssues, type RoadNetworkReport } from "../roadNetworkCheck.ts";
import { gradeChange, type RoadProfile } from "../roadProfile.ts";
import { circumradius, roadBounds, type RouteRequest } from "../route.ts";
import type { StageInput } from "../stage.ts";

export interface RoadMeasurements {
  profiles: Map<string, { profile: RoadProfile; spec: ResolvedRoadClass }>;
  omitted: Map<string, string>;
}

export interface BuiltRoadNetwork {
  report: RoadNetworkReport;
  issues: string[];
  tightBends: { edge: string; radius: number; limit: number }[];
  overLimitGrades: { edge: string; grade: number; limit: number }[];
  gradeChanges: { edge: string; per10m: number }[];
  bridges: number;
  omittedEdges: { edge: string; reason: string }[];
  maxCut: number;
  maxFill: number;
  meanDeviationM: number;
  worstDeviationM: number;
}

/** Distance from each built centreline vertex to the nearest planned segment. */
export function planDeviation(points: readonly WorldPoint[], request: Pick<RouteRequest, "from" | "to" | "guide">) {
  const line = [request.from, ...request.guide ?? [], request.to];
  let sum = 0, worst = 0;
  for (const point of points) {
    const distance = sourceDistance(point, { kind: "polyline", points: line });
    sum += distance;
    worst = Math.max(worst, distance);
  }
  return { sum, mean: sum / points.length, worst };
}

export const generatedRoad = (id: string): boolean => /^net-e\d+$/.test(id);

/** Use saved geometry and keep the plan's node identities across trimmed junctions. */
export function builtRoadNetwork(input: StageInput, run: StageRun, measurements: RoadMeasurements): BuiltRoadNetwork {
  const { roadGraph, settlements, landmarks } = input.recipe.plan;
  const bounds = roadBounds(input);
  const nodes = roadGraph.nodes.map(({ id, position }) => ({ id, at: position }));
  const positions = new Map(nodes.map(n => [n.id, n.at]));
  const built = new Map(run.splines.map(s => [s.edge, s.spline]));
  const omittedEdges: BuiltRoadNetwork["omittedEdges"] = [];
  const tightBends: BuiltRoadNetwork["tightBends"] = [];
  const overLimitGrades: BuiltRoadNetwork["overLimitGrades"] = [];
  const gradeChanges: BuiltRoadNetwork["gradeChanges"] = [];
  let maxCut = 0, maxFill = 0, total = 0, count = 0, worstDeviationM = 0;
  const edges = roadGraph.edges.flatMap(({ id, from, to, roadClass, guide }) => {
    const spline = built.get(id);
    if (!spline || spline.coordinateSpace !== "world") {
      omittedEdges.push({ edge: id, reason: measurements.omitted.get(id) ?? "Road spline blocked by the level" });
      return [];
    }
    const points = spline.points.map(({ position }): WorldPoint => [position[0], position[2]]);
    const change = gradeChange(points, spline.points.map(({ position }) => position[1]));
    gradeChanges.push({ edge: id, per10m: Number(change.max.toFixed(4)) });
    const { profile, spec } = measurements.profiles.get(id)!;
    maxCut = Math.max(maxCut, profile.maxCut);
    maxFill = Math.max(maxFill, profile.maxFill);
    if (profile.overLimit) overLimitGrades.push({ edge: id, grade: profile.maxGrade, limit: Math.tan(spec.maxSlopeDeg * Math.PI / 180) });
    for (let i = 1; i < points.length - 1; i++) {
      const radius = circumradius(points[i - 1]!, points[i]!, points[i + 1]!);
      if (radius < spec.minTurnRadius - 0.01) tightBends.push({ edge: id, radius, limit: spec.minTurnRadius });
    }
    const deviation = planDeviation(points, { from: positions.get(from)!, to: positions.get(to)!, ...(guide ? { guide } : {}) });
    total += deviation.sum;
    count += points.length;
    worstDeviationM = Math.max(worstDeviationM, deviation.worst);
    return [{ id, from, to, roadClass, points }];
  });
  const report = checkRoadNetwork({ bounds, band: roadEdgeBand(bounds), nodes, edges,
    purposes: [...settlements.map(s => ({ at: s.center, radius: planningCore(s) })), ...landmarks.map(l => ({ at: l.position, radius: 1 }))] });
  const issues = roadGraph.edges.some(e => generatedRoad(e.id)) ? roadNetworkIssues(report) : [];
  const bridges = run.placements.filter(p => p.placement.role === "structure.bridge").length;
  return { report, issues, tightBends, overLimitGrades, gradeChanges, bridges, omittedEdges, maxCut, maxFill,
    meanDeviationM: count ? total / count : 0, worstDeviationM };
}
