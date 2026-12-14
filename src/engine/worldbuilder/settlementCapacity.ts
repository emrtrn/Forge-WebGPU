import { growCore, type CoreGrowth } from "./core.ts";
import { sourceDistance } from "./field.ts";
import { residentialRole, type UnmetLine } from "./landUse.ts";
import type { StreetLine } from "./masks.ts";
import type { WorldPoint } from "./normalize.ts";
import type { GeneratedSite, PlanSettlement } from "./recipe.ts";
import type { ResolvedRoadClass } from "./roadClass.ts";
import { estimateCoreRadius } from "./siteSelection.ts";
import type { StageInput } from "./stage.ts";
import { STREET_STEP, streetLegAllowed, type InnerStreetRequest } from "./streets.ts";

const MAX_PASSES = 6;
const MAX_AREA_FACTOR = 3.4;

export interface SettlementCapacity {
  attempts: number;
  parcels: number;
  steep: number;
  usableFrontage: number;
  unmet: UnmetLine[];
  rejectedBuildings: number;
  geometryIssues: number;
  coreLimits: CoreGrowth["stopped"];
}

/** Evaluate the same parcels and uses that the following stages will produce. */
export function fitSettlement<T extends { site: GeneratedSite; capacity: Omit<SettlementCapacity, "attempts" | "coreLimits"> }>(
  input: StageInput, settlement: PlanSettlement, site: GeneratedSite, maxSlopeDeg: number,
  evaluate: (candidate: GeneratedSite, pass: number, shortfall: number) => T,
): T & { attempts: number; coreLimits: CoreGrowth["stopped"] } {
  let best = evaluate(site, 0, 0);
  let attempts = 1;
  let coreLimits: CoreGrowth["stopped"] = {};
  const needs = site.dwellings + site.program.reduce((sum, line) => sum + line.count, 0);
  const missing = (trial: T) => trial.capacity.unmet.reduce((sum, line) => sum + line.missing, trial.capacity.rejectedBuildings);
  const dwellingRole = residentialRole(input.profile);
  const missingHomes = (trial: T) => trial.capacity.unmet.find(line => line.role === dwellingRole)?.missing ?? 0;
  if ((missing(best) === 0 && best.capacity.geometryIssues === 0) || settlement.boundary || !site.core) {
    return { ...best, attempts, coreLimits };
  }

  const radius = estimateCoreRadius({ dwellings: site.dwellings, lines: site.program }, input.profile);
  const initialArea = Math.PI * radius * radius;
  const neighbours = input.recipe.generated.sites.filter(other => other.settlement !== site.settlement);
  const separation = Math.min(Infinity, ...neighbours.map(other =>
    Math.hypot(other.center[0] - site.center[0], other.center[1] - site.center[1]) / 2 - 20));
  const maxReach = Math.min(separation, Math.max(site.coreRadius, settlement.radius ?? radius * 2.5));
  if (maxReach < site.coreRadius) return { ...best, attempts, coreLimits: { reach: 1 } };

  let area = initialArea;
  let grownArea = 0;
  let candidate = site;
  for (let pass = 1; pass < MAX_PASSES; pass++) {
    const shortfall = missing(best);
    // First try the existing core with access beyond the centre. Increase
    // area only when the resulting usable lots still fall short.
    if (pass > 1 && shortfall > 0) {
      area = Math.min(initialArea * MAX_AREA_FACTOR, area * (1.2 + Math.min(0.65, shortfall / needs)));
      const core = growCore(input, site.center, area, { maxSlopeDeg, maxReach });
      coreLimits = core.stopped;
      if (core.area > grownArea && core.reach >= site.coreRadius) {
        candidate = { ...site, core: core.outline, coreRadius: core.reach };
        grownArea = core.area;
      }
    }
    const trial = evaluate(candidate, pass, shortfall);
    attempts++;
    const deficit = missing(trial);
    if (deficit < shortfall || (deficit === shortfall && (
      trial.capacity.geometryIssues < best.capacity.geometryIssues
      || (trial.capacity.geometryIssues === best.capacity.geometryIssues && missingHomes(trial) < missingHomes(best))
    ))) best = trial;
    if (deficit === 0 && trial.capacity.geometryIssues === 0) break;
  }
  return { ...best, attempts, coreLimits };
}

/** A through route already supplies the far side. Extend only a realised
 * single access road that terminates at the settlement centre. */
export function deadEndAccess(lines: readonly StreetLine[], settlement: PlanSettlement, site: GeneratedSite) {
  const access = lines.filter(line => line.heights && line.edge && line.points.length > 1 &&
    [line.points[0]!, line.points.at(-1)!].some(([x, z]) => Math.hypot(x - settlement.center[0], z - settlement.center[1]) < 1));
  if (access.length !== 1) return undefined;
  const line = access[0]!;
  const first = line.points[0]!;
  const reversed = Math.hypot(first[0] - settlement.center[0], first[1] - settlement.center[1]) < 1;
  const points = reversed ? [...line.points].reverse() : line.points;
  const end = points.at(-1)!;
  if (Math.hypot(end[0] - site.center[0], end[1] - site.center[1]) > site.coreRadius / 3) return undefined;
  const before = points.at(-2)!;
  return { line, end, angle: Math.atan2(end[1] - before[1], end[0] - before[0]), height: line.heights!.at(reversed ? 0 : -1)! };
}

/** Grow an avenue within the chosen core using the access road's class. */
export function extendAccess(access: NonNullable<ReturnType<typeof deadEndAccess>>, lines: readonly StreetLine[],
  request: InnerStreetRequest, spec: ResolvedRoadClass): WorldPoint[] {
  const points = [access.end];
  let heading = access.angle;
  const blockedAt = (point: WorldPoint) => request.blockedAt(point) || lines.some(line =>
    line !== access.line && sourceDistance(point, { kind: "polyline", points: line.points, radii: line.halfWidths }) < spec.width / 2);
  const sampleHeight: InnerStreetRequest["sampleHeight"] = (x, z) =>
    x === access.end[0] && z === access.end[1] ? access.height : request.sampleHeight(x, z);
  const maxGrade = Math.tan(spec.maxSlopeDeg * Math.PI / 180);
  const maxSteps = Math.ceil(request.coreRadius / STREET_STEP);
  for (let i = 0; i < maxSteps; i++) {
    const from = points.at(-1)!;
    const previous: WorldPoint = [Math.cos(heading), Math.sin(heading)];
    const turn = Math.min(Math.PI / 12, STREET_STEP / spec.minTurnRadius);
    let step: { point: WorldPoint; angle: number } | undefined;
    for (const angle of [heading, heading + turn, heading - turn]) {
      const point: WorldPoint = [from[0] + STREET_STEP * Math.cos(angle), from[1] + STREET_STEP * Math.sin(angle)];
      if (streetLegAllowed(from, point, { ...request, minTurnRadius: spec.minTurnRadius, blockedAt, sampleHeight }, maxGrade, previous)) {
        step = { point, angle };
        break;
      }
    }
    if (!step) break;
    points.push(step.point);
    heading = step.angle;
  }
  return (points.length - 1) * STREET_STEP >= request.length[0] ? points : [];
}
