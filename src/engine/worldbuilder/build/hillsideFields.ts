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
import { streetLines, type MaskInput } from "../masks.ts";
import type { WorldPoint } from "../normalize.ts";
import { parcelBox } from "../parcels.ts";
import { sampleLocalTopography } from "../settlementTopography.ts";
import type { GeneratedPlacement } from "../stage.ts";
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
  ribbons: { id: string; polygon: WorldPoint[] }[];
  walls: GeneratedPlacement[];
  warnings: string[];
}

export function hillsideFields(input: MaskInput, cover: GroundCover, density: CoverDensity, ground: BriefTerrain,
  natural: (x: number, z: number) => number | null, linear: readonly string[] = []): HillsideFields {
  const { recipe, terrains: [terrain] } = input;
  const result: HillsideFields = { fields: [], ribbons: [], walls: [], warnings: [] };
  if (!cover.fields || !cover.roles.fields?.length) return result;
  const factor = COVER_DENSITY_FACTOR[density];
  const blend = padBakeFalloff({ polygon: [], height: 0, falloff: 0 }, terrain?.spacing ?? 1);
  const lots: DistanceSource[] = [...recipe.generated.parcels, ...recipe.generated.pads].map(({ polygon }) => ({ kind: "polygon", polygon }));
  const roads = streetLines(input.roadSections ? input : { ...input, profile: null }).lines.filter((line) => line.heights)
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
    const blockedAt = ([x, z]: WorldPoint, behindLot = false): boolean => {
      if (fieldAt(roadDistance, x, z) < CLEAR.road + CELL / 2 || (!behindLot && fieldAt(lotDistance, x, z) < CLEAR.lot + CELL / 2)) return true;
      if (recipe.protectedRegions.some(({ min, max }) => x >= min[0] && x <= max[0] && z >= min[1] && z <= max[1])) return true;
      const river = ground.water(x, z), lake = ground.lake(x, z);
      if ((river && river.distance < river.halfWidth + CLEAR.water) || (lake && lake.inside > -CLEAR.water)) return true;
      if (ground.ocean && oceanLandDistance(ground.ocean, x, z) < CLEAR.water) return true;
      return result.fields.some(({ outline }) => insidePolygon(x, z, outline));
    };
    const fields = planFarmTerraces({
      idPrefix: `wb-field-${settlement.id}`, center: site.center, ring: [0, reach], ground: natural, blockedAt, blend,
      maxFields: Math.round(FIELDS * factor), seed: (hashSeed(recipe.seed, settlement.id) ^ SEED_SALT) >>> 0,
    });
    if (linear.includes(settlement.id)) {
      // A strip is paint on undisturbed soil. Follow each parcel's rear normal,
      // clipping before roads, neighbouring lots, wet ground or a steep break.
      const exclusions = distanceField(spec, lots, 6);
      const before = result.ribbons.length;
      for (const parcel of recipe.generated.parcels) {
        if (parcel.settlement !== settlement.id || !parcel.placement) continue;
        const { center, along, length, width } = parcelBox(parcel.polygon);
        const [x, z] = parcel.polygon[0]!;
        const side = Math.sign((center[1] - z) * along[0] - (center[0] - x) * along[1]);
        const at = (u: number, v: number): WorldPoint => [
          center[0] + u * along[0] - side * (v + width / 2) * along[1],
          center[1] + u * along[1] + side * (v + width / 2) * along[0],
        ];
        const half = Math.min(length * .38, 9);
        let depth = 0;
        for (let v = 5; v <= Math.min(90, cover.fields.reach * factor); v += 2) {
          const clear = [-half, -half / 2, 0, half / 2, half].every(u => {
            const p = at(u, v);
            const local = sampleLocalTopography(p, natural, 2);
            return local && local.slopeDeg <= cover.fields!.maxSlopeDeg
              && fieldAt(exclusions, ...p) > 2 && !blockedAt(p, true)
              && !fields.some(f => insidePolygon(...p, f.outline))
              && !result.ribbons.some(r => insidePolygon(...p, r.polygon));
          });
          if (!clear) break;
          depth = v;
        }
        if (depth >= 25) result.ribbons.push({ id: parcel.id, polygon: [at(-half, 5), at(half, 5), at(half, depth), at(-half, depth)] });
      }
      result.warnings.push(`settlement ${settlement.id}: ${result.ribbons.length - before} strips behind linear frontage`);
    }
    if (fields.length === 0) continue;
    const walls = fields.flatMap((field) => field.walls.map((wall, n) =>
      wallPlacement(`${field.id}-wall-${n}`, "Field terrace wall", wall, WALL_WIDTH)));
    result.fields.push(...fields);
    result.walls.push(...walls);
    result.warnings.push(`settlement ${settlement.id}: ${fields.length} terraced fields, ${fields.reduce((sum, field) => sum + field.strips.length, 0)} strips, ${walls.length} dry-stone wall pieces`);
  }
  return result;
}
