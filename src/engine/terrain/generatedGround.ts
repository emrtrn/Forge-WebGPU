import { riverRegions, type RiverGround } from "./riverGround.ts";
import type { RoadGround } from "./roadGround.ts";
import { roadRegions } from "./roadRegions.ts";
import type { SurfaceRegion } from "./surfaceRegions.ts";
import type { WorldTerrainDef } from "./terrainTypes.ts";

/** What World Builder saved beside the tiles. Consumers compare the object, so it is never changed in place. */
export interface GeneratedGround {
  readonly road?: RoadGround;
  readonly river?: RiverGround;
}

export function generatedRegions(def: WorldTerrainDef, ground?: GeneratedGround): SurfaceRegion[] {
  const regions = ground?.river ? riverRegions(def, ground.river) : [];
  if (ground?.road) regions.push(...roadRegions(def, ground.road));
  return regions;
}
