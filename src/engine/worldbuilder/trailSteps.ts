// PRI.10h. Work on the trail's fitted profile, before it levels the ground.
import { stepRisers } from "../procgen/structures/steps.ts";
import { splineToPolyline, type ForgeLandscapeSplinePoint as Point } from "../terrain/landscape.ts";
import type { TerrainSpline } from "../terrain/terrainTypes.ts";
import { sourcesWithin, type DistanceSource } from "./field.ts";
import { oceanLandDistance } from "./island.ts";
import { streetLines, waterSources, type MaskInput } from "./masks.ts";
import type { WorldPoint } from "./normalize.ts";
import { roadChain } from "./roadStretches.ts";
import type { StageInput } from "./stage.ts";

const startGrade = Math.tan(Math.PI / 9), shoulderGrade = Math.tan(Math.PI / 12);
type Request = MaskInput & Pick<StageInput, "landform"> & { rocky: (x: number, z: number) => boolean };
type Style = "stone" | "timber";
const run = (a: Point, b: Point) => Math.hypot(b.position[0] - a.position[0], b.position[2] - a.position[2]);

function surroundings(input: Request) {
  const wet = sourcesWithin(waterSources(input).sources);
  const roads = sourcesWithin(streetLines(input).lines.filter(line => line.roadClass !== "path"
    && input.recipe.generatedBy.splines[line.id]?.stage !== "footpaths").map(line =>
    ({ kind: "polyline", points: line.points, radii: line.halfWidths })));
  const settlements: DistanceSource[] = [];
  for (const site of input.recipe.generated.sites) {
    settlements.push(site.core ? { kind: "polygon", polygon: site.core }
      : { kind: "point", position: site.center, radius: site.coreRadius });
    if (site.district) settlements.push({ kind: "polygon", polygon: site.district.outline });
  }
  const town = sourcesWithin(settlements);
  return {
    blocked(p: WorldPoint, half: number) {
      if (roads(p, half + 1)) return "road";
      if (wet(p, half) || input.ocean && oceanLandDistance(input.ocean, ...p) <= half) return "water";
      return "";
    },
    style(p: WorldPoint): Style {
      return input.landform === "mountains" || input.rocky(...p) || town(p, 0) ? "stone" : "timber";
    },
  };
}

type Ground = ReturnType<typeof surroundings>;

// Short extra samples at a terrain break must not trigger a whole flight.
function stretches(points: Point[], at: readonly number[]) {
  const last = at.length - 1, length = at[last]!;
  const y = (i: number) => points[i]!.position[1];
  function height(i: number, s: number) {
    while (i > 0 && at[i]! > s) i--;
    while (i < last - 1 && at[i + 1]! < s) i++;
    return y(i) + (y(i + 1) - y(i)) * (s - at[i]!) / (at[i + 1]! - at[i]!);
  }
  const grades = points.slice(1).map((_, i) => {
    const left = Math.max(0, Math.min(length - 1.5, (at[i]! + at[i + 1]!) / 2 - 0.75));
    const right = Math.min(length, left + 1.5);
    return (height(i, right) - height(i, left)) / (right - left);
  });
  const runs: { first: number; end: number; sign: number }[] = [];
  for (let i = 0; i < last;) {
    if (Math.abs(grades[i]!) <= shoulderGrade) { i++; continue; }
    const first = i, sign = Math.sign(grades[i]!);
    while (i < last && grades[i]! * sign > shoulderGrade) i++;
    if (!grades.slice(first, i).some(g => g * sign > startGrade)) continue;
    const prev = runs.at(-1);
    if (prev && prev.sign === sign && at[first]! - at[prev.end]! < 2.5) prev.end = i;
    else runs.push({ first, end: i, sign });
  }
  return runs.filter(({ first, end, sign }) => (y(end) - y(first)) * sign >= 0.45 - 1e-8);
}

function fit(points: Point[], i: number, j: number, ground: Ground, samples: Point["position"][][]) {
  const a = points[i]!, b = points[j]!, length = run(a, b);
  if (length < 1.2 - 1e-8 || length > 9 + 1e-8) return "length";
  const [x, y, z] = a.position, dx = b.position[0] - x, dz = b.position[2] - z;
  const dy = b.position[1] - y, rise = Math.abs(dy);
  if (rise < 0.45 - 1e-8) return "rise";
  const n = stepRisers(rise);
  if (rise / n < 0.14 - 1e-8 || rise / n > 0.19 + 1e-8 || length / n < 0.24 - 1e-8) return "grade";
  for (let k = i; k < j; k++) for (const [px, py, pz] of samples[k]!) {
    const t = Math.max(0, Math.min(1, ((px - x) * dx + (pz - z) * dz) / (length * length)));
    if (Math.hypot(px - x - t * dx, pz - z - t * dz) > 0.2) return "bend";
    if (Math.abs(py - y - t * dy) > 0.35) return "profile";
  }
  // Include the extra low tread, in either direction.
  const count = Math.ceil(length * (1 + 1 / n) / 0.25);
  for (let k = 0; k <= count; k++) {
    const t = k / count * (1 + 1 / n) - (dy > 0 ? 1 / n : 0);
    const reason = ground.blocked([x + dx * t, z + dz * t], Math.max(a.width, b.width) / 2);
    if (reason) return reason;
  }
  return "";
}

function plan(road: TerrainSpline, ground: Ground, warnings: string[]) {
  const chain = roadChain(road);
  if (!chain || road.segments.some(s => s.steps)) return road;
  const { points, segments } = road, { at } = chain;
  const chosen = new Map<number, number>();
  let steep = 0;
  const last = at.length - 1;
  const runs = stretches(points, at);
  if (!runs.length) return road;
  const samples = segments.map((): Point["position"][] => []);
  const indices = new Map(segments.map((segment, i) => [segment, i]));
  for (const piece of splineToPolyline(road)) samples[indices.get(piece.segment)!]!.push(piece.end.position);
  for (const { first, end } of runs) {
    let landing = false;
    for (let i = first; i < end;) {
      const left = at[i]!, remaining = at[end]! - left;
      let reason = "length", best = i;
      if (left < 1.5 - 1e-8 || at[last]! - at[i + 1]! < 1.5 - 1e-8) reason = "junction";
      else if (landing) reason = "landing";
      else {
        for (let j = i + 1; j <= end && at[j]! - left <= 9.1; j++) {
          if (at[last]! - at[j]! < 1.5 - 1e-8) break;
          reason = fit(points, i, j, ground, samples);
          if (!reason) best = j;
        }
      }
      if (best === i) {
        if (reason === "grade") steep += at[i + 1]! - left;
        i++;
        landing = false;
        continue;
      }
      chosen.set(i, best);
      // On a long straight climb leave a whole original interval for a rest.
      landing = remaining > 9 && at[best]! - left >= 7.5 && at[end]! - at[best]! >= 2.2
        && at[best + 1]! - at[best]! >= 1 && at[end]! - at[best + 1]! >= 1.2;
      i = best;
    }
  }
  // The rest is short leftovers beside junctions and landings; only this one asks for another route.
  if (steep >= 1) warnings.push(`steps: ${road.id} is too steep for steps over ${steep.toFixed(1)} m`);
  if (!chosen.size) return road;
  const result: TerrainSpline = { ...road, points: [], segments: [] };
  for (let i = 0; i < last;) {
    const j = chosen.get(i) ?? i + 1, a = points[i]!, b = points[j]!;
    result.points.push(a);
    const segment = segments[i]!;
    if (!chosen.has(i)) result.segments.push(segment);
    else {
      const style = ground.style([(a.position[0] + b.position[0]) / 2, (a.position[2] + b.position[2]) / 2]);
      result.segments.push({ ...segment, endPointId: b.id, steps: { style },
        deform: { enabled: true, flatten: true, raiseTerrain: true, lowerTerrain: true } });
    }
    i = j;
  }
  result.points.push(points[last]!);
  return result;
}

export function withTrailSteps(input: Request, splines: readonly TerrainSpline[]) {
  const classes = new Map(input.recipe.plan.roadGraph.edges.map(edge => [edge.id, edge.roadClass]));
  const ground = surroundings(input), warnings: string[] = [];
  const paths = splines.map(road => {
    const source = input.recipe.generatedBy.splines[road.id];
    if (road.coordinateSpace !== "world" || source?.stage !== "footpaths" && classes.get(source?.edge ?? "") !== "path") return road;
    return plan(road, ground, warnings);
  });
  return { splines: paths, warnings };
}
