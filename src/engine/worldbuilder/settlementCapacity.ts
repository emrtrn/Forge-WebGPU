import { growCore, inCore, type CoreGrowth } from "./core.ts";
import { sourceDistance } from "./field.ts";
import { dwellingLines } from "./housing.ts";
import type { UnmetLine } from "./landUse.ts";
import { streetLines, type StreetLine } from "./masks.ts";
import type { WorldPoint } from "./normalize.ts";
import type { GeneratedSite, PlanSettlement } from "./recipe.ts";
import type { ResolvedRoadClass } from "./roadClass.ts";
import { estimateCoreRadius } from "./siteSelection.ts";
import type { StageInput } from "./stage.ts";
import { STREET_STEP, streetLegAllowed, type InnerStreetRequest } from "./streets.ts";

const MAX_PASSES = 6;
/** A small settlement has few ways to lay its streets, and each try is quick: look longer. */
const SMALL_NEEDS = 60, SMALL_PASSES = 18;
/** A wall on a road or two buildings in each other weigh as much as this many missing buildings. */
const ISSUE_COST = 10;
/** Tries in a row that come to the same streets before the search ends. */
const MAX_REPEATS = 3;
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
  input: StageInput, settlement: PlanSettlement, site: GeneratedSite,
  /** A trial with more than `most` buildings without a lot loses anyway: it need not count the rest. The same streets give the same object. */
  evaluate: (candidate: GeneratedSite, pass: number, shortfall: number, most?: number) => T,
): T & { attempts: number; coreLimits: CoreGrowth["stopped"] } {
  let best = evaluate(site, 0, 0);
  let attempts = 1;
  let bestPass = 0, bestShortfall = 0;
  let coreLimits: CoreGrowth["stopped"] = {};
  const needs = site.dwellings + site.program.reduce((sum, line) => sum + line.count, 0);
  const missing = (trial: T) => trial.capacity.unmet.reduce((sum, line) => sum + line.missing, trial.capacity.rejectedBuildings);
  const cost = (trial: T) => missing(trial) + ISSUE_COST * trial.capacity.geometryIssues;
  const homes = new Set(dwellingLines(input.profile, settlement.type, site.dwellings).map(({ role }) => role));
  const missingHomes = (trial: T) => trial.capacity.unmet.reduce((sum, line) => sum + (homes.has(line.role) ? line.missing : 0), 0);
  if ((missing(best) === 0 && best.capacity.geometryIssues === 0) || settlement.boundary || !site.core) {
    return { ...best, attempts, coreLimits };
  }

  const radius = estimateCoreRadius({ dwellings: site.dwellings, lines: site.program }, input.profile);
  const initialArea = Math.PI * radius * radius;
  const neighbours = input.recipe.generated.sites.filter(other => other.settlement !== site.settlement);
  const separation = Math.min(Infinity, ...neighbours.map(other =>
    Math.hypot(other.center[0] - site.center[0], other.center[1] - site.center[1]) / 2 - 20));
  const maxReach = Math.min(separation, Math.max(site.coreRadius, settlement.radius ?? radius * 2.5));
  const canExtend = maxReach >= site.coreRadius;
  if (!canExtend) coreLimits = { reach: 1 };

  let area = initialArea;
  let grownArea = 0;
  let candidate = site;
  let last = best, repeats = 0;
  const fixedPitch = settlement.type === "city" && (settlement.layout === "grid" || settlement.layout === "radial");
  for (let pass = 1; pass < (needs <= SMALL_NEEDS ? SMALL_PASSES : MAX_PASSES); pass++) {
    const shortfall = missing(best);
    // With nothing missing the core stays as it is, and further grid or ring
    // passes would repeat the same pitch and the same corridors.
    if (fixedPitch && pass > 1 && shortfall === 0) break;
    // First try the existing core with access beyond the centre. Increase
    // area only when the resulting usable lots still fall short.
    if (pass > 1 && shortfall > 0 && canExtend) {
      area = Math.min(initialArea * MAX_AREA_FACTOR, area * (1.2 + Math.min(0.65, shortfall / needs)));
      const core = growCore(input, site.center, area, { maxReach });
      coreLimits = core.stopped;
      if (core.area > grownArea && core.reach >= site.coreRadius) {
        candidate = { ...site, core: core.outline, coreRadius: core.reach };
        grownArea = core.area;
      }
    }
    const trial = evaluate(candidate, pass, shortfall, cost(best));
    attempts++;
    // The same streets again and again: neither the core nor the seed changes them any more.
    repeats = trial === last ? repeats + 1 : 0;
    if (repeats === MAX_REPEATS) break;
    last = trial;
    const deficit = missing(trial);
    if (cost(trial) < cost(best) || (cost(trial) === cost(best) && (
      trial.capacity.geometryIssues < best.capacity.geometryIssues
      || (trial.capacity.geometryIssues === best.capacity.geometryIssues && missingHomes(trial) < missingHomes(best))
    ))) {
      best = trial;
      bestPass = pass;
      bestShortfall = shortfall;
    }
    if (deficit === 0 && trial.capacity.geometryIssues === 0) break;
  }
  // A second neighbourhood is for the buildings the first has no room for.
  if (missing(best)) {
    const primary = best.site;
    const sites = districtSites(input, settlement, primary, streetLines(input).lines, missing(best));
    for (const district of sites) {
      const trial = evaluate({ ...primary, district }, bestPass, bestShortfall, missing(best) - 1);
      attempts++;
      if (trial.capacity.geometryIssues <= best.capacity.geometryIssues && missing(trial) < missing(best)) best = trial;
      if (!missing(best)) break;
    }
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

/** A second site can only front a continuous, built section of the main
 * site's road. Never allocate another settlement or copy its program. */
export function districtSites(input: StageInput, settlement: PlanSettlement, site: GeneratedSite,
  lines: readonly StreetLine[], missing: number): NonNullable<GeneratedSite["district"]>[] {
  if (!site.core || settlement.boundary || settlement.protected || settlement.source === "reference") return [];
  const preferred = Math.min(170, Math.max(62, Math.sqrt(Math.max(1, missing) * 1250 / Math.PI)));
  const d = (p: WorldPoint, q: WorldPoint) => Math.hypot(p[0] - q[0], p[1] - q[1]);
  const others = input.recipe.generated.sites.filter(s => s.settlement !== site.settlement);
  const shape = { center: site.center, radius: site.coreRadius, outline: site.core };
  const roads = lines.filter(line => line.edge && line.heights && line.roadClass !== "path").map(line => {
    const samples: WorldPoint[] = [];
    for (let i = 1; i < line.points.length; i++) {
      const a = line.points[i - 1]!, b = line.points[i]!;
      const n = Math.ceil(d(a, b) / 16);
      for (let j = 0; j < n; j++) samples.push([a[0] + (b[0] - a[0]) * j / n, a[1] + (b[1] - a[1]) * j / n]);
    }
    if (line.points.length) samples.push(line.points.at(-1)!);
    return { line, samples };
  });
  // Traverse only realised junctions. A planned edge or a discontinuity
  // between splines must not turn a remote site into a connected one.
  const connected = new Set(roads.filter(road => road.samples.some(p => inCore(shape, p))));
  for (const road of connected) {
    const ends = [road.line.points[0]!, road.line.points.at(-1)!];
    for (const next of roads) {
      if (connected.has(next) || !next.samples.length) continue;
      if (ends.some(p => d(p, next.line.points[0]!) <= 1 || d(p, next.line.points.at(-1)!) <= 1)) connected.add(next);
    }
  }
  const candidates = [...connected].flatMap(road => road.samples).flatMap(point => {
    const offset = d(point, site.center);
    const radius = Math.min(preferred, offset - site.coreRadius - 12);
    if (radius < 56 || offset > site.coreRadius + 2 * radius + 70) return [];
    if (others.some(s => d(point, s.center) < s.coreRadius + radius + 50 ||
      (s.district && d(point, s.district.center) < s.district.radius + radius + 50))) return [];
    return [{ point, radius, offset }];
  });
  const found: NonNullable<GeneratedSite["district"]>[] = [];
  const tried: WorldPoint[] = [];
  for (const { point, radius } of candidates.sort((a, b) => b.radius - a.radius || a.offset - b.offset)) {
    if (tried.some(p => d(p, point) < radius)) continue;
    tried.push(point);
    const core = growCore(input, point, Math.PI * radius ** 2, { maxReach: radius });
    if (core.area >= .45 * core.targetArea && core.outline.length >= 3 && core.reach + site.coreRadius < d(point, site.center)) {
      found.push({ center: point, radius: core.reach, outline: core.outline });
    }
    if (found.length === 3 || tried.length === 6) break;
  }
  return found;
}
