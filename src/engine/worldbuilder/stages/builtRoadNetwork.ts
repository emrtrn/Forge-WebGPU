import type { StageRun } from "../build/stageRun.ts";
import { splineDecks } from "../../terrain/roadGround.ts";
import { sourceDistance } from "../field.ts";
import { planningCore } from "../macroRelief.ts";
import type { WorldPoint } from "../normalize.ts";
import type { RoadEdge } from "../recipe.ts";
import type { ResolvedRoadClass } from "../roadClass.ts";
import { roadEdgeBand } from "../roadNetwork.ts";
import { checkRoadNetwork, roadNetworkIssues, type RoadNetworkReport } from "../roadNetworkCheck.ts";
import { gradeChange, type RoadProfile } from "../roadProfile.ts";
import { circumradius, roadBounds, type RouteRequest } from "../route.ts";
import type { StageInput } from "../stage.ts";
import { NATURAL_LANDMARK } from "../worldBrief.ts";
import type { TrailEarthwork } from "./roadTrails.ts";

export interface RoadMeasurements {
  profiles: Map<string, { profile: RoadProfile; spec: ResolvedRoadClass }>;
  omitted: Map<string, string>;
  trails?: Map<string, TrailEarthwork>;
}

interface BuiltPaths extends TrailEarthwork {
  totalKm: number;
  plannedLandmarks: number;
  reachedLandmarks: number;
  omittedTrails: { edge: string; reason: string }[];
  steepestGradeDeg: number;
  shareAbove18Deg: number;
  worstDeviationM: number;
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
  paths: BuiltPaths;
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
export const generatedTrail = ({ id, roadClass }: Pick<RoadEdge, "id" | "roadClass">): boolean =>
  roadClass === "path" && /^trail-e\d+$/.test(id);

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
  const pathLandmarks = landmarks.filter(l => l.kind.startsWith(NATURAL_LANDMARK));
  const reached = new Set<string>();
  const paths: BuiltPaths = { totalKm: 0, plannedLandmarks: pathLandmarks.length, reachedLandmarks: 0,
    omittedTrails: [], maxCut: 0, maxFill: 0, maxTrailheadCut: 0, maxTrailheadFill: 0,
    steepestGradeDeg: 0, shareAbove18Deg: 0, worstDeviationM: 0 };
  let pathM = 0, steepM = 0;
  let maxCut = 0, maxFill = 0, total = 0, count = 0, worstDeviationM = 0;
  const edges = roadGraph.edges.flatMap(({ id, from, to, roadClass, guide }) => {
    const trail = generatedTrail({ id, roadClass });
    const spline = built.get(id);
    if (!spline || spline.coordinateSpace !== "world") {
      (trail ? paths.omittedTrails : omittedEdges).push({ edge: id, reason: measurements.omitted.get(id) ?? "Spline blocked by the level" });
      return [];
    }
    const points = spline.points.map(({ position }): WorldPoint => [position[0], position[2]]);
    const deviation = planDeviation(points, { from: positions.get(from)!, to: positions.get(to)!, ...(guide ? { guide } : {}) });
    if (trail) {
      const work = measurements.trails!.get(id)!;
      paths.maxCut = Math.max(paths.maxCut, work.maxCut);
      paths.maxFill = Math.max(paths.maxFill, work.maxFill);
      paths.maxTrailheadCut = Math.max(paths.maxTrailheadCut, work.maxTrailheadCut);
      paths.maxTrailheadFill = Math.max(paths.maxTrailheadFill, work.maxTrailheadFill);
      paths.worstDeviationM = Math.max(paths.worstDeviationM, deviation.worst);
      reached.add(from);
      reached.add(to);
      spline.points.forEach(({ position: [x, y, z] }, i) => {
        if (!i) return;
        const [px, py, pz] = spline.points[i - 1]!.position;
        const run = Math.hypot(x - px, z - pz);
        const grade = Math.atan2(Math.abs(y - py), run) * 180 / Math.PI;
        pathM += run;
        if (grade > 18) steepM += run;
        paths.steepestGradeDeg = Math.max(paths.steepestGradeDeg, grade);
      });
      return [{ id, from, to, roadClass, points }];
    }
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
    total += deviation.sum;
    count += points.length;
    worstDeviationM = Math.max(worstDeviationM, deviation.worst);
    return [{ id, from, to, roadClass, points }];
  });
  const report = checkRoadNetwork({ bounds, band: roadEdgeBand(bounds), nodes, edges,
    purposes: [...settlements.map(s => ({ at: s.center, radius: planningCore(s) })), ...landmarks.map(l => ({ at: l.position, radius: 1 }))] });
  const issues = roadGraph.edges.some(e => generatedRoad(e.id)) ? roadNetworkIssues(report) : [];
  paths.totalKm = pathM / 1000;
  paths.shareAbove18Deg = pathM ? steepM / pathM : 0;
  for (const landmark of pathLandmarks) {
    if (reached.has(landmark.id)) paths.reachedLandmarks++;
    else issues.push(`Landmark ${landmark.id} was not reached by a built path.`);
  }
  const bridges = run.splines.reduce((sum, { spline }) => sum + splineDecks([spline]).length, 0);
  return { report, issues, tightBends, overLimitGrades, gradeChanges, bridges, omittedEdges, maxCut, maxFill,
    meanDeviationM: count ? total / count : 0, worstDeviationM, paths };
}
