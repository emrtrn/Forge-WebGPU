// Ported from Forge WebGL engine/worldbuilder/stages/parcels.ts @ forge-webgl-final (04b5fb23); docs/PORT_LOG.md §2.
/**
 * `parcels` stage: street-front parcels for every sited settlement (World
 * Builder plan v0.4 §13.5 L4; F1 step 10).
 *
 * Reads `recipe.generated.sites` (run `settlementSites` first) and the level's
 * streets — realised road splines and still-planned edges — and writes
 * `recipe.generated.parcels`, each fronting a street (`frontage` = its plan
 * edge when it has one); steep parcels are open land. A thin plate per parcel
 * shows the result on the terrain until buildings stand there.
 *
 * Parcels are drawn with the profile's residential frontage/depth; the land-use
 * stage (L5) decides what each one holds. The report compares the parcel count
 * with the program's needs: a core whose streets cannot hold the program says
 * so (internal streets are a later generator). A protected settlement keeps its
 * parcels.
 */
import type { LayoutPlacement } from "../../forgeImport/placementSource.ts";
import { SHAPE_PRIMITIVE_SIZE, shapeAssetId } from "../../forgeImport/primitiveIds.ts";
import { streetBlocks } from "../streetBlocks.ts";
import { insidePolygon, sourceDistance, sourcesWithin, type DistanceSource } from "../field.ts";
import { streetLines, waterSources, type StreetLine } from "../masks.ts";
import type { WorldPoint } from "../normalize.ts";
import { parcelBox, subdivideStreets, type ParcelDropReason } from "../parcels.ts";
import { quarterOf } from "../regionProfile.ts";
import type { GeneratedParcel, GeneratedSite, PlanSettlement, WorldRecipe } from "../recipe.ts";
import { usesHillsideAccess } from "../settlementAccess.ts";
import { PARCEL_SLOPE_LIMIT_DEG } from "../settlementTopography.ts";
import { oceanLandDistance } from "../island.ts";
import type { GeneratedPlacement, StageInput, StageOutput, WorldStage } from "../stage.ts";

export const PARCELS_STAGE_ID = "parcels";

/** Placement id of a parcel's plate. */
export function parcelMarkerId(parcelId: string): string {
  return `wb-parcel-${parcelId}`;
}

/** Parcel ranges when the region profile has no residential parcel spec, metres. */
const DEFAULT_PARCEL = { frontage: [14, 24] as [number, number], depth: [22, 36] as [number, number] };
/** Parcels keep this far from water, metres. */
const WATER_CLEARANCE = 5;
const PLATE_HEIGHT = 0.1;

const DROP_TEXT: Record<ParcelDropReason, string> = {
  road: "on a road", water: "near water", protected: "protected", offTerrain: "off the terrain",
  overlap: "overlapping", shape: "bent by the street",
};

export const parcelsStage: WorldStage = {
  id: PARCELS_STAGE_ID,
  label: "Parcels",
  run(input: StageInput): StageOutput {
    const { recipe, profile } = input;
    const warnings: string[] = [];
    const parcels: GeneratedParcel[] = [];
    const placements: GeneratedPlacement[] = [];
    if (recipe.plan.settlements.length > 0 && recipe.generated.sites.length === 0) {
      warnings.push("no settlement has a site yet; run Settlement sites first");
      return { placements, generated: { parcels: [] }, warnings };
    }

    const streets = streetLines(input);
    warnings.push(...streets.warnings);
    const water = waterSources(input).sources;
    if (!profile?.parcels.residential) warnings.push(`no residential parcel spec in the region profile; using ${DEFAULT_PARCEL.frontage.join("–")} m frontage, ${DEFAULT_PARCEL.depth.join("–")} m depth`);

    for (const settlement of recipe.plan.settlements) {
      const name = `settlement ${settlement.id}`;
      const site = recipe.generated.sites.find((entry) => entry.settlement === settlement.id);
      if (!site) {
        warnings.push(`${name} has no site; no parcels`);
        continue;
      }
      let own: GeneratedParcel[];
      if (settlement.protected) {
        own = recipe.generated.parcels.filter((parcel) => parcel.settlement === settlement.id);
      } else {
        const { parcels, dropped: losses, steep } = planSettlementParcels(input, settlement, site, streets.lines, water);
        own = parcels;
        const needs = site.dwellings + site.program.reduce((sum, line) => sum + line.count, 0);
        const dropped = (Object.keys(losses) as ParcelDropReason[])
          .filter((reason) => losses[reason] > 0)
          .map((reason) => `${losses[reason]} ${DROP_TEXT[reason]}`);
        warnings.push(`${name}: ${own.length} parcels (${steep} too steep, kept as open land) for ${needs} program needs${dropped.length > 0 ? `; dropped ${dropped.join(", ")}` : ""}`);
        if (own.length === 0) {
          warnings.push(`${name}: no street runs through its ${site.coreRadius} m core; connect it with a road edge`);
        } else if (own.length - steep < needs) {
          warnings.push(`${name}: its core's streets hold ${own.length - steep} buildable parcels, short of ${needs}; add streets through the core or widen it`);
        }
      }
      parcels.push(...own);
      for (const parcel of own) placements.push(plate(parcel, input));
    }
    return { placements, generated: { parcels }, warnings };
  },
};

export function planSettlementParcels(input: StageInput, settlement: PlanSettlement, site: GeneratedSite,
  streets: readonly StreetLine[], water: readonly DistanceSource[]) {
  const spec = input.profile?.parcels.residential ?? DEFAULT_PARCEL;
  const quarters = site.quarters ?? [], quarterLots = quarterOf(input.profile, settlement.type)?.parcel ?? spec;
  const reach = Math.max(...quarters.flatMap(({ outline }) => outline.map(([x, z]) => Math.hypot(x - site.center[0], z - site.center[1]))), (site.district ? Math.hypot(site.district.center[0] - site.center[0], site.district.center[1] - site.center[1])
    + site.district.radius : site.coreRadius) + spec.depth[1]) + 20;
  const frontage = usesHillsideAccess(input) && settlement.source !== "reference"
    ? streets.filter(street => street.heights) : streets;
  const blocked = blocker(nearby(frontage, site.center, reach), water, protectedAreas(input.recipe, settlement));
  const grid = frontage.some(line => line.id.startsWith("wb-street-" + settlement.id + "-") && line.id.includes("-grid-"));
  const blocks = grid ? streetBlocks(site.center, reach, frontage) : undefined;
  const result = subdivideStreets({
    ...(blocks ? { blockAt: blocks.at } : {}),
    settlement: settlement.id,
    center: site.center,
    coreRadius: site.coreRadius,
    ...(site.core ? { coreOutline: site.core } : {}),
    ...(site.district ? { district: site.district } : {}),
    streets: frontage,
    frontage: spec.frontage,
    depth: spec.depth,
    ...(quarters.length ? { quarters: quarters.map(({ id, outline }) => ({ id, outline, frontage: quarterLots.frontage, depth: quarterLots.depth })) } : {}),
    maxSlopeDeg: PARCEL_SLOPE_LIMIT_DEG,
    seed: settlement.seed ?? hashSeed(input.recipe.seed, settlement.id),
    sampleHeight: input.sampleHeight,
    blockedAt: (point) => input.ocean && oceanLandDistance(input.ocean, ...point) <= WATER_CLEARANCE ? "water"
      : quarters.some(({ greens }) => greens.some((green) => insidePolygon(point[0], point[1], green)))
      // As a road would: the next lot starts right past it.
      ? "road" : blocked(point),
  });
  return {
    parcels: result.parcels.map((parcel): GeneratedParcel => ({
      id: parcel.id,
      settlement: settlement.id,
      polygon: parcel.polygon,
      ...(parcel.edge === undefined ? {} : { frontage: parcel.edge }),
      ...(parcel.quarter === undefined ? {} : { quarter: parcel.quarter }),
      ...(parcel.steep ? { landUse: "open" } : {}),
    })),
    steep: result.parcels.filter((parcel) => parcel.steep).length,
    usableFrontage: result.parcels.reduce((sum, parcel) => sum + (parcel.steep ? 0 : parcel.frontageM), 0),
    dropped: result.dropped,
  };
}

/** Exact road coverage in the search area. */
function nearby(lines: readonly StreetLine[], center: WorldPoint, reach: number) {
  // Test only nearby runs, keeping both endpoints of every segment. A City
  // can otherwise scan kilometres of road for each sample of every parcel.
  const runs: { minX: number; maxX: number; minZ: number; maxZ: number; source: DistanceSource }[] = [];
  for (const line of lines) {
    for (let i = 0; i < line.points.length - 1; i += 8) {
      const points = line.points.slice(i, i + 9), radii = line.halfWidths.slice(i, i + 9);
      const r = Math.max(...radii), xs = points.map(p => p[0]), zs = points.map(p => p[1]);
      const minX = Math.min(...xs) - r, maxX = Math.max(...xs) + r;
      const minZ = Math.min(...zs) - r, maxZ = Math.max(...zs) + r;
      if (minX > center[0] + reach || maxX < center[0] - reach || minZ > center[1] + reach || maxZ < center[1] - reach) continue;
      runs.push({ minX, maxX, minZ, maxZ, source: { kind: "polyline", points, radii } });
    }
  }
  return (p: WorldPoint) => runs.some(run => p[0] >= run.minX && p[0] <= run.maxX && p[1] >= run.minZ && p[1] <= run.maxZ
    && sourceDistance(p, run.source) === 0);
}

/** Protected regions and other protected settlements, as shapes. */
export function protectedAreas(recipe: WorldRecipe, self: PlanSettlement): Array<(point: WorldPoint) => boolean> {
  const tests: Array<(point: WorldPoint) => boolean> = recipe.protectedRegions.map(({ min, max }) =>
    ([x, z]: WorldPoint) => x >= min[0] && x <= max[0] && z >= min[1] && z <= max[1]);
  for (const settlement of recipe.plan.settlements) {
    if (!settlement.protected || settlement.id === self.id) continue;
    const shape: DistanceSource | null = settlement.boundary
      ? { kind: "polygon", polygon: settlement.boundary }
      : settlement.radius !== undefined ? { kind: "point", position: settlement.center, radius: settlement.radius } : null;
    if (shape) tests.push((point) => sourceDistance(point, shape) === 0);
  }
  return tests;
}

function blocker(
  onRoad: (point: WorldPoint) => boolean,
  water: readonly DistanceSource[],
  guarded: ReadonlyArray<(point: WorldPoint) => boolean>,
): (point: WorldPoint) => "road" | "water" | "protected" | null {
  const nearWater = sourcesWithin(water);
  return (point) => {
    if (onRoad(point)) return "road";
    if (nearWater(point, WATER_CLEARANCE)) return "water";
    if (guarded.some((test) => test(point))) return "protected";
    return null;
  };
}

function plate(parcel: GeneratedParcel, input: StageInput): GeneratedPlacement {
  const box = parcelBox(parcel.polygon);
  const ground = input.sampleHeight(box.center[0], box.center[1]) ?? 0;
  const placement: LayoutPlacement & { id: string } = {
    id: parcelMarkerId(parcel.id),
    role: "marker.parcel",
    name: parcel.id,
    position: [box.center[0], ground + PLATE_HEIGHT / 2, box.center[1]],
    rotation: [0, (Math.atan2(-box.along[1], box.along[0]) * 180) / Math.PI, 0],
    scale: [box.length / SHAPE_PRIMITIVE_SIZE, PLATE_HEIGHT / SHAPE_PRIMITIVE_SIZE, box.width / SHAPE_PRIMITIVE_SIZE],
    collision: false,
  };
  return { assetId: shapeAssetId("cube"), placement };
}

/** A settlement's default seed: FNV-1a of its id mixed with the recipe seed. */
export function hashSeed(seed: number, id: string): number {
  let hash = (2166136261 ^ seed) >>> 0;
  for (let index = 0; index < id.length; index += 1) {
    hash ^= id.charCodeAt(index);
    hash = Math.imul(hash, 16777619) >>> 0;
  }
  return hash;
}
