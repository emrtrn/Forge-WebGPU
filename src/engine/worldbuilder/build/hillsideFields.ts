/**
 * Terraced fields on the slopes round a settlement (PSL.4 slice B3): where a
 * ground cover has fields, its plots stop at a slope and `farmTerraces.ts`
 * carries them on up the hillside. Plans them clear of the settlement, the
 * roads and the water, and returns what the build bakes, paints and places.
 */
import { padBakeFalloff } from "../../terrain/terrainPads.ts";
import type { BriefTerrain } from "../briefTerrain.ts";
import { planFarmTerraces, type FarmTerraceField } from "../farmTerraces.ts";
import { distanceField, fieldAt, gridSpecForBounds, insidePolygon, type DistanceSource } from "../field.ts";
import { COVER_DENSITY_FACTOR, type CoverDensity, type GroundCover } from "../groundCover.ts";
import { oceanLandDistance } from "../island.ts";
import { streetLines } from "../masks.ts";
import type { WorldPoint } from "../normalize.ts";
import type { WorldRecipe } from "../recipe.ts";
import type { GeneratedPlacement, StageTerrain } from "../stage.ts";
import { wallPlacement } from "../stages/buildings.ts";
import { hashSeed } from "../stages/parcels.ts";

export const HILLSIDE_FIELDS_ID = "hillsideFields";

/** Fields round a settlement at medium density. */
const FIELDS = 4;
/** Kept clear round the core, its lots and pads, roads, and water, metres. */
const CLEAR = { lot: 4, road: 3, water: 6 } as const;
/** Cell of the clearance grids, and how far they reach past the search ring (the longest field is 90 m), metres. */
const CELL = 2;
const MARGIN = 120;
/** A dry-stone wall's thickness, metres. */
const WALL_WIDTH = 0.6;
const SEED_SALT = 0x46524d54;

export interface HillsideFields {
  fields: FarmTerraceField[];
  walls: GeneratedPlacement[];
  warnings: string[];
}

export function hillsideFields(recipe: WorldRecipe, cover: GroundCover, density: CoverDensity, ground: BriefTerrain,
  terrain: StageTerrain, natural: (x: number, z: number) => number | null): HillsideFields {
  const result: HillsideFields = { fields: [], walls: [], warnings: [] };
  if (!cover.fields || !cover.roles.fields?.length) return result;
  const factor = COVER_DENSITY_FACTOR[density];
  const blend = padBakeFalloff({ polygon: [], height: 0, falloff: 0 }, terrain.spacing ?? 1);
  const lots: DistanceSource[] = [...recipe.generated.parcels, ...recipe.generated.pads].map(({ polygon }) => ({ kind: "polygon", polygon }));
  const roads = streetLines({ recipe, profile: null, terrains: [terrain] }).lines.filter((line) => line.heights)
    .map(({ points, halfWidths }): DistanceSource => ({ kind: "polyline", points, radii: halfWidths }));
  for (const settlement of recipe.plan.settlements) {
    const site = recipe.generated.sites.find((entry) => entry.settlement === settlement.id);
    if (!site || settlement.protected) continue;
    const reach = site.coreRadius + cover.fields.reach * factor;
    // Grid the roads and lots once: the planner asks about tens of thousands of points.
    const spec = gridSpecForBounds({
      min: [site.center[0] - reach - MARGIN, site.center[1] - reach - MARGIN],
      max: [site.center[0] + reach + MARGIN, site.center[1] + reach + MARGIN],
    }, CELL);
    const core: DistanceSource = site.core ? { kind: "polygon", polygon: site.core } : { kind: "point", position: site.center, radius: site.coreRadius };
    const roadDistance = distanceField(spec, roads, CLEAR.road + 2 * CELL);
    const lotDistance = distanceField(spec, [...lots, core], CLEAR.lot + 2 * CELL);
    const blockedAt = ([x, z]: WorldPoint): boolean => {
      if (fieldAt(roadDistance, x, z) < CLEAR.road + CELL / 2 || fieldAt(lotDistance, x, z) < CLEAR.lot + CELL / 2) return true;
      if (recipe.protectedRegions.some(({ min, max }) => x >= min[0] && x <= max[0] && z >= min[1] && z <= max[1])) return true;
      const river = ground.water(x, z), lake = ground.lake(x, z);
      if ((river && river.distance < river.course.width / 2 + CLEAR.water) || (lake && lake.inside > -CLEAR.water)) return true;
      if (ground.ocean && oceanLandDistance(ground.ocean, x, z) < CLEAR.water) return true;
      return result.fields.some(({ outline }) => insidePolygon(x, z, outline));
    };
    const fields = planFarmTerraces({
      idPrefix: `wb-field-${settlement.id}`, center: site.center, ring: [0, reach], ground: natural, blockedAt, blend,
      maxFields: Math.round(FIELDS * factor), seed: (hashSeed(recipe.seed, settlement.id) ^ SEED_SALT) >>> 0,
    });
    if (fields.length === 0) continue;
    const walls = fields.flatMap((field) => field.walls.map((wall, n) =>
      wallPlacement(`${field.id}-wall-${n}`, "Field terrace wall", wall, WALL_WIDTH)));
    result.fields.push(...fields);
    result.walls.push(...walls);
    result.warnings.push(`settlement ${settlement.id}: ${fields.length} terraced fields, ${fields.reduce((sum, field) => sum + field.strips.length, 0)} strips, ${walls.length} dry-stone wall pieces`);
  }
  return result;
}
