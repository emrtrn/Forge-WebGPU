// Ported from Forge WebGL engine/worldbuilder/stages/streets.ts @ forge-webgl-final (04b5fb23); docs/PORT_LOG.md §2.
/**
 * `streets` stage: inner streets for every sited settlement (World Builder plan
 * v0.4 §13.5 L3 "yerleşim içi"; F1, after step 11 by the user's decision of
 * 2026-10-28).
 *
 * Runs after `settlementSites` and before `parcels`. The roads through a core
 * are its main street; when their frontage cannot hold the program, this grows
 * local streets in the core (`streets.ts`: organic and contour-following, mixed
 * by the profile's `streetPattern`) and writes them as World Terrain splines
 * `wb-street-<settlement>-<n>` with the profile's local road cross-section, so
 * the parcel stage finds them like any other street. Spline data only
 * (decision 19), like `roads`.
 *
 * The stage ignores its own earlier streets when it grows, so a re-run grows
 * the same ones. A protected settlement keeps the streets it has. Grid and
 * radial weights are not generated yet and are reported.
 */
import type { WorldTerrainSpline } from "../../terrain/terrainTypes.ts";
import { streetLines, waterSources } from "../masks.ts";
import type { WorldPoint } from "../normalize.ts";
import type { GeneratedSite, PlanSettlement, WorldRecipe } from "../recipe.ts";
import { resolveRoadClass, type ResolvedRoadClass } from "../roadClass.ts";
import { roadSpec, roadSpline, routeHeights, terrainAt } from "../roadSpline.ts";
import { sourceDistance } from "../field.ts";
import type { GeneratedSpline, StageInput, StageOutput, WorldStage } from "../stage.ts";
import { growInnerStreets, type InnerStreetPattern, type InnerStreetRequest } from "../streets.ts";
import { deadEndAccess, extendAccess, fitSettlement } from "../settlementCapacity.ts";
import { PARCEL_VERGE } from "../parcels.ts";
import { oceanLandDistance } from "../island.ts";
import { buildingsStage } from "./buildings.ts";
import { planSettlementLandUse } from "./landUse.ts";
import { hashSeed, planSettlementParcels, protectedAreas } from "./parcels.ts";

export const STREETS_STAGE_ID = "streets";

/** Spline id prefix of a settlement's inner streets. */
export function streetSplinePrefix(settlementId: string): string {
  return `wb-street-${settlementId}`;
}

/** Frontage wanted per program need: parcels lost at junctions, to water and to large roles. */
const FRONTAGE_SLACK = 1.4;
/** Streets keep this far from water, metres. */
const WATER_CLEARANCE = 5;
/** Defaults when the region profile has no residential parcel spec / street pattern, metres. */
const DEFAULT_PARCEL = { frontage: [14, 24] as [number, number], depth: [22, 36] as [number, number] };
const DEFAULT_BLOCK: [number, number] = [40, 110];
/** Mixed into the settlement seed so the street stream differs from the parcel one. */
const SEED_SALT = 0x53545245;

const PATTERN_TEXT: Record<InnerStreetPattern, string> = { organic: "organic", contourFollow: "contour" };

export const streetsStage: WorldStage = {
  id: STREETS_STAGE_ID,
  label: "Streets",
  run(input: StageInput): StageOutput {
    const { recipe, profile } = input;
    const warnings: string[] = [];
    const splines: GeneratedSpline[] = [];
    const sites = [...recipe.generated.sites];
    const streetPatterns: import("../stage.ts").StreetPatterns[] = [];
    if (recipe.plan.settlements.length > 0 && recipe.generated.sites.length === 0) {
      warnings.push("no settlement has a site yet; run Settlement sites first");
      return { placements: [], splines, warnings };
    }
    const warnOnce = onceWarner(warnings);
    const spec = roadSpec(input, "local", warnOnce);
    const parcel = profile?.parcels.residential ?? DEFAULT_PARCEL;
    const pattern = profile?.streetPattern;
    const weights: Record<InnerStreetPattern, number> = pattern
      ? { organic: pattern.organic, contourFollow: pattern.contourFollow }
      : { organic: 1, contourFollow: 0 };
    if (!pattern) warnings.push("no region profile; inner streets grow organic with default block sizes");
    else if (pattern.grid > 0 || pattern.radial > 0) {
      warnings.push(`grid and radial street patterns are not generated yet; ${weights.organic + weights.contourFollow > 0 ? "their weight is ignored" : "growing organic streets instead"}`);
      if (weights.organic + weights.contourFollow === 0) weights.organic = 1;
    }
    const linearOnly = weights.organic + weights.contourFollow === 0;

    // Its own earlier streets are not obstacles: a re-run grows the same ones.
    const protectedStreets = recipe.plan.settlements.filter(settlement => settlement.protected)
      .flatMap(settlement => keptStreets(input, settlement.id));
    splines.push(...protectedStreets);
    const keptIds = new Set(protectedStreets.map(({ spline }) => spline.id));
    const owned = (id: string) => recipe.generatedBy.splines[id]?.stage === STREETS_STAGE_ID && !keptIds.has(id);
    const baseTerrains = input.terrains.map(terrain => ({ ...terrain, splines: terrain.splines.filter(spline => !owned(spline.id)) }));
    const baseInput = { ...input, terrains: baseTerrains };
    let lines = streetLines(baseInput).lines;
    const edges = new Map(recipe.plan.roadGraph.edges.map(edge => [edge.id, edge.roadClass]));
    const water = waterSources(input).sources;
    const meanDepth = (parcel.depth[0] + parcel.depth[1]) / 2;
    const meanFrontage = (parcel.frontage[0] + parcel.frontage[1]) / 2;

    for (const settlement of recipe.plan.settlements) {
      const name = `settlement ${settlement.id}`;
      const site = recipe.generated.sites.find((entry) => entry.settlement === settlement.id);
      if (!site) {
        warnings.push(`${name} has no site; no streets`);
        continue;
      }
      if (settlement.protected) continue;
      const counts: import("../stage.ts").StreetPatterns = { settlement: settlement.id, linear: linearOnly, organic: 0, contourFollow: 0 };
      streetPatterns.push(counts);
      const needs = site.dwellings + site.program.reduce((sum, line) => sum + line.count, 0);
      const guarded = protectedAreas(recipe, settlement);
      const request: InnerStreetRequest = {
        idPrefix: streetSplinePrefix(settlement.id),
        center: site.center,
        coreRadius: site.coreRadius,
        ...(site.core ? { coreOutline: site.core } : {}),
        streets: lines,
        width: spec.width,
        maxSlopeDeg: spec.maxSlopeDeg,
        minTurnRadius: spec.minTurnRadius,
        spacing: 2 * (meanDepth + PARCEL_VERGE) + spec.width,
        length: pattern?.blockSize ?? DEFAULT_BLOCK,
        weights,
        targetFrontage: needs * meanFrontage * FRONTAGE_SLACK,
        seed: (seedOf(recipe, settlement) ^ SEED_SALT) >>> 0,
        sampleHeight: input.sampleHeight,
        blockedAt: (point) => blockedAt(point, spec.width),
      };
      function blockedAt(point: WorldPoint, width: number) {
        return water.some(source => sourceDistance(point, source) <= WATER_CLEARANCE + width / 2)
          || (input.ocean !== undefined && oceanLandDistance(input.ocean, ...point) <= WATER_CLEARANCE + width / 2)
          || guarded.some(test => test(point));
      }

      const adaptive = input.preparedCores && settlement.source !== "reference";
      const access = adaptive && recipe.plan.settlements.length === 1 ? deadEndAccess(lines, settlement, site) : undefined;
      const roadsBefore = splines.filter(({ spline }) => !keptIds.has(spline.id));
      const evaluate = (candidate: GeneratedSite, pass: number, shortfall: number) => {
        const trial: InnerStreetRequest = {
          ...request,
          coreRadius: candidate.coreRadius,
          ...(candidate.core ? { coreOutline: candidate.core } : {}),
          maxAttempts: 160,
          seed: shortfall === 0 && pass > 0 ? (request.seed ^ Math.imul(pass, 0x9e3779b9)) >>> 0 : request.seed,
          targetFrontage: request.targetFrontage + shortfall * meanFrontage * 0.8,
        };
        const added: GeneratedSpline[] = [];
        let avenueLengthM = 0;
        if (pass > 0 && access?.line.roadClass && access.line.edge) {
          const avenueSpec = resolveRoadClass(profile, access.line.roadClass);
          const points = extendAccess(access, lines, { ...trial, blockedAt: point => blockedAt(point, avenueSpec.width) }, avenueSpec);
          const avenue = makeStreet(input, `${trial.idPrefix}-avenue`, points, avenueSpec, warnOnce, access.height);
          if (avenue) {
            added.push({ ...avenue, edge: access.line.edge });
            avenueLengthM = polylineLength(points);
            trial.streets = [...lines, {
              id: avenue.spline.id, points, halfWidths: points.map(() => avenueSpec.width / 2),
            }];
          }
        }
        const result = growInnerStreets(trial);
        const streets = result.streets.filter(street => {
          const spline = makeStreet(input, street.id, street.points, spec, warnOnce);
          if (!spline) return false;
          added.push(spline);
          return true;
        });
        const trialInput = withStreets(baseInput, [...roadsBefore, ...added]);
        const allLines = streetLines(trialInput).lines;
        const parcelPlan = planSettlementParcels(input, settlement, candidate, allLines, water);
        const landUse = planSettlementLandUse(input, settlement, candidate, parcelPlan.parcels, allLines, water, edges);
        const geometry = adaptive ? buildingsStage.run({
          ...trialInput,
          recipe: {
            ...trialInput.recipe,
            plan: { ...trialInput.recipe.plan, settlements: [settlement] },
            generated: { ...trialInput.recipe.generated, parcels: landUse.parcels },
          },
        }) : undefined;
        const rejectedBuildings = geometry ? landUse.assignments.length -
          (geometry.generated?.parcels?.filter(parcel => parcel.placement).length ?? 0) : 0;
        return {
          site: candidate, splines: added, result, streets, lines: allLines,
          capacity: {
            parcels: parcelPlan.parcels.length, steep: parcelPlan.steep,
            usableFrontage: Math.round(parcelPlan.usableFrontage), unmet: landUse.unmet,
            rejectedBuildings, geometryIssues: geometry?.sceneIssues?.length ?? 0,
            streetLengthM: Math.round(streets.reduce((sum, street) => sum + polylineLength(street.points), 0)),
            avenueLengthM: Math.round(avenueLengthM), estimatedFrontageM: Math.round(result.frontage.after),
            targetFrontageM: Math.round(request.targetFrontage),
          },
        };
      };
      const fitted = adaptive ? fitSettlement(input, settlement, site, spec.maxSlopeDeg, evaluate)
        : { ...evaluate(site, 0, 0), attempts: 1, coreLimits: {} };
      sites[sites.indexOf(site)] = fitted.site;
      splines.push(...fitted.splines);
      lines = fitted.lines;
      const { result, streets, capacity, attempts, coreLimits } = fitted;
      counts.capacity = { ...capacity, attempts, coreLimits };
      for (const street of streets) counts[street.pattern]++;
      const byPattern = (["organic", "contourFollow"] as const)
        .map((kind) => [kind, counts[kind]] as const)
        .filter(([, count]) => count > 0)
        .map(([kind, count]) => `${count} ${PATTERN_TEXT[kind]}`);
      if (linearOnly) warnings.push(`${name}: the street pattern is linear only; no inner streets`);
      warnings.push(`${name}: ${streets.length} inner streets${byPattern.length > 0 ? ` (${byPattern.join(", ")})` : ""}, ${capacity.streetLengthM} m; street frontage ${capacity.estimatedFrontageM} m of ${capacity.targetFrontageM} m for ${needs} program needs`);
      warnings.push(`${name}: ${capacity.usableFrontage} m usable frontage in ${capacity.parcels - capacity.steep} buildable parcels, ${capacity.avenueLengthM} m avenue extension; ${attempts} capacity attempts, core ${site.coreRadius} → ${fitted.site.coreRadius} m`);
      if (result.flat && weights.contourFollow > 0 && result.streets.length > 0) {
        warnings.push(`${name}: its core is flat (${result.coreSlopeDeg}°); contour streets grew as organic`);
      }
      if (capacity.unmet.length > 0) {
        const limits = Object.entries(coreLimits).map(([reason, cells]) => `${reason}: ${cells}`).join(", ");
        warnings.push(`${name}: capacity search left ${capacity.unmet.map(line => `${line.missing} ${line.role} (${line.reason})`).join(", ")}${limits ? `; blocked core cells: ${limits}` : ""}`);
      }
      if (!adaptive && result.frontage.after < request.targetFrontage && result.frontage.before < request.targetFrontage) {
        warnings.push(`${name}: no room for more streets in its ${site.coreRadius} m core (steep ground, water or the core edge); short of ${Math.round(request.targetFrontage - result.frontage.after)} m frontage`);
      }
    }
    return { placements: [], splines, warnings, streetPatterns, generated: { sites } };
  },
};

function makeStreet(input: StageInput, id: string, points: WorldPoint[], spec: ResolvedRoadClass,
  warnOnce: (key: string, message: string) => void, seamHeight?: number): GeneratedSpline | undefined {
  if (points.length < 2) return undefined;
  const terrain = terrainAt(input.terrains, points[0]!);
  const heights = routeHeights(points, input.sampleHeight);
  if (!terrain || terrain.locked || !heights || heights.filled) return undefined;
  if (seamHeight !== undefined) heights.values[0] = seamHeight;
  return { landscapeId: terrain.id, spline: roadSpline(id, id, points, heights.values, spec, terrain, warnOnce) };
}

/** Use the same spline interpolation and road class lookup as Parcels and Land use. */
function withStreets(input: StageInput, added: readonly GeneratedSpline[]): StageInput {
  const terrains = input.terrains.map(terrain => ({
    ...terrain, splines: [...terrain.splines, ...added.filter(entry => entry.landscapeId === terrain.id).map(entry => entry.spline)],
  }));
  const splines = { ...input.recipe.generatedBy.splines };
  for (const entry of added) {
    splines[entry.spline.id] = { stage: STREETS_STAGE_ID, ...(entry.edge ? { edge: entry.edge } : {}) };
  }
  const recipe = { ...input.recipe, generatedBy: { ...input.recipe.generatedBy, splines } };
  return { ...input, recipe, terrains };
}

/** A protected settlement's streets as they are on the terrains. */
function keptStreets(input: StageInput, settlementId: string): GeneratedSpline[] {
  const prefix = `${streetSplinePrefix(settlementId)}-`;
  const kept: GeneratedSpline[] = [];
  for (const terrain of input.terrains) {
    for (const spline of terrain.splines) {
      if (spline.id.startsWith(prefix) && spline.coordinateSpace === "world" && input.recipe.generatedBy.splines[spline.id]?.stage === STREETS_STAGE_ID) {
        kept.push({ landscapeId: terrain.id, spline: structuredClone(spline) as WorldTerrainSpline });
      }
    }
  }
  return kept;
}

function seedOf(recipe: WorldRecipe, settlement: PlanSettlement): number {
  return settlement.seed ?? hashSeed(recipe.seed, settlement.id);
}

function onceWarner(warnings: string[]): (key: string, message: string) => void {
  const seen = new Set<string>();
  return (key, message) => {
    if (seen.has(key)) return;
    seen.add(key);
    warnings.push(message);
  };
}

function polylineLength(points: readonly WorldPoint[]): number {
  let length = 0;
  for (let index = 1; index < points.length; index += 1) length += Math.hypot(points[index]![0] - points[index - 1]![0], points[index]![1] - points[index - 1]![1]);
  return length;
}
