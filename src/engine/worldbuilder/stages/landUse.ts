// Ported from Forge WebGL engine/worldbuilder/stages/landUse.ts @ forge-webgl-final (04b5fb23); docs/PORT_LOG.md §2.
/**
 * `landUse` stage: a role for every parcel (World Builder plan v0.4 §13.5 L5;
 * F1 step 11, T39).
 *
 * Reads `recipe.generated.parcels` (run `parcels` first) and each site's
 * program and dwelling count, and rewrites the parcels with `landUse`, `role`
 * and, where a large role took several neighbouring parcels, `partOf`. It
 * starts every run from the parcels as the parcel stage left them
 * (`landUseBase`), so a re-run on its own output changes nothing.
 *
 * Data only: what stands on a parcel is the placeholder step (L6). The report
 * gives the land-use split, the merged lots, the vacant parcels, neighbouring
 * pairs with negative compatibility and every program line it could not place,
 * with the reason. A protected settlement keeps its parcels as they are.
 *
 * Low ground (industry downstream) is ranked by the level of the street in
 * front of a parcel — the nearest road spline's centre line — not by the
 * ground under it (v2): Apply Pads levels the parcels and would re-rank them,
 * leaving the stage stale after the bake. A street no spline realises yet has
 * no level; the ground is read there.
 */
import { atEntrance, smallestModel } from "../buildingModels.ts";
import { lotFrame, PAD_MARGIN, STREET_REACH as DOOR_REACH } from "../buildings.ts";
import { edgeHeights, streetAtDoor } from "../doorLevel.ts";
import { streetRoom } from "../entrance.ts";
import { assignLandUse, coreEntrances, landUseBase, roleLandUse, type LandUseRequest, type UnmetReason } from "../landUse.ts";
import type { DistanceSource } from "../field.ts";
import { streetLines, waterSources, type StreetLine } from "../masks.ts";
import type { WorldPoint } from "../normalize.ts";
import { lotSpec } from "../regionProfile.ts";
import type { GeneratedParcel, GeneratedSite, PlanSettlement } from "../recipe.ts";
import { sharedRoadGround } from "../roadSections.ts";
import { frameCorners } from "../terraces.ts";
import type { RoadClass } from "../vocabulary.ts";
import type { StageInput, StageOutput, WorldStage } from "../stage.ts";
import { LAND_USES } from "../vocabulary.ts";
import { hashSeed } from "./parcels.ts";

export const LAND_USE_STAGE_ID = "landUse";

/** Mixed into the settlement seed so the land-use stream differs from the parcel one. */
const SEED_SALT = 0x4c5f5553;

const UNMET_TEXT: Record<UnmetReason, string> = {
  noParcel: "no parcel left",
  tooSmall: "no parcel fits it, even merged with its neighbours",
  forbidden: "every parcel that fits borders a forbidden land use",
};

export const landUseStage: WorldStage = {
  id: LAND_USE_STAGE_ID,
  label: "Land use",
  run(input: StageInput): StageOutput {
    const { recipe, profile } = input;
    const warnings: string[] = [];
    if (recipe.plan.settlements.length > 0 && recipe.generated.parcels.length === 0) {
      warnings.push("no settlement has parcels yet; run Parcels first");
      return { placements: [], warnings };
    }
    if (!profile) warnings.push("no region profile; roles take their land use from their id or siting, and nothing is merged");

    const edges = new Map(recipe.plan.roadGraph.edges.map((edge) => [edge.id, edge.roadClass]));
    const streets = streetLines(input).lines;
    const water = waterSources(input).sources;
    const rewritten = new Map<string, GeneratedParcel>();

    for (const settlement of recipe.plan.settlements) {
      const name = `settlement ${settlement.id}`;
      const own = recipe.generated.parcels.filter((parcel) => parcel.settlement === settlement.id);
      if (settlement.protected || own.length === 0) continue;
      const site = recipe.generated.sites.find((entry) => entry.settlement === settlement.id);
      if (!site) {
        warnings.push(`${name} has parcels but no site; its parcels keep their land use`);
        continue;
      }
      const result = planSettlementLandUse(input, settlement, site, own, streets, water, edges);
      for (const parcel of result.parcels) rewritten.set(parcel.id, parcel);

      const split = LAND_USES
        .map((landUse) => [landUse, result.parcels.filter((parcel) => parcel.landUse === landUse).length] as const)
        .filter(([, count]) => count > 0)
        .map(([landUse, count]) => `${count} ${landUse}`);
      const merged = result.assignments.filter((entry) => entry.parcels.length > 1);
      const lots = merged.length > 0
        ? `; ${merged.length} large roles took ${merged.reduce((sum, entry) => sum + entry.parcels.length, 0)} parcels`
        : "";
      warnings.push(`${name}: ${own.length} parcels → ${[...split, `${result.vacant} vacant`].join(", ")}${lots}`);
      if (profile && !Object.values(profile.roles).some((role) => role.landUse === "residential") && site.dwellings > 0) {
        warnings.push(`${name}: the region profile has no residential role; dwellings use ${result.dwellingRoles[0]}`);
      }
      for (const line of result.unmet) {
        warnings.push(`${name}: no suitable parcel for ${line.missing} of ${line.count} ${line.role} (${UNMET_TEXT[line.reason]})`);
      }
      if (result.conflicts > 0) warnings.push(`${name}: ${result.conflicts} neighbouring parcel pairs have negative land-use compatibility`);
    }

    const parcels = recipe.generated.parcels.map((parcel) => rewritten.get(parcel.id) ?? parcel);
    return { placements: [], generated: { parcels }, warnings };
  },
};

export function planSettlementLandUse(input: StageInput, settlement: PlanSettlement, site: GeneratedSite,
  parcels: readonly GeneratedParcel[], streets: readonly StreetLine[], water: readonly DistanceSource[],
  edges: ReadonlyMap<string, RoadClass>) {
  return assignLandUse({
    center: site.center,
    coreRadius: site.coreRadius,
    parcels: parcels.map(landUseBase),
    dwellings: site.dwellings, settlementType: settlement.type,
    program: site.program,
    profile: input.profile,
    ...(input.roadSections ? { earthwork: lotEarthwork(input, parcels, streets) } : {}),
    ...(input.buildingModels ? { models: input.buildingModels } : {}),
    edgeClass: (edge) => edges.get(edge),
    entrances: coreEntrances(streets, site.center, site.coreRadius, site.core),
    water,
    hearts: (site.quarters ?? []).flatMap(({ heart }) => heart ? [heart] : []),
    sampleHeight: (x, z) => streetLevel(streets, [x, z]) ?? input.sampleHeight(x, z),
    seed: ((settlement.seed ?? hashSeed(input.recipe.seed, settlement.id)) ^ SEED_SALT) >>> 0,
  });
}

/** Reuse estimates across repeated picks. Baking changes the ground even on adjacent lots,
 * so a standing building takes precedence over newly cheap runs of the same role. */
function lotEarthwork(input: StageInput, parcels: readonly GeneratedParcel[], streets: readonly StreetLine[]): NonNullable<LandUseRequest["earthwork"]> {
  const standing = new Map(parcels.filter(p => p.placement).map(p => [p.id, p.role]));
  const estimates = new Map<string, number>();
  let ground: StageInput["sampleHeight"] | undefined;
  return (role, run) => {
    const host = run[0]!.id;
    if (standing.get(host) === role) return "standing";
    const key = `${role}/${host}`;
    const known = estimates.get(key);
    if (known !== undefined) return known;
    ground ??= sharedRoadGround(input, input.sampleHeight);
    const work = estimateEarthwork(input, streets, ground, role, run);
    estimates.set(key, work);
    return work;
  };
}

/** Match the building's axes, setback and entrance on the merged front. */
function estimateEarthwork(input: StageInput, streets: readonly StreetLine[], ground: StageInput["sampleHeight"], role: string, run: readonly GeneratedParcel[]): number {
  // Every shop of a row is level with its own piece of the street.
  if (run.length > 1 && input.profile?.roles[role]?.attached) return Math.max(...run.map((parcel) => estimateEarthwork(input, streets, ground, role, [parcel])));
  const lot = lotFrame(run);
  if (!lot) return 0;
  const { mid, inward } = lot;
  const model = smallestModel(input.buildingModels?.get(role) ?? []);
  const footprint = input.profile?.roles[role]?.footprint;
  const width = model?.width ?? footprint?.width[0] ?? 8;
  const depth = model?.depth ?? footprint?.depth[0] ?? 8;
  const landUse = roleLandUse(role, "any", input.profile);
  const type = input.recipe.plan.settlements.find(({ id }) => id === run[0]!.settlement)?.type;
  const setback = lotSpec(input.profile, landUse, type, run[0]!.quarter !== undefined)?.setback ?? 0;
  const front = setback - Math.min(PAD_MARGIN, setback);
  const frame = { center: mid.point, along: mid.tangent, inward, halfAlong: width / 2 + PAD_MARGIN, front: -front, back: setback + depth + PAD_MARGIN };
  const polygon = frameCorners(frame);
  const outward: WorldPoint = [-inward[0], -inward[1]];
  const room = streetRoom(polygon[0]!, polygon[1]!, outward, streets, setback + DOOR_REACH);
  if (room === null) return 0;
  const at = atEntrance([mid.point[0] + inward[0] * front, mid.point[1] + inward[1] * front], outward, model, width / 2);
  const street = streetAtDoor({ at, outward, room, ground });
  if (street === null) return 0;
  return Math.max(0, ...edgeHeights(polygon, input.sampleHeight).map(y => Math.abs(street - y)));
}

/** A street front is this close to its parcels' centres, metres; farther lines are another street's. */
const STREET_REACH = 60;

/** Centre-line level of the nearest street a spline realises, within `STREET_REACH`; null without one. */
function streetLevel(streets: readonly StreetLine[], point: WorldPoint): number | null {
  let best: { distance: number; height: number } | null = null;
  for (const line of streets) {
    const heights = line.heights;
    if (!heights) continue;
    for (let index = 1; index < line.points.length; index += 1) {
      const a = line.points[index - 1]!;
      const b = line.points[index]!;
      const reach = best?.distance ?? STREET_REACH;
      if (point[0] < Math.min(a[0], b[0]) - reach || point[0] > Math.max(a[0], b[0]) + reach
        || point[1] < Math.min(a[1], b[1]) - reach || point[1] > Math.max(a[1], b[1]) + reach) continue;
      const dx = b[0] - a[0];
      const dz = b[1] - a[1];
      const lengthSq = dx * dx + dz * dz;
      const t = lengthSq === 0 ? 0 : Math.min(1, Math.max(0, ((point[0] - a[0]) * dx + (point[1] - a[1]) * dz) / lengthSq));
      const distance = Math.hypot(point[0] - (a[0] + dx * t), point[1] - (a[1] + dz * t));
      if (distance > STREET_REACH || (best && distance >= best.distance)) continue;
      best = { distance, height: heights[index - 1]! + (heights[index]! - heights[index - 1]!) * t };
    }
  }
  return best?.height ?? null;
}
