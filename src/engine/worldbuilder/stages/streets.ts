// Ported from Forge WebGL engine/worldbuilder/stages/streets.ts @ forge-webgl-final (04b5fb23); docs/PORT_LOG.md §2.
/**
 * `streets` stage: inner streets for every sited settlement (World Builder plan
 * v0.4 §13.5 L3 "yerleşim içi"; F1, after step 11 by the user's decision of
 * 2026-10-28).
 *
 * Runs after `settlementSites` and before `parcels`. The roads through a core
 * are its main street; when their frontage cannot hold the program, this grows
 * local streets in the core (`streets.ts`: organic and contour-following, mixed
 * by local topography) and writes them as World Terrain splines
 * `wb-street-<settlement>-<n>` with the profile's street cross-section, so
 * the parcel stage finds them like any other street. Spline data only
 * (decision 19), like `roads`.
 *
 * Streets take the section of the settlement's type, and the plan's roads change theirs inside the core where the
 * profile says so (`settlementRoads.ts`), before lots are drawn along them.
 *
 * Once the buildings have their lots, the streets nobody needs go again
 * (PSL.8, `streetGraph.ts`): empty ends, then streets with no lot on them.
 *
 * The stage ignores its own earlier streets when it grows, so a re-run grows
 * the same ones. A protected settlement keeps the streets it has.
 */
import { ROAD_FALLOFF } from "../../procgen/road/roadRecipe.ts";
import { MAX_LANDSCAPE_SPLINES } from "../../terrain/landscapeSplineValidation.ts";
import type { WorldTerrainSpline } from "../../terrain/terrainTypes.ts";
import { streetLines, waterSources, type StreetLine } from "../masks.ts";
import type { WorldPoint } from "../normalize.ts";
import type { GeneratedSite, PlanSettlement, WorldRecipe } from "../recipe.ts";
import { dwellingLines } from "../housing.ts";
import { quarterOf } from "../regionProfile.ts";
import { emptyLanes, inQuarter, planQuarters, streetGround, type Quarter } from "../quarter.ts";
import { resolveQuarterStreets, resolveRoadClass, resolveStreetClass, type ResolvedRoadClass } from "../roadClass.ts";
import { designRoadProfile, type ProfileFix } from "../roadProfile.ts";
import { settlementRoads } from "../settlementRoads.ts";
import { tiltMouths } from "../junctionTilt.ts";
import { roadSpec, roadSpline, routeHeights, terrainAt } from "../roadSpline.ts";
import { sourcesWithin } from "../field.ts";
import type { GeneratedSpline, StageInput, StageOutput, WorldStage } from "../stage.ts";
import { INNER_STREET_PATTERNS, CONTOUR_STREET_MAX_SLOPE_DEG, growInnerStreets, type InnerStreetPattern, type InnerStreetRequest, type PlannedStreet } from "../streets.ts";
import { END_ROOM, emitStreets, innerStreets, lotFront, pruneStreets, settleEnds, streetGraph } from "../streetGraph.ts";
import { climbStreets } from "../streetClimbs.ts";
import { streetProblems } from "../streetRules.ts";
import { layoutAt, type SettlementLayout } from "../settlementLayout.ts";
import { PARCEL_SLOPE_LIMIT_DEG, sampleLocalTopography, slopeGrade } from "../settlementTopography.ts";
import { inCore } from "../core.ts";
import {
  checkedStreetProfile, CONNECTION_EARTHWORK_M, connectSettlementTier, MAIN_STREET_GRADE, MOUNTAIN_ACCESS_GRADE, SIDE_STREET_GRADE, settlementRoadLimitsDeg, usesHillsideAccess,
  type TierConnection,
} from "../settlementAccess.ts";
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
/** Share of a settlement's homes its old quarters have lots for; the others stay on the roads. */
const QUARTER_HOMES = 0.7;
/** Trials in which an old quarter's empty lanes go. */
const IDLE_ROUNDS = 6;
/** Roads are followed this far past the core to see what they enclose, metres. */
const QUARTER_REACH = 300;
/** Streets keep this far from water, metres. */
const WATER_CLEARANCE = 5;
/** Defaults when the region profile has no residential parcel spec / street pattern, metres. */
const DEFAULT_PARCEL = { frontage: [14, 24] as [number, number], depth: [22, 36] as [number, number] };
const DEFAULT_BLOCK: [number, number] = [40, 110];
/** Halvings in the search for the smallest network that holds the buildings. */
const SHRINK_STEPS = 6;
/** Lots move when streets go: how often the rest is looked at again. */
const TRIM_ROUNDS = 12;
/** Networks to start from until one has no empty end left. */
const TRIM_STARTS = 3;
/** Kept past the last lot of a dead end that cannot go back to it without a loss, metres. */
const LOOSE_END_ROOM = 10;
/** Mixed into the settlement seed so the street stream differs from the parcel one. */
const SEED_SALT = 0x53545245;

const PATTERN_TEXT: Record<InnerStreetPattern, string> = { organic: "organic", contourFollow: "contour", grid: "grid", radial: "radial", climb: "climbing" };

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
    const typeOf = (settlement: PlanSettlement): string | undefined => (input.roadSections ? settlement.type : undefined);
    const streetSpec = (settlement: PlanSettlement): ResolvedRoadClass => {
      if (!profile?.streets) return roadSpec(input, "local", warnOnce);
      const spec = resolveStreetClass(profile, typeOf(settlement));
      if (!spec.meshAsset) warnOnce("mesh:streets", "streets have no meshAsset in the region profile; their splines carry no mesh");
      return spec;
    };
    const changed = new Map<string, GeneratedSpline>();
    const parcel = profile?.parcels.residential ?? DEFAULT_PARCEL;
    const pattern = profile?.streetPattern;
    const landform = input.landform ?? (input.ocean ? "island" : "plain");

    // Its own earlier streets are not obstacles: a re-run grows the same ones.
    const protectedStreets = recipe.plan.settlements.filter(settlement => settlement.protected)
      .flatMap(settlement => keptStreets(input, settlement.id));
    splines.push(...protectedStreets);
    const keptIds = new Set(protectedStreets.map(({ spline }) => spline.id));
    const owned = (id: string) => recipe.generatedBy.splines[id]?.stage === STREETS_STAGE_ID && !keptIds.has(id);
    const baseTerrains = input.terrains.map(terrain => ({ ...terrain, splines: terrain.splines.filter(spline => !owned(spline.id)) }));
    let baseInput: StageInput = { ...input, terrains: baseTerrains };
    let lines = streetLines(baseInput).lines;
    const edges = new Map(recipe.plan.roadGraph.edges.map(edge => [edge.id, edge.roadClass]));
    const water = waterSources(input).sources, nearWater = sourcesWithin(water);
    const meanDepth = (parcel.depth[0] + parcel.depth[1]) / 2;
    const meanFrontage = (parcel.frontage[0] + parcel.frontage[1]) / 2;
    const remaining = new Map(baseTerrains.map(terrain => [terrain.id,
      terrain.locked ? 0 : Math.max(0, MAX_LANDSCAPE_SPLINES - terrain.splines.length)]));
    let unsolved = recipe.plan.settlements.filter(settlement =>
      !settlement.protected && sites.some(site => site.settlement === settlement.id)).length;

    for (const settlement of recipe.plan.settlements) {
      const name = `settlement ${settlement.id}`;
      const existing = recipe.generated.sites.find((entry) => entry.settlement === settlement.id);
      const site = existing && { ...existing };
      if (site) {
        delete site.district;
        delete site.quarters;
      }
      if (!site) {
        warnings.push(`${name} has no site; no streets`);
        continue;
      }
      if (settlement.protected) continue;
      const type = typeOf(settlement), spec = streetSpec(settlement);
      const hillside = usesHillsideAccess(input) && settlement.source !== "reference";
      const requested = settlement.layout ?? "auto";
      const designProfile = hillside || settlement.type === "city" || ["grid", "radial", "hybrid"].includes(requested);
      const streetLimit = designProfile ? settlementRoadLimitsDeg(spec.maxSlopeDeg, SIDE_STREET_GRADE) : spec.maxSlopeDeg;
      const selected = requested === "auto" && settlement.type === "city" && landform === "plain" ? "hybrid" : requested;
      const quota = Math.ceil([...remaining.values()].reduce((a, b) => a + b, 0) / unsolved);
      unsolved--;
      const counts: import("../stage.ts").StreetPatterns = { settlement: settlement.id, linear: false, organic: 0, contourFollow: 0 };
      streetPatterns.push(counts);
      const needs = site.dwellings + site.program.reduce((sum, line) => sum + line.count, 0);
      const guarded = protectedAreas(recipe, settlement);
      const request: InnerStreetRequest = {
        idPrefix: streetSplinePrefix(settlement.id),
        center: site.center,
        coreRadius: site.coreRadius,
        ...(site.core ? { coreOutline: site.core } : {}),
        streets: hillside ? lines.filter(line => line.heights) : lines,
        width: spec.width,
        maxSlopeDeg: streetLimit,
        minTurnRadius: spec.minTurnRadius,
        spacing: 2 * (meanDepth + PARCEL_VERGE) + spec.width,
        block: 2 * (parcel.depth[0] + PARCEL_VERGE),
        length: pattern?.blockSize ?? DEFAULT_BLOCK,
        layoutAt: point => layoutAt(point, selected, landform, input.sampleHeight).layout,
        targetFrontage: needs * meanFrontage * FRONTAGE_SLACK,
        seed: (seedOf(recipe, settlement) ^ SEED_SALT) >>> 0,
        sampleHeight: input.sampleHeight,
        blockedAt: (point) => blockedAt(point, spec.width),
      };
      if (input.roadSections) request.groundPast = (spec.groundWidth - spec.width) / 2 + ROAD_FALLOFF;
      if (designProfile || input.roadSections) request.profileStreet = (points, pattern, startHeight, endHeight, joins) => {
        const fixes: ProfileFix[] = [];
        if (startHeight !== undefined) fixes.push({ index: 0, height: startHeight });
        if (endHeight !== undefined) fixes.push({ index: points.length - 1, height: endHeight });
        const limit = pattern === "contourFollow" ? Math.min(streetLimit, CONTOUR_STREET_MAX_SLOPE_DEG)
          : pattern === "climb" && landform === "mountains" ? settlementRoadLimitsDeg(spec.maxSlopeDeg, MOUNTAIN_ACCESS_GRADE) : streetLimit;
        const heights = checkedStreetProfile(points, request, limit, fixes, pattern === "climb" ? CONNECTION_EARTHWORK_M : undefined, joins);
        if (heights || designProfile) return heights;
        // On gentle land a street is not given up for its heights: it follows the ground from the roads it meets.
        const ground = routeHeights(points, input.sampleHeight);
        return ground && !ground.filled ? designRoadProfile(points, ground.values, slopeGrade(limit), fixes).heights : null;
      };
      function blockedAt(point: WorldPoint, width: number) {
        return nearWater(point, WATER_CLEARANCE + width / 2)
          || (input.ocean !== undefined && oceanLandDistance(input.ocean, ...point) <= WATER_CLEARANCE + width / 2)
          || guarded.some(test => test(point));
      }

      const adaptive = (input.preparedCores || site.core !== undefined) && settlement.source !== "reference";
      const access = adaptive && recipe.plan.settlements.length === 1 ? deadEndAccess(lines, settlement, site) : undefined;
      const tiers = new Map<GeneratedSite, TierConnection | null>();
      const roadsBefore = splines.filter(({ spline }) => !keptIds.has(spline.id));
      const evaluated = new Map<string, unknown>();
      // Only the houses nearest the centre are the old quarter's; blocks of flats keep to the roads.
      const [oldest] = dwellingLines(profile, type, site.dwellings);
      const quarterHomes = !oldest || (profile?.roles[oldest.role]?.households ?? 1) > 1 ? 0 : Math.min(oldest.count, Math.round(site.dwellings * QUARTER_HOMES));
      const quarterSpec = input.roadSections && adaptive && quarterHomes > 0 ? quarterOf(profile, type) : undefined;
      const quarterStreets = quarterSpec && resolveQuarterStreets(quarterSpec);
      const plannedQuarters = new Map<string, Quarter[]>();
      /** The old quarters between a candidate's roads; they depend on the roads alone. */
      const quartersIn = (around: readonly StreetLine[], ground: StageInput): Quarter[] => {
        if (!quarterSpec || !quarterStreets) return [];
        const key = JSON.stringify(around.map(({ points, halfWidths, heights }) => [points, halfWidths, heights]));
        const known = plannedQuarters.get(key);
        if (known) return known;
        const reach = site.coreRadius + QUARTER_REACH, [x, z] = site.center;
        const margin = ({ groundWidth, width }: ResolvedRoadClass) => (groundWidth - width) / 2 + ROAD_FALLOFF;
      const planned = planQuarters({
          idPrefix: `${request.idPrefix}-quarter`, center: site.center, reach: site.coreRadius,
          homes: quarterHomes, lines: around,
          bounds: { min: [x - reach, z - reach], max: [x + reach, z + reach] },
          ...quarterStreets, ring: parcel.depth[1], lot: quarterSpec.parcel, green: quarterSpec.green,
          seed: request.seed, sampleHeight: ground.sampleHeight, blockedAt: (point, clearance) => blockedAt(point, 2 * clearance),
          profile: (points, street, startHeight, endHeight, joins) => checkedStreetProfile(points,
            { ...request, width: street.width, minTurnRadius: street.minTurnRadius, groundPast: margin(street as ResolvedRoadClass) }, street.maxSlopeDeg,
            [{ index: 0, height: startHeight }, ...(endHeight === undefined ? [] : [{ index: points.length - 1, height: endHeight }])], undefined, joins),
        });
        plannedQuarters.set(key, planned);
        return planned;
      };
      const evaluate = (candidate: GeneratedSite, pass: number, shortfall: number, most?: number, idle?: ReadonlySet<string>) => {
        const dressed = type === undefined ? null : settlementRoads(baseInput, type,
          { center: candidate.center, radius: candidate.coreRadius, ...(candidate.core ? { outline: candidate.core } : {}) });
        const main = dressed ? { ...baseInput, terrains: dressed.terrains } : baseInput;
        const extension = type && candidate.district ? settlementRoads(main, type, candidate.district) : null;
        const ground = extension ? { ...main, terrains: extension.terrains } : main;
        const around = dressed ? streetLines(withStreets(ground, roadsBefore)).lines : lines;
        const expandValley = landform === "valley" && requested === "auto" && pass > 0 && shortfall > 0;
        const limits = new Map(remaining);
        const added: GeneratedSpline[] = [];
        const add = (spline: GeneratedSpline) => {
          const left = limits.get(spline.landscapeId) ?? 0;
          if (left === 0 || added.length === quota) return false;
          limits.set(spline.landscapeId, left - 1);
          added.push(spline);
          return true;
        };
        const trial: InnerStreetRequest = {
          ...request,
          coreRadius: candidate.coreRadius,
          ...(candidate.core ? { coreOutline: candidate.core } : {}),
          streets: hillside ? around.filter(line => line.heights) : around,
          maxAttempts: 160,
          // Try the profile's shallower lots when the first layout leaves
          // too little usable frontage. Parcel and building checks still apply.
          spacing: pass > 0 && shortfall > 0 ? 2 * (parcel.depth[0] + PARCEL_VERGE) + spec.width : request.spacing,
          seed: pass > 1 || (pass === 1 && shortfall === 0) ? (request.seed ^ Math.imul(pass, 0x9e3779b9)) >>> 0 : request.seed,
          targetFrontage: request.targetFrontage + shortfall * meanFrontage * 0.8,
          ...(expandValley ? { layoutAt: (point: WorldPoint) => layoutAt(point, requested, landform, input.sampleHeight, true).layout } : {}),
        };
        const quarters: Quarter[] = [];
        for (const quarter of quartersIn(around, ground)) {
          let built = 0;
          for (const street of quarter.streets) {
            if (idle?.has(street.id)) continue;
            const spline = makeStreet(input, street.id, street.points, quarterStreets![street.kind] ?? quarterStreets!.street, warnOnce, street.heights);
            // Those after it may start on it.
            if (!spline || !add(spline)) break;
            // The line is the curve through its points.
            delete spline.spline.smoothness;
            built += 1;
          }
          // A lane nobody needs leaves its ground green, so every house by it keeps its lot.
          const left = quarter.streets.filter(({ id }) => idle?.has(id)).map((street) => streetGround(street, quarterStreets![street.kind]!.width));
          if (built) quarters.push({ ...quarter, greens: [...quarter.greens, ...left] });
        }
        if (quarters.length) trial.blockedAt = (point) => request.blockedAt(point) || quarters.some((quarter) => inQuarter(quarter, point));
        if (quarters.length) trial.streets = [...trial.streets, ...streetLines(withStreets({ ...ground, terrains: ground.terrains.map((terrain) => ({ ...terrain, splines: [] })) }, added)).lines.filter(({ heights }) => heights)];
        let avenueLengthM = 0;
        if (pass > 0 && quota > 0 && access?.line.roadClass && access.line.edge) {
          const roadClass = resolveRoadClass(profile, access.line.roadClass, type);
          const avenueSpec = hillside
            ? { ...roadClass, maxSlopeDeg: settlementRoadLimitsDeg(roadClass.maxSlopeDeg, MAIN_STREET_GRADE) }
            : roadClass;
          const points = extendAccess(access, around, { ...trial, blockedAt: point => blockedAt(point, avenueSpec.width) || quarters.some((quarter) => inQuarter(quarter, point)) }, avenueSpec);
          const heights = hillside && points.length > 1 ? checkedStreetProfile(points, trial, avenueSpec.maxSlopeDeg, [{ index: 0, height: access.height }]) : undefined;
          const avenue = heights === null ? undefined : makeStreet(input, `${trial.idPrefix}-avenue`, points, avenueSpec, warnOnce, heights, access.height);
          if (avenue && add({ ...avenue, edge: access.line.edge })) {
            avenueLengthM = polylineLength(points);
            trial.streets = [...trial.streets, {
              id: avenue.spline.id, points, halfWidths: points.map(() => avenueSpec.width / 2),
              heights: avenue.spline.points.map(point => point.position[1]),
            }];
          }
        }
        if (hillside) {
          const climbs: PlannedStreet[] = [], block = request.block!;
          if (pass > 0 && shortfall > 0 && avenueLengthM === 0 && added.length < quota) {
            const sound = (points: readonly WorldPoint[]) =>
              !streetProblems({ points: [...points], halfWidths: points.map(() => spec.width / 2) }, trial.streets, block).length;
            if (!tiers.has(candidate)) tiers.set(candidate, connectSettlementTier(input, trial, sound));
            const tier = tiers.get(candidate);
            if (tier) climbs.push({ id: `${trial.idPrefix}-connection-1`, pattern: "climb", points: tier.points, heights: tier.heights, joined: false });
          }
          trial.climbs = [...climbs, ...climbStreets({ ...trial, maxStreets: quota - added.length - climbs.length }, block, climbs)];
        }
        const result = growInnerStreets({ ...trial, maxStreets: quota - added.length });
        const district = candidate.district;
        if (district && added.length + result.streets.length < quota) {
          const { climbs: _climbs, ...outside } = trial;
          const second: InnerStreetRequest = {
            ...outside, center: district.center, coreRadius: district.radius, coreOutline: district.outline,
            idPrefix: trial.idPrefix + "-district", seed: trial.seed ^ 0x50534c35,
            maxStreets: quota - added.length - result.streets.length,
            spacing: 2 * (parcel.depth[0] + PARCEL_VERGE) + spec.width,
            targetFrontage: Math.max(district.radius * 6, trial.targetFrontage - result.frontage.after),
            layoutAt: p => layoutAt(p, selected === "hybrid" ? "grid" : selected, landform, input.sampleHeight, true).layout,
          };
          if (hillside) second.climbs = climbStreets(second, request.block!);
          const extra = growInnerStreets(second);
          result.streets.push(...extra.streets);
          result.frontage.after += extra.frontage.after;
        }
        const { quarters: _quarters, ...core } = candidate;
        const site: GeneratedSite = quarters.length ? { ...core, quarters: quarters.map(({ id, outline, greens }) => ({ id, outline, greens })) } : core;
        const dressedRoads = [...dressed?.splines ?? [], ...extension?.splines ?? []];
        // With more than `most` buildings without a lot the answer is known, and nothing is built on the rest.
        const settle = (planned: readonly PlannedStreet[], most = Infinity) => {
          const built = [...added], left = new Map(limits);
          const streets = planned.filter(street => {
            const spline = makeStreet(input, street.id, street.points, spec, warnOnce, street.heights);
            // On gentle land the line stays the curve through its points.
            if (spline && !designProfile) delete spline.spline.smoothness;
            const room = spline ? left.get(spline.landscapeId) ?? 0 : 0;
            if (!spline || room === 0 || built.length === quota) return false;
            left.set(spline.landscapeId, room - 1);
            built.push(spline);
            return true;
          });
          const trialInput = withStreets(ground, [...roadsBefore, ...built]);
          const allLines = streetLines(trialInput).lines;
          const parcelPlan = planSettlementParcels(input, settlement, site, allLines, water);
          const landUse = planSettlementLandUse(trialInput, settlement, site, parcelPlan.parcels, allLines, water, edges);
          const homeless = landUse.unmet.reduce((sum, line) => sum + line.missing, 0);
          const geometry = adaptive && homeless <= most ? buildingsStage.run({
            ...trialInput,
            recipe: {
              ...trialInput.recipe,
              plan: { ...trialInput.recipe.plan, settlements: [settlement] },
              generated: { ...trialInput.recipe.generated, parcels: landUse.parcels },
            },
          }) : undefined;
          const rejectedBuildings = geometry ? landUse.assignments.length -
            (geometry.generated?.parcels?.filter(parcel => parcel.placement).length ?? 0) : 0;
          const streetLengthM = streets.reduce((sum, street) => sum + polylineLength(street.points), 0);
          return {
            site, ground, dressed: dressedRoads, splines: built, result, streets, lines: allLines, expandValley,
            settle, quarters, without: (idle: ReadonlySet<string>): unknown => evaluate(candidate, pass, shortfall, undefined, idle), roads: trial.streets, lots: landUse.parcels.filter(({ landUse: use }) => use !== undefined),
            capacity: {
              parcels: parcelPlan.parcels.length, steep: parcelPlan.steep,
              usableFrontage: Math.round(parcelPlan.usableFrontage), unmet: landUse.unmet,
              rejectedBuildings, geometryIssues: geometry?.sceneIssues?.length ?? 0,
              streetLengthM: Math.round(streetLengthM),
              avenueLengthM: Math.round(avenueLengthM),
              connectionLengthM: Math.round(streets.reduce((sum, { id, points }) => sum + (id.includes("-connection-") ? polylineLength(points) : 0), 0)),
              estimatedFrontageM: Math.round(result.frontage.after),
              targetFrontageM: Math.round(request.targetFrontage),
            },
          };
        };
        type Settled = { site: GeneratedSite; ground: StageInput; dressed: GeneratedSpline[]; splines: GeneratedSpline[]; streets: PlannedStreet[] } & ReturnType<typeof settle>;
        const planned = emitStreets(settleEnds(streetGraph(result.streets, trial.streets, spec.width), trial.streets, spec.width, request.block!),
          trial.streets, request, request.block!);
        // Another seed often comes to the same streets, on a slope above all: the lots are known.
        const key = JSON.stringify([candidate, expandValley, added.map(({ spline }) => spline.points), planned.map(({ points, heights }) => [points, heights])]);
        const known = evaluated.get(key) as Settled | undefined ?? settle(planned, most) as Settled;
        evaluated.set(key, known);
        return known;
      };
      /** The old quarters without the lanes no house stands on; the lots of a lane that goes may go to its neighbours. */
      const inhabited = (trial: ReturnType<typeof evaluate>) => {
        let best = trial;
        const lost = ({ capacity }: typeof trial) => capacity.unmet.reduce((sum, line) => sum + line.missing, capacity.rejectedBuildings);
        const gone = new Set<string>(), kept = new Set<string>();
        for (let round = 0, together = true; round < IDLE_ROUNDS; round++) {
          const empty = emptyLanes(best.quarters, best.lines, best.lots.map(({ polygon }) => lotFront(polygon).at)).filter((id) => !kept.has(id));
          if (!empty.length) break;
          const lanes = together ? empty : empty.slice(0, 1);
          const next = trial.without(new Set([...gone, ...lanes])) as typeof trial;
          if (lost(next) <= lost(best) && next.capacity.geometryIssues <= best.capacity.geometryIssues) {
            best = next;
            lanes.forEach((id) => gone.add(id));
          } else if (lanes.length === 1) kept.add(lanes[0]!);
          // All of them cost a house its lot: one at a time then.
          else together = false;
        }
        return best;
      };
      /** The network without the streets its buildings do not need. */
      const trimmed = (trial: ReturnType<typeof evaluate>) => {
        let best = trial;
        const lost = ({ capacity }: typeof trial) => capacity.unmet.reduce((sum, line) => sum + line.missing, capacity.rejectedBuildings);
        const block = request.block!, center = trial.site.center;
        const fits = (next: typeof trial) => lost(next) <= lost(trial) && next.capacity.geometryIssues <= trial.capacity.geometryIssues;
        const pruned = ({ streets, roads, lots }: typeof trial, limit?: number, skip?: number, room?: number) =>
          pruneStreets(streetGraph(streets, roads, spec.width), roads, lots.map(({ polygon }) => lotFront(polygon)), spec.width, block, limit, skip, room);
        // The outskirts first: the smallest network that holds every building.
        const whole = streetGraph(trial.streets, trial.roads, spec.width), holds = [trial];
        let few = 0, enough = whole.edges.length;
        for (let i = 0; i < SHRINK_STEPS && enough - few > 1; i++) {
          const count = Math.floor((few + enough) / 2);
          const next = trial.settle(emitStreets(settleEnds(innerStreets(whole, center, count), trial.roads, spec.width, block), trial.roads, request, block), lost(trial));
          if (fits(next)) {
            holds.unshift(next);
            enough = count;
          } else few = count;
        }
        // Then what is still empty at its edge. Where the lots will not move without a loss, the next larger network may.
        let fewest = Infinity;
        for (const start of holds.slice(0, TRIM_STARTS)) {
          let current = start, limit = Infinity, skip = 0, room = END_ROOM;
          for (let round = 0; round < TRIM_ROUNDS; round++) {
            const { graph, cuts } = pruned(current, limit, skip, room);
            if (!cuts) {
              if (room === END_ROOM) break;
              room = END_ROOM;
              skip++;
              continue;
            }
            const next = current.settle(emitStreets(graph, current.roads, request, block), lost(trial));
            if (fits(next)) {
              current = next;
              skip = 0;
              room = END_ROOM;
              // The lots moved for the worse: take fewer at a time, then less of the one, then the one after it.
            } else if (cuts > 1) limit = Math.floor(cuts / 2);
            else if (room === END_ROOM) {
              room = LOOSE_END_ROOM;
              limit = 1;
            } else {
              room = END_ROOM;
              skip++;
            }
          }
          const idle = pruned(current).cuts;
          if (idle < fewest) {
            fewest = idle;
            best = current;
          }
          if (!idle) break;
        }
        return best;
      };
      const current = { ...baseInput, recipe: { ...recipe, generated: { ...recipe.generated, sites } } };
      const found = adaptive ? fitSettlement(current, settlement, site, evaluate)
        : { ...evaluate(site, 0, 0), attempts: 1, coreLimits: {} };
      const search = { ...found, ...inhabited(found) };
      const fitted = { ...search, ...trimmed(search) };
      sites[sites.indexOf(existing!)] = fitted.site;
      for (const spline of fitted.splines) remaining.set(spline.landscapeId, remaining.get(spline.landscapeId)! - 1);
      splines.push(...fitted.splines);
      lines = fitted.lines;
      baseInput = fitted.ground;
      for (const road of fitted.dressed) changed.set(road.spline.id, road);
      const { result, streets, capacity, attempts, coreLimits } = fitted;
      counts.capacity = { ...capacity, attempts, coreLimits };
      for (const street of streets) counts[street.pattern] = (counts[street.pattern] ?? 0) + 1;
      const byPattern = INNER_STREET_PATTERNS
        .map((kind) => [kind, counts[kind] ?? 0] as const)
        .filter(([, count]) => count > 0)
        .map(([kind, count]) => `${count} ${PATTERN_TEXT[kind]}`);
      warnings.push(`${name}: ${streets.length} inner streets${byPattern.length > 0 ? ` (${byPattern.join(", ")})` : ""}, ${capacity.streetLengthM} m; street frontage ${capacity.estimatedFrontageM} m of ${capacity.targetFrontageM} m for ${needs} program needs`);
      warnings.push(`${name}: ${capacity.usableFrontage} m usable frontage in ${capacity.parcels - capacity.steep} buildable parcels, ${capacity.avenueLengthM} m avenue extension; ${attempts} capacity attempts, core ${site.coreRadius} → ${fitted.site.coreRadius} m`);
      const layout = describeLayout(input, fitted.site, selected, landform, streetLimit, fitted.expandValley);
      layout.requested = requested;
      if (fitted.site.district) warnings.push(`${name}: secondary centre on approach at ${fitted.site.district.center.join(", ")}`);
      else if (capacity.unmet.length) warnings.push(`${name}: no suitable secondary centre with connected frontage and usable capacity`);
      counts.layout = layout;
      counts.linear = streets.length === 0 && layout.center === "linear";
      if (capacity.connectionLengthM > 0) warnings.push(`${name}: built ${capacity.connectionLengthM} m of diagonal access`);
      if (tiers.size && ![...tiers.values()].some(Boolean) && capacity.unmet.length) warnings.push(`${name}: no diagonal connection met the grade, turn and earthwork limits`);
      if (counts.linear) warnings.push(`${name}: linear frontage; no inner streets`);
      for (const reason of layout.restrictions) warnings.push(`${name}: ${requested} layout adjusted locally (${reason})`);
      if (capacity.unmet.length > 0) {
        const limits = Object.entries(coreLimits).map(([reason, cells]) => `${reason}: ${cells}`).join(", ");
        if (fitted.splines.length === quota) warnings.push(`${name}: the settlement used its share of the terrain spline budget (${quota})`);
        warnings.push(`${name}: capacity search left ${capacity.unmet.map(line => `${line.missing} ${line.role} (${line.reason})`).join(", ")}${limits ? `; blocked core cells: ${limits}` : ""}`);
      }
      if (!adaptive && result.frontage.after < request.targetFrontage && result.frontage.before < request.targetFrontage) {
        warnings.push(`${name}: no room for more streets in its ${site.coreRadius} m core (steep ground, water or the core edge); short of ${Math.round(request.targetFrontage - result.frontage.after)} m frontage`);
      }
    }
    const tilted = input.roadSections ? tiltMouths(splines, [...baseInput.terrains.flatMap((terrain) => terrain.splines), ...splines.map(({ spline }) => spline)]) : splines;
    return { placements: [], splines: tilted, ...(changed.size ? { changedSplines: [...changed.values()] } : {}), warnings, streetPatterns, generated: { sites } };
  },
};

function describeLayout(input: StageInput, site: GeneratedSite, requested: SettlementLayout,
  landform: NonNullable<StageInput["landform"]>, roadSlopeLimitDeg: number, expandValley: boolean): NonNullable<import("../stage.ts").StreetPatterns["layout"]> {
  const shape = { center: site.center, radius: site.coreRadius, ...(site.core ? { outline: site.core } : {}) };
  const center = sampleLocalTopography(site.center, input.sampleHeight);
  const decision = layoutAt(site.center, requested, landform, input.sampleHeight, expandValley, center);
  const restrictions = new Set<string>();
  if (decision.reason) restrictions.add(decision.reason);
  const samples = { linear: 0, organic: 0, contourFollow: 0, grid: 0, radial: 0, hybrid: 0 };
  let min = Infinity, max = -Infinity, maxSlope = 0, slope = 0, roughness = 0, count = 0;
  const step = Math.max(8, site.coreRadius / 24);
  for (let x = -site.coreRadius; x <= site.coreRadius; x += step) {
    for (let z = -site.coreRadius; z <= site.coreRadius; z += step) {
      const point: WorldPoint = [site.center[0] + x, site.center[1] + z];
      if (!inCore(shape, point)) continue;
      const local = sampleLocalTopography(point, input.sampleHeight);
      if (!local) continue;
      const choice = layoutAt(point, requested, landform, input.sampleHeight, expandValley, local);
      if (choice.reason) restrictions.add(choice.reason);
      samples[choice.layout]++;
      min = Math.min(min, local.elevation);
      max = Math.max(max, local.elevation);
      maxSlope = Math.max(maxSlope, local.slopeDeg);
      slope += local.slopeDeg;
      roughness += local.roughnessM;
      count++;
    }
  }
  const round = (n: number) => Number(n.toFixed(2));
  return {
    requested, landform, center: decision.layout, samples, restrictions: [...restrictions],
    slopeDeg: { mean: count ? round(slope / count) : 0, max: round(maxSlope) },
    reliefM: count ? round(max - min) : 0, roughnessM: count ? round(roughness / count) : 0,
    downhillAtCenter: center?.downhill ?? null, parcelSlopeLimitDeg: PARCEL_SLOPE_LIMIT_DEG,
    roadSlopeLimitDeg, contourSlopeLimitDeg: Math.min(roadSlopeLimitDeg, CONTOUR_STREET_MAX_SLOPE_DEG),
  };
}

function makeStreet(input: StageInput, id: string, points: WorldPoint[], spec: ResolvedRoadClass,
  warnOnce: (key: string, message: string) => void, designed?: readonly number[], seamHeight?: number): GeneratedSpline | undefined {
  if (points.length < 2) return undefined;
  const terrain = terrainAt(input.terrains, points[0]!);
  const sampled = routeHeights(points, input.sampleHeight);
  if (!terrain || terrain.locked || !sampled || sampled.filled) return undefined;
  if (seamHeight !== undefined) sampled.values[0] = seamHeight;
  const spline = roadSpline(id, id, points, designed ?? sampled.values, spec, terrain, warnOnce);
  if (designed) spline.smoothness = 0;
  return { landscapeId: terrain.id, spline };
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
